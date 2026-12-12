#!/usr/bin/env python3
"""Replace one directory entry without following a swapped parent symlink.

The new tree is copied into the destination directory first, so a cross-device
rename from /tmp cannot delete the live entry and then fail.
"""
import os
import secrets
import stat
import sys


def remove(dirfd, name):
    try:
        info = os.lstat(name, dir_fd=dirfd)
    except FileNotFoundError:
        return
    if not stat.S_ISDIR(info.st_mode) or stat.S_ISLNK(info.st_mode):
        os.unlink(name, dir_fd=dirfd)
        return
    sub = os.open(name, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=dirfd)
    try:
        for entry in os.listdir(sub):
            remove(sub, entry)
    finally:
        os.close(sub)
    os.rmdir(name, dir_fd=dirfd)


def copy_entry(src, dirfd, name):
    info = os.lstat(src)
    mode = stat.S_IMODE(info.st_mode) or 0o755
    if stat.S_ISLNK(info.st_mode):
        os.symlink(os.readlink(src), name, dir_fd=dirfd)
        return
    if stat.S_ISREG(info.st_mode):
        with open(src, "rb") as source:
            data = source.read()
        out = os.open(name, os.O_WRONLY | os.O_CREAT | os.O_EXCL, mode, dir_fd=dirfd)
        try:
            view = memoryview(data)
            while view:
                wrote = os.write(out, view)
                if wrote <= 0:
                    raise SystemExit(f"Short write while copying {src}.")
                view = view[wrote:]
            os.fchown(out, info.st_uid, info.st_gid)
        finally:
            os.close(out)
        return
    if stat.S_ISDIR(info.st_mode):
        os.mkdir(name, mode, dir_fd=dirfd)
        os.chown(name, info.st_uid, info.st_gid, dir_fd=dirfd, follow_symlinks=False)
        sub = os.open(name, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=dirfd)
        try:
            for entry in os.listdir(src):
                copy_entry(os.path.join(src, entry), sub, entry)
        finally:
            os.close(sub)
        return
    raise SystemExit(f"Refusing to copy special file {src}.")


def main():
    parent, name, src = sys.argv[1:]
    if name in {".", ".."} or "/" in name or not name or name.startswith(".indus-stage-"):
        raise SystemExit("Refusing a path name.")
    if not os.path.exists(src):
        raise SystemExit(f"Source {src} is missing. The live entry was not touched.")
    try:
        fd = os.open(parent, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    except OSError as error:
        raise SystemExit(f"Refusing to open {parent}: {error.strerror}") from None
    stage = f".indus-stage-{os.getpid()}-{secrets.token_hex(4)}"
    try:
        try:
            copy_entry(src, fd, stage)
        except Exception:
            try:
                remove(fd, stage)
            except OSError:
                pass
            raise
        remove(fd, name)
        try:
            os.rename(stage, name, src_dir_fd=fd, dst_dir_fd=fd)
        except OSError as error:
            raise SystemExit(
                f"The new copy is still {stage} inside {parent}. The rename failed: {error.strerror}"
            ) from None
    finally:
        os.close(fd)


if __name__ == "__main__":
    main()
