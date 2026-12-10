import { NextResponse } from 'next/server';
import { getUsers, saveUsers, hashPassword } from '@/lib/serverStore';
import { consumePasswordResetToken } from '@/lib/adminSession';
import { internalErrorResponse } from '@/lib/apiError';

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const usn = typeof body?.usn === 'string' ? body.usn.trim() : '';
    const email = typeof body?.email === 'string' ? body.email.trim() : '';
    const newPassword = typeof body?.newPassword === 'string' ? body.newPassword : '';
    const resetToken = typeof body?.resetToken === 'string' ? body.resetToken.trim() : '';

    if (!usn || !email || !newPassword) {
      return NextResponse.json(
        { success: false, message: 'College USN, registered email, and new password are required.' },
        { status: 400 }
      );
    }

    if (newPassword.length < 8) {
      return NextResponse.json(
        { success: false, message: 'New password must be at least 8 characters long.' },
        { status: 400 }
      );
    }

    const cleanUsn = usn.toUpperCase();
    const cleanEmail = email.toLowerCase();

    if (!resetToken || !consumePasswordResetToken(resetToken, cleanEmail)) {
      return NextResponse.json(
        {
          success: false,
          message: 'Unauthorized: Valid verified OTP reset token is required to reset password.'
        },
        { status: 401 }
      );
    }

    const users = getUsers();
    const user = users.find(u => u.usn.toUpperCase() === cleanUsn && u.email.toLowerCase() === cleanEmail);

    if (!user) {
      return NextResponse.json(
        { success: false, message: 'Unable to reset password for the provided credentials.' },
        { status: 404 }
      );
    }

    user.passwordHash = hashPassword(newPassword);
    saveUsers(users);

    return NextResponse.json({
      success: true,
      message: `Password reset successfully for USN ${cleanUsn}. You can now sign in with your new password.`
    });
  } catch (error) {
    return internalErrorResponse('auth/forgot-password', error, 'Password reset failed.');
  }
}
