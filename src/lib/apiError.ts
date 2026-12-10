import crypto from 'crypto';
import { NextResponse } from 'next/server';

export function internalErrorResponse(context: string, err: unknown, publicMessage?: string): NextResponse {
  const requestId = `req_${crypto.randomUUID().slice(0, 8)}`;
  console.error(`[${context}] (${requestId})`, err);
  return NextResponse.json(
    {
      success: false,
      message: publicMessage || 'Something went wrong. Please try again.',
      requestId
    },
    { status: 500 }
  );
}
