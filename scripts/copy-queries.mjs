/**
 * Copies the plain .sql query files into dist/ next to their compiled callers.
 * TypeScript does not copy non-TS files, so the Reylo runtime loader needs
 * this after `tsc` has emitted dist/.
 */
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  statSync,
} from 'node:fs';
import { join } from 'node:path';

const source = 'src/db/queries';
const target = 'dist/db/queries';

function removeSqlFiles(dir) {
  if (!existsSync(dir)) return;

  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) {
      removeSqlFiles(path);
    } else if (entry.endsWith('.sql')) {
      rmSync(path);
    }
  }
}

function copySqlFiles(src, dest) {
  mkdirSync(dest, { recursive: true });

  for (const entry of readdirSync(src)) {
    const sourcePath = join(src, entry);
    const targetPath = join(dest, entry);

    if (statSync(sourcePath).isDirectory()) {
      copySqlFiles(sourcePath, targetPath);
    } else if (entry.endsWith('.sql')) {
      cpSync(sourcePath, targetPath);
    }
  }
}

if (existsSync(source)) {
  mkdirSync(target, { recursive: true });
  removeSqlFiles(target);
  copySqlFiles(source, target);
  console.log(`[copy-queries] ${source} -> ${target}`);
} else {
  console.log('[copy-queries] no query files yet');
}
