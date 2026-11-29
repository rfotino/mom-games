from pathlib import Path
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'tools/hosting'))
from nginx_config import locations


class LocationTests(unittest.TestCase):
    def test_public_path_and_filesystem_path_are_independent(self):
        for prefix in ['/', '/family/games/']:
            with self.subTest(prefix=prefix):
                snippet = locations('https://games.example.net' + prefix, '/srv/sites/cards')
                self.assertIn('location ^~ ' + prefix + 'api/ {', snippet)
                self.assertIn('proxy_pass http://127.0.0.1:4389/;', snippet)
                self.assertIn('location ^~ ' + prefix + 'assets/ {', snippet)
                self.assertIn('alias /srv/sites/cards/assets/;', snippet)
                self.assertIn('immutable', snippet)
                self.assertIn('location ^~ ' + prefix + ' {', snippet)
                self.assertIn('alias /srv/sites/cards/;', snippet)
                self.assertIn('no-cache', snippet)

    def test_rejects_ambiguous_paths_and_directives(self):
        for suffix in ['/g/../', '/g;//', '/g%2f/', '/g']:
            with self.subTest(suffix=suffix), self.assertRaises(ValueError):
                locations('https://games.example.net' + suffix, '/srv/sites/cards')
        with self.assertRaises(ValueError):
            locations('https://games.example.net/', '/srv/bad;path')
