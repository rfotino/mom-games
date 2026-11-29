import { columnsName } from '../src/shared/catalog.ts';
import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative, resolve, sep } from 'node:path';

const root = resolve(process.argv[2] || 'dist');
async function files(dir) {
  const entries = await readdir(dir, { withFileTypes: true });
  return (
    await Promise.all(
      entries
        .filter((e) => !e.name.startsWith('.'))
        .map((e) =>
          e.isDirectory()
            ? files(join(dir, e.name))
            : relative(root, join(dir, e.name)).split(sep).join('/')
        )
    )
  )
    .flat()
    .sort();
}
const escape = (s) =>
  s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('"', '&quot;');
const notices = (await files(join(root, 'licenses')))
  .map(
    (path) =>
      '<li><a href="./' +
      escape(path) +
      '">' +
      escape(path.slice(9)) +
      '</a></li>'
  )
  .join('\n');
await writeFile(
  join(root, 'credits.html'),
  '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Licenses · Mom Games</title><body style="max-width:50rem;margin:2rem auto;padding:1rem;font:1.15rem/1.5 system-ui;background:#f7f4ea;color:#173c31"><a href="./#/credits">← Back to Mom Games</a><h1>Credits and licenses</h1><p>Created by Robert Fotino</p><p>The original game code is MIT licensed. Bricolage Grotesque and Source Sans 3 are distributed under the SIL Open Font License. Preact powers the interface. The opponent portraits were generated for Mom Games. ' + escape(columnsName) + ' uses the rules of SKYJO, published by Magilano, with original card faces. The card swishes use excerpts from snuq’s CC0 recording of playing cards on a wooden table.</p><h2>Included notices</h2><ul>' +
    notices +
    '</ul></body></html>'
);
const sha = (contents) => createHash('sha256').update(contents).digest('hex');
const template = await readFile(new URL('./sw-template.js', import.meta.url), 'utf8');
const indexPath = join(root, 'index.html');
const bareIndex = (await readFile(indexPath, 'utf8')).replace(/<meta name="parlor-release" content="[a-f0-9]{20}">/g, '');
const manifest = [];
for (const path of await files(root)) {
  if (['sw.js', 'offline-inventory.json'].includes(path)) continue;
  manifest.push([path, sha(path === 'index.html' ? bareIndex : await readFile(join(root, path)))]);
}
const release = sha(JSON.stringify(manifest) + template).slice(0, 20);
const html = bareIndex.replace('</head>', '<meta name="parlor-release" content="' + release + '"></head>');
await writeFile(indexPath, html);
manifest.find(([path]) => path === 'index.html')[1] = sha(html);
const inventory = JSON.stringify(manifest);
await writeFile(join(root, 'offline-inventory.json'), inventory);
manifest.push(['offline-inventory.json', sha(inventory)]);
await writeFile(
  join(root, 'sw.js'),
  template
    .replace('__RELEASE__', release)
    .replace('/*__INVENTORY__*/[]', JSON.stringify(manifest))
);
console.log(
  'Offline release',
  release,
  '·',
  manifest.length,
  'verified resources'
);
