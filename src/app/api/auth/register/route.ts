import { NextResponse } from 'next/server';
import crypto from 'crypto';
import { getUsers, saveUsers, hashPassword, StoredUserAccount } from '@/lib/serverStore';
import { internalErrorResponse } from '@/lib/apiError';

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const fullName = typeof body?.fullName === 'string' ? body.fullName.trim() : '';
    const usn = typeof body?.usn === 'string' ? body.usn.trim() : '';
    const email = typeof body?.email === 'string' ? body.email.trim() : '';
    const phoneNumber = typeof body?.phoneNumber === 'string' ? body.phoneNumber.trim() : '';
    const password = typeof body?.password === 'string' ? body.password : '';

    if (!fullName || !usn || !email || !phoneNumber || !password) {
      return NextResponse.json(
        { success: false, message: 'All fields (Full Name, College USN, Email, Phone, Password) are required.' },
        { status: 400 }
      );
    }

    if (password.length < 8) {
      return NextResponse.json(
        { success: false, message: 'Password must be at least 8 characters long.' },
        { status: 400 }
      );
    }

    const cleanUsn = usn.toUpperCase();
    const cleanEmail = email.toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return NextResponse.json(
        { success: false, message: 'Please provide a valid email address.' },
        { status: 400 }
      );
    }

    const users = getUsers();

    if (users.some(u => u.usn.toUpperCase() === cleanUsn || u.email.toLowerCase() === cleanEmail)) {
      return NextResponse.json(
        { success: false, message: 'An account with the provided USN or email already exists.' },
        { status: 409 }
      );
    }

    const newUser: StoredUserAccount = {
      id: `usr-${crypto.randomUUID().slice(0, 12)}`,
      fullName,
      usn: cleanUsn,
      email: cleanEmail,
      phoneNumber,
      passwordHash: hashPassword(password),
      role: 'User',
      createdAt: new Date().toISOString(),
      lastLogin: new Date().toISOString()
    };

    saveUsers([newUser, ...users]);

    return NextResponse.json({
      success: true,
      message: `Account created successfully for ${cleanUsn}. You can now sign in with your USN and password.`,
      user: {
        id: newUser.id,
        fullName: newUser.fullName,
        usn: newUser.usn,
        email: newUser.email,
        role: newUser.role
      }
    });
  } catch (error) {
    return internalErrorResponse('auth/register', error, 'Registration failed.');
  }
}
