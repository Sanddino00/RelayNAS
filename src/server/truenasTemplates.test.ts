import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import type { NasRuntimeConfig } from '../shared/types';
import { initSchema } from './db';
import {
  DEFAULT_TRUENAS_APP_DIR,
  DEFAULT_TRUENAS_DATA_DIR,
  generateDeployScript,
  generateDockerfile,
  generateDockerignore,
  generateEnvTemplate,
  generateTrueNasComposeYaml,
  generateTrueNasReadme,
  resolveTrueNasDirs,
  shouldIncludePublicDeployEntry,
} from './truenasTemplates';

const SAMPLE_CONFIG: NasRuntimeConfig = {
  dataDir: '/data',
  dbPath: '/data/db/relaynas.sqlite',
  attachmentsDir: '/data/attachments',
  bandwidthLimitKbps: 0,
  perConnectionLimitKbps: 0,
  memoryLimitMb: 512,
  globalAutoDeleteMinutes: null,
  cloudflareTunnelUrl: 'https://chat.example.com',
  hostPort: 3000,
  truenasDatasetPath: '/mnt/big/big/TruenasApps/ComDC',
  turnEnabled: false,
  turnUrls: '',
  turnUsername: 'relaynas',
  turnCredential: '',
  turnRealm: 'relaynas.local',
};

test('fresh SQLite initialization starts completely empty with zero pre-seeded users or servers', () => {
  const db = new DatabaseSync(':memory:');
  try {
    initSchema(db);
    const userCount = (db.prepare('SELECT COUNT(*) AS cnt FROM users').get() as { cnt: number }).cnt;
    const serverCount = (db.prepare('SELECT COUNT(*) AS cnt FROM servers').get() as { cnt: number }).cnt;
    const channelCount = (db.prepare('SELECT COUNT(*) AS cnt FROM channels').get() as { cnt: number }).cnt;
    const messageCount = (db.prepare('SELECT COUNT(*) AS cnt FROM messages').get() as { cnt: number }).cnt;

    assert.equal(userCount, 0);
    assert.equal(serverCount, 0);
    assert.equal(channelCount, 0);
    assert.equal(messageCount, 0);

    // Verify 'user_plus' role is accepted directly on a fresh schema
    db.prepare(
      `INSERT INTO users (id, username, display_name, email, password_hash, global_role, created_at)
       VALUES ('u1', 'creator', 'Creator', NULL, 'hash', 'user_plus', 1700000000000)`
    ).run();
    const row = db.prepare('SELECT global_role FROM users WHERE id = ?').get('u1') as {
      global_role: string;
    };
    assert.equal(row.global_role, 'user_plus');
  } finally {
    db.close();
  }
});

test('initSchema migrates legacy users table non-destructively to support user_plus without losing existing accounts', () => {
  const db = new DatabaseSync(':memory:');
  try {
    // Simulate an older production TrueNAS SQLite database with the legacy CHECK constraint
    db.exec(`
      CREATE TABLE users (
        id TEXT PRIMARY KEY,
        username TEXT NOT NULL UNIQUE,
        display_name TEXT NOT NULL,
        email TEXT UNIQUE,
        password_hash TEXT NOT NULL,
        global_role TEXT NOT NULL CHECK(global_role IN ('admin', 'user')),
        avatar_color TEXT NOT NULL DEFAULT '#0095D5',
        icon_id TEXT,
        bio TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active', 'suspended')),
        public_key_jwk TEXT,
        encrypted_private_key TEXT,
        key_fingerprint TEXT,
        created_at INTEGER NOT NULL
      );
      INSERT INTO users (id, username, display_name, email, password_hash, global_role, created_at)
      VALUES ('usr_legacy_admin', 'nasadmin', 'NAS Admin', NULL, 'scrypt$salt$hash', 'admin', 1700000000000);
      INSERT INTO users (id, username, display_name, email, password_hash, global_role, created_at)
      VALUES ('usr_legacy_member', 'sam', 'Sam Ops', 'sam@nas.local', 'scrypt$salt$hash2', 'user', 1700000001000);
    `);

    // Run non-destructive upgrade migration
    initSchema(db);

    // Existing rows must remain intact
    const existingAdmin = db
      .prepare('SELECT username, global_role FROM users WHERE id = ?')
      .get('usr_legacy_admin') as { username: string; global_role: string } | undefined;
    assert.deepEqual(existingAdmin ? { ...existingAdmin } : undefined, {
      username: 'nasadmin',
      global_role: 'admin',
    });

    // Upgrading an existing user to 'user_plus' must succeed after migration
    db.prepare(`UPDATE users SET global_role = 'user_plus' WHERE id = ?`).run('usr_legacy_member');
    const upgraded = db
      .prepare('SELECT username, email, global_role FROM users WHERE id = ?')
      .get('usr_legacy_member') as { username: string; email: string | null; global_role: string };
    assert.deepEqual({ ...upgraded }, {
      username: 'sam',
      email: 'sam@nas.local',
      global_role: 'user_plus',
    });
  } finally {
    db.close();
  }
});

