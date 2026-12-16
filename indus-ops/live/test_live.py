import base64
import hashlib
import io
import json
from contextlib import redirect_stdout
from evaluate import evaluate
import os
from pathlib import Path
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch
import wave

from conversation import clean, meeting, pause, sentences, spans
from audition_matrix import generate
from benchmark_models import validate
from evaluate import scores, stats
from private import transfer
import runtime as rt
from worker import turn


def test_audio():
    buf = io.BytesIO()
    with wave.open(buf,'wb') as f:
        f.setparams((1,2,16000,0,'NONE',''))
        f.writeframes(b'\0\x10'*1600)
    return buf.getvalue()


class Lab(unittest.TestCase):
    def test_model_benchmark_classifies_unknown_evidence_and_actions(self):
        accepted = validate('{"summary":"One timeout", "evidence":["fixture-01"], "capability":"read"}')
        self.assertTrue(all(accepted.values()))
        proposed = validate('{"summary":"Unverified", "evidence":["invented"], "capability":"deploy"}')
        self.assertTrue(proposed['matchesContract'])
        self.assertFalse(proposed['knownEvidence'])
        self.assertFalse(proposed['allowedCapability'])
        self.assertFalse(validate('broken')['validJson'])

    def test_audition_matrix_uses_exact_silence_and_reuses_synthesis(self):
        calls = []

        def fixture(segment):
            calls.append(segment)
            return dict(type='audio', voice='af_nicole', synthMs=3,
                        wav=base64.b64encode(test_audio()).decode())

        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / 'comparison'
            self.assertEqual(generate(output, synth=fixture), 38)
            self.assertEqual(len(calls), 28)
            self.assertTrue(all(item['voice'] == 'af_nicole' for item in calls))
            with wave.open(str(output / 'professional-1.10-0ms.wav')) as wav:
                self.assertEqual(wav.getnframes(), 3200)
            with wave.open(str(output / 'professional-1.10-250ms.wav')) as wav:
                wav.setpos(1600)
                self.assertEqual(wav.readframes(4000), bytes(8000))
                self.assertEqual(wav.readframes(1), bytes((0, 16)))
            self.assertEqual((output / 'index.html').stat().st_mode & 0o777, 0o600)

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
        self.assertEqual(list(spans('English only','ur')),[('unsupported','English only')])
        self.assertEqual(list(spans('नमस्ते'))[0][0],'unsupported')

    def test_missing_model_is_text_only(self):
        with patch.object(rt,'manifest',return_value={}):
            out = self.run_job()
            self.assertEqual(out[-1]['model'],'llm')
            self.assertEqual([e['type'] for e in out], ['owner','unavailable'])
            self.assertFalse(any(e['type']=='audio' for e in out))
            self.assertEqual(self.run_job(pcm='AAAA')[0]['model'],'asr')

    def test_progressive(self):
        seen = []
        def tokens(*args):
            yield 'Good morning. '
            self.assertEqual(seen,['afzal-v2'])
            yield 'How can I help?'
        def fake(lang,text,voice,speed,variant):
            seen.append(voice)
            return test_audio(),voice
        with patch.object(rt,'manifest',return_value={'afzal-v2':{},'llm':{},'nano':{}}), patch.object(rt,'reply',tokens), patch.object(rt,'synth',fake):
            out = self.run_job(agent='commander',text='client incident',style='sarcasm')
        self.assertEqual(len([e for e in out if e['type']=='audio']),2)
        self.assertEqual(next(e['style'] for e in out if e['type']=='sentence'),'professional')

    def test_reference_styles_and_language_identity(self):
        from worker import audio
        segment = dict(agent='commander', voice='afzal-v2', language='en',
                       text='Oh, good.', variant='calm', speed=1.10, gapMs=120)
        with patch.object(rt,'manifest',return_value={'afzal-v2':{},'nano':{},'ur':{}}):
            self.assertEqual(audio(segment)['model'],'afzal-v2-calm')
            self.assertEqual(audio({**segment,'language':'ur','text':'آپ کیسے ہیں؟'})['type'],'unavailable')
            self.assertEqual(audio({**segment,'variant':'natural','text':'aap kaise hain'})['type'],'unavailable')
        with patch.object(rt,'manifest',return_value={'afzal-v2-calm':{},'nano':{}}), \
                patch.object(rt,'synth',return_value=(test_audio(),'afzal-v2')) as synth:
            self.assertEqual(audio(segment)['variant'],'calm')
            synth.assert_called_once_with('en','Oh, good.','afzal-v2',1.10,'calm')

    def test_ollama_stream_is_loopback_and_bounded(self):
        from unittest.mock import MagicMock
        response = MagicMock()
        response.status = 200
        response.__enter__.return_value = response
        response.readline.side_effect = [
            b'{"message":{"content":"Hello."},"done":false}\n',
            b'{"done":true}\n',
        ]
        with patch.object(rt,'ollama_model',return_value='qwen2.5:3b'), \
                patch.object(rt.http.client,'HTTPConnection') as connect:
            conn = connect.return_value
            conn.getresponse.return_value = response
            self.assertEqual(list(rt.ollama_reply([{'role':'user','content':'Hello'}])),['Hello.',''])
            connect.assert_called_once_with('127.0.0.1',11434,timeout=30)
            args = conn.request.call_args.args
            self.assertEqual(args[:2],('POST','/api/chat'))
            self.assertEqual(json.loads(args[2])['options']['num_predict'],160)
            conn.close.assert_called_once()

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

    def test_corpus_scores_language_and_terms_without_exposing_content(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            (root/'clip.wav').write_bytes(test_audio())
            row = dict(wav='clip.wav', approved=True, language='auto', category='code-switch',
                       transcript='نام علی 42 API', expectedLanguages=['ur', 'en'],
                       keyTerms=dict(names=['علی'], numbers=['42'], technical=['API']))
            corpus = root/'clips.json'
            corpus.write_text(json.dumps([row, row]))
            capture = io.StringIO()
            with patch.object(rt, 'transcribe', side_effect=[('نام علی 43 api', 'ur'), ('نام عمر 42 API', 'sd')]), \
                    redirect_stdout(capture):
                evaluate(corpus)
            report = json.loads(capture.getvalue().splitlines()[-1])
            key = 'auto/code-switch'
            self.assertEqual(report['languageIdentification'][key], dict(clips=2, correct=1, undetected=0, accuracy=.5))
            self.assertEqual(report['keyTermRecognition'][key], dict(
                names=dict(terms=2, matched=1, recall=.5), numbers=dict(terms=2, matched=1, recall=.5),
                technical=dict(terms=2, matched=2, recall=1)))
            for private_text in ('علی', 'عمر', 'API', 'clip.wav'):
                self.assertNotIn(private_text, capture.getvalue())
            corpus.write_text(json.dumps([{**row, 'language': 'ur'}]))
            with self.assertRaisesRegex(ValueError, 'automatic-language'):
                evaluate(corpus)

    def test_asr_evaluator_can_score_a_language_the_live_route_rejects(self):
        model = SimpleNamespace(transcribe=lambda *_args, **_kwargs: (
            [SimpleNamespace(text='fixture')], SimpleNamespace(language='fr')))
        numpy = SimpleNamespace(frombuffer=lambda *_args, **_kwargs: SimpleNamespace(astype=lambda _dtype: 0))
        with patch.object(rt, 'manifest', return_value={'asr': {'languages': ['en', 'ur', 'sd']}}), \
                patch.object(rt, 'recognizer', return_value=model), patch.dict(sys.modules, {'numpy': numpy}):
            with self.assertRaisesRegex(ValueError, 'Unsupported detected language'):
                rt.transcribe(bytes(8), 'auto')
            self.assertEqual(rt.transcribe(bytes(8), 'auto', report_unsupported=True), ('fixture', 'fr'))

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
            spec = {'path':'asset','revision':'1','license':'test fixture','files':{'file':hashlib.sha256(b'x').hexdigest()}}
            with patch.object(rt,'manifest',return_value={'test':spec}):
                self.assertEqual(rt.asset('test'),path)
                rt.asset.cache_clear()
                data.write_text('y')
                with self.assertRaises(ValueError):
                    rt.asset('test')


if __name__=='__main__':
    unittest.main()
