/**
 * Fast2SMS OTP sender for Indian mobile numbers (+91).
 * Uses FAST2SMS API key stored strictly in server process.env.SMS_API_KEY.
 */
export function isFast2SmsConfigured(): boolean {
  return Boolean(process.env.SMS_API_KEY?.trim());
}

export async function sendFast2SmsOtp(
  phone: string,
  otpCode: string
): Promise<{ sent: boolean; error?: string }> {
  const apiKey = process.env.SMS_API_KEY?.trim() || '';
  if (!apiKey) {
    return { sent: false, error: 'SMS_API_KEY is not configured.' };
  }

  // Strictly validate 10-digit Indian mobile number
  if (!/^[6-9]\d{9}$/.test(phone)) {
    return { sent: false, error: 'Invalid 10-digit Indian mobile number.' };
  }

  // Strictly validate numeric OTP code before interpolating into SMS message
  if (!/^\d{4,8}$/.test(otpCode)) {
    return { sent: false, error: 'Invalid OTP format.' };
  }

  try {
    const res = await fetch('https://www.fast2sms.com/dev/bulkV2', {
      method: 'POST',
      headers: {
        authorization: apiKey,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        route: 'q',
        message: `Your Khao Ji login OTP is ${otpCode}. It is valid for 5 minutes. Do not share this code with anyone.`,
        numbers: phone,
      }),
    });

    const data: any = await res.json().catch(() => ({}));
    if (!res.ok || data?.return === false) {
      const msg = Array.isArray(data?.message)
        ? data.message.join(', ')
        : String(data?.message || `Fast2SMS returned HTTP ${res.status}`);
      return { sent: false, error: msg };
    }

    return { sent: true };
  } catch (err) {
    return {
      sent: false,
      error: err instanceof Error ? err.message : 'Unable to reach Fast2SMS gateway.',
    };
  }
}
