import { NextResponse } from 'next/server';
import { adminLockoutStore, addAuditLog } from '@/lib/serverStore';
import {
  getClientIp,
  getConfiguredAdminCredentials,
  signAdminSessionToken,
  timingSafeStringEqual
} from '@/lib/adminSession';
import { internalErrorResponse } from '@/lib/apiError';

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const username = typeof body?.username === 'string' ? body.username.trim() : '';
    const password = typeof body?.password === 'string' ? body.password : '';

    const configured = getConfiguredAdminCredentials();
    if (!configured) {
      return NextResponse.json(
        {
          success: false,
          message: 'Administrator portal is not configured on this server (missing ADMIN_USERNAME / ADMIN_PASSWORD).'
        },
        { status: 503 }
      );
    }

    const clientIp = getClientIp(req);
    const lockoutKey = `${clientIp}_${username || 'anon'}`;
    const now = Date.now();
    const record = adminLockoutStore[lockoutKey] || { failedAttempts: 0, lockedUntil: 0, lastAttemptAt: 0 };

    if (record.lockedUntil > now) {
      const remainingSeconds = Math.ceil((record.lockedUntil - now) / 1000);
      const remainingMins = Math.ceil(remainingSeconds / 60);

      addAuditLog(
        username || 'Unknown',
        'Admin Login Locked Out',
        `Attempt blocked due to active lockout (${remainingSeconds}s remaining).`,
        clientIp
      );

      return NextResponse.json(
        {
          success: false,
          message: `Admin access locked due to 5 consecutive failed attempts. Please wait ${remainingMins} minute(s) before trying again.`,
          lockedUntil: record.lockedUntil,
          remainingSeconds
        },
        { status: 423 }
      );
    }

    if (!username || !password) {
      return NextResponse.json(
        { success: false, message: 'Please enter both Administrator Username and Password.' },
        { status: 400 }
      );
    }

    const isValidUser = timingSafeStringEqual(username, configured.username);
    const isValidPass = timingSafeStringEqual(password, configured.password);

    if (isValidUser && isValidPass) {
      adminLockoutStore[lockoutKey] = { failedAttempts: 0, lockedUntil: 0, lastAttemptAt: now };

      const sessionToken = signAdminSessionToken(configured.username);

      addAuditLog(
        configured.username,
        'Admin Login Success',
        'Administrator authenticated successfully to Admin Portal.',
        clientIp
      );

      const response = NextResponse.json({
        success: true,
        message: 'Administrator authentication successful.',
        adminUser: {
          username: configured.username,
          role: 'SuperAdmin',
          authenticatedAt: new Date().toISOString()
        }
      });

      response.cookies.set('admin_session', sessionToken, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'strict',
        path: '/',
        maxAge: 8 * 60 * 60
      });

      return response;
    }

    const newFailCount = record.failedAttempts + 1;
    const lockedUntil = newFailCount >= 5 ? now + 15 * 60 * 1000 : 0;

    adminLockoutStore[lockoutKey] = {
      failedAttempts: newFailCount,
      lockedUntil,
      lastAttemptAt: now
    };

    addAuditLog(
      username,
      'Admin Login Failed',
      `Failed attempt ${newFailCount}/5.${newFailCount >= 5 ? ' Account locked for 15 mins.' : ''}`,
      clientIp
    );

    if (newFailCount >= 5) {
      return NextResponse.json(
        {
          success: false,
          message: 'Too many failed login attempts. Admin access has been locked for 15 minutes to protect system security.',
          lockedUntil,
          remainingSeconds: 900
        },
        { status: 423 }
      );
    }

    return NextResponse.json(
      {
        success: false,
        message: `Invalid admin credentials. Failed attempts: ${newFailCount}/5.`,
        failedAttempts: newFailCount,
        attemptsRemaining: 5 - newFailCount
      },
      { status: 401 }
    );
  } catch (error) {
    return internalErrorResponse('admin/login', error, 'Unable to process administrator login.');
  }
}
