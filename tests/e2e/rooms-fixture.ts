import { test as base } from '@playwright/test';
import { createRequire } from 'node:module';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { staticServer } from '../../tools/serve.mjs';

export const test = base.extend<{}, { roomBase: string }>({
  roomBase: [async ({}, use, info) => {
    const { createRoomHandler } = createRequire(import.meta.url)(resolve('artifacts/rooms/parlor-rooms.cjs'));
    await mkdir(info.project.outputDir, {recursive:true});
    const directory = await mkdtemp(join(info.project.outputDir, 'room-service-'));
    const api = createRoomHandler({dataDir:directory});
    const server = staticServer('dist', '/parlor/', async (name, req, res) => {
      if (!name.startsWith('api/')) return false;
      await api(req, res, '/' + name.slice(4));
      return true;
    });
    try {
      await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
      const address = server.address();
      if (!address || typeof address === 'string') throw Error('Missing room test address');
      await use('http://127.0.0.1:' + address.port + '/parlor/');
    } finally {
      server.closeAllConnections();
      await new Promise<void>(done => server.close(() => done()));
      api.close();
      await rm(directory, {recursive:true});
    }
  }, {scope:'worker'}],
});
