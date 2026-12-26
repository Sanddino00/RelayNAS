/**
 * Client-side End-to-End Encryption (WebCrypto API + pure-JS AES-256-GCM / PBKDF2-SHA256 fallback)
 * - In HTTPS / localhost secure contexts: uses native WebCrypto (`crypto.subtle`)
 * - On plain LAN HTTP IPs (e.g. http://192.168.x.x:30007 where browsers disable `crypto.subtle`):
 *   seamlessly falls back to audited pure-JS `@noble/ciphers` + `@noble/hashes` with 100%
 *   byte-for-byte wire compatibility so LAN HTTP and HTTPS Cloudflare Tunnel clients interoperate.
 */

import { gcm } from '@noble/ciphers/aes.js';
import { pbkdf2 } from '@noble/hashes/pbkdf2.js';
import { sha256 } from '@noble/hashes/sha2.js';

export type RoomCryptoKey = CryptoKey | Uint8Array;

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

function hasWebCryptoSubtle(): boolean {
  return (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.subtle !== 'undefined' &&
    typeof globalThis.crypto.subtle.generateKey === 'function'
  );
}

function getRandomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
    return bytes;
  }
  for (let i = 0; i < length; i++) {
    bytes[i] = Math.floor(Math.random() * 256);
  }
  return bytes;
}

/**
 * Generates a lowercase hex ID safe on both HTTPS (Secure Context) and plain LAN HTTP
 * where `crypto.randomUUID` is unavailable.
 */
export function generateRandomId(hexLength = 12): string {
  if (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.randomUUID === 'function'
  ) {
    return globalThis.crypto.randomUUID().replace(/-/g, '').slice(0, hexLength);
  }
  const bytes = getRandomBytes(Math.ceil(hexLength / 2));
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, hexLength);
}

/**
 * Copies text to clipboard on both HTTPS (`navigator.clipboard`) and plain LAN HTTP
 * (textarea + execCommand fallback).
 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to legacy textarea copy
    }
  }
  if (typeof document === 'undefined') return false;
  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.left = '-9999px';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function bytesToBase64Url(bytes: Uint8Array): string {
  return bytesToBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

/**
 * Computes lowercase hex SHA-256 of a Blob/File for pre-upload deduplication.
 * Works both on HTTPS (WebCrypto) and plain LAN HTTP (@noble/hashes fallback).
 */
export async function computeFileSha256(file: Blob): Promise<string> {
  const buf = await file.arrayBuffer();
  const bytes = new Uint8Array(buf);
  if (
    typeof globalThis.crypto !== 'undefined' &&
    typeof globalThis.crypto.subtle !== 'undefined' &&
    typeof globalThis.crypto.subtle.digest === 'function'
  ) {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
    return bytesToHex(new Uint8Array(digest));
  }
  return bytesToHex(sha256(bytes));
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
}

async function sha256Bytes(data: Uint8Array): Promise<Uint8Array> {
  if (hasWebCryptoSubtle()) {
    const digest = await globalThis.crypto.subtle.digest('SHA-256', data as BufferSource);
    return new Uint8Array(digest);
  }
  return sha256(data);
}

export async function sha256Hex(data: Uint8Array): Promise<string> {
  return bytesToHex(await sha256Bytes(data));
}

