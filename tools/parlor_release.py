"""Validate Parlor's generated release and publish it into a dedicated SSH-hosted directory."""

import fcntl
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import sys
import tarfile
import tempfile


def sha(data):
    return hashlib.sha256(data).hexdigest()


def require(ok, message):
    if not ok:
        raise ValueError(message)


def public_name(name):
    return isinstance(name, str) and all(re.fullmatch(r'[A-Za-z0-9_][A-Za-z0-9_.-]*', part) for part in name.split('/'))


def release_files(root):
    inventory = (root / 'offline-inventory.json').read_bytes()
    entries = json.loads(inventory)
    hashes = {}
    for name, digest in entries:
        require(public_name(name) and name not in hashes and name not in ('sw.js', 'offline-inventory.json'),
                'Invalid inventory path')
        require(re.fullmatch(r'[0-9a-f]{64}', digest), 'Invalid inventory digest')
        require((root / name).is_file() and sha((root / name).read_bytes()) == digest, 'Release mismatch: ' + name)
        hashes[name] = digest
    require({'index.html', 'manifest.webmanifest'} <= hashes.keys(), 'Incomplete Parlor release')
    hashes['offline-inventory.json'] = sha(inventory)
    worker = (root / 'sw.js').read_text()
    embedded = re.search(r'^const entries = (.+);$', worker, re.MULTILINE)
    require(embedded and json.loads(embedded.group(1)) == list(map(list, hashes.items())),
            'Worker and offline inventory disagree')
    require("const prefix = 'parlor:'" in worker, 'Missing Parlor worker')
    hashes['sw.js'] = sha((root / 'sw.js').read_bytes())
    return hashes


def destination(value):
    target = Path(value)
    normalized = target.anchor == '/' and str(target) == value and len(target.parts) >= 3
    require(normalized and all(public_name(part) for part in target.parts[1:]),
            'Set an absolute, normalized directory dedicated to Parlor')
    return target


def prepare_store(target, store, marker):
    signature = 'Parlor static releases v1\n'
    parent = os.open(target.parent, os.O_RDONLY | os.O_DIRECTORY)
    try:
        fcntl.flock(parent, fcntl.LOCK_EX)
        require(not target.exists() or target.is_symlink(), 'Destination already contains another directory or file')
        if store.exists() or store.is_symlink():
            owned = store.is_dir() and not store.is_symlink() and marker.is_file() and not marker.is_symlink()
            require(owned and marker.read_text() == signature, 'Destination release store is already occupied')
        else:
            require(not target.is_symlink(), 'Destination already contains a foreign symlink')
            store.mkdir(mode=0o755)
            marker.write_text(signature)
    finally:
        os.close(parent)


def publish(target, archive):
    require(target.parent.resolve(strict=True) == target.parent, 'Destination parent must be a real directory')
    store = target.with_name('.' + target.name + '.parlor-releases')
    marker = store / '.owner'
    prepare_store(target, store, marker)
    with marker.open('r') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        shared_assets = store / 'assets'
        shared_assets.mkdir(exist_ok=True)
        with tempfile.TemporaryDirectory(prefix='.incoming-', dir=store) as tmp:
            staging = Path(tmp) / 'site'
            staging.mkdir()
            names = set()
            with tarfile.open(fileobj=archive, mode='r|gz') as bundle:
                for entry in bundle:
                    require(entry.isfile() and public_name(entry.name) and entry.name not in names,
                            'Unexpected archive member')
                    names.add(entry.name)
                    path = staging / entry.name
                    path.parent.mkdir(parents=True, exist_ok=True)
                    with path.open('xb') as out:
                        shutil.copyfileobj(bundle.extractfile(entry), out)
            hashes = release_files(staging)
            require(names == hashes.keys(), 'Archive contains files outside the production inventory')
            for name in sorted(name for name in hashes if name.startswith('assets/')):
                previous = shared_assets / name[len('assets/'):]
                previous.parent.mkdir(parents=True, exist_ok=True)
                if previous.exists():
                    require(sha(previous.read_bytes()) == hashes[name], 'Conflicting versions of asset: ' + name)
                else:
                    os.link(staging / name, previous)
            if (staging / 'assets').exists():
                shutil.rmtree(staging / 'assets')
                (staging / 'assets').symlink_to('../assets')
            release = store / hashes['sw.js']
            if release.exists():
                require(release_files(release) == hashes, 'Existing release is inconsistent')
            else:
                staging.rename(release)
            next_release = store.name + '/' + release.name
            if target.is_symlink():
                owned_link = re.fullmatch(re.escape(store.name) + r'/[0-9a-f]{64}', os.readlink(target))
                require(owned_link, 'Refusing to replace a foreign symlink')
                link = Path(tmp) / 'live'
                link.symlink_to(next_release)
                os.replace(link, target)
            else:
                target.symlink_to(next_release)
    print('Activated release ' + release.name[:16], flush=True)


if __name__ == '__main__':
    os.umask(0o022)
    try:
        publish(destination(sys.argv[1]), sys.stdin.buffer)
    except (ValueError, OSError, tarfile.TarError) as error:
        sys.exit('Deploy failed: ' + str(error))
