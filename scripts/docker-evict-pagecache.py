#!/usr/bin/env python3
"""Evict RAM page cache for files inside a Docker container image (fixes non-ECC RAM bit-flip SIGSEGV / Exit 139)."""

import argparse
import subprocess
import sys


INNER_PY = r"""
import os
evicted = 0
for root_dir in ("/bin", "/sbin", "/lib", "/lib64", "/usr", "/app", "/opt"):
    if not os.path.exists(root_dir):
        continue
    for dp, _, fns in os.walk(root_dir):
        for fn in fns:
            p = os.path.join(dp, fn)
            if os.path.islink(p):
                continue
            try:
                fd = os.open(p, os.O_RDONLY)
                os.posix_fadvise(fd, 0, 0, os.POSIX_FADV_DONTNEED)
                os.close(fd)
                evicted += 1
            except OSError:
                pass
print(f"Evicted page cache for {evicted} files")
"""


def resolve_image(target: str) -> tuple[str, bool]:
    res = subprocess.run(
        ["docker", "inspect", "--type", "container", "--format", "{{.Config.Image}}", target],
        capture_output=True,
        text=True,
    )
    if res.returncode == 0 and res.stdout.strip():
        return res.stdout.strip(), True
    return target, False


def main() -> int:
    parser = argparse.ArgumentParser(description="Evict RAM page cache of a Docker container/image to cure bit-flip SIGSEGV (Exit 139)")
    parser.add_argument("target", help="Container name (e.g. lab-homeassistant) or image name")
    parser.add_argument("--restart", action="store_true", help="Stop container before eviction and start it afterward")
    args = parser.parse_args()

    image, is_container = resolve_image(args.target)
    print(f"Target: {args.target} -> Image: {image}")

    if args.restart and is_container:
        subprocess.run(["docker", "stop", args.target], check=False)

    cmd = [
        "nice", "-n", "15",
        "docker", "run", "--rm", "--entrypoint", "sh", image, "-c",
        f"if command -v python3 >/dev/null 2>&1; then python3 -c {INNER_PY!r}; "
        "else echo 'python3 not in image; run host/alpine fadvise manually' >&2; exit 2; fi",
    ]
    rc = subprocess.run(cmd).returncode

    if args.restart and is_container and rc == 0:
        rc = subprocess.run(["docker", "start", args.target]).returncode

    return rc


if __name__ == "__main__":
    sys.exit(main())
