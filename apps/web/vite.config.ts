import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    host: '127.0.0.1',
    watch: {
      // 編輯器原子寫入的暫存目錄、Tauri 的產物都會讓 Windows watcher 觸發 EBUSY
      ignored: [
        '**/*.tmpdir/**',
        '**/*.tmpdir',
        '**/*.tmp',
        '**/node_modules/**',
        '**/dist/**',
        '**/src-tauri/**',
      ],
    },
  },
  // Tauri 需要固定 port；打包時把 API 位址注入
  envPrefix: ['VITE_'],
  build: {
    outDir: 'dist',
    target: 'chrome110',
    sourcemap: false,
  },
});
