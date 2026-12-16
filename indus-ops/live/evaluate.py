"""Run from a fresh Python process. Never print audio, references or hypotheses."""
import argparse
import base64
import json
import math
import os
import subprocess
from pathlib import Path
import sys
import time
import unicodedata
import wave
import io

import runtime as rt
from conversation import spans
from worker import turn

LINES = {
    'confident':'I have a plan. Let’s start with the smallest test.',
    'calm':'Take a moment. We can work through it together.',
    'excited':'Ready for the next challenge? Let’s go!',
    'humour':'Well, Boss, even a spreadsheet needs a holiday.',
    'sarcasm':'Another meeting about meetings. How delightfully efficient.',
    'caring':'I’m here. Would it help to take a break?',
    'disappointed':'That didn’t go the way we hoped. We can try again.',
    'sad':'I’m sorry. That sounds difficult.',
    'crying':'I need a moment. Thank you for staying.',
    'professional':'Check the API and VPS first. Then review the SLA, CPU usage and ROI.',
}


def normalize(s):
    s = unicodedata.normalize('NFC',s).casefold()
    return ' '.join(''.join(' ' if unicodedata.category(c).startswith('P') else c for c in s).split())


def distance(a,b):
    prev = list(range(len(b)+1))
    for i,x in enumerate(a,1):
        row = [i]
        for j,y in enumerate(b,1):
            row.append(min(prev[j]+1,row[-1]+1,prev[j-1]+(x!=y)))
        prev = row
    return prev[-1]


def scores(ref, hyp):
    a,b = normalize(ref),normalize(hyp)
    if not a:
        raise ValueError('Empty transcript')
    chars = a.replace(' ','')
    return [distance(a.split(),b.split()),len(a.split()),distance(chars,b.replace(' ','')),len(chars)]


def contains_phrase(tokens, phrase):
    return any(tokens[i:i+len(phrase)] == phrase for i in range(len(tokens)-len(phrase)+1))


def annotations(item):
    expected = item.get('expectedLanguages')
    if expected is not None and (item['language'] != 'auto' or not isinstance(expected, list) or
                                 not 1 <= len(expected) <= 3 or
                                 any(code not in ('en', 'ur', 'sd') for code in expected)):
        raise ValueError('Expected languages require an automatic-language clip')
    terms = {}
    reference = normalize(item['transcript']).split()
    categories = item.get('keyTerms', {})
    if not isinstance(categories, dict) or categories.keys() - {'names', 'numbers', 'technical'}:
        raise ValueError('Invalid key term categories')
    for category, values in categories.items():
        if not isinstance(values, list) or not 1 <= len(values) <= 20:
            raise ValueError('Invalid key terms')
        phrases = []
        for value in values:
            if not isinstance(value, str) or len(value) > 100:
                raise ValueError('Invalid key term')
            phrase = normalize(value).split()
            if not phrase or not contains_phrase(reference, phrase) or phrase in phrases:
                raise ValueError('Key terms must be distinct phrases in the reference')
            phrases.append(phrase)
        terms[category] = phrases
    return expected, terms


def stats(values):
    if not values:
        return None
    vals = sorted(values)
    return {k:round(vals[math.ceil(len(vals)*p)-1],4) for k,p in [('p50',.50),('p95',.95)]}


def sample():
    import psutil
    p = psutil.Process()
    vram = None
    if 'torch' in sys.modules and sys.modules['torch'].cuda.is_initialized():
        vram = sys.modules['torch'].cuda.max_memory_allocated()/2**20
    rss = p.memory_info()
    peak = getattr(rss,'peak_wset',None)
    if os.name == 'posix':
        import resource
        kilobytes = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
        peak = kilobytes if sys.platform == 'darwin' else kilobytes*1024
    return dict(cpuSeconds=time.process_time(),rssMiB=rss.rss/2**20,
                peakRssMiB=peak/2**20 if peak is not None else None,torchPeakMiB=vram)


