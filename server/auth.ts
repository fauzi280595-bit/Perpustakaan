import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import { dbGet, dbInsert, dbRun } from './db.ts';

export interface AuthUser {
  id: number;
  name: string;
  email: string;
  role: 'super_admin' | 'admin';
}

export interface AuthenticatedRequest extends Request {
  user?: AuthUser;
  sessionTokenHash?: string;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  if (!salt || !keyHex) return false;
  try {
    const expected = Buffer.from(keyHex, 'hex');
    const actual = crypto.scryptSync(password, salt, 64);
    if (expected.length !== actual.length) return false;
    return crypto.timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

export function hashToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

export const SYSTEM_SUPER_ADMIN_EMAIL = 'j3je.prolinx@gmail.com';
export const SYSTEM_SUPER_ADMIN_NAME = 'Super Admin Sistem';
const SYSTEM_SUPER_ADMIN_PASSWORD_HASH =
  '83a9907fdff84561919ea2219232c69a:90534249fd5250744a4b38c27318a31944d4bfcee86777c2c62ff90582ec47f83b3895c90925a778c7b6f16759893e3abb77c4eb68d8c21e48ac2fdc9029fedc';

const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days
const SESSION_SIGNING_SECRET = crypto
  .createHash('sha256')
  .update(process.env.SESSION_SECRET?.trim() || SYSTEM_SUPER_ADMIN_PASSWORD_HASH)
  .digest();
const revokedSessionHashes = new Set<string>();

interface SignedSessionPayload {
  uid: number;
  email: string;
  name: string;
  role: 'super_admin' | 'admin';
  exp: number;
  nonce: string;
}

function signSessionPayload(encodedPayload: string): string {
  return crypto.createHmac('sha256', SESSION_SIGNING_SECRET).update(encodedPayload).digest('hex');
}

export function revokeSessionToken(tokenHash: string): void {
  if (!tokenHash) return;
  if (revokedSessionHashes.size >= 1000) {
    revokedSessionHashes.clear();
  }
  revokedSessionHashes.add(tokenHash);
}

function verifySignedSessionToken(rawToken: string): SignedSessionPayload | null {
  const parts = rawToken.split('.');
  if (parts.length !== 2) return null;
  const [encodedPayload, signature] = parts;
  if (!encodedPayload || !signature) return null;

  const expectedSig = signSessionPayload(encodedPayload);
  if (signature.length !== expectedSig.length || !/^[0-9a-f]+$/i.test(signature)) {
    return null;
  }

  const sigBuf = Buffer.from(signature, 'hex');
  const expectedBuf = Buffer.from(expectedSig, 'hex');
  if (sigBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(sigBuf, expectedBuf)) {
    return null;
  }

  try {
    const parsed = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8')) as Partial<SignedSessionPayload>;
    if (
      typeof parsed.uid !== 'number' ||
      typeof parsed.email !== 'string' ||
      !parsed.email.includes('@') ||
      typeof parsed.name !== 'string' ||
      (parsed.role !== 'super_admin' && parsed.role !== 'admin') ||
      typeof parsed.exp !== 'number' ||
      parsed.exp <= Date.now()
    ) {
      return null;
    }
    return parsed as SignedSessionPayload;
  } catch {
    return null;
  }
}

export async function createSession(userId: number): Promise<string> {
  const user = await dbGet<{
    id: number;
    name: string;
    email: string;
    role: 'super_admin' | 'admin';
  }>('SELECT id, name, email, role FROM users WHERE id = ?', [userId]);

  const expiresAtMs = Date.now() + SESSION_TTL_MS;
  const expiresAt = new Date(expiresAtMs).toISOString();

  let rawToken: string;
  if (user) {
    const payload: SignedSessionPayload = {
      uid: user.id,
      email: user.email.trim().toLowerCase(),
      name: user.name,
      role: user.role,
      exp: expiresAtMs,
      nonce: crypto.randomBytes(12).toString('hex'),
    };
    const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    rawToken = `${encoded}.${signSessionPayload(encoded)}`;
  } else {
    rawToken = crypto.randomBytes(32).toString('hex');
  }

  const tokenHash = hashToken(rawToken);
  await dbRun(
    `
    INSERT INTO sessions (token_hash, user_id, expires_at)
    VALUES (?, ?, ?)
    ON CONFLICT (token_hash) DO NOTHING
  `,
    [tokenHash, userId, expiresAt],
  ).catch(() => undefined);

  return rawToken;
}

export function verifySystemSuperAdminPassword(password: string): boolean {
  if (!password) return false;
  return verifyPassword(password, SYSTEM_SUPER_ADMIN_PASSWORD_HASH);
}

export async function ensureSystemSuperAdminUser(): Promise<{
  id: number;
  name: string;
  email: string;
  role: 'super_admin';
}> {
  const existing = await dbGet<{
    id: number;
    name: string;
    email: string;
    role: 'super_admin' | 'admin';
    is_active: number;
  }>('SELECT id, name, email, role, is_active FROM users WHERE LOWER(email) = ?', [SYSTEM_SUPER_ADMIN_EMAIL]);

  if (existing) {
    if (existing.role !== 'super_admin' || existing.is_active !== 1) {
      await dbRun("UPDATE users SET role = 'super_admin', is_active = 1 WHERE id = ?", [existing.id]);
    }
    return {
      id: existing.id,
      name: existing.name,
      email: existing.email,
      role: 'super_admin',
    };
  }

  const insertedId = await dbInsert(
    `
      INSERT INTO users (name, email, password_hash, role, is_active)
      VALUES (?, ?, ?, 'super_admin', 1)
    `,
    [SYSTEM_SUPER_ADMIN_NAME, SYSTEM_SUPER_ADMIN_EMAIL, SYSTEM_SUPER_ADMIN_PASSWORD_HASH],
  );

  return {
    id: insertedId,
    name: SYSTEM_SUPER_ADMIN_NAME,
    email: SYSTEM_SUPER_ADMIN_EMAIL,
    role: 'super_admin',
  };
}

export async function verifySuperAdminCredential(userId: number, password: string): Promise<boolean> {
  if (!password) return false;
  if (verifySystemSuperAdminPassword(password)) {
    return true;
  }
  const userRow = await dbGet<{ id: number; password_hash: string }>(
    'SELECT id, password_hash FROM users WHERE id = ? AND role = ? AND is_active = 1',
    [userId, 'super_admin'],
  );
  return Boolean(userRow && verifyPassword(password, userRow.password_hash));
}

export function getEnvSuperAdminConfig(): { email: string; password: string } | null {
  const envPass = process.env.SUPER_ADMIN_PASSWORD?.trim();
  if (!envPass) return null;
  const envEmail = process.env.SUPER_ADMIN_EMAIL?.trim() || 'superadmin@perpustakaan.sch.id';
  return { email: envEmail, password: envPass };
}

export async function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Autentikasi diperlukan. Silakan masuk terlebih dahulu.' });
      return;
    }

