import { rolldown } from 'rolldown';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const bundle = await rolldown({
  cwd:root, input:'server/main.mjs', platform:'node',
  transform:{target:'node18'},
});
try {
  await bundle.write({file:root + 'artifacts/rooms/parlor-rooms.cjs', format:'cjs', exports:'named'});
  console.log('Built artifacts/rooms/parlor-rooms.cjs');
} finally {
  await bundle.close();
}
