import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
export default defineConfig({ plugins: [react()], build: { outDir: 'dist-preview', cssCodeSplit: false, lib: { entry: 'src/main-preview.tsx', formats: ['iife'], name: 'Preview', fileName: () => 'app.js', cssFileName: 'app' } }, define: { __BUILT__: '""', 'process.env.NODE_ENV': '"production"' } })
