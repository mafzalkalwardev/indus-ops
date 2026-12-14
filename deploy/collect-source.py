"""Run locally on the host. Read only fixed source paths, never follow links."""
import argparse
import base64
import datetime
import errno
import hashlib
import io
import json
import os
from pathlib import Path
import stat
import tarfile
import tempfile

FILES = ('index.ts', 'page.ts', 'voice-routes.ts', 'local-synth.ts',
         'kokoro-worker.py', 'headquarters.css', 'headquarters.js')
DIR = os.O_DIRECTORY | os.O_NOFOLLOW | os.O_RDONLY
LIMIT = 2 * 1024 * 1024


def source(directory, name):
    fd = os.open(name, os.O_NOFOLLOW | os.O_NONBLOCK | os.O_RDONLY, dir_fd=directory)
    with os.fdopen(fd, 'rb') as stream:
        info = os.fstat(fd)
        if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1 or info.st_size > LIMIT:
            raise ValueError('Unsafe source')
        data = stream.read(LIMIT + 1)
        data.decode('utf8')
        if b'\0' in data or len(data) != info.st_size or os.fstat(fd).st_ctime_ns != info.st_ctime_ns:
            raise ValueError('Unstable or binary source')
        try:
            acl = base64.b64encode(os.getxattr(fd, 'system.posix_acl_access')).decode()
        except OSError as exc:
            if exc.errno not in (errno.ENODATA, errno.ENOTSUP):
                raise
            acl = None
        return data, dict(uid=info.st_uid, gid=info.st_gid, mode=stat.S_IMODE(info.st_mode),
                          acl=acl, sha256=hashlib.sha256(data).hexdigest())


def collect(root, output):
    root, output = root.absolute(), output.resolve(strict=True)
    if (root.resolve(strict=True) != root or output.is_relative_to(root)
            or any((d / '.git').is_file() or (d / '.git/HEAD').exists() for d in [output, *output.parents])
            or output.stat().st_uid != os.geteuid() or output.stat().st_mode & 0o077):
        raise ValueError('Require separate private output')
    files, manifest = {}, {}
    fd = os.open(root, DIR)
    try:
        git_present = '.git' in os.listdir(fd)
        for part in ('indus-ops', 'src'):
            child = os.open(part, DIR, dir_fd=fd)
            os.close(fd)
            fd = child
        for name in FILES:
            try:
                files[name], manifest[name] = source(fd, name)
            except FileNotFoundError:
                manifest[name] = None
    finally:
        os.close(fd)
    if not {'index.ts','page.ts'} <= files.keys():
        raise ValueError('Incomplete install')
    stamp = datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%dT%H%M%SZ')
    with tempfile.NamedTemporaryFile(dir=output, prefix='indus-'+stamp+'-', suffix='.tar.gz',
                                     delete=False) as dest:
        with tarfile.open(fileobj=dest, mode='w:gz') as tar:
            members = {'indus-ops/src/'+k:v for k,v in files.items()}
            members['permissions.json'] = json.dumps(manifest).encode()
            for name, data in members.items():
                header = tarfile.TarInfo(name)
                header.mode, header.size = 0o600, len(data)
                tar.addfile(header, io.BytesIO(data))
    return dict(archive=Path(dest.name).name, gitPresent=git_present,
                files={k:v and v['sha256'] for k,v in manifest.items()})


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('private_directory', type=Path)
    args = parser.parse_args()
    try:
        print(json.dumps(collect(Path('/opt/indus'), args.private_directory)))
    except (ValueError, OSError, tarfile.TarError):
        raise SystemExit('Capture failed. Check source safety and private output permissions.')
