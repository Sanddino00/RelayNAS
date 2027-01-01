import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildInviteUrl,
  extractInviteCode,
  extractInviteCodeFromLocation,
  isLocalOrLanHostname,
  resolveInviteBaseUrl,
} from './inviteLinks';

test('resolveInviteBaseUrl uses the live app subdomain first and falls back to configured tunnel on localhost/LAN', () => {
  assert.equal(
    resolveInviteBaseUrl({
      browserOrigin: 'https://chat.sanddino.net',
      configuredPublicUrl: 'https://other.sanddino.net',
    }),
    'https://chat.sanddino.net'
  );

  assert.equal(
    resolveInviteBaseUrl({
      browserOrigin: 'http://localhost:3000',
      configuredPublicUrl: 'https://chat.sanddino.net/some/path',
    }),
    'https://chat.sanddino.net'
  );

  assert.equal(
    resolveInviteBaseUrl({
      browserOrigin: 'http://192.168.1.50:30008',
      configuredPublicUrl: 'https://relay.myhomelab.org',
    }),
    'https://relay.myhomelab.org'
  );

  assert.equal(
    resolveInviteBaseUrl({
      browserOrigin: 'http://192.168.1.50:30008',
      configuredPublicUrl: 'https://chat.yourdomain.com',
    }),
    'http://192.168.1.50:30008'
  );

  assert.equal(
    resolveInviteBaseUrl({
      browserOrigin: 'javascript:alert(1)',
      configuredPublicUrl: 'https://relay.myhomelab.org',
    }),
    'https://relay.myhomelab.org'
  );
});

test('isLocalOrLanHostname identifies loopback and private RFC1918 hosts', () => {
  assert.equal(isLocalOrLanHostname('localhost'), true);
  assert.equal(isLocalOrLanHostname('127.0.0.1'), true);
  assert.equal(isLocalOrLanHostname('192.168.1.10'), true);
  assert.equal(isLocalOrLanHostname('10.0.0.5'), true);
  assert.equal(isLocalOrLanHostname('172.20.0.2'), true);
  assert.equal(isLocalOrLanHostname('truenas.local'), true);
  assert.equal(isLocalOrLanHostname('chat.sanddino.net'), false);
  assert.equal(isLocalOrLanHostname('172.32.0.1'), false);
});

test('buildInviteUrl builds canonical subdomain invite links', () => {
  assert.equal(
    buildInviteUrl('8jzab5e0', 'https://chat.sanddino.net/'),
    'https://chat.sanddino.net/invite/8JZAB5E0'
  );
  assert.equal(
    buildInviteUrl('NAS-HSOE-9992', 'https://chat.sanddino.net:8443/channels'),
    'https://chat.sanddino.net:8443/invite/NAS-HSOE-9992'
  );
  assert.equal(buildInviteUrl('8JZAB5E0', ''), '/invite/8JZAB5E0');
});

test('extractInviteCode accepts raw codes, relative paths, and full subdomain URLs', () => {
  assert.equal(extractInviteCode('8jzab5e0'), '8JZAB5E0');
  assert.equal(extractInviteCode('  NAS-HSOE-9992  '), 'NAS-HSOE-9992');
  assert.equal(extractInviteCode('/invite/8JZAB5E0'), '8JZAB5E0');
  assert.equal(extractInviteCode('https://chat.sanddino.net/invite/8JZAB5E0'), '8JZAB5E0');
  assert.equal(
    extractInviteCode('https://chat.sanddino.net/invite/NAS-HSOE-9992/?utm=1'),
    'NAS-HSOE-9992'
  );
  assert.equal(extractInviteCode('chat.sanddino.net/invite/8JZAB5E0'), '8JZAB5E0');
  assert.equal(extractInviteCode('https://chat.sanddino.net/?invite=8JZAB5E0'), '8JZAB5E0');
  assert.equal(extractInviteCode('javascript:alert(1)'), null);
  assert.equal(extractInviteCode('https://chat.sanddino.net/other/path'), null);
  assert.equal(extractInviteCode(''), null);
});

test('extractInviteCodeFromLocation parses /invite/:code and ?invite=:code', () => {
  assert.equal(extractInviteCodeFromLocation('/invite/8JZAB5E0', ''), '8JZAB5E0');
  assert.equal(extractInviteCodeFromLocation('/invite/NAS-HSOE-9992/', ''), 'NAS-HSOE-9992');
  assert.equal(extractInviteCodeFromLocation('/', '?invite=8jzab5e0'), '8JZAB5E0');
  assert.equal(extractInviteCodeFromLocation('/', ''), null);
  assert.equal(extractInviteCodeFromLocation('/api/health', ''), null);
});
