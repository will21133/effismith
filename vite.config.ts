import { defineConfig, mergeConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { onlineConfig } from './online/vite.online.ts';

const online = onlineConfig({
  id: 'effismith',
  title: 'Effismith online: data envelopment analysis (DEA), free',
  text: 'DEA in the browser: CCR, BCC, SBM, super-efficiency, undesirable outputs, Malmquist index and second stage. 在线数据包络分析，免费，数据不上传。',
});

export default defineConfig(({ mode }) =>
  mergeConfig(
    {
      root: 'web',
      plugins: [react()],
      build: { outDir: '../dist', emptyOutDir: true, chunkSizeWarningLimit: 1200 },
      server: { port: 5173, proxy: { '/api': 'http://127.0.0.1:5888' } },
    },
    mode === 'online' ? online : {},
  ),
);
