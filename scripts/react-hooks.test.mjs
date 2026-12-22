import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

test('application source does not use React useEffect', async () => {
  const sourceDirectory = fileURLToPath(new URL('../src/', import.meta.url));
  const entries = await readdir(sourceDirectory, { recursive: true, withFileTypes: true });
  const sourceFiles = entries.filter((entry) => entry.isFile() && /\.(?:[cm]?[jt]s|[jt]sx)$/.test(entry.name));
  const violations = [];

  for (const entry of sourceFiles) {
    const path = join(entry.parentPath, entry.name);
    const source = await readFile(path, 'utf8');

    if (/\buseEffect\b/.test(source)) {
      violations.push(path);
    }
  }

  assert.deepEqual(violations.sort(), [], 'React useEffect is prohibited in application source');
});
