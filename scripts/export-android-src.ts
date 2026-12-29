import fs from 'node:fs';
import path from 'node:path';
import {
  ANDROID_APP_VERSION,
  generateAndroidArchiveEntries,
} from '../src/server/androidTemplates';

const outDirArg = process.argv[2] || 'android-dist';
const serverUrlArg = process.argv[3] || 'https://chat.yourdomain.com';

const outDir = path.resolve(process.cwd(), outDirArg);

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

const entries = generateAndroidArchiveEntries(serverUrlArg);
for (const entry of entries) {
  const destPath = path.join(outDir, entry.path);
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  fs.writeFileSync(destPath, entry.data);
  if (entry.executable) {
    try {
      fs.chmodSync(destPath, 0o755);
    } catch {
      // ignore chmod failures on non-POSIX runners
    }
  }
}

console.log(
  `Exported RelayNAS Android v${ANDROID_APP_VERSION} to ${outDir} (${entries.length} files)`
);