    const rawToken = authHeader.slice(7).trim();
    if (!rawToken) {
      res.status(401).json({ error: 'Token sesi tidak valid.' });
      return;
    }

    const tokenHash = hashToken(rawToken);
    if (revokedSessionHashes.has(tokenHash)) {
      res.status(401).json({ error: 'Sesi tidak ditemukan atau telah berakhir.' });
      return;
    }

    const signed = verifySignedSessionToken(rawToken);
    if (signed) {
      let userRow = await dbGet<{
        id: number;
        name: string;
        email: string;
        role: 'super_admin' | 'admin';
        is_active: number;
      }>('SELECT id, name, email, role, is_active FROM users WHERE LOWER(email) = ?', [
        signed.email.trim().toLowerCase(),
      ]);

      if (userRow) {
        if (userRow.is_active !== 1) {
          res.status(403).json({ error: 'Akun petugas ini sedang dinonaktifkan.' });
          return;
        }
        req.user = {
          id: userRow.id,
          name: userRow.name,
          email: userRow.email,
          role: userRow.role,
        };
      } else if (signed.email.trim().toLowerCase() === SYSTEM_SUPER_ADMIN_EMAIL) {
        const superAdmin = await ensureSystemSuperAdminUser();
        req.user = superAdmin;
      } else {
        req.user = {
          id: signed.uid,
          name: signed.name,
          email: signed.email,
          role: signed.role,
        };
      }
      req.sessionTokenHash = tokenHash;
      next();
      return;
    }

    // Legacy random token fallback
    const session = await dbGet<{
      token_hash: string;
      expires_at: string;
      id: number;
      name: string;
      email: string;
      role: 'super_admin' | 'admin';
      is_active: number;
    }>(
      `
      SELECT s.token_hash, s.expires_at, u.id, u.name, u.email, u.role, u.is_active
      FROM sessions s
      JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ?
    `,
      [tokenHash],
    );

    if (!session) {
      res.status(401).json({ error: 'Sesi tidak ditemukan atau telah berakhir.' });
      return;
    }

    if (new Date(session.expires_at).getTime() < Date.now()) {
      await dbRun('DELETE FROM sessions WHERE token_hash = ?', [tokenHash]);
      res.status(401).json({ error: 'Sesi telah kedaluwarsa. Silakan masuk kembali.' });
      return;
    }

    if (session.is_active !== 1) {
      res.status(403).json({ error: 'Akun petugas ini sedang dinonaktifkan.' });
      return;
    }

    req.user = {
      id: session.id,
      name: session.name,
      email: session.email,
      role: session.role,
    };
    req.sessionTokenHash = tokenHash;
    next();
  } catch (err) {
    console.error('Auth verification error:', err);
    res.status(500).json({ error: 'Gagal memverifikasi sesi pengguna.' });
  }
}

export function requireSuperAdmin(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Autentikasi diperlukan.' });
    return;
  }
  if (req.user.role !== 'super_admin') {
    res.status(403).json({ error: 'Akses ditolak. Fitur ini khusus untuk Super Admin.' });
    return;
  }
  next();
}

export function isValidCoverUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return true;
  if (trimmed.startsWith('/src/assets/images/')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}
