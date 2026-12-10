import { NextResponse } from 'next/server';
import nodemailer from 'nodemailer';
import crypto from 'crypto';
import { hashOtpCode } from '@/lib/adminSession';
import { internalErrorResponse } from '@/lib/apiError';

export interface StoredOtpRecord {
  hashedCode: string;
  expiresAt: number;
  requestCount: number;
  firstRequestWindowAt: number;
  failedAttempts: number;
  lockedUntil: number;
  deliveryStatus: 'Sent' | 'Delivered' | 'Failed' | 'Expired';
  providerUsed?: string;
}

declare global {
  var otpStore: Record<string, StoredOtpRecord> | undefined;
}

if (!global.otpStore) {
  global.otpStore = {};
}

const otpStore = global.otpStore;

async function executeWithRetry<T>(fn: () => Promise<T>): Promise<T> {
  try {
    return await fn();
  } catch {
    await new Promise(res => setTimeout(res, 500));
    return await fn();
  }
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const channel = typeof body?.channel === 'string' ? body.channel : 'email';
    const target = typeof body?.target === 'string' ? body.target : '';

    if (!target.trim()) {
      return NextResponse.json(
        { success: false, message: 'Invalid target email address or WhatsApp phone number.' },
        { status: 400 }
      );
    }

    const normalizedTarget = target.trim().toLowerCase();
    const now = Date.now();
    const existing = otpStore[normalizedTarget];

    if (existing && existing.lockedUntil > now) {
      const remainingMins = Math.ceil((existing.lockedUntil - now) / 60000);
      return NextResponse.json(
        {
          success: false,
          message: `Account verification locked due to multiple failed attempts. Please try again in ${remainingMins} minutes.`,
          deliveryStatus: 'Failed'
        },
        { status: 423 }
      );
    }

    let requestCount = existing?.requestCount || 0;
    let firstRequestWindowAt = existing?.firstRequestWindowAt || now;
    if (now - firstRequestWindowAt > 60 * 60 * 1000) {
      requestCount = 0;
      firstRequestWindowAt = now;
    }

    if (requestCount >= 5) {
      return NextResponse.json(
        {
          success: false,
          message: 'Too many OTP requests. Maximum 5 requests allowed per hour. Please wait before retrying.',
          deliveryStatus: 'Failed'
        },
        { status: 429 }
      );
    }

    const rawOtpCode = crypto.randomInt(100000, 1000000).toString();
    const hashedCode = hashOtpCode(normalizedTarget, rawOtpCode);
    const expiresAt = now + 5 * 60 * 1000;

    otpStore[normalizedTarget] = {
      hashedCode,
      expiresAt,
      requestCount: requestCount + 1,
      firstRequestWindowAt,
      failedAttempts: existing?.failedAttempts && existing.lockedUntil <= now ? 0 : (existing?.failedAttempts || 0),
      lockedUntil: existing?.lockedUntil && existing.lockedUntil > now ? existing.lockedUntil : 0,
      deliveryStatus: 'Sent',
      providerUsed: channel === 'whatsapp' || channel === 'phone' ? 'WhatsApp' : 'SMTP'
    };

    const exposeDevOtp =
      process.env.NODE_ENV !== 'production' && process.env.ENABLE_DEV_OTP_FALLBACK === 'true';

    if (channel === 'whatsapp' || channel === 'phone') {
      const cleanPhone = target.replace(/[^\d+]/g, '');
      const whatsappToken = process.env.WHATSAPP_CLOUD_API_TOKEN;
      const whatsappPhoneId = process.env.WHATSAPP_PHONE_NUMBER_ID;
      const twilioAccountSid = process.env.TWILIO_ACCOUNT_SID;
      const twilioAuthToken = process.env.TWILIO_AUTH_TOKEN;
      const twilioWhatsappNumber = process.env.TWILIO_WHATSAPP_NUMBER || '+14155238886';

      if (whatsappToken && whatsappPhoneId) {
        try {
          await executeWithRetry(async () => {
            const metaRes = await fetch(`https://graph.facebook.com/v19.0/${whatsappPhoneId}/messages`, {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${whatsappToken}`,
                'Content-Type': 'application/json'
              },
              body: JSON.stringify({
                messaging_product: 'whatsapp',
                recipient_type: 'individual',
                to: cleanPhone.replace('+', ''),
                type: 'text',
                text: {
                  body: `Smart Reader verification code: ${rawOtpCode} (expires in 5 minutes).`
                }
              })
            });
            const metaData = await metaRes.json();
            if (!metaRes.ok) {
              throw new Error(metaData.error?.message || 'Meta Cloud API dispatch error');
            }
            return metaData;
          });

          otpStore[normalizedTarget].deliveryStatus = 'Delivered';
          otpStore[normalizedTarget].providerUsed = 'Meta Cloud API';
          return NextResponse.json({
            success: true,
            message: `Verification code sent to WhatsApp (${cleanPhone}).`,
            deliveryStatus: 'Delivered',
            ...(exposeDevOtp ? { devOtp: rawOtpCode } : {})
          });
        } catch (metaErr) {
          otpStore[normalizedTarget].deliveryStatus = 'Failed';
          return internalErrorResponse('send-otp:meta', metaErr, 'Failed to deliver WhatsApp verification code.');
        }
      }

      if (twilioAccountSid && twilioAuthToken) {
        try {
          await executeWithRetry(async () => {
            const authHeader = 'Basic ' + Buffer.from(`${twilioAccountSid}:${twilioAuthToken}`).toString('base64');
            const params = new URLSearchParams();
            params.append('To', `whatsapp:${cleanPhone}`);
            params.append('From', `whatsapp:${twilioWhatsappNumber}`);
            params.append('Body', `Smart Reader verification code: ${rawOtpCode}. Valid for 5 minutes.`);

            const twilioRes = await fetch(
              `https://api.twilio.com/2010-04-01/Accounts/${twilioAccountSid}/Messages.json`,
              {
                method: 'POST',
                headers: {
                  Authorization: authHeader,
                  'Content-Type': 'application/x-www-form-urlencoded'
                },
                body: params.toString()
              }
            );
            if (!twilioRes.ok) {
              throw new Error(`Twilio status ${twilioRes.status}`);
            }
          });

          otpStore[normalizedTarget].deliveryStatus = 'Delivered';
          otpStore[normalizedTarget].providerUsed = 'Twilio';
          return NextResponse.json({
            success: true,
            message: `Verification code sent to WhatsApp (${cleanPhone}).`,
            deliveryStatus: 'Delivered',
            ...(exposeDevOtp ? { devOtp: rawOtpCode } : {})
          });
        } catch (twilioErr) {
          otpStore[normalizedTarget].deliveryStatus = 'Failed';
          return internalErrorResponse('send-otp:twilio', twilioErr, 'Failed to deliver WhatsApp verification code.');
        }
      }

      otpStore[normalizedTarget].deliveryStatus = 'Sent';
      otpStore[normalizedTarget].providerUsed = 'Dev Fallback';
      return NextResponse.json({
        success: true,
        message: `WhatsApp OTP generated for ${cleanPhone || target}.`,
        deliveryStatus: 'Sent',
        ...(exposeDevOtp ? { devOtp: rawOtpCode } : {})
      });
    }

    const smtpUser = process.env.SMTP_USER;
    const smtpPass = process.env.SMTP_PASS;
    const smtpHost = process.env.SMTP_HOST || 'smtp.gmail.com';
    const smtpPort = parseInt(process.env.SMTP_PORT || '587', 10);
    const smtpFrom = process.env.SMTP_FROM || `"Smart Reader Security" <${smtpUser || 'no-reply@example.com'}>`;

    if (smtpUser && smtpPass) {
      try {
        await executeWithRetry(async () => {
          const transporter = nodemailer.createTransport({
            host: smtpHost,
            port: smtpPort,
            secure: smtpPort === 465,
            auth: { user: smtpUser, pass: smtpPass }
          });

          await transporter.sendMail({
            from: smtpFrom,
            to: normalizedTarget,
            subject: 'Smart Reader - Verification Code',
            html: `<p>Your verification code is <strong>${rawOtpCode}</strong>. It expires in 5 minutes.</p>`
          });
        });

        otpStore[normalizedTarget].deliveryStatus = 'Delivered';
        return NextResponse.json({
          success: true,
          message: `Verification code sent to ${normalizedTarget}.`,
          deliveryStatus: 'Delivered',
          ...(exposeDevOtp ? { devOtp: rawOtpCode } : {})
        });
      } catch (smtpErr) {
        otpStore[normalizedTarget].deliveryStatus = 'Failed';
        return internalErrorResponse('send-otp:smtp', smtpErr, 'Failed to send verification email.');
      }
    }

    otpStore[normalizedTarget].deliveryStatus = 'Sent';
    return NextResponse.json({
      success: true,
      message: `Verification code generated for ${normalizedTarget}.`,
      deliveryStatus: 'Sent',
      ...(exposeDevOtp ? { devOtp: rawOtpCode } : {})
    });
  } catch (error) {
    return internalErrorResponse('send-otp', error, 'Unable to generate verification code.');
  }
}
