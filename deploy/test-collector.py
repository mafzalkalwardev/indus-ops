import runpy
import json
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory
import tarfile
from unittest.mock import patch

collect = runpy.run_path(str(Path(__file__).with_name('collect-source.py')))['collect']
with TemporaryDirectory() as tmp:
    root = Path(tmp)/'install'
    src = root/'indus-ops/src'
    src.mkdir(parents=True)
    for name in ('index.ts','page.ts','kokoro-worker.py','.env','key','private.wav','hub.sqlite'):
        (src/name).write_text('fixture '+name)
    result = collect(root, Path(tmp))
    archive = Path(tmp)/result['archive']
    assert result['gitPresent'] is False and result['gitHead'] is None
    assert archive.stat().st_mode & 0o777 == 0o600
    with tarfile.open(archive) as tar:
        assert sorted(tar.getnames()) == ['indus-ops/src/'+n for n in
            ('index.ts','kokoro-worker.py','page.ts')] + ['permissions.json', 'source-revision.json']
        assert tar.extractfile('indus-ops/src/page.ts').read() == b'fixture page.ts'
    (src/'local-synth.ts').symlink_to(src/'.env')
    try:
        collect(root, Path(tmp))
    except OSError:
        pass
    else:
        raise AssertionError('followed link')
    assert len(list(Path(tmp).glob('*.tar.gz'))) == 1
    (src/'local-synth.ts').unlink()
    subprocess.run(['git', 'init', '-q', str(root)], check=True)
    subprocess.run(['git', '-C', str(root), '-c', 'user.name=Fixture', '-c',
                    'user.email=fixture@example.invalid', 'commit', '--quiet',
                    '--allow-empty', '-m', 'Synthetic baseline'], check=True)
    head = subprocess.check_output(['git', '-C', str(root), 'rev-parse', 'HEAD'], text=True).strip()
    result = collect(root, Path(tmp))
    assert result['gitPresent'] is True and result['gitHead'] == head
    with tarfile.open(Path(tmp)/result['archive']) as tar:
        assert json.load(tar.extractfile('source-revision.json')) == {'gitPresent': True, 'gitHead': head}
    with patch('os.fsync', side_effect=OSError('Synthetic write failure')):
        try:
            collect(root, Path(tmp))
        except OSError:
            pass
        else:
            raise AssertionError('Reported a failed write as complete')
    assert len(list(Path(tmp).glob('*.tar.gz'))) == 2
print('Private archive, allowlist, source roundtrip, link rejection, revision and write cleanup passed')
