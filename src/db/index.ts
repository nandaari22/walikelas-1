import fs from 'fs';
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import mysql, { type Pool as MysqlPool } from 'mysql2/promise';
import { Pool } from 'pg';
import { databaseConfig, type DatabaseDriver } from '../config/database.ts';
import * as schema from './schema.ts';

interface MysqlTarget {
  host?: string;
  port?: number;
  socketPath?: string;
}

declare global {
  var _mysqlPool: MysqlPool | undefined;
  var _mysqlResolvedTarget: MysqlTarget | undefined;
  var _mysqlUnavailable: boolean | undefined;
  var _mysqlLastError: string | undefined;
  var _postgresPool: Pool | undefined;
  var _postgresDb: NodePgDatabase<typeof schema> | undefined;
  var _postgresUnavailable: boolean | undefined;
  var _postgresLastError: string | undefined;
}

const LOCAL_MYSQL_SOCKET_CANDIDATES = [
  '/var/run/mysqld/mysqld.sock',
  '/run/mysqld/mysqld.sock',
  '/var/lib/mysql/mysql.sock',
  '/tmp/mysql.sock',
  '/Applications/XAMPP/xamppfiles/var/mysql/mysql.sock',
  '/opt/lampp/var/mysql/mysql.sock',
];

const TRANSIENT_PG_CODES = new Set([
  'ECONNRESET',
  'ETIMEDOUT',
  'ECONNREFUSED',
  'EPIPE',
  'EAI_AGAIN',
  '57P01',
  '57P02',
  '57P03',
  '08000',
  '08001',
  '08003',
  '08006',
  'XX000',
]);

const TRANSIENT_MYSQL_CODES = new Set([
  'ECONNRESET',
  'ECONNABORTED',
  'ETIMEDOUT',
  'ECONNREFUSED',
  'EPIPE',
  'EAI_AGAIN',
  'PROTOCOL_CONNECTION_LOST',
  'PROTOCOL_PACKETS_OUT_OF_ORDER',
  'ER_CON_COUNT_ERROR',
  'ER_LOCK_WAIT_TIMEOUT',
  'ER_LOCK_DEADLOCK',
]);

export const hasMysqlConfig = databaseConfig.hasMysqlConfig;
export const hasPostgresConfig = databaseConfig.hasPostgresConfig;

export const isMysqlActive = () => databaseConfig.hasMysqlConfig && !global._mysqlUnavailable;
export const isPostgresActive = () => databaseConfig.hasPostgresConfig && !global._postgresUnavailable;

export function getActiveDatabaseDriver(): DatabaseDriver {
  if (isMysqlActive()) return 'mysql';
  if (isPostgresActive()) return 'postgres-url';
  return 'local-json';
}

export const getLastMysqlError = () => global._mysqlLastError ?? null;
export const getLastPostgresError = () => global._postgresLastError ?? global._mysqlLastError ?? null;

export function clearLastMysqlError(): void {
  global._mysqlLastError = undefined;
}

export function clearLastPostgresError(): void {
  global._postgresLastError = undefined;
}

export function sanitizeDbErrorMessage(err: unknown): string {
  const errObj = err && typeof err === 'object' ? (err as { message?: unknown; cause?: unknown }) : null;
  const causeMsg =
    errObj?.cause instanceof Error
      ? errObj.cause.message
      : errObj?.cause && typeof errObj.cause === 'object' && 'message' in errObj.cause
      ? String((errObj.cause as { message?: unknown }).message ?? '')
      : '';
  const baseMsg = err instanceof Error ? err.message : String(err ?? 'Unknown database error');
  const raw = causeMsg && baseMsg.startsWith('Failed query:') ? causeMsg : baseMsg;
  return raw
    .replace(/postgres(?:ql)?:\/\/[^@\s]+@/gi, 'postgresql://***@')
    .replace(/mysql2?:\/\/[^@\s]+@/gi, 'mysql://***@');
}

export const sanitizePgErrorMessage = sanitizeDbErrorMessage;

export function isTransientPgError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const errObj = error as { code?: unknown; message?: unknown; cause?: { code?: unknown; message?: unknown } };
  const code = String(errObj.code ?? errObj.cause?.code ?? '');
  if (TRANSIENT_PG_CODES.has(code)) return true;
  const msg = String(errObj.message ?? errObj.cause?.message ?? '').toLowerCase();
  return (
    msg.includes('connection terminated unexpectedly') ||
    msg.includes('connection timeout') ||
    msg.includes('timeout expired') ||
    msg.includes('the database system is starting up') ||
    msg.includes('sorry, too many clients') ||
    msg.includes('socket hang up')
  );
}

