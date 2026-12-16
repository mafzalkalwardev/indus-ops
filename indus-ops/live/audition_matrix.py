"""Prepare a private, offline Nicole Kokoro pacing comparison."""
import argparse
import base64
import html
import io
import json
import os
from pathlib import Path
import wave

from worker import audio

SPEEDS = (.95, 1.00, 1.05, 1.10, 1.15, 1.20)
PAUSES = (0, 80, 120, 180, 250)
SCRIPTS = {
    'professional': ('The briefing is ready.', 'Review the pending decisions before you continue.'),
    'confident': ('I know where to start.', 'We can verify the result with one simple check.'),
    'casual': ('How is your morning going?', 'I have a minute if you want to talk.'),
    'humor': ('My calendar asked for a day off.', 'Apparently it is booked.'),
    'sarcasm': ('Another meeting about meetings.', 'That should save us plenty of time.'),
    'empathy': ('That sounds like a difficult day.', 'We can work through the next step together.'),
    'excitement': ('The final check just passed!', 'We can review the results together.'),
    'disappointment': ('That did not go as we hoped.', 'Let us see what we can learn from it.'),
    'sadness': ('I am sorry to hear that.', 'Take the time you need.'),
}


def combine(chunks, pause_ms):
    frames = []
    formats = []
    for chunk in chunks:
        with wave.open(io.BytesIO(chunk)) as wav:
            if (wav.getnchannels(), wav.getsampwidth()) != (1, 2) or not wav.getnframes():
                raise ValueError('Expected nonempty mono PCM16')
            formats.append(wav.getframerate())
            frames.append(wav.readframes(wav.getnframes()))
    if len(set(formats)) != 1:
        raise ValueError('Sentence formats differ')
    rate = formats[0]
    gap_frames = round(rate * pause_ms / 1000)
    combined = bytes(gap_frames * 2).join(frames)
    samples = memoryview(combined).cast('h')
    clipped = sum(sample in (-32768, 32767) for sample in samples)
    buf = io.BytesIO()
    with wave.open(buf, 'wb') as wav:
        wav.setparams((1, 2, rate, 0, 'NONE', ''))
        wav.writeframes(combined)
    return buf.getvalue(), len(samples) / rate, gap_frames * 1000 / rate, clipped


def generate(output, synth=audio):
    output = output.resolve()
    if any((parent / '.git').is_file() or (parent / '.git' / 'HEAD').is_file()
           for parent in output.parents):
        raise ValueError('Choose an output directory outside all Git checkouts')
    output.mkdir(mode=0o700)
    records = []

    def write(name, data):
        fd = os.open(output / name, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, 'wb') as file:
            file.write(data)

    for style, sentences in SCRIPTS.items():
        speeds = SPEEDS if style == 'professional' else (1.10,)
        pauses = PAUSES if style == 'professional' else (120,)
        for speed in speeds:
            chunks = []
            synth_ms = 0
            for sentence in sentences:
                event = synth(dict(agent='nicole-kokoro-audition', voice='af_nicole', language='en',
                                   text=sentence, speed=speed, gapMs=0, variant='natural'))
                if event['type'] != 'audio' or event['voice'] != 'af_nicole':
                    raise RuntimeError('Selected Kokoro voice unavailable')
                chunks.append(base64.b64decode(event['wav'], validate=True))
                synth_ms += event['synthMs']
            for pause in pauses:
                data, duration, gap, clipped = combine(chunks, pause)
                name = f'{style}-{speed:.2f}-{pause}ms.wav'
                write(name, data)
                records.append(dict(file=name, style=style, speed=speed, requestedGapMs=pause,
                                    insertedGapMs=gap, audioSeconds=duration, clippedSamples=clipped,
                                    synthMsForBothSentences=synth_ms))

    rows = ''.join(
        f'<li>{html.escape(row["style"])} · {row["speed"]:.2f}× · {row["insertedGapMs"]:.1f} ms '
        f'<audio controls preload="none" src="{html.escape(row["file"])}"></audio></li>'
        for row in records
    )
    write('index.html', ('<!doctype html><meta charset="utf-8"><title>Nicole pacing auditions</title>'
                         '<h1>Nicole pacing auditions</h1><p>Kokoro af_nicole. The style labels identify '
                         'scripts. Select a playback control to compare each clip.</p><ol>' + rows + '</ol>').encode())
    write('measurements.json', json.dumps(records, indent=2).encode())
    return len(records)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('private_output', type=Path)
    args = parser.parse_args()
    try:
        count = generate(args.private_output)
    except (OSError, ValueError, RuntimeError, ImportError, KeyError, wave.Error) as error:
        raise SystemExit('Audition unavailable: ' + type(error).__name__)
    print(json.dumps(dict(clips=count, voice='af_nicole', source='local Kokoro')))
