import nodemailer from 'nodemailer';

function escapeHtml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function isSmtpConfigured(): boolean {
  return Boolean(
    process.env.SMTP_HOST?.trim() &&
      process.env.SMTP_USER?.trim() &&
      process.env.SMTP_PASS?.trim()
  );
}

export async function sendVerificationOtpEmail(
  toEmail: string,
  name: string,
  code: string
): Promise<{ sent: boolean; error?: string }> {
  const host = process.env.SMTP_HOST?.trim() || '';
  const user = process.env.SMTP_USER?.trim() || '';
  const pass = process.env.SMTP_PASS?.trim() || '';
  const port = Number(process.env.SMTP_PORT) || 587;
  const secure = process.env.SMTP_SECURE === 'true' || port === 465;
  const from = process.env.SMTP_FROM?.trim() || `Khao Ji <${user}>`;

  if (!host || !user || !pass) {
    return { sent: false, error: 'SMTP credentials are not configured.' };
  }

  if (!/^\d{6}$/.test(code)) {
    return { sent: false, error: 'Invalid verification code format.' };
  }

  try {
    const transporter = nodemailer.createTransport({
      host,
      port,
      secure,
      auth: { user, pass },
    });

    const safeName = escapeHtml(name || 'there');
    const safeCode = escapeHtml(code);

    await transporter.sendMail({
      from,
      to: toEmail,
      subject: `${code} is your Khao Ji email verification code`,
      text: `Hi ${name || 'there'},\n\nYour Khao Ji email verification code is: ${code}\n\nThis code expires in 10 minutes. If you did not create an account, you can safely ignore this email.\n\n— Khao Ji`,
      html: `
        <div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:480px;margin:0 auto;padding:24px;border:1px solid #e4e4e7;border-radius:12px;color:#18181b;">
          <h2 style="margin:0 0 8px;color:#D9480F;font-size:20px;">Khao Ji</h2>
          <p style="margin:0 0 16px;font-size:14px;">Hi ${safeName},</p>
          <p style="margin:0 0 16px;font-size:14px;line-height:1.5;">
            Enter the 6-digit verification code below to confirm your email address and activate your account:
          </p>
          <div style="margin:20px 0;padding:16px;background:#fafafa;border:1px solid #e4e4e7;border-radius:8px;text-align:center;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:28px;font-weight:700;letter-spacing:6px;color:#18181b;">
            ${safeCode}
          </div>
          <p style="margin:0;font-size:12px;color:#71717a;">
            This code expires in 10 minutes. If you didn’t sign up for Khao Ji, you can safely ignore this email.
          </p>
        </div>
      `,
    });

    return { sent: true };
  } catch (err) {
    return {
      sent: false,
      error: err instanceof Error ? err.message : 'Unable to send verification email.',
    };
  }
}

export async function sendWelcomeEmail(
  toEmail: string,
  name: string
): Promise<{ sent: boolean; error?: string }> {
  if (!isSmtpConfigured()) return { sent: false, error: 'SMTP not configured.' };
  const host = process.env.SMTP_HOST?.trim() || '';
  const user = process.env.SMTP_USER?.trim() || '';
  const pass = process.env.SMTP_PASS?.trim() || '';
  const port = Number(process.env.SMTP_PORT) || 587;
  const secure = process.env.SMTP_SECURE === 'true' || port === 465;
  const from = process.env.SMTP_FROM?.trim() || `Khao Ji <${user}>`;
  try {
    const transporter = nodemailer.createTransport({ host, port, secure, auth: { user, pass } });
    const safeName = escapeHtml(name || 'there');
    await transporter.sendMail({
      from,
      to: toEmail,
      subject: 'Welcome to Khao Ji!',
      text: `Hi ${name || 'there'},\n\nYour email is verified and your Khao Ji account is now active. Enjoy ordering fresh food from local kitchens!\n\n— Khao Ji`,
      html: `
        <div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:480px;margin:0 auto;padding:24px;border:1px solid #e4e4e7;border-radius:12px;color:#18181b;">
          <h2 style="margin:0 0 8px;color:#D9480F;font-size:20px;">Welcome to Khao Ji</h2>
          <p style="margin:0 0 12px;font-size:14px;">Hi ${safeName},</p>
          <p style="margin:0;font-size:14px;line-height:1.5;">
            Your email has been verified and your account is active. You can now explore local kitchens, save addresses, track orders live, and earn loyalty points.
          </p>
        </div>
      `,
    });
    return { sent: true };
  } catch (err) {
    return { sent: false, error: err instanceof Error ? err.message : 'Unable to send welcome email.' };
  }
}
