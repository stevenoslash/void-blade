import { defineConfig } from 'vite';

export default defineConfig({
  base: './', // relative URLs: works on GitHub Pages sub-paths, in ZIPs and in wallpaper hosts
  build: { target: 'es2022', assetsInlineLimit: 0 },
});
