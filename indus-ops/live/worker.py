"""Line protocol. Only the parent process can submit turns."""
import base64
import contextlib
import io
import json
import sys
import time
import wave
from conversation import clean, spans, sentences, pause, meeting
import runtime as rt


def turn(job, emit):
    start = time.perf_counter()
    def elapsed():
        return round((time.perf_counter()-start)*1000, 3)
    if job.get('exact'):
        voice = job['voice']
        required = voice if voice in ('nicole-v2', 'afzal-v2') else 'kokoro'
        if required not in rt.manifest():
            emit(type='unavailable', model=required)
            return
        data, identity = rt.synth('en', job['text'], voice, speed=job['speed'])
        emit(type='audio', voice=identity, wav=base64.b64encode(data).decode('ascii'))
        return
    lang = job.get('language','auto')
    if job.get('warm'):
        for name, load in [('asr',rt.recognizer),('llm',rt.assistant),('nano',rt.nano),('kokoro',rt.kokoro)]:
            if name in rt.manifest():
                load()
                emit(type='loaded', model=name, ms=elapsed())
        return
    if job.get('pcm'):
        if 'asr' not in rt.manifest():
            emit(type='unavailable', model='asr', language=lang)
            return
        text, detected = rt.transcribe(base64.b64decode(job['pcm'], validate=True), lang)
        emit(type='asr', ms=elapsed(), language=detected)
        if not text or (job.get('wake') and not text.casefold().startswith(job['wake'].casefold()+' ')):
            return
        if job.get('wake'):
            text = text[len(job['wake']):].strip()
    else:
        text = job.get('text','')
    style = job.get('style','professional')
    session = None
    if job.get('participants'):
        session = meeting(job['participants'], job['reports'], job['notes'])
        speakers = [(t['agent'], [t['text']]) for t in session['turns']]
        style = 'professional'
    else:
        agent = job['agent']
        emit(type='owner', text=text)
        if job.get('professional') or any(w in text.casefold() for w in ('incident','client','outage','emergency')):
            style = 'professional'
        if 'llm' not in rt.manifest() and any(c != 'en' for c,_ in spans(text,lang)):
            emit(type='unavailable', model='llm', language=lang)
            return
        tokens = rt.reply(text, job['history'], agent, style)
        emit(type='mode', mode='gguf' if 'llm' in rt.manifest() else 'scripted')
        speakers = [(agent, tokens)]
    def measured(tokens):
        first = True
        for token in tokens:
            if first and token:
                emit(type='firstToken', ms=elapsed())
                first = False
            yield token
    for agent, tokens in speakers:
        voice = job['voices'][agent]
        for i, line in enumerate(sentences(measured(tokens)), 1):
            line = clean(line)
            if not line:
                continue
            emit(type='sentence', agent=agent, text=line, style=style, ms=elapsed())
            parts = list(spans(line, lang))
            for j,(code, phrase) in enumerate(parts):
                required = code if code != 'en' else voice if voice in ('nicole-v2','afzal-v2') else 'kokoro'
                if code not in ('en','ur','sd') or required not in rt.manifest():
                    emit(type='unavailable', language=code, model=required)
                    continue
                before = time.perf_counter()
                data, identity = rt.synth(code, phrase, voice)
                synth_ms = (time.perf_counter()-before)*1000
                with wave.open(io.BytesIO(data)) as wav:
                    duration = wav.getnframes()*1000/wav.getframerate()
                gap = pause(line, style, i, job['breathEvery']) if j == len(parts)-1 else 0
                emit(type='audio', agent=agent, language=code, voice=identity, ms=elapsed(),
                     synthMs=synth_ms, rtf=synth_ms/duration, durationMs=duration, gapMs=gap,
                     wav=base64.b64encode(data).decode('ascii'))
    if session:
        emit(type='minutes', **session)


if __name__ == '__main__':
    output = sys.stdout
    def send(**event):
        print(json.dumps(dict(event, requestId=request_id)), file=output, flush=True)
    with contextlib.redirect_stdout(sys.stderr):
        for line in sys.stdin:
            request_id = None
            try:
                job = json.loads(line)
                request_id = job.pop('requestId')
                turn(job, send)
            except Exception as error:
                send(type='error', reason=type(error).__name__)
            send(type='done')
