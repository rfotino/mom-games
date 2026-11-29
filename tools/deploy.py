#!/usr/bin/env python3
"""Publish a prebuilt Parlor release over SSH and verify the public HTTPS endpoint."""

import argparse
from concurrent.futures import ThreadPoolExecutor
import io
import os
from pathlib import Path
import re
import shlex
import subprocess
import sys
import tarfile
import tempfile
from urllib.parse import urlsplit
from urllib.request import build_opener, HTTPRedirectHandler, Request

from parlor_release import destination, release_files, require, sha

ROOT = Path(__file__).resolve().parents[1]


def configuration():
    values = {}
    path = ROOT / '.env'
    if path.exists():
        for number, line in enumerate(path.read_text().splitlines(), start=1):
            if not line.strip() or line.lstrip().startswith('#'):
                continue
            key, sep, value = line.partition('=')
            require(sep and re.fullmatch(r'[A-Z_][A-Z_0-9]*', key), 'Invalid .env assignment at line ' + str(number))
            values[key] = value.strip()
    values.update(os.environ)
    host = values.get('PARLOR_SSH_HOST', '')
    ssh_host = r'(?:[A-Za-z0-9_][A-Za-z0-9_.-]*@)?[A-Za-z0-9][A-Za-z0-9.-]*'
    require(re.fullmatch(ssh_host, host), 'Set PARLOR_SSH_HOST to an SSH host or user@host')
    target = destination(values.get('PARLOR_REMOTE_DIR', ''))
    public = values.get('PARLOR_PUBLIC_URL', '').rstrip('/') + '/'
    parsed = urlsplit(public)
    canonical = parsed.hostname and parsed.username is None and not parsed.query and not parsed.fragment
    require(parsed.scheme == 'https' and canonical and not re.search(r'[\s\\]|(?:^|/)\.{1,2}(?:/|$)', public),
            'Set PARLOR_PUBLIC_URL to an HTTPS site or subdirectory')
    ssh = ['ssh', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=15', '-o', 'ServerAliveInterval=15']
    port = values.get('PARLOR_SSH_PORT')
    if port:
        require(port.isdigit() and 1 <= int(port) <= 65535, 'Invalid PARLOR_SSH_PORT')
        ssh.extend(['-p', port])
    key = values.get('PARLOR_SSH_KEY')
    if key:
        ssh.extend(['-o', 'IdentitiesOnly=yes', '-i', str(Path(key).expanduser())])
    return ssh + [host], target, public


class NoRedirect(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def cache_issue(name, headers):
    directives = {part.strip().lower() for header in headers.get_all('Cache-Control', []) for part in header.split(',')}
    if name.startswith('assets/'):
        max_ages = [item for item in directives if item.startswith('max-age=')]
        positive_age = len(max_ages) == 1 and re.fullmatch(r'max-age=(?:0*[1-9][0-9]*|"0*[1-9][0-9]*")', max_ages[0])
        if 'immutable' not in directives or not positive_age or directives & {'no-cache', 'no-store'}:
            return 'hashed assets need immutable and a positive max-age'
    elif 'immutable' in directives or not directives & {'no-cache', 'no-store', 'max-age=0', 'max-age="0"'}:
        return 'stable URLs need revalidation'
    return None


def verify(public, hashes, strict_cache=False):
    def check(item):
        name, expected = item
        request = Request(public + name, headers={'Cache-Control': 'no-cache', 'Accept-Encoding': 'identity'})
        with build_opener(NoRedirect).open(request, timeout=25) as response:
            require(sha(response.read()) == expected, 'Public release mismatch: ' + (name or 'start URL'))
            if name == 'sw.js':
                mime = response.headers.get_content_type()
                require(mime in ('application/javascript', 'text/javascript'), 'Invalid service worker MIME type')
            return cache_issue(name, response.headers), name or 'start URL'
    issues = {}
    with ThreadPoolExecutor(max_workers=4) as pool:
        for issue, name in pool.map(check, [('', hashes['index.html']), *hashes.items()]):
            if issue:
                issues.setdefault(issue, []).append(name)
    if issues:
        details = [f'{reason} ({len(names)} affected, including {", ".join(names[:3])})' for reason, names in issues.items()]
        message = 'Cache-Control: ' + ' / '.join(details)
        if strict_cache:
            raise ValueError(message)
        print('Warning: ' + message, file=sys.stderr)
    print('Verified the start URL and all ' + str(len(hashes)) + ' public files at ' + public)


def deploy(dist, ssh, target, public, args):
    hashes = release_files(dist)
    print(f'{len(hashes)} production files → {target} → {public}', flush=True)
    if args.dry_run:
        return
    if not args.verify:
        stream = io.BytesIO()
        with tarfile.open(fileobj=stream, mode='w:gz') as bundle:
            for name in hashes:
                bundle.add(dist / name, arcname=name, recursive=False)
        helper = (ROOT / 'tools/parlor_release.py').read_text()
        remote = shlex.join(['python3', '-c', helper, str(target)])
        subprocess.run([*ssh, remote], input=stream.getvalue(), check=True)
    verify(public, hashes, args.strict_cache)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dist', type=Path, help='publish this exact build instead of creating one')
    parser.add_argument('--strict-cache', action='store_true', help='also fail HTTPS verification on incorrect Cache-Control headers')
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--dry-run', action='store_true', help='validate the build and configuration locally')
    mode.add_argument('--verify', action='store_true', help='verify the live HTTPS release without uploading')
    args = parser.parse_args()
    ssh, target, public = configuration()
    if args.dist:
        deploy(args.dist, ssh, target, public, args)
        return
    artifacts = ROOT / 'artifacts'
    artifacts.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(prefix='deploy-', dir=artifacts) as tmp:
        dist = Path(tmp) / 'dist'
        subprocess.run(['npm', 'run', 'typecheck'], cwd=ROOT, check=True)
        subprocess.run([str(ROOT / 'node_modules/.bin/vite'), 'build', '--outDir', str(dist)], cwd=ROOT, check=True)
        subprocess.run(['node', 'tools/offline.mjs', str(dist)], cwd=ROOT, check=True)
        deploy(dist, ssh, target, public, args)


if __name__ == '__main__':
    try:
        main()
    except subprocess.CalledProcessError as error:
        sys.exit(f'Deploy failed: {error.cmd[0]} exited with status {error.returncode}')
    except (ValueError, OSError, tarfile.TarError) as error:
        sys.exit('Deploy failed: ' + str(error))
