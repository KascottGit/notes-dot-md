import { fileURLToPath } from 'node:url';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vite';

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url));

/** The app as it is, but on the fake Drive: only `drive/appDrive` is swapped. */
export default defineConfig({
  root: here('.'),
  publicDir: here('../public'),
  cacheDir: here('../node_modules/.vite-harness'),
  define: { __BUILD_ID__: JSON.stringify('harness') },
  resolve: { alias: [{ find: /^.*\/drive\/appDrive$/, replacement: here('./appDrive.ts') }] },
  plugins: [svelte({ configFile: here('../svelte.config.js') })],
  server: { fs: { allow: [here('..')] } },
});
