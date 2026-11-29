import { createServer } from 'node:http';
import { isAbsolute } from 'node:path';
import { createRoomHandler } from './rooms.mjs';

export { createRoomHandler };
if (require.main === module) {
  const host = process.env.PARLOR_ROOM_HOST || '127.0.0.1';
  const port = Number(process.env.PARLOR_ROOM_PORT || '4389');
  const dataDir = process.env.PARLOR_ROOM_DATA;
  if (!dataDir || !isAbsolute(dataDir)) throw new Error('Set PARLOR_ROOM_DATA to an absolute private directory.');
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('Invalid PARLOR_ROOM_PORT.');
  const handler = createRoomHandler({dataDir});
  const server = createServer({requestTimeout:15000, headersTimeout:10000}, handler);
  server.listen(port, host, () => {
    console.log('Mom Games family rooms listening on ' + host + ':' + server.address().port);
  });
  const stop = () => {
    server.close();
    server.closeIdleConnections?.();
    handler.close();
  };
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
}
