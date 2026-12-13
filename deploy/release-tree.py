"""Linux release transactions. Input roots must be private, quiescent trees."""
import ctypes
import hashlib
import json
import os
from pathlib import Path
import runpy
import stat
import sys
import tarfile

place = runpy.run_path(str(Path(__file__).with_name('place-nofollow.py')))
open_dir = place['open_dir']


def require(condition, message):
    if not condition:
        raise SystemExit(message)


def regular(path):
    require(stat.S_ISREG(path.lstat().st_mode), f'Expected regular file: {path}')


def digest(path):
    regular(path)
    with path.open('rb') as source:
        return hashlib.file_digest(source, 'sha256').hexdigest()


def inventory(root):
    files = {}
    for folder, dirs, names in os.walk(root, onerror=lambda e: sys.exit(str(e))):
        for name in dirs + names:
            path = Path(folder) / name
            rel = str(path.relative_to(root))
            if path.is_symlink():
                link = os.readlink(path)
                require(not os.path.isabs(link) and path.resolve().is_relative_to(root),
                        f'Unsafe link: {rel}')
                files[rel] = 'link:' + link
            elif path.is_dir():
                files[rel] = 'dir'
            else:
                files[rel] = digest(path)
    require(files.get('shared') == files.get('data') == files.get('node_modules') == 'dir',
            'Missing persistent or dependency directory')
    regular(root / '.env')
    regular(root / 'shared/llm.sqlite')
    require(not (root / '.env').stat().st_mode & 0o077, 'Unsafe environment permissions')
    for rel in files:
        if rel.startswith('indus-') and '/' not in rel:
            require(files[rel] == 'dir' or not (root / rel).is_symlink(), 'Unsafe service link')
        if rel.startswith('indus-') and rel.count('/') == 1 and rel.endswith('/data'):
            require(files[rel] == 'dir', 'Invalid service data directory')
    packages = [key for key in files if key.endswith('node_modules/nodemailer')]
    require(packages, 'No nodemailer package in snapshot')
    for pkg in packages:
        if pkg + '/lib/nodemailer.js' in files:
            paths = ['lib/mailer/index.js', 'lib/shared/index.js']
        else:
            paths = ['dist/cjs/nodemailer.js', 'dist/cjs/shared/index.js', 'dist/esm/shared/index.js']
        for path in paths:
            regular(root / pkg / path)
    return files


def seal(root, backup):
    files = inventory(root)
    archive = backup / 'install.tgz'
    with tarfile.open(archive, 'x:gz', compresslevel=1) as tar:
        tar.add(root, arcname='.')
    checksum = digest(archive)
    (backup / 'install.tgz.sha256').write_text(checksum + '  install.tgz\n')
    (backup / 'manifest.json').write_text(json.dumps(
        dict(version=1, sha256=checksum, files=files), sort_keys=True))


def unpack(backup, target):
    os.close(open_dir(backup))
    require(backup.stat().st_uid == os.geteuid() and not backup.stat().st_mode & 0o077,
            'Snapshot directory must be private and owned by the operator')
    for name in ['manifest.json', 'install.tgz', 'install.tgz.sha256']:
        regular(backup / name)
    manifest = json.loads((backup / 'manifest.json').read_text())
    archive = backup / 'install.tgz'
    checksum = digest(archive)
    require(manifest['version'] == 1 and checksum == manifest['sha256'] and
            (backup / 'install.tgz.sha256').read_text() == checksum + '  install.tgz\n',
            'Snapshot checksum mismatch')
    target.mkdir(mode=0o700)
    with tarfile.open(archive, 'r:gz') as tar:
        def safe(member, dest):
            require(not member.name.startswith('/') and '..' not in Path(member.name).parts,
                    'Unsafe archive member')
            tarfile.data_filter(member, dest)
            return member.replace(mode=member.mode & 0o777, uname=None, gname=None)
        tar.extractall(target, filter=safe, numeric_owner=True)
    require(inventory(target) == manifest['files'], 'Incomplete snapshot or manifest mismatch')


def prepare(source, live, candidate, policy):
    # Nothing below writes into the live tree. Use a fresh sibling on the same device.
    for root in [live, source]:
        os.close(open_dir(root))
    require(policy in ('upgrade', 'restore', 'restore-data'), 'Bad policy')
    candidate.mkdir(mode=0o700)
    if policy == 'upgrade':
        require(not (source / '.git').exists(), 'VCS metadata in staged code')
    if policy == 'restore-data':
        fd = open_dir(candidate)
        try:
            for entry in source.iterdir():
                place['copy_entry'](entry, fd, entry.name)
        finally:
            os.close(fd)
    else:
        # Restore copies the complete tested dependency graph even for a pruned upgrade.
        place['merge_main']('restore', source, candidate)
        paths = ['.env', 'shared', 'data']
        if (live / 'backups').exists():
            # Earlier deploy/backup.sh runs wrote here; the swapped-out tree is deleted.
            paths.append('backups')
        if policy == 'upgrade' and (live / '.git').exists():
            paths.append('.git')
        for workspace in live.glob('indus-*'):
            require(not workspace.is_symlink(), 'Unsafe workspace link')
            if (workspace / 'data').exists():
                paths.append(workspace.name + '/data')
        for rel in paths:
            src = live / rel
            require(not src.is_symlink(), 'Unsafe persistent symlink')
            out = candidate / rel
            if out.parent != candidate:
                out.parent.mkdir(exist_ok=True)
            fd = open_dir(out.parent)
            try:
                place['copy_entry'](src, fd, out.name)
            finally:
                os.close(fd)
    inventory(candidate)
    owner = (live / '.env').lstat()
    if os.geteuid() == 0 and policy == "upgrade":
        for folder, dirs, names in os.walk(candidate):
            for name in dirs + names:
                path = Path(folder) / name
                if not place['excluded'](str(path.relative_to(candidate)), 'restore'):
                    os.chown(path, owner.st_uid, owner.st_gid, follow_symlinks=False)
    info = live.stat()
    os.chown(candidate, info.st_uid, info.st_gid)
    candidate.chmod(info.st_mode & 0o777)


def exchange(live, candidate):
    left = open_dir(live.parent)
    right = open_dir(candidate.parent)
    try:
        for root in (live, candidate):
            os.close(open_dir(root))
        libc = ctypes.CDLL(None, use_errno=True)
        if libc.renameat2(left, os.fsencode(live.name), right, os.fsencode(candidate.name), 2):
            err = ctypes.get_errno()
            raise OSError(err, os.strerror(err))
        os.fsync(left)
        os.fsync(right)
    finally:
        os.close(left)
        os.close(right)


if __name__ == '__main__':
    os.umask(0o077)
    command, *args = sys.argv[1:]
    if command == 'prepare':
        prepare(*(Path(p).absolute() for p in args[:3]), args[3])
    else:
        {'seal': seal, 'unpack': unpack, 'exchange': exchange}[command](
            *(Path(p).absolute() for p in args))
