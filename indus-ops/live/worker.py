"""Correlated line protocol between the hub and single-flight local workers."""
import base64
import contextlib
import io
import json
import os
import signal
import sys
import time
import wave

from conversation import clean, spans, sentences, pause, meeting
import runtime as rt


def audio(segment):
    code, voice = segment['language'], segment['voice']
    variant = segment.get('variant', 'natural')
    text = clean(segment['text'])
    required = (rt.reference(voice, variant) if voice in rt.NANO_IDENTITIES
                else 'kokoro') if code == 'en' else code
    foreign = code == 'en' and any(lang != 'en' for lang, _ in spans(text))
    if (not text or foreign or code not in ('en', 'ur', 'sd') or required not in rt.manifest() or
            (code != 'en' and voice == 'afzal-v2') or
            (voice in rt.NANO_IDENTITIES and code == 'en' and 'nano' not in rt.manifest())):
        return dict(type='unavailable', language=code, model=required)
    before = time.perf_counter()
    data, identity = rt.synth(code, text, voice, segment['speed'], variant)
    synth_ms = (time.perf_counter()-before)*1000
    with wave.open(io.BytesIO(data)) as wav:
        duration = wav.getnframes()*1000/wav.getframerate()
        if not 0 < duration <= 60000 or not any(wav.readframes(wav.getnframes())):
            raise ValueError('Invalid or silent audio')
    return dict(type='audio', agent=segment['agent'], language=code, voice=identity,
                variant=variant, synthMs=synth_ms, rtf=synth_ms/duration, durationMs=duration,
                gapMs=segment['gapMs'], wav=base64.b64encode(data).decode('ascii'))


def turn(job, emit, exchange=None):
    start = time.perf_counter()

    def elapsed():
        return round((time.perf_counter()-start)*1000, 3)

    lang = job.get('language', 'auto')
    if job.get('pcm'):
        if 'asr' not in rt.manifest():
            emit(type='unavailable', model='asr', language=lang)
            return
        try:
            text, detected = rt.transcribe(base64.b64decode(job['pcm'], validate=True), lang)
        except (OSError, ImportError, RuntimeError, ValueError, KeyError):
            emit(type='unavailable', model='asr', language=lang)
            return
        emit(type='asr', ms=elapsed(), language=detected)
        if not text or len(text) > 1000:
            emit(type='unavailable', model='transcript', language=detected)
            return
        if job.get('wake'):
            if not text.casefold().startswith(job['wake'].casefold()+' '):
                return
            text = text[len(job['wake']):].strip()
    else:
        text = job.get('text', '')
    style = job.get('style', 'professional')
    session = None
    if job.get('participants'):
        session = meeting(job['participants'], job['reports'], job['notes'])
        speakers = [(t['agent'], [t['text']]) for t in session['turns']]
        style = 'professional'
    else:
        agent = job['agent']
        emit(type='owner', text=text)
        mode = rt.model_mode()
        if not mode:
            emit(type='unavailable', model='llm', language=lang)
            return
        ctx = exchange('context', {'text': text}) if job.get('workspace') and exchange else {}
        style = ctx.get('style', style)
        if job.get('professional') or any(w in text.casefold() for w in ('incident', 'client', 'outage', 'emergency')):
            style = 'professional'
        emit(type='mode', mode=mode)
        tokens = rt.reply(text, job['history'], agent, style, ctx.get('evidence'),
                          job.get('personality', ''))
        speakers = [(agent, tokens)]

    def measured(tokens, generated):
        first = generated
        inference_start = time.perf_counter()
        remaining = 2200
        def read():
            try:
                yield from tokens
            except (OSError, ImportError, ValueError, KeyError, RuntimeError):
                emit(type='unavailable', model='llm', language=lang)
        for token in read() if generated else tokens:
            if first and token:
                emit(type='firstToken', ms=elapsed(), llmMs=(time.perf_counter()-inference_start)*1000)
                first = False
            yield token[:remaining]
            remaining -= len(token)
            if remaining <= 0:
                return

    for agent, tokens in speakers:
        voice = job['voices'][agent]
        if agent == 'commander':
            emit(type='mode', mode='async-briefing', agent=agent)
        for i, line in enumerate(sentences(measured(tokens, session is None)), 1):
            line = clean(line)
            if not line:
                continue
            emit(type='sentence', agent=agent, text=line, style=style, ms=elapsed())
            parts = list(spans(line, lang))
            for j, (code, phrase) in enumerate(parts):
                gap = pause(line, style, i, job.get('breathEvery', 0),
                            job.get('pauseMs', 120)) if j == len(parts)-1 else 0
                segment = dict(agent=agent, voice=voice, language=code, text=phrase,
                               speed=job.get('speed', 1.10), gapMs=gap,
                               variant=job.get('variant', 'natural'))
                if exchange:
                    exchange('segment', segment)
                else:
                    event = audio(segment)
                    emit(**event, ms=elapsed())
    if session:
        emit(type='minutes', **session)


def load(engine):
    loaders = {'asr': rt.recognizer, 'llm': rt.assistant, 'nano': rt.nano, 'kokoro': rt.kokoro}
    if engine == 'llm' and rt.model_mode() == 'ollama':
        start = time.perf_counter()
        for _ in rt.ollama_reply([{'role':'user','content':'Reply with OK.'}]):
            pass
        return dict(type='loaded', model='llm', ms=(time.perf_counter()-start)*1000)
    if engine not in loaders or engine not in rt.manifest():
        return dict(type='unavailable', model=engine)
    start = time.perf_counter()
    loaders[engine]()
    return dict(type='loaded', model=engine, ms=(time.perf_counter()-start)*1000)


if __name__ == '__main__':
    if sys.platform.startswith('linux') and len(sys.argv) > 2:
        import ctypes
        if ctypes.CDLL(None, use_errno=True).prctl(1, signal.SIGKILL, 0, 0, 0) != 0:
            sys.exit(1)
        if os.getppid() != int(sys.argv[2]):
            sys.exit(1)
    output = sys.stdout

    def send(**event):
        print(json.dumps(dict(event, requestId=request_id)), file=output, flush=True)

    def exchange(kind, payload):
        send(type=kind, **payload)
        frame = json.loads(sys.stdin.readline())
        if frame.get('requestId') != request_id or frame.get('replyTo') != kind:
            raise ValueError('Invalid exchange response')
        return frame['payload']

    engine = sys.argv[1] if len(sys.argv) > 1 else 'conversation'
    with contextlib.redirect_stdout(sys.stderr):
        print(json.dumps(dict(type='ready', engine=engine)), file=output, flush=True)
        for line in sys.stdin:
            request_id = None
            try:
                job = json.loads(line)
                request_id = job.pop('requestId')
                if 'load' in job:
                    send(**load(job['load']))
                elif engine == 'conversation':
                    turn(job, send, exchange)
                else:
                    allowed = ('nano' if job['voice'] in rt.NANO_IDENTITIES else 'kokoro') if job['language']=='en' else 'native'
                    if engine != allowed:
                        raise ValueError('Wrong worker lane')
                    send(**audio(job))
            except Exception as error:
                # Error type only. Third-party exception messages can contain paths or speech.
                send(type='error', reason=type(error).__name__)
            send(type='done')
