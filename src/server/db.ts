import { Pool, type PoolClient } from 'pg';
import { isPostgresUrl } from './validation.ts';

let pool: Pool | undefined;
let yes24BudgetPool: Pool | undefined;

function createPool(key: 'DATABASE_URL' | 'YES24_BUDGET_DATABASE_URL'): Pool {
  const connectionString = process.env[key];
  if (!isPostgresUrl(connectionString)) {
    throw new Error(`${key}에 PostgreSQL 연결 주소를 설정하세요.`);
  }

  const connection = new Pool({ connectionString, connectionTimeoutMillis: 5_000 });
  connection.on('error', () => console.error('유휴 PostgreSQL 연결이 끊겼습니다.'));
  return connection;
}

export function getPool(): Pool {
  return pool ??= createPool('DATABASE_URL');
}

export function getYes24BudgetPool(): Pool {
  if (process.env.YES24_BUDGET_DATABASE_URL === undefined) return getPool();
  return yes24BudgetPool ??= createPool('YES24_BUDGET_DATABASE_URL');
}

export async function withTransaction<T>(
  run: (client: PoolClient) => Promise<T>,
  connectionPool = getPool(),
): Promise<T> {
  const client = await connectionPool.connect();
  let discard = false;

  try {
    await client.query('BEGIN');
    const result = await run(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch {
      discard = true;
    }
    throw error;
  } finally {
    client.release(discard);
  }
}
