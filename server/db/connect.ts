import mongoose from 'mongoose';
import { APP_CONFIG } from '../config.ts';

let connectionPromise: Promise<typeof mongoose> | null = null;
let isConnected = false;
let lastError: string | null = null;

function sanitizeMongoError(err: any): string {
  const raw = String(err?.message || err || 'Unknown connection error');
  const redacted = raw.replace(/mongodb(\+srv)?:\/\/[^\s"']+/gi, '[REDACTED_URI]');

  if (/bad auth|authentication failed/i.test(redacted)) {
    return 'Authentication failed — check your MongoDB username and password (URL-encode special characters like @, #, :, / in the password).';
  }
  if (/whitelist|IP address|Could not connect to any servers/i.test(redacted)) {
    return 'Could not reach MongoDB Atlas servers — check Network Access in Atlas and allow 0.0.0.0/0 (all IPs) for cloud hosting.';
  }
  if (/querySrv|ENOTFOUND|ESERVFAIL|ECONNREFUSED/i.test(redacted)) {
    return `DNS or network lookup failed (${err?.code || err?.name || 'network error'}) — verify your cluster hostname in MONGODB_URI.`;
  }
  if (/Invalid scheme|MongoParseError|URI malformed|unescaped/i.test(redacted)) {
    return 'Invalid MONGODB_URI format — ensure it starts with mongodb+srv:// or mongodb:// with no extra quotes or spaces.';
  }
  return redacted.slice(0, 200);
}

export async function connectMongo(): Promise<boolean> {
  if (!APP_CONFIG.mongoUri) {
    lastError = null;
    return false;
  }

  if (mongoose.connection.readyState === 1) {
    isConnected = true;
    lastError = null;
    return true;
  }

  if (!connectionPromise) {
    mongoose.set('strictQuery', true);
    mongoose.set('bufferCommands', false);
    connectionPromise = mongoose
      .connect(APP_CONFIG.mongoUri, {
        serverSelectionTimeoutMS: 5000,
        maxPoolSize: 10,
      })
      .then((m) => {
        isConnected = true;
        lastError = null;
        console.log('[MongoDB] Connected to Atlas cluster');
        return m;
      })
      .catch((err) => {
        isConnected = false;
        connectionPromise = null;
        lastError = sanitizeMongoError(err);
        console.error('[MongoDB] Connection failed, falling back to demo preview store:', lastError);
        throw err;
      });
  }

  try {
    await connectionPromise;
    return true;
  } catch {
    return false;
  }
}

export function getMongoStatus() {
  const ready = mongoose.connection.readyState === 1 && isConnected;
  return {
    configured: Boolean(APP_CONFIG.mongoUri),
    connected: ready,
    mode: ready ? 'mongodb_atlas' : 'demo_preview_store',
    readyState: mongoose.connection.readyState,
    lastError: ready ? null : lastError,
  };
}
