"""Print the nginx locations for the configured Mom Games site."""
import re
import sys
from pathlib import Path
from urllib.parse import urlsplit

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from deploy import configuration
from parlor_release import destination


def locations(public, directory):
    prefix = urlsplit(public).path or '/'
    if not re.fullmatch(r'/(?:[a-zA-Z0-9_-][a-zA-Z0-9_.-]*/)*', prefix):
        raise ValueError('Use a simple URL path with a trailing slash for the nginx snippet.')
    root = destination(str(directory))
    return f"""location ^~ {prefix}api/ {{
    client_max_body_size 16k;
    proxy_http_version 1.1;
    proxy_set_header Connection "";
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_cache off;
    proxy_pass http://127.0.0.1:4389/;
}}

location ^~ {prefix}assets/ {{
    alias {root}/assets/;
    add_header Cache-Control "public, max-age=31536000, immutable";
}}

location ^~ {prefix} {{
    alias {root}/;
    index index.html;
    add_header Cache-Control "no-cache" always;
}}"""


if __name__ == '__main__':
    try:
        _, directory, url = configuration()
        print(locations(url, directory))
    except (OSError, ValueError) as error:
        sys.exit(str(error))
