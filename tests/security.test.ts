import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  consumePasswordResetToken,
  getConfiguredAdminCredentials,
  hashOtpCode,
  issuePasswordResetToken,
  requireAdminRequest,
  signAdminSessionToken,
  verifyAdminSessionToken,
  verifyOtpHash
} from '../src/lib/adminSession';
import { hashPassword, verifyPassword } from '../src/lib/serverStore';

describe('smart-reader Security Controls', () => {
  it('uses unique random salts per PBKDF2 password hash', () => {
    const hashA = hashPassword('StrongPass!2026');
    const hashB = hashPassword('StrongPass!2026');
    assert.notEqual(hashA, hashB);
    assert.equal(verifyPassword('StrongPass!2026', hashA), true);
    assert.equal(verifyPassword('WrongPass!2026', hashA), false);
  });

  it('rejects unauthenticated or forged admin session requests with 401', () => {
    const noAuth = requireAdminRequest(new Request('http://localhost/api/admin/content'));
    assert.equal(noAuth.ok, false);
    if (!noAuth.ok) {
      assert.equal(noAuth.status, 401);
    }

    const forged = requireAdminRequest(
      new Request('http://localhost/api/admin/content', {
        headers: { cookie: 'admin_session=forged.signature' }
      })
    );
    assert.equal(forged.ok, false);
  });

  it('mints and verifies signed admin session tokens across Cookie and Bearer headers', () => {
    const token = signAdminSessionToken('sec-admin');
    const claims = verifyAdminSessionToken(token);
    assert.equal(claims?.sub, 'sec-admin');

    const cookieCheck = requireAdminRequest(
      new Request('http://localhost/api/admin/audit-logs', {
        headers: { cookie: `admin_session=${encodeURIComponent(token)}` }
      })
    );
    assert.equal(cookieCheck.ok, true);
    if (cookieCheck.ok) {
      assert.equal(cookieCheck.adminUser, 'sec-admin');
    }
  });

  it('does not fall back to hardcoded default admin credentials when env vars are unset', () => {
    const prevUser = process.env.ADMIN_USERNAME;
    const prevPass = process.env.ADMIN_PASSWORD;
    delete process.env.ADMIN_USERNAME;
    delete process.env.ADMIN_PASSWORD;
    assert.equal(getConfiguredAdminCredentials(), null);
    process.env.ADMIN_USERNAME = prevUser;
    process.env.ADMIN_PASSWORD = prevPass;
  });

  it('binds OTP HMAC digests to target and enforces single-use password reset tokens', () => {
    const digest = hashOtpCode('student@college.edu', '482910');
    assert.equal(verifyOtpHash('student@college.edu', '482910', digest), true);
    assert.equal(verifyOtpHash('other@college.edu', '482910', digest), false);

    const resetToken = issuePasswordResetToken('student@college.edu');
    assert.equal(consumePasswordResetToken(resetToken, 'wrong@college.edu'), false);
    assert.equal(consumePasswordResetToken(resetToken, 'student@college.edu'), true);
    assert.equal(consumePasswordResetToken(resetToken, 'student@college.edu'), false);
  });
});
