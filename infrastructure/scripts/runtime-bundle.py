#!/usr/bin/env python3
"""Validate and stage a release bundle without writing into the live runtime."""
import os
import ctypes
import re
import shutil
import sys
import tarfile
import tempfile
from pathlib import Path, PurePosixPath

ROOT_FILES = {'compose.production.yaml', 'compose.staging.yaml', 'compose.scanner-external.yaml'}
DIRS = {'nginx', 'redis', 'clamav', 'monitoring', 'scripts'}
REQUIRED = ROOT_FILES | {'infrastructure/scripts/deploy.sh', 'infrastructure/scripts/rollback.sh',
                         'infrastructure/scripts/healthcheck.sh', 'infrastructure/scripts/database-tls.sh',
                         'infrastructure/scripts/release-runtime.sh', 'infrastructure/scripts/runtime-bundle.py',
                         'infrastructure/nginx/nginx.conf', 'infrastructure/redis/redis-cache.conf',
                         'infrastructure/redis/redis-durable.conf', 'infrastructure/clamav/clamd.conf'}


def install(bundle, runtime, target, sha):
    if target not in ('production', 'staging') or not re.fullmatch(r'[0-9a-f]{12,40}', sha):
        raise ValueError('invalid release identity')
    runtime = Path(runtime).absolute()
    releases = runtime.parent / (runtime.name + '-releases')
    releases.mkdir(mode=0o755, parents=True, exist_ok=True)
    snapshot = releases / f'{target}-{sha}'
    with tempfile.TemporaryDirectory(prefix='.incoming-', dir=releases) as tmp:
        stage = Path(tmp) / 'tree'
        stage.mkdir()
        seen = set()
        total = 0
        with tarfile.open(bundle, 'r:gz') as archive:
            for member in archive:
                path = PurePosixPath(member.name)
                parts = path.parts
                if not parts or path.is_absolute() or '..' in parts or member.name.startswith('/'):
                    raise ValueError('unsafe archive path')
                name = str(path)
                allowed = name in ROOT_FILES or name == 'infrastructure' or (len(parts) >= 2 and parts[0] == 'infrastructure' and parts[1] in DIRS)
                if not allowed or name in seen or not (member.isdir() or member.isfile()):
                    raise ValueError('unexpected, duplicate or non-regular archive member')
                seen.add(name)
                total += member.size
                if total > 32 * 1024 * 1024 or len(seen) > 4096:
                    raise ValueError('expanded bundle too large')
                dest = stage.joinpath(*parts)
                if member.isdir():
                    dest.mkdir(parents=True, exist_ok=True)
                else:
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    with archive.extractfile(member) as source, dest.open('xb') as output:
                        shutil.copyfileobj(source, output)
                    dest.chmod(0o755 if name.startswith('infrastructure/scripts/') and name.endswith('.sh') else 0o644)
        # Force gzip CRC/end-of-stream validation, including data after tar end markers.
        import gzip
        with gzip.open(bundle, 'rb') as stream:
            expanded = 0
            while block := stream.read(1024 * 1024):
                expanded += len(block)
                if expanded > 40 * 1024 * 1024:
                    raise ValueError('expanded archive too large')
        if not all((stage / name).is_file() for name in REQUIRED):
            raise ValueError('incomplete runtime bundle')
        if snapshot.exists():
            def contents(tree):
                return {str(p.relative_to(tree)): p.read_bytes() for p in tree.rglob('*') if p.is_file()}
            if contents(snapshot) != contents(stage):
                raise ValueError('release runtime already exists with different contents')
        else:
            stage.rename(snapshot)
        # Publish only validated, fully extracted trees. Existing installations have
        # a real directory; retain it as a legacy snapshot for operator recovery.
        link = Path(tmp) / 'runtime-link'
        link.symlink_to(snapshot, target_is_directory=True)
        if runtime.is_dir() and not runtime.is_symlink():
            legacy = releases / 'legacy-runtime'
            if legacy.exists():
                raise ValueError('legacy runtime backup already exists; operator review required')
            if sys.platform.startswith('linux'):
                # Ubuntu supports renameat2 exchange: the first publication also
                # has no interval in which the launcher path is absent.
                libc = ctypes.CDLL(None, use_errno=True)
                exchange = libc.renameat2
                exchange.argtypes = [ctypes.c_int, ctypes.c_char_p, ctypes.c_int, ctypes.c_char_p, ctypes.c_uint]
                if exchange(-100, os.fsencode(runtime), -100, os.fsencode(link), 2):
                    raise OSError(ctypes.get_errno(), 'atomic runtime exchange failed')
                link.rename(legacy)
            else:
                # Local fixture support; production uses Linux atomic exchange.
                runtime.rename(legacy)
                try:
                    os.replace(link, runtime)
                except BaseException:
                    legacy.rename(runtime)
                    raise
        else:
            os.replace(link, runtime)
    return snapshot


if __name__ == '__main__':
    try:
        print(install(*sys.argv[1:]))
    except (OSError, ValueError, tarfile.TarError, EOFError) as exc:
        print(f'ERROR: Runtime bundle rejected: {exc}', file=sys.stderr)
        sys.exit(1)
