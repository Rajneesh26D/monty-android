import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const androidVersion = JSON.parse(readFileSync(new URL('./android-version.json', import.meta.url), 'utf8'));
let shortCommit = 'dev';
try {
  shortCommit = execSync('git rev-parse --short HEAD', { encoding: 'utf8' }).trim();
} catch {
  /* Fallback when git metadata is unavailable. */
}

export default defineConfig({
  plugins: [react()],
  define: {
    __MONTY_VERSION__: JSON.stringify(androidVersion.versionName),
    __MONTY_BUILD__: JSON.stringify(androidVersion.versionCode),
    __MONTY_COMMIT__: JSON.stringify(shortCommit),
  },
  server: { host: '0.0.0.0' },
  build: { target: 'chrome80', chunkSizeWarningLimit: 1800 },
});