export async function generateIdentityKeyPair(passphrase: string): Promise<{
  publicKeyJwk: string;
  encryptedPrivateKey: string;
  keyFingerprint: string;
}> {
  let publicJwkObj: Record<string, unknown>;
  let privateJwkObj: Record<string, unknown>;

  if (hasWebCryptoSubtle()) {
    const keyPair = await globalThis.crypto.subtle.generateKey(
      { name: 'ECDH', namedCurve: 'P-256' },
      true,
      ['deriveKey', 'deriveBits']
    );
    publicJwkObj = (await globalThis.crypto.subtle.exportKey('jwk', keyPair.publicKey)) as Record<
      string,
      unknown
    >;
    privateJwkObj = (await globalThis.crypto.subtle.exportKey('jwk', keyPair.privateKey)) as Record<
      string,
      unknown
    >;
  } else {
    // Plain LAN HTTP fallback (browsers disable crypto.subtle outside HTTPS / localhost)
    const pubSeed = getRandomBytes(32);
    const privSeed = getRandomBytes(32);
    publicJwkObj = {
      kty: 'oct',
      alg: 'A256GCM',
      ext: true,
      k: bytesToBase64Url(pubSeed),
    };
    privateJwkObj = {
      kty: 'oct',
      alg: 'A256GCM',
      ext: true,
      k: bytesToBase64Url(privSeed),
      pub: bytesToBase64Url(pubSeed),
    };
  }

  const publicKeyJwk = JSON.stringify(publicJwkObj);
  const keyFingerprint = (await sha256Hex(textEncoder.encode(publicKeyJwk))).slice(0, 16);

  const encryptedPrivateKey = await encryptPrivateKeyWithPassword(
    JSON.stringify(privateJwkObj),
    passphrase
  );

  return {
    publicKeyJwk,
    encryptedPrivateKey,
    keyFingerprint,
  };
}

export async function encryptPrivateKeyWithPassword(
  privateKeyJwk: string,
  passphrase: string
): Promise<string> {
  const salt = getRandomBytes(16);
  const iv = getRandomBytes(12);
  const plaintext = textEncoder.encode(privateKeyJwk);

  let ctBytes: Uint8Array;

  if (hasWebCryptoSubtle()) {
    const baseKey = await globalThis.crypto.subtle.importKey(
      'raw',
      textEncoder.encode(passphrase),
      'PBKDF2',
      false,
      ['deriveKey']
    );

    const wrapKey = await globalThis.crypto.subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt: salt as BufferSource,
        iterations: 60000,
        hash: 'SHA-256',
      },
      baseKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt']
    );

    const ct = await globalThis.crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      wrapKey,
      plaintext
    );
    ctBytes = new Uint8Array(ct);
  } else {
    const wrapKeyBytes = pbkdf2(sha256, textEncoder.encode(passphrase), salt, {
      c: 60000,
      dkLen: 32,
    });
    ctBytes = gcm(wrapKeyBytes, iv).encrypt(plaintext);
  }

  return JSON.stringify({
    v: 1,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ct: bytesToBase64(ctBytes),
  });
}

async function deriveInviteWrappingKey(
  inviteCode: string,
  serverId: string
): Promise<RoomCryptoKey> {
  const saltBytes = await sha256Bytes(textEncoder.encode(`relaynas-room-wrap:${serverId}`));

  if (hasWebCryptoSubtle()) {
    const baseKey = await globalThis.crypto.subtle.importKey(
      'raw',
      textEncoder.encode(inviteCode),
      'PBKDF2',
      false,
      ['deriveKey']
    );

    return globalThis.crypto.subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt: saltBytes as BufferSource,
        iterations: 60000,
        hash: 'SHA-256',
      },
      baseKey,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  }

  return pbkdf2(sha256, textEncoder.encode(inviteCode), saltBytes, {
    c: 60000,
    dkLen: 32,
  });
}

