import fs from 'node:fs';
import path from 'node:path';
import {
  DESKTOP_SHELL_VERSION,
  generateDesktopArchiveEntries,
  normalizeDesktopPlatform,
} from '../src/server/desktopTemplates';

const outDirArg = process.argv[2] || 'desktop-dist';
const platformArg = process.argv[3] || 'windows';
const serverUrlArg = process.argv[4] || 'https://chat.yourdomain.com';

const outDir = path.resolve(process.cwd(), outDirArg);
const platform = normalizeDesktopPlatform(platformArg);

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

const entries = generateDesktopArchiveEntries(serverUrlArg, 'rust', platform);
for (const entry of entries) {
  const destPath = path.join(outDir, entry.path);
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  fs.writeFileSync(destPath, entry.data);
  if (entry.executable) {
    try {
      fs.chmodSync(destPath, 0o755);
    } catch {
      // ignore chmod on Windows runners
    }
  }
}

console.log(
  `Exported RelayNAS Rust Desktop v${DESKTOP_SHELL_VERSION} (${platform}) to ${outDir} (${entries.length} files)`
);
