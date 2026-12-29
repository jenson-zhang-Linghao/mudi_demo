import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import { mdui } from '@linghao-ai/mdui/vite'
import { configureWeb } from './src/base-path'
import { gateway } from './src/gateway/proxy'

const privateFiles = [
  ...['data', 'dist', 'release', 'vendor', 'src/backend', 'src/renderer', 'src/gateway'].map(
    (dir) => resolve(dir) + '/**',
  ),
  resolve(process.env.CRM_DB_PATH || 'data/crm.sqlite') + '*',
]

export default defineConfig(({ mode }) => ({
  build: { outDir: 'dist/web' },
  server: {
    fs: { deny: ['.env', '.env.*', '**/*.sqlite*', '**/.git/**', '**/*.{crt,pem}', ...privateFiles] },
    watch: { ignored: privateFiles },
  },
  plugins: [
    {
      name: 'crm:gateway',
      apply: 'serve',
      transformIndexHtml: configureWeb,
      configureServer(server) {
        server.middlewares.use(gateway())
      },
    },
    mdui({
      entry: './src/frontend/module.ts',
      build: {
        outDir: 'dist/renderer',
        fileName: 'crm.mjs',
        singleFile: true,
        aiOnly: mode === 'module',
        external: ['gpt-tokenizer', '@linghao-ai/mdui-server'],
      },
    }),
  ],
}))
