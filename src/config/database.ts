import fs from 'fs';
import path from 'path';
import { appConfig, readEnv } from './app.ts';

export type DatabaseDriver = 'mysql' | 'postgres-url' | 'local-json';
export type ExplicitDbDriver = 'auto' | 'mysql' | 'postgres' | 'json';

function parseMysqlHostAndPort(rawHost: string, explicitPort: string): { host: string; port: number } {
  const rawPortNum = Number(explicitPort);
  const portFromEnv =
    Number.isInteger(rawPortNum) && rawPortNum > 0 && rawPortNum !== 5432 ? rawPortNum : NaN;
  const trimmed = rawHost.trim();

  if (!trimmed || trimmed.startsWith('/')) {
    return {
      host: trimmed,
      port: Number.isInteger(portFromEnv) ? portFromEnv : 3306,
    };
  }

  const ipv6Match = /^\[([^\]]+)\](?::(\d+))?$/.exec(trimmed);
  if (ipv6Match) {
    const parsedPort = ipv6Match[2] ? Number(ipv6Match[2]) : NaN;
    return {
      host: ipv6Match[1],
      port: Number.isInteger(portFromEnv)
        ? portFromEnv
        : Number.isInteger(parsedPort) && parsedPort > 0
        ? parsedPort
        : 3306,
    };
  }

  const colonIdx = trimmed.lastIndexOf(':');
  if (colonIdx > 0 && trimmed.indexOf(':') === colonIdx) {
    const hostPart = trimmed.slice(0, colonIdx).trim();
    const portPart = Number(trimmed.slice(colonIdx + 1).trim());
    if (hostPart && Number.isInteger(portPart) && portPart > 0 && portPart <= 65535) {
      return {
        host: hostPart,
        port: Number.isInteger(portFromEnv) ? portFromEnv : portPart,
      };
    }
  }

  return {
    host: trimmed,
    port: Number.isInteger(portFromEnv) ? portFromEnv : 3306,
  };
}

function parsePgHostAndPort(rawHost: string, explicitPort: string): { host: string; port: number } {
  const rawPortNum = Number(explicitPort);
  const portFromEnv =
    Number.isInteger(rawPortNum) && rawPortNum > 0 && rawPortNum !== 3306 ? rawPortNum : NaN;
  const trimmed = rawHost.trim();

  if (!trimmed || trimmed.startsWith('/')) {
    return {
      host: trimmed,
      port: Number.isInteger(portFromEnv) ? portFromEnv : 5432,
    };
  }

  const ipv6Match = /^\[([^\]]+)\](?::(\d+))?$/.exec(trimmed);
  if (ipv6Match) {
    const parsedPort = ipv6Match[2] ? Number(ipv6Match[2]) : NaN;
    return {
      host: ipv6Match[1],
      port: Number.isInteger(portFromEnv)
        ? portFromEnv
        : Number.isInteger(parsedPort) && parsedPort > 0
        ? parsedPort
        : 5432,
    };
  }

  const colonIdx = trimmed.lastIndexOf(':');
  if (colonIdx > 0 && trimmed.indexOf(':') === colonIdx) {
    const hostPart = trimmed.slice(0, colonIdx).trim();
    const portPart = Number(trimmed.slice(colonIdx + 1).trim());
    if (hostPart && Number.isInteger(portPart) && portPart > 0 && portPart <= 65535) {
      return {
        host: hostPart,
        port: Number.isInteger(portFromEnv) ? portFromEnv : portPart,
      };
    }
  }

  return {
    host: trimmed,
    port: Number.isInteger(portFromEnv) ? portFromEnv : 5432,
  };
}

function isLocalHost(host: string): boolean {
  const normalized = host.trim().toLowerCase();
  return (
    normalized === '' ||
    normalized === 'localhost' ||
    normalized === '127.0.0.1' ||
    normalized === '::1' ||
    normalized.startsWith('/')
  );
}