export function isTransientMysqlError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const errObj = error as { code?: unknown; message?: unknown };
  const code = String(errObj.code ?? '');
  if (TRANSIENT_MYSQL_CODES.has(code)) return true;
  const msg = String(errObj.message ?? '').toLowerCase();
  return (
    msg.includes('connection lost') ||
    msg.includes('connect etimedout') ||
    msg.includes('too many connections') ||
    msg.includes('server has gone away') ||
    msg.includes('closed state') ||
    msg.includes('packets out of order') ||
    msg.includes('broken pipe')
  );
}

function shouldFallbackOnDbError(reason: unknown, message: string): boolean {
  if (!databaseConfig.strict) {
    return true;
  }
  const errObj = reason && typeof reason === 'object' ? (reason as { code?: unknown; cause?: { code?: unknown } }) : null;
  const code = String(errObj?.code ?? errObj?.cause?.code ?? '');
  return (
    reason instanceof TypeError ||
    code === 'ECONNREFUSED' ||
    code === 'ENOTFOUND' ||
    code === 'EAI_AGAIN' ||
    code === 'ETIMEDOUT' ||
    code === 'EHOSTUNREACH' ||
    code === 'ENETUNREACH' ||
    code === 'ERR_INVALID_URL' ||
    /getaddrinfo\s+ENOTFOUND|ECONNREFUSED|EAI_AGAIN|ETIMEDOUT|EHOSTUNREACH|invalid url/i.test(message)
  );
}

export function markMysqlUnavailable(reason?: unknown): void {
  const message = sanitizeDbErrorMessage(reason);
  global._mysqlLastError = message;

  if (!databaseConfig.strict || shouldFallbackOnDbError(reason, message)) {
    if (!global._mysqlUnavailable) {
      console.warn(
        'MySQL unreachable or query failed — falling back to split local JSON files in data/.',
        message
      );
    }
    global._mysqlUnavailable = true;
  } else {
    console.error('MySQL strict error:', message);
  }
}

export function markPostgresUnavailable(reason?: unknown): void {
  const message = sanitizeDbErrorMessage(reason);
  global._postgresLastError = message;

  if (!databaseConfig.strict || shouldFallbackOnDbError(reason, message)) {
    if (!global._postgresUnavailable) {
      console.warn(
        'External PostgreSQL unreachable or query failed — falling back to split local JSON files in data/.',
        message
      );
    }
    global._postgresUnavailable = true;
  } else {
    console.error('External PostgreSQL strict error:', message);
  }
}

export async function withPgRetry<T>(
  operation: () => Promise<T>,
  attempts = 2,
  baseDelayMs = 400
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const result = await operation();
      global._postgresLastError = undefined;
      return result;
    } catch (error) {
      lastError = error;
      global._postgresLastError = sanitizeDbErrorMessage(error);
      if (attempt < attempts && isTransientPgError(error)) {
        await new Promise((resolve) => setTimeout(resolve, baseDelayMs * attempt));
        continue;
      }
      throw error;
    }
  }
  throw lastError;
}

export async function withMysqlRetry<T>(
  operation: () => Promise<T>,
  attempts = 2,
  baseDelayMs = 300
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const result = await operation();
      global._mysqlLastError = undefined;
      return result;
    } catch (error) {
      lastError = error;
      global._mysqlLastError = sanitizeDbErrorMessage(error);
      if (attempt < attempts && isTransientMysqlError(error)) {
        await new Promise((resolve) => setTimeout(resolve, baseDelayMs * attempt));
        continue;
      }
      throw error;
    }
  }
  throw lastError;
}

export function getMysqlTargetCandidates(): MysqlTarget[] {
  const { host, port } = databaseConfig.mysql;
  if (host.startsWith('/')) {
    return [{ socketPath: host }];
  }

  const normalized = host.trim().toLowerCase();
  const isLocal = normalized === '' || normalized === 'localhost' || normalized === '127.0.0.1' || normalized === '::1';
  if (!isLocal) {
    return [{ host, port }];
  }

  const candidates: MysqlTarget[] = [];
  const seen = new Set<string>();
  const addHost = (h: string) => {
    const key = `tcp:${h}:${port}`;
    if (!seen.has(key)) {
      seen.add(key);
      candidates.push({ host: h, port });
    }
  };

  addHost(host || 'localhost');
  addHost('127.0.0.1');
  addHost('localhost');

  for (const sockPath of LOCAL_MYSQL_SOCKET_CANDIDATES) {
    try {
      if (fs.existsSync(sockPath)) {
        candidates.push({ socketPath: sockPath });
      }
    } catch {
      // Ignore socket stat errors
    }
  }

  return candidates;
}

