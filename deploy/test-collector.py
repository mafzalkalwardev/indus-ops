import runpy
from pathlib import Path
from tempfile import TemporaryDirectory
import tarfile

collect = runpy.run_path(str(Path(__file__).with_name('collect-source.py')))['collect']
with TemporaryDirectory() as tmp:
    root = Path(tmp)/'install'
    src = root/'indus-ops/src'
    src.mkdir(parents=True)
    for name in ('index.ts','page.ts','kokoro-worker.py','.env','key','private.wav','hub.sqlite'):
        (src/name).write_text('fixture '+name)
    result = collect(root, Path(tmp))
    archive = Path(tmp)/result['archive']
    assert archive.stat().st_mode & 0o777 == 0o600
    with tarfile.open(archive) as tar:
        assert sorted(tar.getnames()) == ['indus-ops/src/'+n for n in
            ('index.ts','kokoro-worker.py','page.ts')] + ['permissions.json']
        assert tar.extractfile('indus-ops/src/page.ts').read() == b'fixture page.ts'
    (src/'local-synth.ts').symlink_to(src/'.env')
    try:
        collect(root, Path(tmp))
    except OSError:
        pass
    else:
        raise AssertionError('followed link')
    assert len(list(Path(tmp).glob('*.tar.gz'))) == 1
print('Private archive, allowlist, source roundtrip and link rejection passed')
