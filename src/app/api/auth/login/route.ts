import { NextResponse } from 'next/server';
import { getUsers, saveUsers, verifyPassword } from '@/lib/serverStore';
import { internalErrorResponse } from '@/lib/apiError';

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const usn = typeof body?.usn === 'string' ? body.usn.trim() : '';
    const password = typeof body?.password === 'string' ? body.password : '';

    if (!usn || !password) {
      return NextResponse.json(
        { success: false, message: 'Please enter both College USN and Password.' },
        { status: 400 }
      );
    }

    const cleanUsn = usn.toUpperCase();
    const users = getUsers();
    const user = users.find(u => u.usn.toUpperCase() === cleanUsn);

    if (!user || !verifyPassword(password, user.passwordHash)) {
      return NextResponse.json(
        { success: false, message: 'Invalid College USN or password.' },
        { status: 401 }
      );
    }

    user.lastLogin = new Date().toISOString();
    saveUsers(users);

    return NextResponse.json({
      success: true,
      message: `Welcome back, ${user.fullName}!`,
      user: {
        id: user.id,
        fullName: user.fullName,
        usn: user.usn,
        email: user.email,
        role: user.role
      }
    });
  } catch (error) {
    return internalErrorResponse('auth/login', error, 'Authentication request failed.');
  }
}
