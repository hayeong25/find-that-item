import { loadEnvFile } from 'node:process';
import { getPool } from '../src/server/db.ts';
import { recoverAdpick } from '../src/server/products/adpick-repository.ts';

const [list, token, notBefore, confirmation, ...rest] = process.argv.slice(2);
const instant = /^\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d(?:\.\d{1,6})?(?:Z|[+-]\d\d(?::?\d\d)?)$/;

function validInstant(value) {
  return typeof value === 'string' && instant.test(value) && Number.isFinite(Date.parse(
    /[+-]\d\d$/.test(value) ? `${value}:00` : value,
  ));
}

if (!['recommended', 'hotdeal'].includes(list) || !validInstant(token) || !validInstant(notBefore)
    || confirmation !== '--previous-dispatcher-stopped' || rest.length) {
  console.error('사용법: node scripts/adpick-recover.mjs <목록> <예약 시각> <검증된 재호출 하한> --previous-dispatcher-stopped');
  console.error('이전 실행기의 전송이 차단됐고 공급자 호출 제한을 확인한 뒤에만 실행할 수 있습니다.');
  process.exitCode = 1;
} else {
  let pool;
  try {
    for (const file of ['.env.local', '.env']) {
      try {
        loadEnvFile(file);
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
    }
    pool = getPool();
    if (!(await recoverAdpick({ list, token }, notBefore, pool))) {
      console.error('현재 미결 예약에 일치하는 항목이 없습니다.');
      process.exitCode = 1;
    } else {
      console.log('미결 예약을 해제하고 검증된 다음 전송 하한을 저장했습니다.');
    }
  } catch {
    console.error('미결 예약을 해제할 수 없습니다.');
    process.exitCode = 1;
  } finally {
    await pool?.end();
  }
}
