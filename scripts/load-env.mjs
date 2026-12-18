import { existsSync } from 'node:fs';
import { loadEnvFile } from 'node:process';

export function loadLocalEnvironment(test = false) {
  const base = test ? '.env.test' : '.env';
  for (const path of [`${base}.local`, base]) {
    if (existsSync(path)) loadEnvFile(path);
  }
}
