import crypto from 'node:crypto';

const SCRYPT_KEYLEN = 64;

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, SCRYPT_KEYLEN).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  const derived = crypto.scryptSync(password, salt, SCRYPT_KEYLEN);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function generateSessionToken(): string {
  return crypto.randomBytes(32).toString('base64url');
}

export function generateInviteCode(): string {
  return crypto.randomBytes(6).toString('base64url').toUpperCase();
}

export function generateRoomKeyBase64(): { keyBase64: string; fingerprint: string } {
  const key = crypto.randomBytes(32);
  const fingerprint = crypto
    .createHash('sha256')
    .update(key)
    .digest('hex')
    .slice(0, 16)
    .toUpperCase();
  return {
    keyBase64: key.toString('base64'),
    fingerprint,
  };
}

/**
 * Used ONLY during initial server database seed to store genuine AES-256-GCM
 * ciphertext for welcome messages (so SQLite never holds plaintext messages).
 * All live user messages are encrypted client-side via WebCrypto SubtleCrypto.
 */
export function encryptSeedMessageAesGcm(
  plaintext: string,
  roomKeyBase64: string
): { ciphertext: string; iv: string } {
  const key = Buffer.from(roomKeyBase64, 'base64');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  // WebCrypto AES-GCM appends the 16-byte authentication tag to the ciphertext
  const combined = Buffer.concat([enc, tag]);
  return {
    ciphertext: combined.toString('base64'),
    iv: iv.toString('base64'),
  };
}

/**
 * Wraps a raw 256-bit room key with a key derived from the server's invite code + serverId
 * via PBKDF2-SHA256 + AES-256-GCM (matching WebCrypto PBKDF2 + AES-GCM on the client).
 */
export function wrapRoomKeyWithInviteSecret(
  roomKeyBase64: string,
  inviteCode: string,
  serverId: string
): string {
  const salt = crypto.createHash('sha256').update(`relaynas-room-wrap:${serverId}`).digest();
  const wrappingKey = crypto.pbkdf2Sync(inviteCode, salt, 60000, 32, 'sha256');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', wrappingKey, iv);
  const rawRoomKey = Buffer.from(roomKeyBase64, 'base64');
  const enc = Buffer.concat([cipher.update(rawRoomKey), cipher.final()]);
  const tag = cipher.getAuthTag();
  const combined = Buffer.concat([enc, tag]);
  return JSON.stringify({
    v: 1,
    alg: 'PBKDF2-AES-256-GCM',
    iv: iv.toString('base64'),
    ct: combined.toString('base64'),
  });
}

/**
 * Unwraps a server's stored PBKDF2-AES-256-GCM room key using the server's invite code + serverId.
 * Used exclusively when an admin has opted their server into the built-in Server Bot
 * (to encrypt bot posts and evaluate Auto-Mod / prefix commands in memory without storing plaintext).
 */
export function unwrapRoomKeyWithInviteSecret(
  roomKeyWrapped: string,
  inviteCode: string,
  serverId: string
): { keyBase64: string; fingerprint: string } {
  const payload = JSON.parse(roomKeyWrapped) as { iv: string; ct: string };
  const salt = crypto.createHash('sha256').update(`relaynas-room-wrap:${serverId}`).digest();
  const wrappingKey = crypto.pbkdf2Sync(inviteCode, salt, 60000, 32, 'sha256');
  const iv = Buffer.from(payload.iv, 'base64');
  const combined = Buffer.from(payload.ct, 'base64');
  if (combined.length < 16) {
    throw new Error('Invalid wrapped room key payload.');
  }
  const enc = combined.subarray(0, combined.length - 16);
  const tag = combined.subarray(combined.length - 16);
  const decipher = crypto.createDecipheriv('aes-256-gcm', wrappingKey, iv);
  decipher.setAuthTag(tag);
  const rawRoomKey = Buffer.concat([decipher.update(enc), decipher.final()]);
  const fingerprint = crypto
    .createHash('sha256')
    .update(rawRoomKey)
    .digest('hex')
    .slice(0, 16)
    .toUpperCase();
  return {
    keyBase64: rawRoomKey.toString('base64'),
    fingerprint,
  };
}

/**
 * Decrypts a WebCrypto-compatible AES-256-GCM message ciphertext in memory for Server Bot inspection.
 */
export function decryptSeedMessageAesGcm(
  ciphertext: string,
  ivBase64: string,
  roomKeyBase64: string
): string {
  const key = Buffer.from(roomKeyBase64, 'base64');
  const iv = Buffer.from(ivBase64, 'base64');
  const combined = Buffer.from(ciphertext, 'base64');
  if (combined.length < 16) {
    throw new Error('Invalid AES-GCM ciphertext.');
  }
  const enc = combined.subarray(0, combined.length - 16);
  const tag = combined.subarray(combined.length - 16);
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(tag);
  const plain = Buffer.concat([decipher.update(enc), decipher.final()]);
  return plain.toString('utf8');
}