def evaluate(path, full=False):
    corpus = json.loads(path.read_text('utf8'))
    generated_ms = synth_ms = 0
    groups = {}
    stages = {}
    language_results = {}
    term_results = {}
    history = []
    for i,item in enumerate(corpus):
        if item.get('approved') is not True or item['language'] not in ('auto','en','ur','sd'):
            raise ValueError('Unapproved or unsupported clip')
        expected_languages, key_terms = annotations(item)
        wav = (path.parent/item['wav']).resolve()
        wav.relative_to(path.parent.resolve())
        with wave.open(str(wav)) as f:
            if (f.getnchannels(),f.getframerate(),f.getsampwidth()) != (1,16000,2) or not 0<f.getnframes()<=480000:
                raise ValueError('Expected mono 16k PCM16, up to 30s')
            pcm = f.readframes(f.getnframes())
        events = []
        def collect(**event):
            event.pop('wav',None)
            events.append(event)
        started = time.perf_counter()
        cpu = time.process_time()
        if full:
            turn(dict(pcm=base64.b64encode(pcm).decode(),language=item['language'],agent='support',
                      voices={'support':'af_nicole'},history=history), collect)
            hyp = next((e['text'] for e in events if e['type']=='owner'),'')
            answer = ' '.join(e['text'] for e in events if e['type']=='sentence')
            history = (history+[dict(role='user',content=hyp[:500]),dict(role='assistant',content=answer[:500])])[-4:]
        else:
            hyp, detected = rt.transcribe(pcm,item['language'],report_unsupported=True)
            collect(type='asr',ms=(time.perf_counter()-started)*1000,language=detected)
        times = {'turnMs':(time.perf_counter()-started)*1000,'cpuMs':(time.process_time()-cpu)*1000}
        for e in events:
            if 'ms' in e:
                times.setdefault(e['type']+'Ms',e['ms'])
            if e['type']=='audio':
                generated_ms += e['durationMs']
                synth_ms += e['synthMs']
                stages.setdefault('chunkRTF',[]).append(e['rtf'])
        for name,value in times.items():
            stages.setdefault(('warm.' if i else 'cold.')+name,[]).append(value)
        key = item['language']+'/'+item['category']
        group = groups.setdefault(key,[0]*4)
        groups[key] = [x+y for x,y in zip(group,scores(item['transcript'],hyp))]
        if expected_languages is not None:
            detected = next((event.get('language') for event in events if event['type'] == 'asr'), None)
            result = language_results.setdefault(key, dict(clips=0, correct=0, undetected=0))
            result['clips'] += 1
            result['correct'] += detected in expected_languages
            result['undetected'] += detected is None
        tokens = normalize(hyp).split()
        for category, phrases in key_terms.items():
            result = term_results.setdefault(key, {}).setdefault(category, dict(terms=0, matched=0))
            result['terms'] += len(phrases)
            result['matched'] += sum(contains_phrase(tokens, phrase) for phrase in phrases)
        print(json.dumps(dict(index=i,cold=i==0,metrics=times,resources=sample(),
                              missing=sum(e['type']=='unavailable' for e in events))))
    if not groups:
        raise ValueError('No clips')
    for result in language_results.values():
        result['accuracy'] = result['correct'] / result['clips']
    for categories in term_results.values():
        for result in categories.values():
            result['recall'] = result['matched'] / result['terms']
    print(json.dumps(dict(sustainedRTF=synth_ms/generated_ms if generated_ms else None,metrics={k:stats(v) for k,v in stages.items()},
                          accuracy={k:dict(wer=a/b,cer=c/d,words=b,characters=d)
                                    for k,(a,b,c,d) in groups.items()},
                          languageIdentification=language_results,keyTermRecognition=term_results)))


def registered_voices():
    command = ['node','--import','tsx','--input-type=module','-e',
               'import {AGENT_VOICES} from "@indus/bot-core"; console.log(JSON.stringify(AGENT_VOICES))']
    return json.loads(subprocess.check_output(command, cwd=Path(__file__).resolve().parents[2]))


def audition(dest):
    if dest.exists():
        raise FileExistsError('Choose a new private directory')
    dest.mkdir(mode=0o700)
    registry = registered_voices()
    cases = [(item['agent'], item['voiceId'], 'natural', 'professional', LINES['professional'], 1.10)
             for item in registry]
    for variant in rt.AFZAL_REFERENCES:
        for label, line in [('short','Start the review.'),
                            ('conversation', 'The first check is complete. We can review the remaining evidence together.'),
                            ('briefing', ' '.join([LINES['professional']] * 3))]:
            cases.append(('commander', 'afzal-v2', variant, label, line, 1.10))
    for voice in ('af_nicole','nicole-expressive','nicole-v2'):
        for style, line in LINES.items():
            for speed in ((1.0,1.10) if voice == 'af_nicole' else (1.10,)):
                cases.append(('nicole',voice,'natural',style,line,speed))
    for index, (agent, voice, variant, style, line, speed) in enumerate(cases):
        start = time.perf_counter()
        cpu = time.process_time()
        try:
            if voice in rt.NANO_IDENTITIES and rt.reference(voice, variant) not in rt.manifest():
                raise FileNotFoundError('Missing approved reference')
            import random
            import numpy
            random.seed(16)
            numpy.random.seed(16)
            if voice in rt.NANO_IDENTITIES:
                import torch
                torch.manual_seed(16)
            # Fixed private auditions use the same text cleanup as the live router.
            phrase = ' '.join(part for code,part in spans(line) if code == 'en')
            data,_ = rt.synth('en',phrase,voice,speed,variant)
            seconds = time.perf_counter()-start
            used_cpu = time.process_time()-cpu
            with wave.open(io.BytesIO(data)) as f:
                duration = f.getnframes()/f.getframerate()
            name = f'{index:02d}-{agent}-{voice}-{variant}-{style}-{speed:.2f}.wav'
            fd = os.open(dest/name, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            with os.fdopen(fd,'wb') as wav:
                wav.write(data)
            result = dict(state='ready-for-listening', seconds=seconds, audioSeconds=duration,
                          rtf=seconds/duration, cpuPercent=100*used_cpu/seconds, resources=sample())
        except (OSError, ImportError, ValueError, KeyError, RuntimeError) as error:
            result = dict(state='unavailable', reason=type(error).__name__)
        print(json.dumps(dict(agent=agent, voice=voice, variant=variant, style=style,
                              speed=speed, **result)), flush=True)


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('mode',choices=['asr','conversation','audition','probe'])
    parser.add_argument('path',nargs='?',type=Path)
    args = parser.parse_args()
    if args.mode=='probe':
        print(json.dumps(dict(hardware=rt.hardware(),models=list(rt.manifest()),resources=sample())))
        for key,spec in rt.manifest().items():
            root = rt.asset(key)
            print(json.dumps(dict(model=key,revision=spec['revision'],license=spec.get('license','unknown'),
                                  bytes=sum((root/name).stat().st_size for name in spec['files']))))
    elif args.mode=='audition':
        audition(args.path.resolve())
    else:
        if args.mode=='conversation' and ('asr' not in rt.manifest() or not rt.model_mode()):
            parser.error('Missing ASR or local conversation model')
        evaluate(args.path.resolve(), args.mode=='conversation')
