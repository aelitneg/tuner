import basicSsl from '@vitejs/plugin-basic-ssl';
import { defineConfig } from 'vite';

import pkg from './package.json' with { type: 'json' };

export default defineConfig(({ mode }) => ({
  plugins: mode === 'lan' ? [basicSsl()] : [],
  worker: { format: 'es' },
  define: {
    'import.meta.env.VITE_APP_VERSION': JSON.stringify(pkg.version),
  },
}));
