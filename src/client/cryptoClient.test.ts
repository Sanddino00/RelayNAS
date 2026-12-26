import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decryptMessageText,
  encryptMessageText,
  generateAndWrapServerRoomKey,
  generateIdentityKeyPair,
  generateRandomId,
  sha256Hex,
  unwrapServerRoomKey,
} from './cryptoClient';

async function withNoSubtleCrypto<T>(fn: () => Promise<T>): Promise<T> {
  const originalCrypto = globalThis.crypto;
  const fakeHttpCrypto = {
    getRandomValues: originalCrypto.getRandomValues.bind(originalCrypto),
    subtle: undefined,
  };
  Object.defineProperty(globalThis, 'crypto', {
    value: fakeHttpCrypto,
    configurable: true,
    writable: true,
  });
  try {
    return await fn();
  } finally {
    Object.defineProperty(globalThis, 'crypto', {
      value: originalCrypto,
      configurable: true,
      writable: true,
    });
  }
}

test('cryptoClient works cleanly on plain LAN HTTP when crypto.subtle is unavailable', async () => {
  await withNoSubtleCrypto(async () => {
    const randId = generateRandomId(12);
    assert.match(randId, /^[0-9a-f]{12}$/);

    const id = await generateIdentityKeyPair('MySuperSecretPass123!');
    assert.ok(id.publicKeyJwk.length > 20);
    assert.equal(id.keyFingerprint.length, 16);
    assert.equal(JSON.parse(id.encryptedPrivateKey).v, 1);

    const wrapped = await generateAndWrapServerRoomKey('srv_lan_1', 'NAS-ABCD-1234');
    assert.equal(wrapped.keyFingerprint.length, 16);

    const unwrapped = await unwrapServerRoomKey(wrapped.roomKeyWrapped, 'NAS-ABCD-1234', 'srv_lan_1');
    assert.equal(unwrapped.keyFingerprint, wrapped.keyFingerprint);

    const enc = await encryptMessageText('Hello from TrueNAS LAN HTTP!', unwrapped.roomKey);
    const dec = await decryptMessageText(enc.ciphertext, enc.iv, wrapped.roomKey);
    assert.equal(dec, 'Hello from TrueNAS LAN HTTP!');
  });
});

test('cryptoClient is 100% byte-for-byte interoperable between LAN HTTP fallback and HTTPS WebCrypto', async () => {
  // 1. Create server & encrypt message on plain LAN HTTP (no crypto.subtle)
  const httpCreated = await withNoSubtleCrypto(async () => {
    const wrapped = await generateAndWrapServerRoomKey('srv_interop', 'INV-9988');
    const enc = await encryptMessageText('Encrypted over LAN HTTP', wrapped.roomKey);
    const hash = await sha256Hex(new TextEncoder().encode('relaynas-check'));
    return { wrapped, enc, hash };
  });

  // 2. Unwrap & decrypt on HTTPS (native WebCrypto crypto.subtle)
  const httpsHash = await sha256Hex(new TextEncoder().encode('relaynas-check'));
  assert.equal(httpsHash, httpCreated.hash);

  const httpsUnwrapped = await unwrapServerRoomKey(
    httpCreated.wrapped.roomKeyWrapped,
    'INV-9988',
    'srv_interop'
  );
  assert.equal(httpsUnwrapped.keyFingerprint, httpCreated.wrapped.keyFingerprint);

  const decryptedOnHttps = await decryptMessageText(
    httpCreated.enc.ciphertext,
    httpCreated.enc.iv,
    httpsUnwrapped.roomKey
  );
  assert.equal(decryptedOnHttps, 'Encrypted over LAN HTTP');

  // 3. Encrypt reply on HTTPS (WebCrypto) -> decrypt on plain LAN HTTP (pure-JS fallback)
  const httpsReply = await encryptMessageText('Reply over Cloudflare HTTPS', httpsUnwrapped.roomKey);
  const decryptedOnHttp = await withNoSubtleCrypto(async () => {
    const httpUnwrapped = await unwrapServerRoomKey(
      httpCreated.wrapped.roomKeyWrapped,
      'INV-9988',
      'srv_interop'
    );
    return decryptMessageText(httpsReply.ciphertext, httpsReply.iv, httpUnwrapped.roomKey);
  });
  assert.equal(decryptedOnHttp, 'Reply over Cloudflare HTTPS');
});
