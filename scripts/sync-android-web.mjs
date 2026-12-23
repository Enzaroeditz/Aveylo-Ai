import { cpSync, existsSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const ROOT = resolve(__dirname, '..');
const DIST_DIR = resolve(ROOT, 'dist');
const ANDROID_ASSETS_WEB = resolve(ROOT, 'moshi-android/app/src/main/assets/web');

if (!existsSync(resolve(DIST_DIR, 'index.html'))) {
  console.error('[sync-android-web] Missing dist/index.html. Run vite build first.');
  process.exit(1);
}

rmSync(ANDROID_ASSETS_WEB, { recursive: true, force: true });
mkdirSync(ANDROID_ASSETS_WEB, { recursive: true });
cpSync(DIST_DIR, ANDROID_ASSETS_WEB, {
  recursive: true,
  filter: (src) => {
    const rel = relative(DIST_DIR, src).replace(/\\/g, '/');
    return rel !== 'assets/aistudio' && !rel.startsWith('assets/aistudio/');
  },
});

console.log(`[sync-android-web] Synced dist/ (excluding assets/aistudio) -> ${ANDROID_ASSETS_WEB}`);
