from concurrent.futures import ThreadPoolExecutor
from contextlib import redirect_stderr, redirect_stdout
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import io
import json
import os
from pathlib import Path
import sys
import tarfile
import tempfile
from threading import Thread
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools'))
from deploy import verify
from parlor_release import destination, publish, sha


def build(chunk, contents=b'chunk'):
    files = {'assets/' + chunk: contents, 'index.html': chunk.encode(), 'manifest.webmanifest': b'{}'}
    entries = [[name, sha(data)] for name, data in files.items()]
    inventory = json.dumps(entries).encode()
    files['offline-inventory.json'] = inventory
    entries.append(['offline-inventory.json', sha(inventory)])
    files['sw.js'] = ("const prefix = 'parlor:' + home + ':';\nconst entries = " + json.dumps(entries) + ';\n').encode()
    return files


def archive(files):
    stream = io.BytesIO()
    with tarfile.open(fileobj=stream, mode='w:gz') as bundle:
        for name, data in files.items():
            entry = tarfile.TarInfo(name)
            entry.size = len(data)
            bundle.addfile(entry, io.BytesIO(data))
    stream.seek(0)
    return stream


class DeployTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.site = Path(tmp.name) / 'games'

    def test_publish_repeat_roll_back_and_failed_update(self):
        first = build('one.js')
        second = build('two.js')
        for files in (first, first, second, first):
            publish(self.site, archive(files))
            self.assertEqual((self.site / 'index.html').read_bytes(), files['index.html'])
        self.assertEqual((self.site / 'assets/one.js').read_bytes(), b'chunk')
        self.assertEqual((self.site / 'assets/two.js').read_bytes(), b'chunk')
        for invalid in (build('one.js', b'collision'), {**second, 'index.html': b'tampered'}, {**second, '../escape': b'bad'}):
            with self.assertRaises(ValueError):
                publish(self.site, archive(invalid))
            self.assertEqual((self.site / 'index.html').read_bytes(), first['index.html'])

    def test_concurrent_first_publish(self):
        files = [build('one.js'), build('two.js')]
        with ThreadPoolExecutor(max_workers=2) as pool:
            list(pool.map(lambda item: publish(self.site, archive(item)), files))
        self.assertIn((self.site / 'index.html').read_bytes(), (b'one.js', b'two.js'))
        for name in ('one.js', 'two.js'):
            self.assertEqual((self.site / 'assets' / name).read_bytes(), b'chunk')

    def test_refuses_foreign_directory_and_symlink(self):
        other = self.site.parent / 'other'
        other.mkdir()
        (other / 'index.html').write_text('keep')
        for path in (other, self.site):
            if path == self.site:
                path.symlink_to(other)
            with self.assertRaises(ValueError):
                publish(path, archive(build('one.js')))
        self.assertEqual((other / 'index.html').read_text(), 'keep')
        self.assertEqual(os.readlink(self.site), str(other))

    def test_refuses_ambiguous_targets(self):
        for path in ('/', '/var', 'relative/path', '/var/www/../other', '/var//www/app'):
            with self.assertRaises(ValueError):
                destination(path)


class PublicVerificationTests(unittest.TestCase):
    def setUp(self):
        files = build('one.js')
        self.hashes = {name: sha(data) for name, data in files.items()}
        self.contents = {'/' + name: data for name, data in files.items()}
        self.contents['/'] = files['index.html']
        self.policies = {
            path: ('public, max-age=31536000, immutable' if path.startswith('/assets/') else 'no-cache')
            for path in self.contents
        }
        self.worker_mime = 'text/javascript'
        fixture = self

        class Handler(BaseHTTPRequestHandler):
            def do_GET(self):
                if self.path not in fixture.contents:
                    self.send_error(404)
                    return
                self.send_response(200)
                if self.path in fixture.policies:
                    self.send_header('Cache-Control', fixture.policies[self.path])
                if self.path == '/sw.js':
                    self.send_header('Content-Type', fixture.worker_mime)
                self.end_headers()
                self.wfile.write(fixture.contents[self.path])

            def log_message(self, *args):
                pass

        server = ThreadingHTTPServer(('127.0.0.1', 0), Handler)
        thread = Thread(target=server.serve_forever, kwargs={'poll_interval': .01}, daemon=True)
        thread.start()
        self.addCleanup(server.server_close)
        self.addCleanup(thread.join)
        self.addCleanup(server.shutdown)
        self.url = 'http://127.0.0.1:' + str(server.server_port) + '/'

    def check(self, strict=False):
        warning = io.StringIO()
        with redirect_stdout(io.StringIO()), redirect_stderr(warning):
            verify(self.url, self.hashes, strict_cache=strict)
        return warning.getvalue()

    def test_correct_cache_headers_pass_without_warnings_in_both_modes(self):
        self.policies['/assets/one.js'] = 'Public, MAX-AGE="31536000", Immutable'
        self.policies['/index.html'] = 'max-age=0, must-revalidate'
        self.policies['/offline-inventory.json'] = 'no-store'
        self.assertEqual(self.check(), '')
        self.assertEqual(self.check(strict=True), '')

    def test_wrong_cache_headers_are_grouped_advisories_unless_strict(self):
        del self.policies['/']
        self.policies['/sw.js'] = 'public, max-age=31536000, immutable'
        self.policies['/assets/one.js'] = 'public, max-age=0, immutable'
        warning = self.check()
        self.assertEqual(warning.count('Warning:'), 1)
        self.assertIn('stable URLs need revalidation (2 affected, including start URL, sw.js)', warning)
        self.assertIn('hashed assets need immutable and a positive max-age (1 affected, including assets/one.js)', warning)
        with self.assertRaisesRegex(ValueError, 'Cache-Control:'):
            self.check(strict=True)

    def test_advisories_do_not_hide_digest_or_worker_mime_failures(self):
        self.policies.clear()
        self.worker_mime = 'text/plain'
        with self.assertRaisesRegex(ValueError, 'Invalid service worker MIME type'):
            self.check()
        self.worker_mime = 'application/javascript'
        self.contents['/assets/one.js'] = b'old build'
        with self.assertRaisesRegex(ValueError, 'Public release mismatch: assets/one.js'):
            self.check()
