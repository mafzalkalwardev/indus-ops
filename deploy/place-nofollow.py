#!/usr/bin/env python3
"""Replace one directory entry without following a swapped parent symlink.

The new tree is copied into the destination directory first, so a cross-device
rename from /tmp cannot delete the live entry and then fail.
"""
import os
import secrets
import stat
import sys


def remove(dirfd, name, rel=None, mode=None):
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
            child = f"{rel}/{entry}" if rel else entry
            if mode and excluded(child, mode):
                continue
            remove(sub, entry, child, mode)
    finally:
        os.close(sub)
    try:
        os.rmdir(name, dir_fd=dirfd)
    except OSError:
        if mode is None:
            raise


def copy_entry(src, dirfd, name, rel=None, mode=None):
    info = os.lstat(src)
    file_mode = stat.S_IMODE(info.st_mode) & 0o777
    if stat.S_ISLNK(info.st_mode):
        os.symlink(os.readlink(src), name, dir_fd=dirfd)
        return
    if stat.S_ISREG(info.st_mode):
        with open(src, "rb") as source:
            data = source.read()
        out = os.open(name, os.O_WRONLY | os.O_CREAT | os.O_EXCL, file_mode, dir_fd=dirfd)
        try:
            view = memoryview(data)
            while view:
                wrote = os.write(out, view)
                if wrote <= 0:
                    raise SystemExit(f"Short write while copying {src}.")
                view = view[wrote:]
            os.fchown(out, info.st_uid, info.st_gid)
            os.fchmod(out, file_mode)
        finally:
            os.close(out)
        return
    if stat.S_ISDIR(info.st_mode):
        os.mkdir(name, 0o700, dir_fd=dirfd)
        os.chown(name, info.st_uid, info.st_gid, dir_fd=dirfd, follow_symlinks=False)
        sub = os.open(name, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=dirfd)
        try:
            for entry in os.listdir(src):
                child = f"{rel}/{entry}" if rel else entry
                if mode and excluded(child, mode):
                    continue
                copy_entry(os.path.join(src, entry), sub, entry, child, mode)
            os.fchmod(sub, file_mode)
        finally:
            os.close(sub)
        return
    raise SystemExit(f"Refusing to copy special file {src}.")


def excluded(rel, mode):
    parts = rel.split("/") if rel else []
    if not parts:
        return False
    # backups/ holds deploy/backup.sh output from older releases: never replace it.
    if parts[0] in {"shared", "data", ".env", "backups"}:
        return True
    if len(parts) >= 2 and parts[0].startswith("indus-") and parts[1] == "data":
        return True
    if mode == "upgrade" and any(part in {".git", "node_modules"} for part in parts):
        return True
    return False


def merge(src, dirfd, rel, mode):
    src_names = set(os.listdir(src))
    for name in os.listdir(dirfd):
        child = f"{rel}/{name}" if rel else name
        if excluded(child, mode) or name in src_names:
            continue
        remove(dirfd, name, child, mode)
    for name in sorted(src_names):
        child = f"{rel}/{name}" if rel else name
        if excluded(child, mode):
            continue
        src_path = os.path.join(src, name)
        src_info = os.lstat(src_path)
        try:
            dest_info = os.lstat(name, dir_fd=dirfd)
        except FileNotFoundError:
            copy_entry(src_path, dirfd, name, child, mode)
            continue
        if stat.S_ISLNK(dest_info.st_mode):
            os.unlink(name, dir_fd=dirfd)
            copy_entry(src_path, dirfd, name, child, mode)
            continue
        if stat.S_ISDIR(src_info.st_mode) and stat.S_ISDIR(dest_info.st_mode):
            try:
                sub = os.open(name, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=dirfd)
            except OSError as error:
                raise SystemExit(f"Refusing to enter {child}: {error.strerror}") from None
            try:
                merge(src_path, sub, child, mode)
            finally:
                os.close(sub)
            continue
        remove(dirfd, name, child, mode)
        copy_entry(src_path, dirfd, name, child, mode)


def open_dir(path):
    flags = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
    fd = os.open("/", flags)
    try:
        for part in os.path.abspath(path).split("/"):
            if part:
                child = os.open(part, flags, dir_fd=fd)
                os.close(fd)
                fd = child
        return fd
    except BaseException:
        os.close(fd)
        raise


def merge_main(mode, src, dest):
    if mode not in {"upgrade", "restore"}:
        raise SystemExit("The copy mode must be upgrade or restore.")
    if not os.path.isdir(src) or os.path.islink(src):
        raise SystemExit(f"Refusing to copy from {src}.")
    try:
        fd = open_dir(dest)
    except OSError as error:
        raise SystemExit(f"Refusing to open {dest}: {error.strerror}") from None
    try:
        merge(src, fd, "", mode)
    finally:
        os.close(fd)


def main():
    if len(sys.argv) == 5 and sys.argv[1] == "--merge":
        merge_main(sys.argv[2], sys.argv[3], sys.argv[4])
        return
    if len(sys.argv) != 4:
        raise SystemExit("Usage: place-nofollow.py PARENT NAME SRC")
    parent, name, src = sys.argv[1:]
    if name in {".", ".."} or "/" in name or not name or name.startswith(".indus-stage-"):
        raise SystemExit("Refusing a path name.")
    if not os.path.exists(src):
        raise SystemExit(f"Source {src} is missing. The live entry was not touched.")
    try:
        fd = open_dir(parent)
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
