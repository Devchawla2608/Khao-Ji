import crypto from 'crypto';

const ALLOWED_IMAGE_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_UPLOAD_BYTES = 4 * 1024 * 1024; // 4 MB

export function isCloudinaryConfigured(): boolean {
  return Boolean(
    process.env.CLOUDINARY_CLOUD_NAME?.trim() &&
      process.env.CLOUDINARY_API_KEY?.trim() &&
      process.env.CLOUDINARY_API_SECRET?.trim()
  );
}

export interface CloudinaryUploadResult {
  url: string;
  publicId: string;
  width: number;
  height: number;
  bytes: number;
}

/**
 * Validates a base64 image data URI and uploads it to Cloudinary using a server-side SHA-1 signature.
 * Keeps CLOUDINARY_API_SECRET strictly on the server and never accepts arbitrary remote URLs (SSRF-safe).
 */
export async function uploadImageToCloudinary(
  dataUri: string,
  folder: 'katora/restaurants' | 'katora/dishes' | 'katora/profiles' = 'katora/dishes'
): Promise<CloudinaryUploadResult> {
  const cloudName = process.env.CLOUDINARY_CLOUD_NAME?.trim() || '';
  const apiKey = process.env.CLOUDINARY_API_KEY?.trim() || '';
  const apiSecret = process.env.CLOUDINARY_API_SECRET?.trim() || '';

  if (!cloudName || !apiKey || !apiSecret) {
    throw new Error('Cloudinary credentials are not configured on the server.');
  }

  // Strictly validate data URI format and allowlisted MIME types
  const match = dataUri.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
  if (!match) {
    throw new Error('Only JPEG, PNG, and WebP base64 images are allowed.');
  }
  const mimeType = match[1];
  const base64Body = match[2];
  if (!ALLOWED_IMAGE_MIME_TYPES.has(mimeType)) {
    throw new Error('Unsupported image type.');
  }

  const buf = Buffer.from(base64Body, 'base64');
  if (buf.length === 0 || buf.length > MAX_UPLOAD_BYTES) {
    throw new Error('Image must be between 1 byte and 4 MB.');
  }

  // Basic magic-byte check to ensure payload matches declared image type
  const isJpeg = buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
  const isPng = buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47;
  const isWebp = buf.length > 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP';
  if (
    (mimeType === 'image/jpeg' && !isJpeg) ||
    (mimeType === 'image/png' && !isPng) ||
    (mimeType === 'image/webp' && !isWebp)
  ) {
    throw new Error('Uploaded file contents do not match the declared image format.');
  }

  const timestamp = String(Math.floor(Date.now() / 1000));
  const paramsToSign = `folder=${folder}&timestamp=${timestamp}`;
  const signature = crypto.createHash('sha1').update(`${paramsToSign}${apiSecret}`).digest('hex');

  const form = new FormData();
  form.append('file', dataUri);
  form.append('api_key', apiKey);
  form.append('timestamp', timestamp);
  form.append('folder', folder);
  form.append('signature', signature);

  // Hardcoded Cloudinary HTTPS endpoint (zero SSRF risk)
  const endpoint = `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName)}/image/upload`;
  const res = await fetch(endpoint, { method: 'POST', body: form });
  const body: any = await res.json().catch(() => ({}));

  if (!res.ok || !body?.secure_url) {
    throw new Error(body?.error?.message || 'Cloudinary image upload failed.');
  }

  return {
    url: String(body.secure_url),
    publicId: String(body.public_id || ''),
    width: Number(body.width || 0),
    height: Number(body.height || 0),
    bytes: Number(body.bytes || buf.length),
  };
}
