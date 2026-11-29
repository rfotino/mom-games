import { afterEach, expect } from 'vitest';
import { createServer } from 'node:http';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { createRoomHandler } from '../../server/rooms.mjs';

const cleanup: (() => Promise<void>)[] = [];
const directories: string[] = [];
afterEach(async () => {
  while (cleanup.length) await cleanup.pop()!();
  while (directories.length) rmSync(directories.pop()!, {recursive:true, force:true});
});

export function temporaryRooms() {
  const root = join(process.cwd(), 'artifacts');
  mkdirSync(root, {recursive:true});
  const dir = mkdtempSync(join(root, 'rooms-api-test-'));
  directories.push(dir);
  return dir;
}

export async function roomService(dataDir = temporaryRooms(), options = {}) {
  const handler = createRoomHandler({dataDir, ...options});
  const server = createServer(handler);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (!address || typeof address === 'string') throw Error('Expected a bound network port.');
  const url = 'http://127.0.0.1:' + address.port;
  async function close() {
    if (!server.listening) return;
    handler.close();
    server.closeIdleConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
  cleanup.push(close);
  async function request(path: string, token?: string, payload?: object, headers?: Record<string, string>) {
    const response = await fetch(url + path, {
      method: payload ? 'POST' : 'GET',
      headers: {...headers, ...(token ? {Authorization:'Bearer ' + token} : {}), ...(payload ? {'Content-Type':'application/json'} : {})},
      body:payload ? JSON.stringify(payload) : undefined,
    });
    expect(response.headers.get('cache-control')).toBe('no-store');
    return {status:response.status, body:await response.json()};
  }
  return {dataDir, request, close};
}
