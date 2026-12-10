import { NextResponse } from 'next/server';
import { StoredOtpRecord } from '../send-otp/route';
import { issuePasswordResetToken, verifyOtpHash } from '@/lib/adminSession';
import { internalErrorResponse } from '@/lib/apiError';

declare global {
  var otpStore: Record<string, StoredOtpRecord> | undefined;
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const target = typeof body?.target === 'string' ? body.target.trim() : '';
    const code = typeof body?.code === 'string' ? body.code.trim() : '';

    if (!target || !code) {
      return NextResponse.json(
        { success: false, message: 'Target address and 6-digit verification code are required.' },
        { status: 400 }
      );
    }

    const otpStore = global.otpStore || {};
    const normalizedTarget = target.toLowerCase();
    const record = otpStore[normalizedTarget];
    const now = Date.now();

    if (!record) {
      return NextResponse.json(
        { success: false, message: 'No active OTP request found for this account. Please request a new code.' },
        { status: 404 }
      );
    }

    if (record.lockedUntil > now) {
      const remainingMins = Math.ceil((record.lockedUntil - now) / 60000);
      return NextResponse.json(
        { success: false, message: `Too many invalid attempts. Verification locked for ${remainingMins} more minutes.` },
        { status: 423 }
      );
    }

    if (now > record.expiresAt) {
      record.deliveryStatus = 'Expired';
      return NextResponse.json(
        { success: false, message: 'OTP code has expired (5-minute validity). Please request a new code.' },
        { status: 400 }
      );
    }

    if (!verifyOtpHash(normalizedTarget, code, record.hashedCode)) {
      record.failedAttempts = (record.failedAttempts || 0) + 1;

      if (record.failedAttempts >= 5) {
        record.lockedUntil = now + 15 * 60 * 1000;
        return NextResponse.json(
          { success: false, message: '5 incorrect attempts reached. Verification locked for 15 minutes.' },
          { status: 423 }
        );
      }

      const remainingAttempts = 5 - record.failedAttempts;
      return NextResponse.json(
        {
          success: false,
          message: `Invalid 6-digit code. ${remainingAttempts} attempt${remainingAttempts === 1 ? '' : 's'} remaining before lockout.`
        },
        { status: 400 }
      );
    }

    delete otpStore[normalizedTarget];
    const resetToken = issuePasswordResetToken(normalizedTarget);

    return NextResponse.json({
      success: true,
      message: 'OTP verified successfully.',
      resetToken
    });
  } catch (error) {
    return internalErrorResponse('auth/verify-otp', error, 'Server error processing verification request.');
  }
}
