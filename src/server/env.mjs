import { isAdpickDisabled, parseAdpickContract } from './products/adpick.ts';
import { parseYes24CategoryMap } from './products/yes24-category-map.ts';
import { authOrigin, isPostgresUrl } from './validation.ts';

const runtimeKeys = [
  'DATABASE_URL',
  'ADPICK_API_KEY',
  'ADPICK_CONTRACT_JSON',
  'YES24_API_KEY',
  'BETTER_AUTH_URL',
  'BETTER_AUTH_SECRET',
  'CRON_SECRET',
];

export function readServerEnvironment(mode, source = process.env) {
  if (!['local', 'test', 'production'].includes(mode)) {
    throw new Error('환경 검사 모드는 local, test, production 중 하나여야 합니다.');
  }

  const keys = mode === 'test'
    ? ['TEST_DATABASE_URL']
    : runtimeKeys.filter((key) => !key.startsWith('ADPICK_') || !isAdpickDisabled(source));
  const values = {};
  const errors = [];

  if (mode !== 'test' && source.ADPICK_ENABLED !== undefined && !['0', '1'].includes(source.ADPICK_ENABLED)) {
    errors.push('ADPICK_ENABLED는 0 또는 1이어야 합니다.');
  }

  for (const key of keys) {
    const value = source[key];
    if (value?.trim()) {
      values[key] = value;
    } else if (mode !== 'local') {
      errors.push(`${key} 설정이 필요합니다.`);
    }
  }

  if (mode !== 'test') {
    if (source.YES24_BUDGET_DATABASE_URL !== undefined) {
      values.YES24_BUDGET_DATABASE_URL = source.YES24_BUDGET_DATABASE_URL;
    }
    try {
      if (values.ADPICK_CONTRACT_JSON) parseAdpickContract(values.ADPICK_CONTRACT_JSON);
    } catch {
      errors.push('ADPICK_CONTRACT_JSON에 승인된 애드픽 계약 설정이 필요합니다.');
    }
    try {
      parseYes24CategoryMap(source.YES24_CATEGORY_MAP_JSON);
    } catch (error) {
      errors.push(error.message);
    }
  }

  for (const key of ['DATABASE_URL', 'TEST_DATABASE_URL', 'YES24_BUDGET_DATABASE_URL']) {
    if (values[key] !== undefined && !isPostgresUrl(values[key])) {
      errors.push(`${key}에 PostgreSQL 연결 주소가 필요합니다.`);
    }
  }

  if (values.BETTER_AUTH_URL && !authOrigin(values.BETTER_AUTH_URL, mode === 'local')) {
    const allowed = mode === 'production' ? 'HTTPS' : 'HTTPS 또는 로컬 루프백 HTTP';
    errors.push(`BETTER_AUTH_URL에 ${allowed} 사이트 출처가 필요합니다. 경로와 사용자 정보는 생략하세요.`);
  }

  if (values.BETTER_AUTH_SECRET && values.BETTER_AUTH_SECRET.trim().length < 32) {
    errors.push('BETTER_AUTH_SECRET은 32자 이상이어야 합니다.');
  }

  if (errors.length) {
    throw new Error(errors.join('\n'));
  }

  return values;
}

