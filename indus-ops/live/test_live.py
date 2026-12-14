import hashlib
import io
import json
from contextlib import redirect_stdout
from evaluate import evaluate
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import wave

from conversation import clean, meeting, pause, sentences, spans
from evaluate import scores, stats
from private import transfer
import runtime as rt
from worker import turn


def test_audio():
    buf = io.BytesIO()
    with wave.open(buf,'wb') as f:
        f.setparams((1,2,16000,0,'NONE',''))
        f.writeframes(bytes(3200))
    return buf.getvalue()


class Lab(unittest.TestCase):
    def run_job(self, **changes):
        job = dict(text='Hello',history=[],agent='nicole',voices={'nicole':'nicole-v2','commander':'afzal-v2'},
                   breathEvery=2)
        events = []
        turn({**job,**changes},lambda **e:events.append(e))
        return events

    def test_boundaries(self):
        self.assertEqual(list(sentences(['Dr. K','han, 3.14. ','Ready? ہاں۔ جی'])),
                         ['Dr. Khan, 3.14.', 'Ready?', 'ہاں۔','جی'])
        self.assertEqual(clean('[laugh] <slow>OK</slow> {sad}'),'OK')
        self.assertGreater(pause('Hmm...', 'calm',1,2),pause('Yes.', 'calm',1,2))
        self.assertGreater(pause('Yes.', 'calm',2,2),pause('Yes.', 'calm',1,2))

    def test_routing(self):
        self.assertEqual(list(spans('API and ROI')), [('en','A P I and R O I')])
        self.assertEqual(list(spans('API چیک کریں')),[('ur','اے پی آئی چیک کریں')])
        self.assertEqual(list(spans('ٹیسٹ ہے'))[0][0],'ur')
        self.assertEqual(list(spans('سنڌي آهي'))[0][0],'sd')
        self.assertEqual(list(spans('aap kaise hain'))[0][0],'ur-Latn')
        self.assertEqual([c for c,_ in spans('Ready ہے سنڌي')],['en','ur','sd'])
        self.assertEqual(list(spans('جی','sd'))[0][0],'sd')
        self.assertEqual(list(spans('नमस्ते'))[0][0],'unsupported')

    def test_scripted_fallback(self):
        with patch.object(rt,'manifest',return_value={}):
            out = self.run_job()
            self.assertEqual(out[1]['mode'],'scripted')
            self.assertEqual(out[-1]['model'],'nicole-v2')
            self.assertFalse(any(e['type']=='audio' for e in out))
            self.assertEqual(self.run_job(pcm='AAAA')[0]['model'],'asr')

    def test_progressive(self):
        seen = []
        def tokens(*args):
            yield 'Good morning. '
            self.assertEqual(seen,['afzal-v2'])
            yield 'How can I help?'
        def fake(lang,text,voice):
            seen.append(voice)
            return test_audio(),voice
        with patch.object(rt,'manifest',return_value={'afzal-v2':{},'llm':{}}), patch.object(rt,'reply',tokens), patch.object(rt,'synth',fake):
            out = self.run_job(agent='commander',text='client incident',style='sarcasm')
        self.assertEqual(len([e for e in out if e['type']=='audio']),2)
        self.assertEqual(next(e['style'] for e in out if e['type']=='sentence'),'professional')

    def test_wake(self):
        with patch.object(rt,'manifest',return_value={'asr':{}}),patch.object(rt,'transcribe',return_value=('Not now','en')):
            self.assertEqual([e['type'] for e in self.run_job(pcm='AAAA',wake='Nicole')],['asr'])

    def test_meeting(self):
        m = meeting(['monitor','monitor','seo'],{'commander':'Opening','monitor':'1 result'}, {'actions':['Review']})
        self.assertEqual([x['agent'] for x in m['turns']],['commander','monitor'])
        self.assertEqual(m['missing'],['seo'])
        self.assertEqual(m['decisions'],[])

    def test_accuracy(self):
        self.assertEqual(scores('آپ کیسے ہیں؟','آپ کیسے ہیں'),[0,3,0,9])
        self.assertEqual(scores('a b','a c'),[1,2,1,2])
        self.assertEqual(scores('سنڌي',''),[1,1,4,4])
        self.assertEqual(stats([2,1,3,5,4]),{'p50':3,'p95':5})

    def test_corpus(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            (root/'clip.wav').write_bytes(test_audio())
            row = dict(wav='clip.wav',approved=True,language='ur',category='short',transcript='آج')
            corpus = root/'clips.json'
            corpus.write_text(json.dumps([row,row]))
            capture = io.StringIO()
            with patch.object(rt,'transcribe',return_value=('آج','ur')),redirect_stdout(capture):
                evaluate(corpus)
            self.assertNotIn('آج',capture.getvalue())
            report = json.loads(capture.getvalue().splitlines()[-1])
            self.assertIn('warm.asrMs',report['metrics'])
            self.assertEqual(report['accuracy']['ur/short']['words'],2)
            self.assertIsNone(report['sustainedRTF'])
            corpus.write_text(json.dumps([{**row,'approved':False}]))
            with self.assertRaises(ValueError):
                evaluate(corpus)

    def test_archive(self):
        key = os.urandom(32)
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            source,backup,new = root/'config',root/'backup',root/'restored'
            source.write_text('{"lang":"ur"}')
            transfer('backup',source,backup,key)
            with self.assertRaises(Exception):
                transfer('restore',backup,new,os.urandom(32))
            transfer('restore',backup,new,key)
            self.assertEqual(new.read_bytes(),source.read_bytes())
            with self.assertRaises(FileExistsError):
                transfer('restore',backup,new,key)
            ref = root/'reference.enc'
            wav = root/'test.wav'
            wav.write_bytes(test_audio())
            transfer('reference',wav,ref,key)
            with rt.prompt_file(rt.vault(ref.read_bytes(),key,False)) as path:
                self.assertEqual(Path(path).read_bytes(),test_audio())
            self.assertFalse(Path(path).exists())

    def test_pin(self):
        with tempfile.TemporaryDirectory() as d, patch.object(rt,'ROOT',Path(d)):
            path = Path(d)/'asset'
            path.mkdir()
            data = path/'file'
            data.write_text('x')
            spec = {'path':'asset','revision':'1','files':{'file':hashlib.sha256(b'x').hexdigest()}}
            with patch.object(rt,'manifest',return_value={'test':spec}):
                self.assertEqual(rt.asset('test'),path)
                rt.asset.cache_clear()
                data.write_text('y')
                with self.assertRaises(ValueError):
                    rt.asset('test')


if __name__=='__main__':
    unittest.main()
