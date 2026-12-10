import crypto from 'crypto';

const ADMIN_COOKIE_NAME = 'admin_session';
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const RESET_TOKEN_TTL_MS = 10 * 60 * 1000;

declare global {
  var __smartReaderEphemeralSecret: string | undefined;
  var __smartReaderUsedResetTokens: Map<string, number> | undefined;
}

/**
 * Resolves the HMAC signing key for sessions, OTP digests, and password reset tokens.
 * Fails closed in production when neither ADMIN_SESSION_SECRET nor JWT_SECRET (>=32 chars) is set.
 */
export function resolveSessionSecret(): string {
  const configured = process.env.ADMIN_SESSION_SECRET || process.env.JWT_SECRET;
  if (configured && configured.trim().length >= 32) {
    return configured.trim();
  }

  if (process.env.NODE_ENV === 'production') {
    throw new Error('ADMIN_SESSION_SECRET (min 32 characters) must be configured in production.');
  }

  if (!globalThis.__smartReaderEphemeralSecret) {
    globalThis.__smartReaderEphemeralSecret = crypto.randomBytes(48).toString('hex');
  }
  return globalThis.__smartReaderEphemeralSecret;
}

export function getConfiguredAdminCredentials(): { username: string; password: string } | null {
  const username = process.env.ADMIN_USERNAME?.trim();
  const password = process.env.ADMIN_PASSWORD;
  if (!username || !password) {
    return null;
  }
  return { username, password };
}

export function timingSafeStringEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

function signPayload(payload: object): string {
  const secret = resolveSessionSecret();
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

function verifySignedPayload<T>(token: string): T | null {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;

  const [encoded, signature] = parts;
  if (!encoded || !signature) return null;

  try {
    const secret = resolveSessionSecret();
    const expectedSig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
    if (!timingSafeStringEqual(signature, expectedSig)) {
      return null;
    }
    const decoded = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as T;
    return decoded;
  } catch {
    return null;
  }
}

export interface AdminSessionClaims {
  sub: string;
  role: 'SuperAdmin';
  exp: number;
  nonce: string;
}

export function signAdminSessionToken(username: string): string {
  return signPayload({
    sub: username,
    role: 'SuperAdmin',
    exp: Date.now() + SESSION_TTL_MS,
    nonce: crypto.randomBytes(8).toString('hex')
  } satisfies AdminSessionClaims);
}

export function verifyAdminSessionToken(token: string | null | undefined): AdminSessionClaims | null {
  if (!token) return null;
  const claims = verifySignedPayload<AdminSessionClaims>(token);
  if (!claims || claims.role !== 'SuperAdmin' || typeof claims.sub !== 'string' || typeof claims.exp !== 'number') {
    return null;
  }
  if (Date.now() >= claims.exp) {
    return null;
  }
  return claims;
}

export function extractCookieValue(cookieHeader: string | null, name: string): string | null {
  if (!cookieHeader) return null;
  const cookies = cookieHeader.split(';');
  for (const part of cookies) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === name) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return null;
}

export function requireAdminRequest(
  req: Request
): { ok: true; adminUser: string } | { ok: false; status: 401; message: string } {
  const cookieToken = extractCookieValue(req.headers.get('cookie'), ADMIN_COOKIE_NAME);
  const authHeader = req.headers.get('authorization');
  const bearerToken =
    authHeader && authHeader.toLowerCase().startsWith('bearer ')
      ? authHeader.slice(7).trim()
      : null;

  const claims = verifyAdminSessionToken(cookieToken || bearerToken);
  if (!claims) {
    return {
      ok: false,
      status: 401,
      message: 'Unauthorized: Valid administrator session required.'
    };
  }

  return { ok: true, adminUser: claims.sub };
}

export function hashOtpCode(normalizedTarget: string, code: string): string {
  const secret = resolveSessionSecret();
  return crypto
    .createHmac('sha256', secret)
    .update(`${normalizedTarget.trim().toLowerCase()}:${code.trim()}`)
    .digest('hex');
}

export function verifyOtpHash(normalizedTarget: string, code: string, storedHash: string): boolean {
  const computed = hashOtpCode(normalizedTarget, code);
  return timingSafeStringEqual(computed, storedHash);
}

interface ResetTokenClaims {
  scope: 'pwd_reset';
  target: string;
  jti: string;
  exp: number;
}

function getUsedResetTokensMap(): Map<string, number> {
  if (!globalThis.__smartReaderUsedResetTokens) {
    globalThis.__smartReaderUsedResetTokens = new Map<string, number>();
  }
  const now = Date.now();
  for (const [jti, exp] of globalThis.__smartReaderUsedResetTokens.entries()) {
    if (exp <= now) {
      globalThis.__smartReaderUsedResetTokens.delete(jti);
    }
  }
  return globalThis.__smartReaderUsedResetTokens;
}

export function issuePasswordResetToken(normalizedEmail: string): string {
  return signPayload({
    scope: 'pwd_reset',
    target: normalizedEmail.trim().toLowerCase(),
    jti: crypto.randomUUID(),
    exp: Date.now() + RESET_TOKEN_TTL_MS
  } satisfies ResetTokenClaims);
}

export function consumePasswordResetToken(token: string | undefined, expectedEmail: string): boolean {
  if (!token) return false;
  const claims = verifySignedPayload<ResetTokenClaims>(token);
  if (!claims || claims.scope !== 'pwd_reset' || typeof claims.jti !== 'string') {
    return false;
  }
  if (Date.now() >= claims.exp) {
    return false;
  }
  if (claims.target !== expectedEmail.trim().toLowerCase()) {
    return false;
  }

  const used = getUsedResetTokensMap();
  if (used.has(claims.jti)) {
    return false;
  }
  used.set(claims.jti, claims.exp);
  return true;
}

export function getClientIp(req: Request): string {
  const forwarded = req.headers.get('x-forwarded-for');
  if (!forwarded) return '127.0.0.1';
  const first = forwarded.split(',')[0]?.trim();
  return first || '127.0.0.1';
}
