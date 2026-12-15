"""Local-only inference. One process owns all loaded models."""
from contextlib import contextmanager
import hashlib
import io
import json
import os
from pathlib import Path
import platform
import tempfile

import wave
from functools import lru_cache

ROOT = Path(os.getenv('INDUS_LIVE_MODELS', str(Path.home()/'.indus-live'))).resolve()
THREADS = min(max(1, int(os.getenv('INDUS_LIVE_THREADS', '2'))), os.cpu_count() or 1)
os.environ.update(HF_HUB_OFFLINE='1', TRANSFORMERS_OFFLINE='1', OMP_NUM_THREADS=str(THREADS),
                  MKL_NUM_THREADS=str(THREADS), OPENBLAS_NUM_THREADS=str(THREADS))


@lru_cache(maxsize=1)
def hardware():
    device = os.getenv('INDUS_LIVE_DEVICE','cpu')
    free = None
    if device == 'auto':
        device = 'cpu'
        try:
            import torch
            if torch.cuda.is_available():
                free = torch.cuda.mem_get_info()[0] // 2**20
                if free >= 6144:
                    device = 'cuda'
        except (ImportError, RuntimeError, OSError):
            pass
    return dict(platform=platform.system(), arch=platform.machine(), threads=THREADS,
                device=device, freeCudaMiB=free)


@lru_cache(maxsize=1)
def manifest():
    path = ROOT/'manifest.json'
    return json.loads(path.read_text('utf8')) if path.is_file() else {}


@lru_cache(maxsize=12)
def asset(name):
    spec = manifest()[name]
    if not spec['revision'] or not spec['files']:
        raise ValueError('Missing revision')
    root = (ROOT/spec['path']).resolve()
    root.relative_to(ROOT)
    for rel, digest in spec['files'].items():
        path = (root/rel).resolve()
        path.relative_to(root)
        with path.open('rb') as f:
            if hashlib.file_digest(f, 'sha256').hexdigest() != digest:
                raise ValueError('Asset mismatch')
    actual = {p.relative_to(root).as_posix() for p in root.rglob('*') if p.is_file()}
    if actual != set(spec['files']) or any(p.is_symlink() for p in root.rglob('*')):
        raise ValueError('Unpinned files')
    return root


def vault(data, key, seal):
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM
    cipher = AESGCM(key)
    aad = b'indus-live-v1'
    if seal:
        nonce = os.urandom(12)
        return nonce + cipher.encrypt(nonce, data, aad)
    return cipher.decrypt(data[:12], data[12:], aad)


@lru_cache(maxsize=1)
def recognizer():
    path = asset('asr')
    if not {'en','ur','sd'}.issubset(manifest()['asr'].get('languages',[])):
        raise ValueError('Multilingual ASR required')
    from faster_whisper import WhisperModel
    gpu = hardware()['device'] == 'cuda'
    model = WhisperModel(str(path), device='cuda' if gpu else 'cpu', cpu_threads=THREADS,
                        compute_type='int8_float16' if gpu else 'int8', local_files_only=True)
    if not model.model.is_multilingual:
        raise ValueError('English-only model')
    return model


def transcribe(pcm, lang):
    model = recognizer()
    import numpy as np
    audio = np.frombuffer(pcm, dtype='<i2').astype('float32') / 32768
    pieces, info = model.transcribe(audio, language=None if lang == 'auto' else lang,
                                   beam_size=1, condition_on_previous_text=False)
    return ' '.join(p.text.strip() for p in pieces).strip(), info.language


@lru_cache(maxsize=1)
def assistant():
    root = asset('llm')
    from llama_cpp import Llama
    return Llama(model_path=str(root/'model.gguf'), n_threads=THREADS, n_ctx=2048,
                 n_gpu_layers=int(os.getenv('INDUS_LIVE_GPU_LAYERS','0')), verbose=False)


def reply(text, history, agent, style):
    if 'llm' not in manifest():
        yield 'I’m listening. What would you like to discuss?' if not history else 'Understood. What should we focus on next?'
        return
    prompt = (f'You are {agent}. Speak in the language of the owner. Tone: {style}. '
              'Keep replies brief. Ask a follow-up if unclear. Plain speech only. '
              'No tools or access to business facts. Never invent results or claim actions.')
    if agent == 'nicole':
        prompt += ' Be confident, caring and playful. Use dry humour only in casual contexts.'
    history = history[-4:]
    messages = [{'role':'system','content':prompt}, *history, {'role':'user','content':text}]
    for event in assistant().create_chat_completion(messages=messages, stream=True, max_tokens=160):
        yield event['choices'][0]['delta'].get('content') or ''


@lru_cache(maxsize=1)
def nano():
    root = asset('nano')
    import torch
    from chatterbox.tts_turbo import ChatterboxTurboTTS
    torch.set_num_threads(THREADS)
    return ChatterboxTurboTTS.from_local(str(root), device=hardware()['device'], nano=True)


@lru_cache(maxsize=1)
def kokoro():
    root = asset('kokoro')
    from kokoro_onnx import Kokoro
    return Kokoro(str(root/'kokoro-v1.0.onnx'), str(root/'voices-v1.0.bin'))


@contextmanager
def prompt_file(data):
    # On Linux the kernel tears down an anonymous descriptor even after forced stop.
    if hasattr(os, 'memfd_create') and Path('/proc/self/fd').exists():
        with os.fdopen(os.memfd_create('prompt'), 'wb') as f:
            f.write(data)
            f.flush()
            yield '/proc/self/fd/'+str(f.fileno())
    else:
        # Operators must point TMPDIR/TEMP at a private RAM disk on these platforms.
        if not os.getenv('INDUS_LIVE_RAMDISK'):
            raise RuntimeError('Private RAM disk required')
        with tempfile.TemporaryDirectory(dir=os.environ['INDUS_LIVE_RAMDISK']) as folder:
            path = Path(folder)/'prompt.wav'
            path.write_bytes(data)
            yield str(path)


def synth(lang, text, voice, speed=1.0):
    import numpy as np
    if lang != 'en':
        # Operator-provisioned native ONNX Piper voice, never an English substitute.
        root = asset(lang)
        spec = manifest()[lang]
        if spec['language'] != lang or spec['script'] != 'Arab':
            raise ValueError('Wrong script')
        from piper import PiperVoice
        model = native(str(root/'voice.onnx'), PiperVoice)
        out = io.BytesIO()
        with wave.open(out, 'wb') as f:
            model.synthesize_wav(text, f)
        return out.getvalue(), spec['revision']
    if voice in ('afzal-v2','nicole-v2'):
        model = nano()
        encrypted = (asset(voice)/'reference.enc').read_bytes()
        key = Path(os.environ['INDUS_LIVE_KEY_FILE']).read_bytes()
        with prompt_file(vault(encrypted, key, False)) as ref:
            samples = model.generate(text, audio_prompt_path=ref).detach().cpu().numpy()
            rate = model.sr
    else:
        samples, rate = kokoro().create(text, voice=voice, speed=speed, lang='en-us')
    out = io.BytesIO()
    with wave.open(out,'wb') as f:
        f.setparams((1,2,rate,0,'NONE',''))
        f.writeframes((np.clip(samples,-1,1)*32767).astype('<i2').tobytes())
    return out.getvalue(), voice


@lru_cache(maxsize=2)
def native(path, cls):
    return cls.load(path)
