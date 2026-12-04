import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { appConfig } from '../config/app.ts';
import { findStudentById } from '../db/repository.ts';
import type { AuthUser } from '../shared/types.ts';

const SESSION_SECRET = appConfig.sessionSecret;
const SESSION_TTL_MS = appConfig.sessionTtlMs;

interface SessionPayload {
  user: AuthUser;
  exp: number;
}

export interface AuthRequest extends Request {
  authUser?: AuthUser;
}

export function signSessionToken(user: AuthUser): string {
  const payload: SessionPayload = {
    user,
    exp: Date.now() + SESSION_TTL_MS,
  };
  const encoded = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

async function verifySessionToken(token: string): Promise<AuthUser | null> {
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0) return null;
  const encoded = token.slice(0, dotIdx);
  const sig = token.slice(dotIdx + 1);
  if (!encoded || !sig || sig.includes('.')) return null;

  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');

  const sigBuf = Buffer.from(sig);
  const expectedBuf = Buffer.from(expectedSig);
  if (
    sigBuf.length !== expectedBuf.length ||
    !crypto.timingSafeEqual(sigBuf, expectedBuf)
  ) {
    return null;
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf-8')
    ) as SessionPayload;
    if (!parsed || typeof parsed.exp !== 'number' || parsed.exp < Date.now()) {
      return null;
    }
    if (!parsed.user || (parsed.user.role !== 'admin' && parsed.user.role !== 'siswa')) {
      return null;
    }
    if (parsed.user.role === 'siswa' && parsed.user.studentId) {
      const student = await findStudentById(parsed.user.studentId);
      if (!student) return null;
    }
    return parsed.user;
  } catch {
    return null;
  }
}

async function resolveAuthUser(req: Request): Promise<AuthUser | null> {
  const header = req.headers.authorization;
  if (typeof header !== 'string' || !header.startsWith('Bearer ')) {
    return null;
  }
  const token = header.slice('Bearer '.length).trim();
  if (!token) return null;

  return verifySessionToken(token);
}

export async function requireAuth(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = await resolveAuthUser(req);
    if (!user) {
      res.status(401).json({
        error: 'Sesi tidak valid atau telah berakhir. Silakan login kembali.',
      });
      return;
    }
    req.authUser = user;
    next();
  } catch (error) {
    console.error('Auth middleware error:', error);
    res.status(500).json({ error: 'Terjadi kesalahan saat memverifikasi sesi.' });
  }
}

export async function requireAdmin(
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const user = await resolveAuthUser(req);
    if (!user) {
      res.status(401).json({
        error: 'Sesi tidak valid atau telah berakhir. Silakan login kembali.',
      });
      return;
    }
    if (user.role !== 'admin') {
      res.status(403).json({
        error:
          'Akses ditolak. Akun siswa tidak diperbolehkan menghapus atau mengubah data yang sudah tersimpan.',
      });
      return;
    }
    req.authUser = user;
    next();
  } catch (error) {
    console.error('Admin middleware error:', error);
    res.status(500).json({ error: 'Terjadi kesalahan saat memverifikasi hak akses.' });
  }
}

export function getRequestUser(req: AuthRequest): AuthUser {
  if (!req.authUser) {
    throw new Error('Authenticated user missing from request context.');
  }
  return req.authUser;
}