test('TrueNAS deploy templates exclude runtime data from builds and preserve external data on upgrades', () => {
  const dockerignore = generateDockerignore();
  assert.match(dockerignore, /^data$/m);
  assert.match(dockerignore, /^attachments$/m);
  assert.match(dockerignore, /^\*\.sqlite$/m);
  assert.match(dockerignore, /^\*\.db$/m);
  assert.match(dockerignore, /^\.env$/m);

  const dockerfile = generateDockerfile();
  assert.match(dockerfile, /COPY --from=builder \/app\/dist \.\/dist/);
  assert.match(dockerfile, /COPY --from=builder \/app\/public \.\/public/);
  assert.match(dockerfile, /VOLUME \["\/data"\]/);
  assert.doesNotMatch(dockerfile, /VOLUME \[.*\/data\/db/);
  assert.doesNotMatch(dockerfile, /VOLUME \[.*\/data\/attachments/);
  assert.match(dockerfile, /--legacy-peer-deps/);
  assert.match(dockerfile, /CMD \["\.\/node_modules\/\.bin\/tsx", "server\.ts"\]/);

  assert.equal(shouldIncludePublicDeployEntry('icons/icon-192.png'), true);
  assert.equal(shouldIncludePublicDeployEntry('public/icons/favicon.ico'), true);
  assert.equal(shouldIncludePublicDeployEntry('manifest.webmanifest'), true);
  assert.equal(shouldIncludePublicDeployEntry('sw.js'), true);
  assert.equal(shouldIncludePublicDeployEntry('assets/aistudio/screenshot.png'), false);
  assert.equal(shouldIncludePublicDeployEntry('public/assets/aistudio/screenshot.png'), false);
  assert.equal(shouldIncludePublicDeployEntry('.env'), false);

  assert.equal(DEFAULT_TRUENAS_APP_DIR, '/mnt/big/big/TruenasApps/ComDC');
  assert.equal(DEFAULT_TRUENAS_DATA_DIR, '/mnt/big/big/TruenasApps/ComDC/data');
  assert.deepEqual(
    resolveTrueNasDirs({ ...SAMPLE_CONFIG, truenasDatasetPath: '/mnt/big/big/TruenasApps/ComDC/data' }),
    {
      appDir: '/mnt/big/big/TruenasApps/ComDC',
      dataDir: '/mnt/big/big/TruenasApps/ComDC/data',
    }
  );

  const compose = generateTrueNasComposeYaml({ ...SAMPLE_CONFIG, truenasDatasetPath: '' });
  assert.match(compose, /image: relaynas:local/);
  assert.match(compose, /pull_policy: never/);
  assert.doesNotMatch(compose, /^\s*build:/m);
  assert.doesNotMatch(compose, /\$\{/);
  assert.match(compose, /"\/mnt\/big\/big\/TruenasApps\/ComDC\/data:\/data"/);
  assert.doesNotMatch(compose, /\/data\/data:\/data/);
  assert.match(compose, /MEMORY_LIMIT_MB: "512"/);
  assert.match(compose, /memory: 512M/);

  const composeUnlimited = generateTrueNasComposeYaml({ ...SAMPLE_CONFIG, memoryLimitMb: 0 });
  assert.match(composeUnlimited, /MEMORY_LIMIT_MB: "0"/);
  assert.doesNotMatch(composeUnlimited, /memory: 0M/);

  const script = generateDeployScript(SAMPLE_CONFIG);
  assert.match(script, /\/mnt\/big\/big\/TruenasApps\/ComDC\b/);
  assert.match(script, /ABS_DATA_DIR="\$\{ABS_APP_DIR\}\/data"/);
  assert.match(script, /Preserving existing persistent environment config/);
  assert.match(script, /zero-data-loss in-place upgrade/);
  assert.match(script, /--force-recreate/);
  assert.doesNotMatch(script, /rm -rf "\$\{ABS_DATA_DIR\}/);

  const envTpl = generateEnvTemplate(SAMPLE_CONFIG);
  assert.match(envTpl, /RELAYNAS_APP_DIR=\/mnt\/big\/big\/TruenasApps\/ComDC/);
  assert.match(envTpl, /MEMORY_LIMIT_MB=512/);

  const readme = generateTrueNasReadme(SAMPLE_CONFIG);
  assert.match(readme, /\/mnt\/big\/big\/TruenasApps\/ComDC`/);
  assert.match(readme, /\/mnt\/big\/big\/TruenasApps\/ComDC\/data/);
  assert.doesNotMatch(readme, /rm -rf \/mnt\/big\/big\/TruenasApps\/ComDC\s*$/m);
  assert.match(readme, /Fresh Empty Deployment/);
  assert.match(readme, /Zero-Data-Loss Update/);
});

test('generateTrueNasAutoUpdateComposeYaml defaults to manual TrueNAS Apps screen updates without Watchtower and supports opt-in Watchtower', async () => {
  const { generateTrueNasAutoUpdateComposeYaml } = await import('./truenasTemplates');

  // Default (manual update from TrueNAS Apps screen, no Watchtower)
  const defaultYaml = generateTrueNasAutoUpdateComposeYaml({
    ...SAMPLE_CONFIG,
    githubRepo: 'Sanddino00/RelayNAS',
  });
  assert.match(defaultYaml, /image: ghcr\.io\/sanddino00\/relaynas:latest/);
  assert.match(defaultYaml, /pull_policy: always/);
  assert.match(defaultYaml, /"\/mnt\/big\/big\/TruenasApps\/ComDC\/data:\/data"/);
  assert.doesNotMatch(defaultYaml, /containrrr\/watchtower/);
  assert.doesNotMatch(defaultYaml, /com\.centurylinklabs\.watchtower\.enable/);

  // Explicit opt-in to Watchtower
  const autoYaml = generateTrueNasAutoUpdateComposeYaml({
    ...SAMPLE_CONFIG,
    githubRepo: 'Sanddino00/RelayNAS',
    autoUpdateWatchtower: true,
  });
  assert.match(autoYaml, /image: ghcr\.io\/sanddino00\/relaynas:latest/);
  assert.match(autoYaml, /pull_policy: always/);
  assert.match(autoYaml, /com\.centurylinklabs\.watchtower\.enable: "true"/);
  assert.match(autoYaml, /image: containrrr\/watchtower:latest/);
  assert.match(autoYaml, /"\/mnt\/big\/big\/TruenasApps\/ComDC\/data:\/data"/);
});
