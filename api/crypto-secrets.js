// Vercel Serverless Endpoint: Authenticated AES-256-GCM encrypt/decrypt for user secrets
// POST /api/crypto-secrets { action: 'encrypt' | 'decrypt', items: [{ field, value }] }

import { parseJsonBody, verifySupabaseUser } from './_shared/serverAuth.js';
import {
  ALLOWED_SECRET_FIELDS,
  decryptUserSecret,
  encryptUserSecret,
  hasEncryptionKey,
} from './_shared/secretCrypto.js';

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }
  if (req.method !== 'POST') {
    return res.status(405).json({ error: 'Method Not Allowed' });
  }

  try {
    const { user } = await verifySupabaseUser(req);
    if (!hasEncryptionKey()) {
      return res.status(500).json({ error: 'Server encryption key not configured.' });
    }

    const body = parseJsonBody(req);
    const action = body?.action === 'decrypt' ? 'decrypt' : body?.action === 'encrypt' ? 'encrypt' : '';
    const items = Array.isArray(body?.items) ? body.items : null;

    if (!action || !items || items.length > 60) {
      return res.status(400).json({ error: 'Invalid crypto request payload.' });
    }

    const values = [];
    for (const item of items) {
      const field = String(item?.field || '').trim();
      if (!ALLOWED_SECRET_FIELDS.has(field)) {
        return res.status(400).json({ error: 'Unsupported secret field.' });
      }
      const rawVal = String(item?.value ?? '');
      if (rawVal.length > 1024) {
        return res.status(400).json({ error: 'Secret value exceeds maximum length.' });
      }

      if (action === 'encrypt') {
        values.push(encryptUserSecret(rawVal, user.id, field));
      } else {
        try {
          values.push(decryptUserSecret(rawVal, user.id, field));
        } catch {
          values.push('');
        }
      }
    }

    return res.status(200).json({ ok: true, values });
  } catch (err) {
    return res.status(err?.status || 500).json({ error: err?.message || 'Crypto request failed.' });
  }
}
