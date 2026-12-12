#!/usr/bin/env python3
"""Replace one directory entry without following a swapped parent symlink."""
import os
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


def main():
    parent, name, src = sys.argv[1:]
    if name in {".", ".."} or "/" in name or not name:
        raise SystemExit("Refusing a path name.")
    try:
        fd = os.open(parent, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    except OSError as error:
        raise SystemExit(f"Refusing to open {parent}: {error.strerror}") from None
    try:
        for _ in range(8):
            remove(fd, name)
            try:
                os.rename(src, name, dst_dir_fd=fd)
                return
            except OSError:
                continue
        raise SystemExit(f"Could not place {name} without following a symlink.")
    finally:
        os.close(fd)


if __name__ == "__main__":
    main()
