import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// 瀏覽器支援範圍沿用 Vite 5 的預設值（Safari 14、Chrome 87、Firefox 78、Edge 88）。
// Vite 8 預設提高到 Safari 16.4／Chrome 111，CSS 壓縮會把 max-width 改寫成較舊 iPhone 讀不懂的寫法，
// 令手機版排版失效。要收窄支援範圍，請另行決定後再改這裏。
const BROWSER_TARGET = ['es2020', 'edge88', 'firefox78', 'chrome87', 'safari14'];

// mode "artifact"：打包成單一 JS（不拆分延遲載入的模組），再由 scripts/inline-artifact.mjs 內嵌成單一 HTML。
export default defineConfig(({ mode }) => ({
  base: './',
  plugins: [react()],
  build: {
    target: BROWSER_TARGET,
    ...(mode === 'artifact'
      ? { outDir: 'dist-artifact', rolldownOptions: { output: { codeSplitting: false } } }
      : {}),
  },
  test: { globals: true, environment: 'node' },
}));
