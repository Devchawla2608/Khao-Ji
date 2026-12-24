import crypto from 'crypto';

let cachedAccessToken: { token: string; expiresAt: number } | null = null;

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export function isFcmConfigured(): boolean {
  return Boolean(
    process.env.FCM_PROJECT_ID?.trim() &&
      process.env.FCM_CLIENT_EMAIL?.trim() &&
      process.env.FCM_PRIVATE_KEY?.trim()
  );
}

function normalizePrivateKey(raw: string): string {
  // Handle escaped "\n" sequences stored in env secrets
  return raw.trim().replace(/^["']|["']$/g, '').replace(/\\n/g, '\n');
}

async function getGoogleAccessToken(): Promise<string> {
  const nowSec = Math.floor(Date.now() / 1000);
  if (cachedAccessToken && cachedAccessToken.expiresAt > nowSec + 60) {
    return cachedAccessToken.token;
  }

  const clientEmail = process.env.FCM_CLIENT_EMAIL?.trim() || '';
  const privateKey = normalizePrivateKey(process.env.FCM_PRIVATE_KEY || '');

  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = base64UrlEncode(
    JSON.stringify({
      iss: clientEmail,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.googleapis.com/token',
      iat: nowSec,
      exp: nowSec + 3600,
    })
  );

  const signingInput = `${header}.${claim}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(signingInput);
  signer.end();
  const signature = base64UrlEncode(signer.sign(privateKey));
  const assertion = `${signingInput}.${signature}`;

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });

  if (!tokenRes.ok) {
    throw new Error(`FCM OAuth token exchange failed (${tokenRes.status}).`);
  }

  const tokenJson: any = await tokenRes.json();
  if (!tokenJson?.access_token) {
    throw new Error('FCM OAuth response did not include an access token.');
  }

  cachedAccessToken = {
    token: String(tokenJson.access_token),
    expiresAt: nowSec + Number(tokenJson.expires_in || 3600),
  };
  return cachedAccessToken.token;
}

/**
 * Sends a Firebase Cloud Messaging HTTP v1 push notification to one or more device tokens.
 * Never throws in callers when used via sendFcmPushSafe; returns delivery counts.
 */
export async function sendFcmPush(
  tokens: string[],
  payload: { title: string; body: string; data?: Record<string, string> }
): Promise<{ sent: number; failed: number; skipped?: boolean }> {
  const uniqueTokens = [...new Set(tokens.map((t) => t.trim()).filter(Boolean))];
  if (!isFcmConfigured() || uniqueTokens.length === 0) {
    return { sent: 0, failed: 0, skipped: true };
  }

  const projectId = process.env.FCM_PROJECT_ID!.trim();
  const accessToken = await getGoogleAccessToken();
  const endpoint = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/messages:send`;

  let sent = 0;
  let failed = 0;

  await Promise.all(
    uniqueTokens.map(async (token) => {
      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            message: {
              token,
              notification: {
                title: payload.title,
                body: payload.body,
              },
              data: payload.data || {},
            },
          }),
        });
        if (res.ok) sent += 1;
        else failed += 1;
      } catch {
        failed += 1;
      }
    })
  );

  return { sent, failed };
}
