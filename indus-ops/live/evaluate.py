"""Run from a fresh Python process. Never print audio, references or hypotheses."""
import argparse
import base64
import json
import math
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
    return dict(cpuSeconds=time.process_time(),rssMiB=p.memory_info().rss/2**20,torchPeakMiB=vram)


def evaluate(path, full=False):
    corpus = json.loads(path.read_text('utf8'))
    generated_ms = synth_ms = 0
    groups = {}
    stages = {}
    history = []
    for i,item in enumerate(corpus):
        if item.get('approved') is not True or item['language'] not in ('auto','en','ur','sd'):
            raise ValueError('Unapproved or unsupported clip')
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
            turn(dict(pcm=base64.b64encode(pcm).decode(),language=item['language'],agent='nicole',
                      voices={'nicole':'nicole-v2'},history=history,breathEvery=2), collect)
            hyp = next((e['text'] for e in events if e['type']=='owner'),'')
            answer = ' '.join(e['text'] for e in events if e['type']=='sentence')
            history = (history+[dict(role='user',content=hyp[:500]),dict(role='assistant',content=answer[:500])])[-4:]
        else:
            hyp,_ = rt.transcribe(pcm,item['language'])
            collect(type='asr',ms=(time.perf_counter()-started)*1000)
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
        print(json.dumps(dict(index=i,cold=i==0,metrics=times,resources=sample(),
                              missing=sum(e['type']=='unavailable' for e in events))))
    if not groups:
        raise ValueError('No clips')
    print(json.dumps(dict(sustainedRTF=synth_ms/generated_ms if generated_ms else None,metrics={k:stats(v) for k,v in stages.items()},
                          accuracy={k:dict(wer=a/b,cer=c/d,words=b,characters=d)
                                    for k,(a,b,c,d) in groups.items()})))


def audition(dest):
    if dest.exists():
        raise FileExistsError('Choose a new private directory')
    import random
    import torch
    import numpy
    dest.mkdir(mode=0o700)
    for voice in ('nicole-v2','afzal-v2'):
        for style, line in LINES.items():
            if voice=='afzal-v2' and style not in ('confident','calm','professional'):
                continue
            if voice=='afzal-v2' and style=='professional':
                line = ' '.join([line]*3)
            random.seed(16)
            torch.manual_seed(16)
            numpy.random.seed(16)
            start = time.perf_counter()
            _, part = next(spans(line))
            data,_ = rt.synth('en',part,voice)
            seconds = time.perf_counter()-start
            with wave.open(io.BytesIO(data)) as f:
                duration = f.getnframes()/f.getframerate()
            (dest/(voice+'-'+style+'.wav')).write_bytes(data)
            print(json.dumps(dict(voice=voice,style=style,seconds=seconds,rtf=seconds/duration,resources=sample())))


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
        if args.mode=='conversation' and not {'asr','llm','nano','nicole-v2'} <= rt.manifest().keys():
            parser.error('Missing conversation models')
        evaluate(args.path.resolve(), args.mode=='conversation')
