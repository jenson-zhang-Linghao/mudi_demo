import { readdirSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
mkdirSync('release', { recursive: true })
const entries = {
  web: ['index.html', 'gateway.mjs', 'assets'],
  renderer: ['server.mjs', 'crm.mjs', 'vendor/linghao-ai-mdui-server-0.1.0.tgz'],
  agent: readdirSync('dist/agent').filter((file) => file.endsWith('.mjs')),
  backend: ['server.mjs'],
}
for (const [dir, files] of Object.entries(entries)) {
  const archive = 'crm-' + dir + '-' + version + '.tar.gz'
  execFileSync(
    'tar',
    [
      '-czf',
      'release/' + archive,
      '-C',
      'dist',
      ...[...files, 'package.json', 'package-lock.json'].map((file) => dir + '/' + file),
    ],
    { env: { ...process.env, COPYFILE_DISABLE: '1' } },
  )
  const sha = createHash('sha256')
    .update(readFileSync('release/' + archive))
    .digest('hex')
  writeFileSync('release/' + archive + '.sha256', sha + '  ' + archive + '\n')
  console.log('已生成 release/' + archive)
}
