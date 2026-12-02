import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    // The project lives on the Windows drive (/mnt/c) and is served from WSL,
    // where inotify events don't fire. Polling keeps hot reload working.
    watch: { usePolling: true, interval: 300 },
  },
  build: {
    chunkSizeWarningLimit: 1000, // three.js alone is ~500 kB
  },
});
