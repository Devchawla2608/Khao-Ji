import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { APP_CONFIG } from '../config.ts';

// 1. Recursive NoSQL operator & prototype pollution sanitizer
function stripDangerousKeys(value: unknown, depth = 0): unknown {
  if (depth > 8 || value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map((item) => stripDangerousKeys(item, depth + 1));
  const clean: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (k.startsWith('$') || k === '__proto__' || k === 'constructor' || k === 'prototype' || k.includes('.')) {
      continue;
    }
    clean[k] = stripDangerousKeys(v, depth + 1);
  }
  return clean;
}

export function sanitizeInputMiddleware(req: Request, _res: Response, next: NextFunction) {
  if (req.body && typeof req.body === 'object') {
    req.body = stripDangerousKeys(req.body);
  }
  if (req.query && typeof req.query === 'object') {
    for (const key of Object.keys(req.query)) {
      if (key.startsWith('$') || key === '__proto__' || key === 'constructor' || key === 'prototype') {
        delete req.query[key];
      }
    }
  }
  next();
}

// 2. Sliding-window in-memory rate limiter (per IP + bucket)
interface RateBucket {
  count: number;
  resetAt: number;
}

const buckets = new Map<string, RateBucket>();

setInterval(() => {
  const now = Date.now();
  for (const [k, b] of buckets.entries()) {
    if (b.resetAt <= now) buckets.delete(k);
  }
}, 60_000).unref?.();

export function createRateLimiter(options: { name: string; windowMs: number; max: number }) {
  return (req: Request, res: Response, next: NextFunction) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${options.name}:${ip}`;
    const now = Date.now();
    const existing = buckets.get(key);
    if (!existing || existing.resetAt <= now) {
      buckets.set(key, { count: 1, resetAt: now + options.windowMs });
      next();
      return;
    }
    existing.count += 1;
    if (existing.count > options.max) {
      const retrySec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      res.setHeader('Retry-After', String(retrySec));
      res.status(429).json({
        error: `Too many requests. Please try again in ${retrySec} seconds.`,
        code: 'RATE_LIMITED',
      });
      return;
    }
    next();
  };
}

// 3. Short-lived HMAC-signed SSE stream tickets (avoids putting JWTs in query strings)
const STREAM_SECRET = crypto
  .createHash('sha256')
  .update(`${APP_CONFIG.jwtSecret || 'dev-ephemeral-khao-ji'}:sse-stream-v1`)
  .digest();

export function signStreamTicket(orderId: string, userId: string, ttlSeconds = 300): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
  const payload = `${orderId}.${userId}.${exp}`;
  const sig = crypto.createHmac('sha256', STREAM_SECRET).update(payload).digest('base64url');
  return `${exp}.${sig}`;
}

export function verifyStreamTicket(orderId: string, userId: string, ticket: string): boolean {
  if (!ticket || !orderId || !userId) return false;
  const parts = ticket.split('.');
  if (parts.length !== 2) return false;
  const exp = Number(parts[0]);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) return false;
  const payload = `${orderId}.${userId}.${exp}`;
  const expected = crypto.createHmac('sha256', STREAM_SECRET).update(payload).digest('base64url');
  const a = Buffer.from(expected);
  const b = Buffer.from(parts[1]);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

// 4. Strict base64 image upload validator (allowed MIME types + 4 MB decoded size cap)
const ALLOWED_IMAGE_URI = /^data:image\/(jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=]+)$/;

export function isValidImageDataUri(dataUri: string, maxBytes = 4 * 1024 * 1024): { ok: boolean; error?: string } {
  const match = dataUri.match(ALLOWED_IMAGE_URI);
  if (!match) {
    return { ok: false, error: 'Only JPEG, PNG, and WebP images are permitted.' };
  }
  const approxBytes = Math.floor((match[2].length * 3) / 4);
  if (approxBytes > maxBytes) {
    return { ok: false, error: `Image exceeds maximum allowed size (${Math.round(maxBytes / (1024 * 1024))} MB).` };
  }
  return { ok: true };
}
