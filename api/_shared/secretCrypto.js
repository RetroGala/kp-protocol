// Server-side per-user AES-256-GCM encryption for sensitive user settings
// (Discord Webhook URLs and personal HenrikDev API keys stored in Supabase).

import crypto from 'node:crypto';

export const ENC_PREFIX = 'enc:v1:';
export const ALLOWED_SECRET_FIELDS = new Set(['discordWebhookUrl', 'apiKey']);

function getMasterSecret() {
  return (process.env.KP_SECRETS_KEY || process.env.KP_SERVER_SECRET || '').trim();
}

export function hasEncryptionKey() {
  return Boolean(getMasterSecret());
}

export function isEncryptedSecret(value) {
  return typeof value === 'string' && value.startsWith(ENC_PREFIX);
}

function deriveUserKey(userId) {
  const master = getMasterSecret();
  if (!master) {
    throw new Error('Server encryption key is not configured.');
  }
  const uid = String(userId || '').trim();
  if (!uid) {
    throw new Error('Missing user ID for secret key derivation.');
  }
  return Buffer.from(
    crypto.hkdfSync(
      'sha256',
      Buffer.from(master, 'utf8'),
      Buffer.from(uid, 'utf8'),
      Buffer.from('kp-protocol-secret-v1', 'utf8'),
      32
    )
  );
}

function buildAad(userId, field) {
  return Buffer.from(`${String(userId)}:${String(field)}`, 'utf8');
}

export function encryptUserSecret(value, userId, field) {
  if (!ALLOWED_SECRET_FIELDS.has(field)) {
    throw new Error(`Unsupported secret field: ${field}`);
  }
  const clean = String(value || '').trim();
  if (!clean) return '';

  if (isEncryptedSecret(clean)) {
    // Verify ciphertext integrity and ownership before accepting as already encrypted
    decryptUserSecret(clean, userId, field);
    return clean;
  }

  const key = deriveUserKey(userId);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(buildAad(userId, field));
  const encrypted = Buffer.concat([cipher.update(clean, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${ENC_PREFIX}${iv.toString('base64url')}.${tag.toString('base64url')}.${encrypted.toString('base64url')}`;
}

export function decryptUserSecret(value, userId, field) {
  const clean = String(value || '').trim();
  if (!clean) return '';
  if (!isEncryptedSecret(clean)) {
    // Backwards-compatible fallback for legacy plaintext rows
    return clean;
  }
  if (!ALLOWED_SECRET_FIELDS.has(field)) {
    throw new Error(`Unsupported secret field: ${field}`);
  }

  const payload = clean.slice(ENC_PREFIX.length);
  const parts = payload.split('.');
  if (parts.length !== 3) {
    throw new Error('Malformed encrypted secret payload.');
  }
  const [ivB64, tagB64, ctB64] = parts;
  const iv = Buffer.from(ivB64, 'base64url');
  const tag = Buffer.from(tagB64, 'base64url');
  const ciphertext = Buffer.from(ctB64, 'base64url');
  if (iv.length !== 12 || tag.length !== 16) {
    throw new Error('Invalid encrypted secret parameters.');
  }

  const key = deriveUserKey(userId);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAAD(buildAad(userId, field));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}