export function createMysqlPoolForTarget(target: MysqlTarget, includeDatabase = true, limit?: number): MysqlPool {
  const { database, user, password, ssl, connectionLimit, connectTimeout } = databaseConfig.mysql;
  return mysql.createPool({
    ...(target.socketPath ? { socketPath: target.socketPath } : { host: target.host, port: target.port }),
    ...(includeDatabase ? { database } : {}),
    user,
    password,
    ...(ssl && !target.socketPath ? { ssl } : {}),
    charset: 'utf8mb4',
    waitForConnections: true,
    connectionLimit: limit ?? connectionLimit,
    connectTimeout,
    enableKeepAlive: true,
    keepAliveInitialDelay: 10000,
  });
}

export function setResolvedMysqlTarget(target: MysqlTarget): MysqlPool {
  if (global._mysqlPool) {
    void global._mysqlPool.end().catch(() => undefined);
    global._mysqlPool = undefined;
  }
  global._mysqlResolvedTarget = target;
  global._mysqlPool = createMysqlPoolForTarget(target, true);
  return global._mysqlPool;
}

export function getMysqlPool(includeDatabase = true): MysqlPool {
  const defaultTarget =
    global._mysqlResolvedTarget ??
    (databaseConfig.mysql.host.startsWith('/')
      ? { socketPath: databaseConfig.mysql.host }
      : { host: databaseConfig.mysql.host, port: databaseConfig.mysql.port });

  if (!includeDatabase) {
    return createMysqlPoolForTarget(defaultTarget, false, 2);
  }

  if (!global._mysqlPool) {
    global._mysqlPool = createMysqlPoolForTarget(defaultTarget, true);
  }
  return global._mysqlPool;
}

export function createPool(): Pool {
  if (!hasPostgresConfig) {
    throw new Error('Konfigurasi PostgreSQL eksternal belum diatur.');
  }
  if (!global._postgresPool) {
    const pgCfg = databaseConfig.postgres;
    if (pgCfg.databaseUrl) {
      const parsed = new URL(pgCfg.databaseUrl);
      global._postgresPool = new Pool({
        host: parsed.hostname,
        port: parsed.port ? Number(parsed.port) || 5432 : 5432,
        database: parsed.pathname.replace(/^\/+/, '') || 'postgres',
        user: decodeURIComponent(parsed.username || ''),
        password: decodeURIComponent(parsed.password || ''),
        ...(pgCfg.ssl ? { ssl: pgCfg.ssl } : {}),
        max: pgCfg.maxPoolConnections,
        connectionTimeoutMillis: pgCfg.connectionTimeoutMillis,
        idleTimeoutMillis: pgCfg.idleTimeoutMillis,
        keepAlive: pgCfg.keepAlive,
        keepAliveInitialDelayMillis: pgCfg.keepAliveInitialDelayMillis,
      });
    } else {
      global._postgresPool = new Pool({
        host: pgCfg.sqlHost,
        port: pgCfg.sqlPort,
        database: pgCfg.sqlDbName,
        user: pgCfg.sqlUser,
        password: pgCfg.sqlPassword,
        ...(pgCfg.ssl ? { ssl: pgCfg.ssl } : {}),
        max: pgCfg.maxPoolConnections,
        connectionTimeoutMillis: pgCfg.connectionTimeoutMillis,
        idleTimeoutMillis: pgCfg.idleTimeoutMillis,
        keepAlive: pgCfg.keepAlive,
        keepAliveInitialDelayMillis: pgCfg.keepAliveInitialDelayMillis,
      });
    }
  }
  return global._postgresPool;
}

export function getPostgresDb(): NodePgDatabase<typeof schema> {
  if (!hasPostgresConfig) {
    return drizzle.mock({ schema });
  }
  if (!global._postgresDb) {
    global._postgresDb = drizzle(createPool(), { schema });
  }
  return global._postgresDb;
}

export const db: NodePgDatabase<typeof schema> = new Proxy({} as NodePgDatabase<typeof schema>, {
  get(_target, prop, receiver) {
    const active = getPostgresDb();
    const val = Reflect.get(active, prop, receiver);
    return typeof val === 'function' ? val.bind(active) : val;
  },
});

export async function checkMysqlHealth(): Promise<{ connected: boolean; error?: string }> {
  if (!databaseConfig.hasMysqlConfig) {
    return { connected: false };
  }
  try {
    const pool = getMysqlPool(true);
    await pool.query('SELECT 1');
    clearLastMysqlError();
    return { connected: true };
  } catch (error) {
    const msg = sanitizeDbErrorMessage(error);
    global._mysqlLastError = msg;
    return { connected: false, error: msg };
  }
}

export async function checkPostgresHealth(): Promise<{ connected: boolean; error?: string }> {
  if (!databaseConfig.hasPostgresConfig) {
    return { connected: false };
  }
  try {
    const pool = createPool();
    await pool.query('SELECT 1');
    clearLastPostgresError();
    return { connected: true };
  } catch (error) {
    const msg = sanitizeDbErrorMessage(error);
    global._postgresLastError = msg;
    return { connected: false, error: msg };
  }
}