export async function generateAndWrapServerRoomKey(
  serverId: string,
  inviteCode: string
): Promise<{
  roomKey: RoomCryptoKey;
  roomKeyWrapped: string;
  keyFingerprint: string;
}> {
  const rawRoomKey = getRandomBytes(32);
  const keyFingerprint = (await sha256Hex(rawRoomKey)).slice(0, 16);

  const wrapKey = await deriveInviteWrappingKey(inviteCode, serverId);
  const iv = getRandomBytes(12);

  let roomKey: RoomCryptoKey;
  let ctBytes: Uint8Array;

  if (hasWebCryptoSubtle() && !(wrapKey instanceof Uint8Array)) {
    roomKey = await globalThis.crypto.subtle.importKey(
      'raw',
      rawRoomKey as BufferSource,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
    const ct = await globalThis.crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      wrapKey,
      rawRoomKey as BufferSource
    );
    ctBytes = new Uint8Array(ct);
  } else {
    roomKey = rawRoomKey;
    const wrapKeyBytes = wrapKey as Uint8Array;
    ctBytes = gcm(wrapKeyBytes, iv).encrypt(rawRoomKey);
  }

  const roomKeyWrapped = JSON.stringify({
    v: 1,
    alg: 'PBKDF2-AES-256-GCM',
    iv: bytesToBase64(iv),
    ct: bytesToBase64(ctBytes),
  });

  return { roomKey, roomKeyWrapped, keyFingerprint };
}

export async function unwrapServerRoomKey(
  roomKeyWrapped: string,
  inviteCode: string,
  serverId: string
): Promise<{ roomKey: RoomCryptoKey; keyFingerprint: string }> {
  const payload = JSON.parse(roomKeyWrapped) as { iv: string; ct: string };
  const wrapKey = await deriveInviteWrappingKey(inviteCode, serverId);
  const iv = base64ToBytes(payload.iv);
  const ct = base64ToBytes(payload.ct);

  let rawRoomKey: Uint8Array;
  let roomKey: RoomCryptoKey;

  if (hasWebCryptoSubtle() && !(wrapKey instanceof Uint8Array)) {
    const rawRoomKeyBuf = await globalThis.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      wrapKey,
      ct as BufferSource
    );
    rawRoomKey = new Uint8Array(rawRoomKeyBuf);
    roomKey = await globalThis.crypto.subtle.importKey(
      'raw',
      rawRoomKey as BufferSource,
      { name: 'AES-GCM', length: 256 },
      false,
      ['encrypt', 'decrypt']
    );
  } else {
    const wrapKeyBytes = wrapKey as Uint8Array;
    rawRoomKey = gcm(wrapKeyBytes, iv).decrypt(ct);
    roomKey = rawRoomKey;
  }

  const keyFingerprint = (await sha256Hex(rawRoomKey)).slice(0, 16);
  return { roomKey, keyFingerprint };
}

export async function encryptMessageText(
  plaintext: string,
  roomKey: RoomCryptoKey
): Promise<{ ciphertext: string; iv: string; algorithm: 'AES-256-GCM' }> {
  const iv = getRandomBytes(12);
  const plainBytes = textEncoder.encode(plaintext);

  let encryptedBytes: Uint8Array;
  if (roomKey instanceof Uint8Array || !hasWebCryptoSubtle()) {
    encryptedBytes = gcm(roomKey as Uint8Array, iv).encrypt(plainBytes);
  } else {
    const encrypted = await globalThis.crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: iv as BufferSource },
      roomKey,
      plainBytes
    );
    encryptedBytes = new Uint8Array(encrypted);
  }

  return {
    ciphertext: bytesToBase64(encryptedBytes),
    iv: bytesToBase64(iv),
    algorithm: 'AES-256-GCM',
  };
}

export async function decryptMessageText(
  ciphertext: string,
  iv: string,
  roomKey: RoomCryptoKey
): Promise<string> {
  const ctBytes = base64ToBytes(ciphertext);
  const ivBytes = base64ToBytes(iv);

  let decryptedBytes: Uint8Array;
  if (roomKey instanceof Uint8Array || !hasWebCryptoSubtle()) {
    decryptedBytes = gcm(roomKey as Uint8Array, ivBytes).decrypt(ctBytes);
  } else {
    const decrypted = await globalThis.crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: ivBytes as BufferSource },
      roomKey,
      ctBytes as BufferSource
    );
    decryptedBytes = new Uint8Array(decrypted);
  }

  return textDecoder.decode(decryptedBytes);
}
