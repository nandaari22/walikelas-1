import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export type AppRunMode = 'localhost' | 'hosting';

export function isRealEnvValue(value: string | undefined): value is string {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed) return false;
  if (trimmed === '<redacted>') return false;
  if (/^MY_[A-Z0-9_]+$/i.test(trimmed)) return false;
  return true;
}

export function readEnv(key: string): string {
  const val = process.env[key];
  return isRealEnvValue(val) ? val.trim() : '';
}

function normalizeAppUrl(raw: string, port: number): string {
  if (!raw) return `http://localhost:${port}`;
  const withScheme = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
  return withScheme.replace(/\/+$/, '');
}

function resolveAllowedOrigins(appUrl: string): string[] {
  const origins = new Set<string>();
  const addOriginVariants = (rawUrl: string) => {
    try {
      const parsed = new URL(rawUrl);
      origins.add(parsed.origin);
      if (parsed.hostname.startsWith('www.')) {
        origins.add(`${parsed.protocol}//${parsed.hostname.slice(4)}${parsed.port ? `:${parsed.port}` : ''}`);
      } else if (
        parsed.hostname !== 'localhost' &&
        parsed.hostname !== '127.0.0.1' &&
        parsed.hostname.includes('.')
      ) {
        origins.add(`${parsed.protocol}//www.${parsed.hostname}${parsed.port ? `:${parsed.port}` : ''}`);
      }
    } catch {
      // Ignore invalid origin
    }
  };

  addOriginVariants(appUrl);
  const extraCors = readEnv('CORS_ORIGINS');
  if (extraCors) {
    for (const part of extraCors.split(',')) {
      const trimmed = part.trim();
      if (trimmed) {
        addOriginVariants(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
      }
    }
  }
  return Array.from(origins);
}

function detectAppMode(resolvedAppUrl: string): AppRunMode {
  const explicit = readEnv('APP_MODE').toLowerCase();
  if (explicit === 'localhost' || explicit === 'local') return 'localhost';
  if (explicit === 'hosting' || explicit === 'production') return 'hosting';

  if (process.env.NODE_ENV === 'production') {
    return 'hosting';
  }

  if (
    resolvedAppUrl &&
    !/^https?:\/\/(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?/i.test(resolvedAppUrl)
  ) {
    return 'hosting';
  }

  if (readEnv('K_SERVICE') || readEnv('RAILWAY_ENVIRONMENT') || readEnv('RENDER')) {
    return 'hosting';
  }

  return 'localhost';
}

function resolveSessionSecret(dataDir: string): string {
  const raw = readEnv('SESSION_SECRET');
  if (raw) return raw;

  const secretFile = path.join(dataDir, '.session_secret');
  try {
    if (fs.existsSync(secretFile)) {
      const existing = fs.readFileSync(secretFile, 'utf-8').trim();
      if (existing.length >= 32) return existing;
    }
    fs.mkdirSync(dataDir, { recursive: true });
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(secretFile, generated, { mode: 0o600 });
    return generated;
  } catch {
    return crypto.randomBytes(32).toString('hex');
  }
}

function parseCliPort(argv: string[]): number {
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--port=')) {
      const val = Number(arg.slice(7));
      if (Number.isInteger(val) && val > 0 && val <= 65535) return val;
    } else if (arg === '--port' && i + 1 < argv.length) {
      const val = Number(argv[i + 1]);
      if (Number.isInteger(val) && val > 0 && val <= 65535) return val;
    }
  }
  return 0;
}

const port = parseCliPort(process.argv) || Number(readEnv('PORT')) || 3000;
const rawAppUrl = readEnv('APP_URL') || readEnv('BASE_URL') || readEnv('DOMAIN');
const appUrl = normalizeAppUrl(rawAppUrl, port);
const mode = detectAppMode(appUrl);
const rootDir = process.cwd();
const dataDir = path.resolve(rootDir, 'data');
const uploadDir = path.join(dataDir, 'uploads');
const distCandidate = path.resolve(rootDir, 'dist');
const publicBuildCandidate = path.resolve(rootDir, 'public_build');
const distDir = fs.existsSync(path.join(distCandidate, 'index.html'))
  ? distCandidate
  : fs.existsSync(path.join(publicBuildCandidate, 'index.html'))
  ? publicBuildCandidate
  : distCandidate;
const hasDistBuild = fs.existsSync(path.join(distDir, 'index.html'));

const runningViaTsx =
  process.execArgv.some((arg) => arg.toLowerCase().includes('tsx')) ||
  process.argv.some((arg) => arg.toLowerCase().includes('tsx'));
const isDevRuntime =
  process.env.npm_lifecycle_event === 'dev' || runningViaTsx;
const isProduction = process.env.NODE_ENV === 'production' || !isDevRuntime;
const sessionSecret = resolveSessionSecret(dataDir);
const adminPasscode = readEnv('ADMIN_PASSCODE');
const allowedOrigins = resolveAllowedOrigins(appUrl);

export const appConfig = {
  mode,
  isProduction,
  isDevRuntime,
  port,
  host: '0.0.0.0' as const,
  appUrl,
  allowedOrigins,
  sessionSecret,
  sessionTtlMs: 24 * 60 * 60 * 1000,
  adminPasscode,
  dataDir,
  uploadDir,
  distDir,
  serveStaticDist: !isDevRuntime && hasDistBuild,
} as const;