function stripWrappingQuotes(raw: string): string {
  const trimmed = raw.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function tryParseUrlWithRecovery(rawUrl: string): URL | null {
  const cleaned = stripWrappingQuotes(rawUrl);
  if (!cleaned) return null;

  const safeEncode = (part: string) => {
    try {
      return encodeURIComponent(decodeURIComponent(part));
    } catch {
      return encodeURIComponent(part);
    }
  };

  // In DB connection URIs, '#' or '@' before the path '/' / '?' is almost always part of the password.
  const match = /^([a-z0-9+.-]+:\/\/)([^/?]+)(\/[^?]*)?(\?.*)?$/i.exec(cleaned);
  if (match) {
    const [, scheme, authority, pathPart = '', queryPart = ''] = match;
    const atIdx = authority.lastIndexOf('@');
    if (atIdx > 0) {
      const userInfo = authority.slice(0, atIdx);
      const hostPort = authority.slice(atIdx + 1);
      if (/[#@[\]\s]/.test(userInfo)) {
        const colonIdx = userInfo.indexOf(':');
        const encodedUserInfo =
          colonIdx >= 0
            ? `${safeEncode(userInfo.slice(0, colonIdx))}:${safeEncode(userInfo.slice(colonIdx + 1))}`
            : safeEncode(userInfo);
        try {
          return new URL(`${scheme}${encodedUserInfo}@${hostPort}${pathPart}${queryPart}`);
        } catch {
          return null;
        }
      }
    }
  }

  try {
    return new URL(cleaned);
  } catch {
    return null;
  }
}

function isPlaceholderHost(host: string): boolean {
  const normalized = host.trim().toLowerCase();
  if (!normalized) return true;
  return (
    normalized === 'host' ||
    normalized === 'hostname' ||
    normalized === 'db_host' ||
    normalized === 'db-host' ||
    normalized === 'your-host' ||
    normalized === 'your-db-host' ||
    normalized === 'placeholder' ||
    normalized === 'example.com' ||
    normalized === 'example.org' ||
    normalized === 'example.net' ||
    normalized.endsWith('.example') ||
    normalized.endsWith('.example.com') ||
    normalized.endsWith('.example.org') ||
    normalized.endsWith('.example.net') ||
    normalized.endsWith('.example.internal') ||
    /^my_[a-z0-9_]+$/i.test(normalized)
  );
}

function resolveSslCaContent(sslCaPathOrPem: string): string | undefined {
  const trimmed = sslCaPathOrPem.trim();
  if (!trimmed) return undefined;
  if (trimmed.includes('BEGIN CERTIFICATE')) {
    return trimmed;
  }
  try {
    const resolved = path.isAbsolute(trimmed) ? trimmed : path.resolve(process.cwd(), trimmed);
    if (fs.existsSync(resolved)) {
      return fs.readFileSync(resolved, 'utf-8');
    }
  } catch {
    // Ignore file read error
  }
  return undefined;
}

function resolveMysqlSsl(sslModeEnv: string, sslCaEnv: string, host: string): false | { rejectUnauthorized: boolean; ca?: string } {
  const mode = sslModeEnv.trim().toLowerCase();
  const caContent = resolveSslCaContent(sslCaEnv);
  if (mode === 'false' || mode === '0' || mode === 'no' || mode === 'disable') {
    return false;
  }
  const enabled =
    ['1', 'true', 'yes', 'require', 'verify', 'verify-full', 'verify-ca'].includes(mode) ||
    Boolean(sslCaEnv.trim());
  if (!enabled) {
    return false;
  }
  const verifyServer = ['verify', 'verify-full', 'verify-ca'].includes(mode) && Boolean(caContent);
  if (!isLocalHost(host) || enabled) {
    return {
      rejectUnauthorized: verifyServer,
      ...(caContent ? { ca: caContent } : {}),
    };
  }
  return false;
}

function resolvePostgresUrl(
  rawUrl: string,
  sslModeEnv: string,
  sslCaEnv: string
): {
  cleanUrl: string;
  ssl: false | { rejectUnauthorized: boolean; ca?: string };
} {
  const cleaned = stripWrappingQuotes(rawUrl);
  if (!/^postgres(ql)?:\/\//i.test(cleaned)) {
    return { cleanUrl: '', ssl: false };
  }

  const caContent = resolveSslCaContent(sslCaEnv);
  const parsed = tryParseUrlWithRecovery(cleaned);
  if (!parsed) {
    console.warn('Ignoring invalid PostgreSQL DATABASE_URL format; falling back if no PG host credentials are set.');
    return { cleanUrl: '', ssl: false };
  }

  if (isPlaceholderHost(parsed.hostname)) {
    return { cleanUrl: '', ssl: false };
  }

  const urlSslMode = (parsed.searchParams.get('sslmode') || '').toLowerCase();
  const effectiveSslMode = sslModeEnv || urlSslMode;
  const isLocal = isLocalHost(parsed.hostname);

  if (effectiveSslMode === 'disable' || effectiveSslMode === 'false') {
    parsed.searchParams.delete('sslmode');
    return { cleanUrl: parsed.toString(), ssl: false };
  }

  if (effectiveSslMode === 'verify-full' || effectiveSslMode === 'verify-ca' || effectiveSslMode === 'verify') {
    return {
      cleanUrl: parsed.toString(),
      ssl: { rejectUnauthorized: true, ...(caContent ? { ca: caContent } : {}) },
    };
  }

  const shouldUseSsl =
    !isLocal ||
    ['1', 'true', 'yes', 'require', 'prefer', 'allow', 'no-verify'].includes(effectiveSslMode) ||
    Boolean(caContent);

  if (shouldUseSsl) {
    if (parsed.searchParams.has('sslmode')) {
      parsed.searchParams.delete('sslmode');
    }
    return {
      cleanUrl: parsed.toString(),
      ssl: { rejectUnauthorized: false, ...(caContent ? { ca: caContent } : {}) },
    };
  }

  return { cleanUrl: parsed.toString(), ssl: false };
}

function parseMysqlUrl(rawUrl: string): {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
  sslMode: string;
} | null {
  const cleaned = stripWrappingQuotes(rawUrl);
  if (!/^mysql2?:\/\//i.test(cleaned)) return null;
  const parsed = tryParseUrlWithRecovery(cleaned);
  if (!parsed || isPlaceholderHost(parsed.hostname)) return null;
  const sslMode =
    parsed.searchParams.get('ssl-mode') ||
    parsed.searchParams.get('sslmode') ||
    parsed.searchParams.get('ssl') ||
    '';
  return {
    host: parsed.hostname,
    port: parsed.port ? Number(parsed.port) || 3306 : 3306,
    database: parsed.pathname.replace(/^\/+/, '') || 'ruangkelas',
    user: decodeURIComponent(parsed.username || 'root'),
    password: decodeURIComponent(parsed.password || ''),
    sslMode: sslMode.trim().toLowerCase(),
  };
}

function normalizeExplicitDriver(raw: string): ExplicitDbDriver {
  const val = raw.trim().toLowerCase();
  if (['json', 'local-json', 'standalone'].includes(val)) return 'json';
  if (['mysql', 'mysqli', 'pdo_mysql'].includes(val)) return 'mysql';
  if (['postgres', 'postgresql', 'pg', 'postgres-url'].includes(val)) return 'postgres';
  return 'auto';
}

function readPhpDatabaseDefaults(): {
  host: string;
  port: string;
  database: string;
  user: string;
  password: string;
  driver: string;
  ssl: string;
} {
  const empty = { host: '', port: '', database: '', user: '', password: '', driver: '', ssl: '' };
  try {
    const phpDbPath = path.resolve(process.cwd(), 'database.php');
    if (!fs.existsSync(phpDbPath)) return empty;
    const content = fs.readFileSync(phpDbPath, 'utf-8');
    const extractStr = (key: string): string => {
      const m = new RegExp(`'${key}'\\s*=>\\s*'([^']*)'`, 'i').exec(content);
      return m ? m[1].trim() : '';
    };
    const extractInt = (key: string): string => {
      const m = new RegExp(`'${key}'\\s*=>\\s*(\\d+)`, 'i').exec(content);
      return m ? m[1].trim() : '';
    };
    const extractBool = (key: string): string => {
      const m = new RegExp(`'${key}'\\s*=>\\s*(TRUE|FALSE|true|false)`, 'i').exec(content);
      return m && m[1].toLowerCase() === 'true' ? 'true' : '';
    };
    return {
      host: extractStr('hostname'),
      port: extractInt('port'),
      database: extractStr('database'),
      user: extractStr('username'),
      password: extractStr('password'),
      driver: extractStr('db_driver'),
      ssl: extractBool('encrypt'),
    };
  } catch {
    return empty;
  }
}

const phpDbDefaults = readPhpDatabaseDefaults();
const phpHasCustomCreds =
  (Boolean(phpDbDefaults.host) && !['localhost', '127.0.0.1', '::1'].includes(phpDbDefaults.host.toLowerCase())) ||
  (Boolean(phpDbDefaults.database) && phpDbDefaults.database !== 'ruangkelas') ||
  (Boolean(phpDbDefaults.user) && phpDbDefaults.user !== 'root') ||
  Boolean(phpDbDefaults.password) ||
  phpDbDefaults.driver.toLowerCase() === 'mysql';

const explicitDriver = normalizeExplicitDriver(readEnv('DB_DRIVER') || phpDbDefaults.driver);
const rawDatabaseUrl = readEnv('DATABASE_URL') || readEnv('MYSQL_URL');
const sslModeEnv = (readEnv('DB_SSL') || phpDbDefaults.ssl).toLowerCase();
const sslCaEnv = readEnv('DB_SSL_CA');
const strictDb = ['1', 'true', 'yes'].includes(readEnv('DB_STRICT').toLowerCase());

const rawDbHost = readEnv('DB_HOST') || readEnv('MYSQL_HOST') || (phpHasCustomCreds ? phpDbDefaults.host : '');
const rawDbPort = readEnv('DB_PORT') || readEnv('MYSQL_PORT') || (phpHasCustomCreds ? phpDbDefaults.port : '');
const rawDbName =
  readEnv('DB_NAME') ||
  readEnv('DB_DATABASE') ||
  readEnv('MYSQL_DATABASE') ||
  (phpHasCustomCreds ? phpDbDefaults.database : '');
const rawDbUser =
  readEnv('DB_USER') ||
  readEnv('DB_USERNAME') ||
  readEnv('MYSQL_USER') ||
  (phpHasCustomCreds ? phpDbDefaults.user : '');
const rawDbPass =
  readEnv('DB_PASS') ||
  readEnv('DB_PASSWORD') ||
  readEnv('MYSQL_PASSWORD') ||
  (phpHasCustomCreds ? phpDbDefaults.password : '');

// Optional PostgreSQL env vars (outside AI Studio Cloud SQL)
const rawPgHost =
  readEnv('PGHOST') ||
  readEnv('SQL_HOST') ||
  (explicitDriver === 'postgres' && rawDbPort !== '3306' ? rawDbHost : '');
const rawPgPort =
  readEnv('PGPORT') ||
  readEnv('SQL_PORT') ||
  (explicitDriver === 'postgres' && rawDbPort !== '3306' ? rawDbPort : '');
const rawPgDbName = readEnv('PGDATABASE') || readEnv('SQL_DB_NAME') || rawDbName;
const rawPgUser = readEnv('PGUSER') || readEnv('SQL_USER') || rawDbUser;
const rawPgPass = readEnv('PGPASSWORD') || readEnv('SQL_PASSWORD') || rawDbPass;

const parsedMysqlUrl = parseMysqlUrl(rawDatabaseUrl);
const mysqlParsedHost = parseMysqlHostAndPort(
  parsedMysqlUrl?.host || rawDbHost || '',
  parsedMysqlUrl ? String(parsedMysqlUrl.port) : rawDbPort
);
const mysqlDatabase = parsedMysqlUrl?.database || rawDbName || 'ruangkelas';
const mysqlUser = parsedMysqlUrl?.user || rawDbUser || 'root';
const mysqlPassword = parsedMysqlUrl ? parsedMysqlUrl.password : rawDbPass;
const mysqlSsl = resolveMysqlSsl(
  sslModeEnv || parsedMysqlUrl?.sslMode || '',
  sslCaEnv,
  mysqlParsedHost.host
);

const pgResolved = resolvePostgresUrl(rawDatabaseUrl, sslModeEnv, sslCaEnv);
const pgParsedHost = parsePgHostAndPort(rawPgHost, rawPgPort);
const pgHasHostCreds =
  !isPlaceholderHost(pgParsedHost.host) &&
  Boolean(rawPgDbName) &&
  Boolean(rawPgUser);

const hasMysqlHostingCreds =
  Boolean(rawDbName && rawDbUser) &&
  (rawDbName !== 'ruangkelas' || rawDbUser !== 'root' || Boolean(rawDbPass) || appConfig.mode === 'hosting');

const hasMysqlEnvParams =
  Boolean(parsedMysqlUrl) ||
  Boolean(rawDbHost && !isPlaceholderHost(rawDbHost)) ||
  hasMysqlHostingCreds ||
  phpHasCustomCreds;

const hasPostgresConfig =
  explicitDriver !== 'json' &&
  explicitDriver !== 'mysql' &&
  (Boolean(pgResolved.cleanUrl) || (explicitDriver === 'postgres' && pgHasHostCreds));

const hasMysqlConfig =
  explicitDriver !== 'json' &&
  explicitDriver !== 'postgres' &&
  (explicitDriver === 'mysql' ? Boolean(mysqlParsedHost.host || 'localhost') : hasMysqlEnvParams && !pgResolved.cleanUrl);

let driver: DatabaseDriver = 'local-json';
if (explicitDriver === 'json') {
  driver = 'local-json';
} else if (explicitDriver === 'postgres' && hasPostgresConfig) {
  driver = 'postgres-url';
} else if (explicitDriver === 'mysql' || (explicitDriver === 'auto' && hasMysqlConfig && !hasPostgresConfig)) {
  driver = 'mysql';
} else if (explicitDriver === 'auto' && hasPostgresConfig) {
  driver = 'postgres-url';
}

export const databaseConfig = {
  driver,
  explicitDriver,
  strict: strictDb,
  hasMysqlConfig: driver === 'mysql',
  hasPostgresConfig: driver === 'postgres-url',
  localhost: {
    jsonPath: path.join(appConfig.dataDir, 'db.json'),
    kelasSiswaPath: path.join(appConfig.dataDir, 'kelas_siswa.json'),
    pengaturanPath: path.join(appConfig.dataDir, 'pengaturan.json'),
    adminPath: path.join(appConfig.dataDir, 'admin.json'),
    siswaPath: path.join(appConfig.dataDir, 'siswa.json'),
    kasKelasPath: path.join(appConfig.dataDir, 'kas_kelas.json'),
    memasukanPath: path.join(appConfig.dataDir, 'memasukan.json'),
    pengeluaranPath: path.join(appConfig.dataDir, 'pengeluaran.json'),
    tagihanPath: path.join(appConfig.dataDir, 'tagihan.json'),
    absensiPath: path.join(appConfig.dataDir, 'absensi.json'),
    detailBulanPath: path.join(appConfig.dataDir, 'detail_bulan.json'),
    hapusPemasukanPath: path.join(appConfig.dataDir, 'hapus_pemasukan.json'),
    hapusPengeluaranPath: path.join(appConfig.dataDir, 'hapus_pengeluaran.json'),
    hapusSiswaPath: path.join(appConfig.dataDir, 'hapus_siswa.json'),
    hapusUserPath: path.join(appConfig.dataDir, 'hapus_user.json'),
    authSessionsPath: path.join(appConfig.dataDir, 'auth_sessions.json'),
  },
  mysql: {
    host: mysqlParsedHost.host || 'localhost',
    port: mysqlParsedHost.port,
    database: mysqlDatabase,
    user: mysqlUser,
    password: mysqlPassword,
    ssl: mysqlSsl,
    connectionLimit: 10,
    connectTimeout: 8000,
  },
  postgres: {
    sqlHost: pgParsedHost.host,
    sqlPort: pgParsedHost.port,
    sqlDbName: rawPgDbName,
    sqlUser: rawPgUser,
    sqlPassword: rawPgPass,
    sqlAdminUser: readEnv('SQL_ADMIN_USER') || rawPgUser,
    sqlAdminPassword: readEnv('SQL_ADMIN_PASSWORD') || rawPgPass,
    databaseUrl: pgResolved.cleanUrl,
    ssl: pgResolved.ssl,
    maxPoolConnections: 10,
    connectionTimeoutMillis: 8000,
    idleTimeoutMillis: 20000,
    keepAlive: true,
    keepAliveInitialDelayMillis: 10000,
  },
} as const;
