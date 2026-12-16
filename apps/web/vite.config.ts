import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode, command }) => {
  const envDir = fileURLToPath(new URL('../../', import.meta.url));
  const env = loadEnv(mode, envDir, ['APP_IP', 'API_PORT', 'WEB_PORT']);
  if (
    command === 'serve' &&
    (!env.APP_IP ||
      ![env.API_PORT, env.WEB_PORT].every(
        (value) => Number.isInteger(Number(value)) && Number(value) > 0 && Number(value) <= 65535,
      ))
  ) {
    throw new Error('Configure APP_IP, API_PORT and WEB_PORT in the root .env');
  }
  const server =
    command === 'serve'
      ? {
          host: env.APP_IP,
          port: Number(env.WEB_PORT),
          strictPort: true,
          proxy: { '/api': `http://${env.APP_IP}:${env.API_PORT}` },
        }
      : undefined;
  return {
    envDir,
    plugins: [react()],
    server,
    preview: server,
  };
});
