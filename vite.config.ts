import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  // اسم المستودع على GitHub هو PiTube؛ إذا كان مختلفاً عدّل هذا المسار.
  base: '/PiTube/',
  plugins: [react()],
  server: { host: true, port: 5173 }
});
