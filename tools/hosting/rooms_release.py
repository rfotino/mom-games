"""Run as the SSH deployment account to atomically install a compiled Parlor room service."""

import fcntl
import hashlib
import io
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tarfile
import tempfile
import time
from urllib.error import URLError
from urllib.request import ProxyHandler, build_opener

NAME = 'parlor-rooms.service'
FILES = {'parlor-rooms.cjs', NAME}
HTTP = build_opener(ProxyHandler({}))


def replace(path, data):
    with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as out:
        tmp = Path(out.name)
        try:
            out.write(data)
            out.flush()
            os.fsync(out.fileno())
            os.replace(tmp, path)
        finally:
            tmp.unlink(missing_ok=True)


def point_to(link, target):
    if target is None:
        link.unlink(missing_ok=True)
    else:
        with tempfile.TemporaryDirectory(dir=link.parent) as tmp:
            swap = Path(tmp) / 'current'
            swap.symlink_to(target)
            os.replace(swap, link)


def systemctl(*arguments):
    return subprocess.run(['systemctl', '--user', *arguments], check=True, timeout=30)


def health():
    with HTTP.open('http://127.0.0.1:4389/health', timeout=2) as response:
        status = json.loads(response.read(8192))
        if status.get('ok') is not True or status.get('protocol') != 1:
            raise ValueError('Unexpected room service health response.')


def ready():
    deadline = time.monotonic() + 12
    while True:
        try:
            health()
            break
        except (OSError, ValueError, URLError):
            if time.monotonic() >= deadline:
                raise
            time.sleep(0.25)
    systemctl('is-active', '--quiet', NAME)


def install(root, state, service):
    if not Path('/usr/bin/node').is_file():
        raise ValueError('The service requires /usr/bin/node version 18 or later.')
    node_version = subprocess.check_output(['/usr/bin/node', '--version'], text=True).strip()
    if int(node_version.lstrip('v').split('.')[0]) < 18:
        raise ValueError('Server runtime ' + node_version + ' needs Node 18 or later.')
    payload = sys.stdin.buffer.read(8 * 1024 * 1024 + 1)
    if len(payload) > 8 * 1024 * 1024:
        raise ValueError('Unexpected room service upload size.')
    with tarfile.open(fileobj=io.BytesIO(payload), mode='r:gz') as upload:
        members = upload.getmembers()
        if (len(members) != len(FILES) or {m.name for m in members} != FILES or
                any(not m.isfile() or m.size > 8 * 1024 * 1024 for m in members)):
            raise ValueError('Unexpected room service upload contents.')
        assets = {m.name: upload.extractfile(m).read() for m in members}
    current = root / 'current.cjs'
    releases = root / 'releases'
    releases.mkdir(exist_ok=True, mode=0o700)
    state.mkdir(exist_ok=True, parents=True, mode=0o700)
    if state.stat().st_uid != os.getuid() or state.stat().st_mode & 0o077:
        raise ValueError('Room state directory must be private to the service account.')
    service.parent.mkdir(parents=True, exist_ok=True)
    previous_unit = service.read_bytes() if service.exists() else None
    previous = os.readlink(current) if current.is_symlink() else None
    if (current.exists() and not current.is_symlink()) or (previous and not re.fullmatch(r'releases/[a-f0-9]{64}\.cjs', previous)):
        raise ValueError('The service path already contains a different installation.')
    if previous is None and previous_unit is not None:
        raise ValueError('Refusing to overwrite an independently installed systemd user unit.')
    content = assets['parlor-rooms.cjs']
    digest = hashlib.sha256(content).hexdigest()
    target = 'releases/' + digest + '.cjs'
    executable = root / target
    if not executable.exists():
        replace(executable, content)
    if hashlib.sha256(executable.read_bytes()).hexdigest() != digest:
        raise ValueError('The server bundle checksum differs after upload.')
    subprocess.run(['/usr/bin/node', '--check', str(executable)], check=True, timeout=15)
    unit_changed = assets[NAME] != previous_unit
    try:
        if unit_changed:
            replace(service, assets[NAME])
            systemctl('daemon-reload')
        if target != previous or unit_changed:
            point_to(current, target)
            systemctl('restart', NAME)
        else:
            systemctl('start', NAME)
        ready()
        systemctl('enable', NAME)
    except BaseException:
        if previous is None:
            systemctl('stop', NAME)
        point_to(current, previous)
        if unit_changed:
            if previous_unit is None:
                service.unlink(missing_ok=True)
            else:
                replace(service, previous_unit)
            systemctl('daemon-reload')
        if previous is not None:
            systemctl('restart', NAME)
            ready()
        raise
    print('Private room service is healthy, bundle sha256 ' + digest + ' (' + node_version + ').', flush=True)


def main():
    os.umask(0o077)
    root = Path.home() / '.local/share/parlor-rooms'
    state = Path.home() / '.local/state/parlor-rooms'
    service = Path.home() / '.config/systemd/user' / NAME
    if sys.argv[1:] == ['verify']:
        ready()
        print('Private room service is healthy.')
        return
    if sys.argv[1:]:
        raise ValueError('Unexpected remote arguments.')
    root.mkdir(mode=0o700, parents=True, exist_ok=True)
    if root.stat().st_uid != os.getuid() or root.stat().st_mode & 0o077:
        raise ValueError('Room service directory must be private to the deployment account.')
    with (root / 'deploy.lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        install(root, state, service)


if __name__ == '__main__':
    try:
        main()
    except (OSError, ValueError, tarfile.TarError, subprocess.SubprocessError) as exc:
        sys.exit(str(exc))
