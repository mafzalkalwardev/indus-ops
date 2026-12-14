"""Local encrypted reference import and configuration snapshots, never through HTTP."""
import argparse
import json
import io
import wave
import os
from pathlib import Path
from runtime import vault


def write_new(path, data):
    with os.fdopen(os.open(path, os.O_WRONLY|os.O_EXCL|os.O_CREAT, 0o600), 'wb') as f:
        f.write(data)


def transfer(mode, source, dest, key):
    data = source.read_bytes()
    if mode == 'backup':
        json.loads(data)
        data = b'config\0'+data
    if mode == 'restore':
        result = vault(data,key,False)
        if not result.startswith(b'config\0'):
            raise ValueError('Not a configuration snapshot')
        json.loads(result[7:])
        write_new(dest,result[7:])
    else:
        if mode == 'reference':
            with wave.open(io.BytesIO(data)) as wav:
                if not 0 < wav.getnframes() <= wav.getframerate()*120:
                    raise ValueError('Expected an approved WAV up to two minutes')
                if len(wav.readframes(wav.getnframes())) != wav.getnframes()*wav.getsampwidth()*wav.getnchannels():
                    raise ValueError('Truncated WAV')
        write_new(dest,vault(data,key,True))


if __name__=='__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('mode',choices=['reference','backup','restore'])
    parser.add_argument('source',type=Path)
    parser.add_argument('destination',type=Path)
    args = parser.parse_args()
    transfer(args.mode,args.source,args.destination,Path(os.environ['INDUS_LIVE_KEY_FILE']).read_bytes())
