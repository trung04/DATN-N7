import { extname, join } from 'node:path';

export const migrationFiles = join(
  __dirname,
  'migrations',
  `${'[0-9]'.repeat(13)}-!(*.spec)${extname(__filename)}`,
);
