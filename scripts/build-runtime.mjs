import { build } from 'vite'
import { readFile, writeFile, copyFile, mkdir } from 'node:fs/promises'
const pkg = JSON.parse(await readFile('package.json', 'utf8'))
const lock = JSON.parse(await readFile('package-lock.json', 'utf8'))
const target = process.argv[2]
const services = {
  web: { input: { gateway: 'src/gateway/server.ts' }, deps: [] },
  backend: { input: { server: 'src/backend/main.ts' }, deps: [] },
  renderer: {
    input: { server: 'src/renderer/main.ts' },
    deps: [
      '@linghao-ai/mdui-server',
      '@linghao-ai/mdui',
      'gpt-tokenizer',
      'lucide-react',
      'react',
      'react-dom',
    ],
  },
  agent: {
    input: { agent: 'src/agent/server.ts', cli: 'src/agent/cli.ts' },
    deps: [
      '@linghao-ai/markdown-browser',
      '@earendil-works/pi-agent-core',
      '@earendil-works/pi-ai',
      '@earendil-works/pi-schema',
      'smol-toml',
    ],
  },
}
if (target && !Object.hasOwn(services, target)) throw Error('未知服务')

// Preserve the exact dependency versions from the workspace, including nested installations.
function runtimeLock(runtime) {
  const { name, version, engines, dependencies } = runtime
  const packages = { '': { name, version, engines, dependencies } }
  function visit(parent, dep) {
    let path = parent
    for (;;) {
      const key = (path ? path + '/' : '') + 'node_modules/' + dep
      if (packages[key]) return
      const entry = lock.packages[key]
      if (entry && !entry.dev && !entry.devOptional) {
        packages[key] = entry
        for (const child of Object.keys({
          ...entry.dependencies,
          ...entry.optionalDependencies,
          ...entry.peerDependencies,
        })) {
          if (!entry.peerDependenciesMeta?.[child]?.optional) visit(key, child)
        }
        return
      }
      if (!path) return
      path = path.split('/node_modules/').slice(0, -1).join('/node_modules/')
    }
  }
  for (const dep of Object.keys(dependencies)) visit('', dep)
  return { name, version, lockfileVersion: 3, requires: true, packages }
}

for (const [dir, { input, deps }] of Object.entries(services)) {
  if (target && dir !== target) continue
  const outDir = 'dist/' + dir
  await build({
    configFile: false,
    publicDir: false,
    ssr: { external: deps, noExternal: ['@linghao-ai/markdown-browser'] },
    build: {
      ssr: true,
      outDir,
      emptyOutDir: dir === 'agent' || dir === 'backend',
      target: 'node22',
      minify: false,
      rollupOptions: { input, output: { entryFileNames: '[name].mjs', chunkFileNames: '[name]-[hash].mjs' } },
    },
  })
  const runtime = {
    name: 'crm-' + dir,
    version: pkg.version,
    engines: pkg.engines,
    private: true,
    type: 'module',
    scripts: {
      start: 'node ' + Object.keys(input)[0] + '.mjs',
      ...(dir === 'agent' ? { agent: 'node cli.mjs' } : {}),
    },
    dependencies: Object.fromEntries(deps.map((key) => [key, pkg.dependencies[key]])),
  }
  for (const [file, data] of [
    ['package.json', runtime],
    ['package-lock.json', runtimeLock(runtime)],
  ])
    await writeFile(outDir + '/' + file, JSON.stringify(data, null, 2) + '\n')
  if (dir === 'renderer') {
    const archive = pkg.dependencies['@linghao-ai/mdui-server'].slice('file:'.length)
    await mkdir(outDir + '/vendor', { recursive: true })
    await copyFile(archive, outDir + '/' + archive)
  }
}
if (!target) await copyFile('scripts/start.mjs', 'dist/start.mjs')
