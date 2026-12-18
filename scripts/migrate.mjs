import { createHash } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { Client } from 'pg';
import { isPostgresUrl } from '../src/server/validation.ts';
import { loadLocalEnvironment } from './load-env.mjs';

const migrationDirectory = new URL('../db/migrations/', import.meta.url);

async function getMigrations(directory) {
  const migrations = [];
  const versions = new Set();
  for (const name of await readdir(directory)) {
    if (!name.endsWith('.sql')) continue;
    const match = /^(\d{3,9})_[a-z0-9_]+\.sql$/.exec(name);
    const version = match && Number(match[1]);
    if (!version || versions.has(version)) {
      throw new Error(`마이그레이션 파일명 또는 버전이 올바르지 않습니다. ${name}`);
    }

    const sql = await readFile(new URL(name, directory), 'utf8');
    const checksum = createHash('sha256').update(sql.replaceAll('\r\n', '\n')).digest('hex');
    versions.add(version);
    migrations.push({ version, name, sql, checksum });
  }
  if (!migrations.length) throw new Error('SQL 마이그레이션이 없습니다.');
  return migrations.sort((a, b) => a.version - b.version);
}

export async function applyMigrations(connectionString, directory = migrationDirectory) {
  if (!isPostgresUrl(connectionString)) {
    throw new Error('PostgreSQL 연결 주소를 설정하세요.');
  }

  const migrations = await getMigrations(directory);
  const client = new Client({ connectionString, connectionTimeoutMillis: 5_000 });

  try {
    await client.connect();
    // Session lock keeps runners in order across the per-version commits.
    await client.query('SELECT pg_advisory_lock(183124, 2)');
    await client.query(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        name TEXT NOT NULL,
        checksum TEXT NOT NULL,
        applied_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `);

    const history = await client.query('SELECT version, name, checksum FROM schema_migrations ORDER BY version');
    for (const [index, past] of history.rows.entries()) {
      const current = migrations[index];
      if (past.version !== current?.version || past.name !== current.name || past.checksum !== current.checksum) {
        throw new Error(`적용 이력과 SQL 파일이 일치하지 않습니다. ${past.name}`);
      }
    }

    const added = [];
    for (const migration of migrations.slice(history.rowCount)) {
      await client.query('BEGIN');
      try {
        await client.query(migration.sql);
        await client.query(
          'INSERT INTO schema_migrations (version, name, checksum) VALUES ($1, $2, $3)',
          [migration.version, migration.name, migration.checksum],
        );
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK').catch(() => {});
        throw new Error(`마이그레이션 적용에 실패했습니다. ${migration.name}`, { cause: error });
      }
      added.push(migration.name);
    }
    return added;
  } finally {
    await client.end();
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  try {
    const isTest = process.env.NODE_ENV === 'test';
    if (process.env.NODE_ENV !== 'production') loadLocalEnvironment(isTest);

    const key = isTest ? 'TEST_DATABASE_URL' : 'DATABASE_URL';
    if (!process.env[key]) throw new Error(`${key} 설정이 필요합니다.`);
    const added = await applyMigrations(process.env[key]);
    console.log(added.length ? `적용 완료\n${added.join('\n')}` : '적용할 새 마이그레이션이 없습니다.');
  } catch (error) {
    const code = error.cause?.code ?? error.code;
    const label = /^[A-Z0-9_]+$/.test(code ?? '') ? ` (${code})` : '';
    console.error(error.code ? `PostgreSQL 마이그레이션을 실행하지 못했습니다.${label}` : `${error.message}${label}`);
    process.exitCode = 1;
  }
}
