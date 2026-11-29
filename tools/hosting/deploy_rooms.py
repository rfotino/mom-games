#!/usr/bin/env python3
"""Deploy the standalone Parlor room service with the same SSH settings as the static site."""

import argparse
import io
import json
from pathlib import Path
import shlex
import subprocess
import sys
import tarfile
from urllib.error import HTTPError, URLError
from urllib.request import Request, build_opener

TOOLS = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(TOOLS))
from deploy import NoRedirect, ROOT, configuration

HERE = Path(__file__).resolve().parent
DEFAULT_BUNDLE = ROOT / 'artifacts/rooms/parlor-rooms.cjs'


def verify_public(public):
    url = public + 'api/health'
    try:
        request = Request(url, headers={'Accept': 'application/json', 'Cache-Control': 'no-cache'})
        with build_opener(NoRedirect).open(request, timeout=15) as response:
            if response.headers.get_content_type() != 'application/json':
                raise ValueError('Expected a JSON response.')
            data = json.loads(response.read(8192))
            if data.get('ok') is not True or data.get('protocol') != 1:
                raise ValueError('Unexpected room service protocol.')
    except (HTTPError, URLError, ValueError) as exc:
        raise ValueError('Private service is healthy but ' + url + ' is not ready (' + str(exc) +
                         '). Check the Parlor rooms proxy route in the HTTPS virtual host.') from exc
    print('Verified public room service at ' + url)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--bundle', type=Path, help='deploy an exact built .cjs file')
    mode.add_argument('--verify', action='store_true', help='check the running private and public service')
    parser.add_argument('--private-only', action='store_true', help='verify loopback only while preparing the nginx route')
    args = parser.parse_args()
    ssh, _, public = configuration()
    helper = HERE / 'rooms_release.py'
    remote = ['python3', '-c', helper.read_text()]
    payload = None
    if args.verify:
        remote.append('verify')
    else:
        if args.bundle is None:
            subprocess.run(['node', 'server/build.mjs'], cwd=ROOT, check=True)
        bundle = args.bundle.resolve() if args.bundle is not None else DEFAULT_BUNDLE
        stream = io.BytesIO()
        with tarfile.open(fileobj=stream, mode='w:gz') as archive:
            for file, name in [(bundle, 'parlor-rooms.cjs'), (HERE / 'parlor-rooms.service', 'parlor-rooms.service')]:
                archive.add(file, arcname=name, recursive=False)
        payload = stream.getvalue()
    subprocess.run([*ssh, shlex.join(remote)], input=payload, check=True)
    if not args.private_only:
        verify_public(public)


if __name__ == '__main__':
    try:
        main()
    except subprocess.CalledProcessError as exc:
        sys.exit('Room service command failed with status ' + str(exc.returncode) + '.')
    except (OSError, ValueError, tarfile.TarError) as exc:
        sys.exit(str(exc))
