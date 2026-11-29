import { readFile, readdir } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { join } from 'node:path';
const root = process.argv[2] || 'dist';
const manifest = JSON.parse(
  await readFile(join(root, '.vite/manifest.json'), 'utf8')
);
const lobby = new Set(),
  visited = new Set();
function collect(key) {
  if (visited.has(key)) return;
  visited.add(key);
  const chunk = manifest[key];
  for (const path of [chunk.file, ...(chunk.css || [])]) lobby.add(path);
  for (const child of chunk.imports || []) collect(child);
}
collect('index.html');
async function walk(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  return (
    await Promise.all(
      entries
        .filter((e) => !e.name.startsWith('.'))
        .map((e) =>
          e.isDirectory() ? walk(join(dir, e.name)) : join(dir, e.name)
        )
    )
  ).flat();
}
async function size(files) {
  const sizes = await Promise.all(
    files.map(async (f) => gzipSync(await readFile(f), { level: 9 }).length)
  );
  return sizes.reduce((a, b) => a + b, 0);
}
const jsCss = await size([...lobby].map((f) => join(root, f)));
const total = await size(await walk(root));
console.log(
  JSON.stringify(
    { lobbyGzipBytes: jsCss, releaseGzipBytes: total, lobbyFiles: [...lobby] },
    null,
    2
  )
);
if (jsCss > 200 * 1024 || total > 5 * 1024 * 1024) process.exitCode = 1;
