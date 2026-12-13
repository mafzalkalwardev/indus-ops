import os
from pathlib import Path
import runpy
import tempfile
import unittest
from unittest.mock import patch

place = runpy.run_path(str(Path(__file__).with_name('place-nofollow.py')))


def write(root, path, value):
    file = root / path
    file.parent.mkdir(parents=True, exist_ok=True)
    file.write_text(value)
    file.chmod(0o640)


class Placement(unittest.TestCase):
    def test_modes(self):
        for operation in ['upgrade', 'restore']:
            with self.subTest(operation=operation), tempfile.TemporaryDirectory() as tmp:
                src, dst = Path(tmp)/'src', Path(tmp)/'live'
                persistent = ['shared/a', 'data/db', '.env', 'indus-ops/data/db', 'backups/b']
                deps = ['.git/config', 'node_modules/p/lib/shared/index.js',
                        'indus-new/node_modules/p/data/x', 'extra/deep/node_modules/pkg/x']
                for path in persistent + deps + ['indus-new/src/main', 'indus-new/data/db']:
                    write(src, path, 'new')
                for path in persistent + deps[:2] + ['old']:
                    write(dst, path, 'old')
                place['merge_main'](operation, src, dst)
                for path in persistent:
                    self.assertEqual((dst/path).read_text(), 'old')
                self.assertFalse((dst/'old').exists())
                self.assertFalse((dst/'indus-new/data').exists())
                for path in deps:
                    expected = 'new' if operation == 'restore' else 'old' if path in deps[:2] else None
                    file = dst/path
                    self.assertEqual(file.read_text() if file.exists() else None, expected, path)
                meta = (dst/'indus-new/src/main').stat()
                self.assertEqual(meta.st_mode & 0o777, 0o640)
                self.assertEqual((meta.st_uid, meta.st_gid), (os.getuid(), os.getgid()))

    def test_swap_before_open(self):
        with tempfile.TemporaryDirectory() as tmp:
            src, dst, outside = (Path(tmp)/n for n in ('src','dst','outside'))
            write(src, 'pkg/a', 'new')
            write(dst, 'pkg/a', 'old')
            write(outside, 'a', 'safe')
            original = os.open
            def swap(name, *args, **kwargs):
                if name == 'pkg' and (dst/'pkg').is_dir() and not (dst/'pkg').is_symlink():
                    (dst/'pkg').rename(dst/'saved')
                    (dst/'pkg').symlink_to(outside)
                return original(name, *args, **kwargs)
            with patch('os.open', swap), self.assertRaises(SystemExit):
                place['merge_main']('restore', src, dst)
            self.assertEqual((outside/'a').read_text(), 'safe')


if __name__ == '__main__':
    unittest.main()
