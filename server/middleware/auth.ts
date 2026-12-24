import type { NextFunction, Request, Response } from 'express';
import { type TokenPayload, type UserRole, verifyToken } from '../utils/auth.ts';
import { Store } from '../db/store.ts';

export interface AuthedRequest extends Request {
  user?: TokenPayload;
}

function extractBearerToken(req: Request): string | null {
  const auth = req.headers.authorization;
  if (auth && auth.startsWith('Bearer ')) {
    const token = auth.slice(7).trim();
    if (token) return token;
  }
  return null;
}

export function attachOptionalAuth(req: AuthedRequest, _res: Response, next: NextFunction) {
  const token = extractBearerToken(req);
  if (token) {
    const payload = verifyToken(token);
    if (payload) req.user = payload;
  }
  next();
}

export async function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }
  const payload = verifyToken(token);
  if (!payload) {
    res.status(401).json({ error: 'Session expired or invalid. Please sign in again.' });
    return;
  }
  try {
    const user = await Store.findUserById(payload.userId);
    if (user) {
      if (user.isSuspended) {
        res.status(403).json({
          error: user.banReason
            ? `Your account has been suspended: ${user.banReason}`
            : 'Your account has been suspended. Please contact support.',
        });
        return;
      }
      const dbTv = Number(user.tokenVersion || 0);
      const jwtTv = Number(payload.tokenVersion || 0);
      if (jwtTv < dbTv) {
        res.status(401).json({ error: 'Session was signed out from another device. Please sign in again.' });
        return;
      }
    }
    req.user = payload;
    next();
  } catch (err) {
    next(err);
  }
}

export function requireRole(roles: UserRole[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!roles.includes(req.user.role)) {
      res.status(403).json({ error: 'You do not have permission to perform this action.' });
      return;
    }
    next();
  };
}
