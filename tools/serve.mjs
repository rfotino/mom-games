import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, sep, extname } from 'node:path';
import { pathToFileURL } from 'node:url';
const mime = {
  '.html': 'text/html;charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.ogg': 'audio/ogg',
  '.txt': 'text/plain;charset=utf-8',
};
export function staticServer(directory = 'dist', prefix = '/', intercept) {
  const base = resolve(directory);
  return createServer(async (req, res) => {
    try {
      const path = new URL(req.url, 'http://localhost').pathname;
      if (!path.startsWith(prefix)) {
        res.writeHead(404).end();
        return;
      }
      let name = decodeURIComponent(path.slice(prefix.length)) || 'index.html';
      if (intercept && (await intercept(name, req, res))) return;
      const file = resolve(base, name);
      if (!file.startsWith(base + sep)) {
        res.writeHead(404).end();
        return;
      }
      const body = await readFile(file);
      res.writeHead(200, {
        'Content-Type': mime[extname(file)] || 'application/octet-stream',
        'Cache-Control': name.startsWith('assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
      });
      res.end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const port = Number(process.argv[2] || 4387);
  const server = staticServer(process.argv[3] || 'dist', process.argv[4] || '/');
  server.listen(port, '127.0.0.1', () => {
    const boundPort = server.address().port;
    console.log('Serving Parlor on port ' + boundPort + ' at http://127.0.0.1:' + boundPort + '/');
  });
}
