import { readServerEnvironment } from '../src/server/env.mjs';
import { loadLocalEnvironment } from './load-env.mjs';

const mode = process.argv[2] ?? 'local';
try {
  if (mode === 'local' || mode === 'test') loadLocalEnvironment(mode === 'test');
  readServerEnvironment(mode);
  console.log(`${mode} 환경 설정 검사 통과`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
