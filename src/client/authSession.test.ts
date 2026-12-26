import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AUTH_SESSION_STORAGE_KEY,
  LAST_NAV_STORAGE_KEY,
  clearStoredSessionToken,
  loadLastNavState,
  loadStoredSessionToken,
  saveLastNavState,
  saveStoredSessionToken,
  type StorageLike,
} from './authSession';

function createMemoryStorage(): StorageLike {
  const map = new Map<string, string>();
  return {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
    removeItem: (k) => {
      map.delete(k);
    },
  };
}

test('saveStoredSessionToken persists to localStorage when rememberMe is true and survives reload', () => {
  const local = createMemoryStorage();
  const session = createMemoryStorage();

  saveStoredSessionToken('tok_persistent_1234567890', true, local, session);

  assert.ok(local.getItem(AUTH_SESSION_STORAGE_KEY));
  assert.equal(session.getItem(AUTH_SESSION_STORAGE_KEY), null);

  const loaded = loadStoredSessionToken(local, session);
  assert.equal(loaded?.token, 'tok_persistent_1234567890');
  assert.equal(loaded?.rememberMe, true);
});

test('saveStoredSessionToken uses sessionStorage when rememberMe is false and clears localStorage', () => {
  const local = createMemoryStorage();
  const session = createMemoryStorage();

  saveStoredSessionToken('tok_persistent_1234567890', true, local, session);
  saveStoredSessionToken('tok_session_only_987654321', false, local, session);

  assert.equal(local.getItem(AUTH_SESSION_STORAGE_KEY), null);
  assert.ok(session.getItem(AUTH_SESSION_STORAGE_KEY));

  const loaded = loadStoredSessionToken(local, session);
  assert.equal(loaded?.token, 'tok_session_only_987654321');
  assert.equal(loaded?.rememberMe, false);
});

test('clearStoredSessionToken clears both storages and last navigation state', () => {
  const local = createMemoryStorage();
  const session = createMemoryStorage();

  saveStoredSessionToken('tok_persistent_1234567890', true, local, session);
  saveLastNavState(
    {
      navMode: 'servers',
      activeServerId: 'srv_1',
      activeChannelId: 'ch_1',
      activeDmThreadId: null,
    },
    local
  );

  assert.ok(local.getItem(LAST_NAV_STORAGE_KEY));
  clearStoredSessionToken(local, session);

  assert.equal(loadStoredSessionToken(local, session), null);
  assert.equal(loadLastNavState(local), null);
});

test('loadStoredSessionToken ignores malformed JSON or short tokens safely', () => {
  const local = createMemoryStorage();
  const session = createMemoryStorage();

  local.setItem(AUTH_SESSION_STORAGE_KEY, '{bad json');
  assert.equal(loadStoredSessionToken(local, session), null);

  local.setItem(AUTH_SESSION_STORAGE_KEY, JSON.stringify({ token: 'short' }));
  assert.equal(loadStoredSessionToken(local, session), null);
});

test('loadLastNavState and saveLastNavState round-trip server and DM view selections', () => {
  const local = createMemoryStorage();
  saveLastNavState(
    {
      navMode: 'dms',
      activeServerId: 'srv_main',
      activeChannelId: 'ch_general',
      activeDmThreadId: 'dm_42',
    },
    local
  );

  assert.deepEqual(loadLastNavState(local), {
    navMode: 'dms',
    activeServerId: 'srv_main',
    activeChannelId: 'ch_general',
    activeDmThreadId: 'dm_42',
  });
});
