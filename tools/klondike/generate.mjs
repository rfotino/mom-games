import {registerHooks} from 'node:module';
import {existsSync, readFileSync, writeFileSync} from 'node:fs';
import {execFile} from 'node:child_process';
import {fileURLToPath} from 'node:url';

registerHooks({resolve(specifier, context, next) {
  if (specifier.startsWith('.') && !specifier.endsWith('.ts') && context.parentURL &&
      existsSync(fileURLToPath(new URL(specifier + '.ts', context.parentURL)))) {
    return next(specifier + '.ts', context);
  }
  return next(specifier, context);
}});
const {klondike} = await import('../../src/games/solitaire/rules.ts');
const {replay} = await import('./certificates.ts');
const {symbols, rankOf, suitOf} = await import('../../src/shared/cards.ts');
const ranks = 'A23456789TJQK';
const card = id => ranks[rankOf(id) - 1] + symbols[suitOf(id)];
function encode(board) {
  const rows = ['Stock: ' + board.stock.map(card).join('')];
  board.columns.forEach((col, i) => rows.push('Tableau' + (i + 1) + ': ' +
    col.slice(0, -1).map(card).join('') + '|' + card(col.at(-1))));
  return rows.join('\n') + '\n';
}
const binary = process.argv[2] || 'artifacts/klondike/target/release/klondike-solver';
if (!existsSync(binary)) throw Error('Build the pinned solver first; see data/klondike/README.md');
const workers = 6;

async function solve(seed, draw) {
  const output = await new Promise((resolve, reject) => {
    const child = execFile(binary, ['--draw', String(draw), '--fast', '--max-states', '100000'],
      {timeout: 10000, encoding: 'utf8'}, (error, stdout, stderr) => {
        if (!error) return resolve(stdout);
        if (error.killed || (error.code === 1 && /No solution found|reached max states/.test(stderr))) return resolve(null);
        reject(error);
      });
    child.stdin.end(encode(klondike(seed, draw)));
  });
  if (output === null) return null;
  const certificate = output.split(/States: \d+\s*\n/).at(1)?.trim().split(/\s+/).join(' ');
  if (!certificate) throw Error('Unrecognized solver output: ' + output);
  replay(seed, draw, certificate);
  return {seed, certificate};
}

async function collect(draw, start, limit, count) {
  const results = [];
  for (let offset = 0; offset < limit && results.length < count; offset += workers) {
    const batch = Array.from({length: Math.min(workers, limit - offset)}, (_, i) => String(start + offset + i));
    const rows = await Promise.all(batch.map(seed => solve(seed, draw)));
    const before = results.length;
    results.push(...rows.filter(Boolean).slice(0, count - before));
    if (Math.floor(before / 128) < Math.floor(results.length / 128)) console.log('Draw', draw, 'verified', results.length, 'of', count);
  }
  if (results.length !== count) throw Error('Insufficient completed certificates in bounded search');
  return results;
}

const certificates = {}, seeds = {};
for (const draw of [1, 3]) {
  const original = await collect(draw, draw * 1000, 1000, 32);
  const added = await collect(draw, draw * 1000000, 20000, 992);
  certificates[draw] = [...original, ...added];
  seeds[draw] = certificates[draw].map(row => row.seed);
  console.log('Draw', draw, 'verified', seeds[draw].length, 'deals.');
}
const indexPath = 'src/games/solitaire/certified.json';
if (existsSync(indexPath)) {
  const published = JSON.parse(readFileSync(indexPath, 'utf8'));
  for (const draw of [1, 3]) {
    if (published[draw].some((seed, i) => seeds[draw][i] !== seed)) {
      throw Error('Regeneration changed a published entry in Draw ' + draw + '. Existing entry numbers must remain stable.');
    }
  }
}
writeFileSync('data/klondike/certificates.json', JSON.stringify(certificates, null, 2) + '\n');
writeFileSync(indexPath, JSON.stringify(seeds, null, 2) + '\n');
