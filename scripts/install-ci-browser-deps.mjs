import { spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

// This changes only the disposable GitHub runner's APT mirror list, never a developer's machine.
if (
  process.env.GITHUB_ACTIONS !== 'true' ||
  process.platform !== 'linux' ||
  process.arch !== 'x64' ||
  !process.env.RUNNER_TEMP ||
  !isAbsolute(process.env.RUNNER_TEMP)
)
  throw new Error('Browser dependency setup requires a GitHub-hosted Ubuntu 24.04 x64 runner')
const os = readFileSync('/etc/os-release', 'utf8')
if (!/^ID=ubuntu$/m.test(os) || !/^VERSION_ID="24\.04"$/m.test(os))
  throw new Error('Review the APT setup before changing the CI Ubuntu version')
if (
  !readFileSync('/etc/apt/sources.list.d/ubuntu.sources', 'utf8').includes(
    'mirror+file:/etc/apt/apt-mirrors.txt',
  )
)
  throw new Error('The Ubuntu sources must use the runner APT mirror list')

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const temporary = mkdtempSync(join(process.env.RUNNER_TEMP, 'driveplus-apt-'))
const run = (command, args) => {
  const result = spawnSync(command, args, { cwd: root, stdio: 'inherit' })
  if (result.error) throw result.error
  if (result.status !== 0) throw new Error(`Browser dependency setup failed (${result.status})`)
}
try {
  symlinkSync(join(root, 'scripts/ci-apt.mjs'), join(temporary, 'apt-get'))
  const environment = [
    'env',
    `PATH=${temporary}:${dirname(process.execPath)}:${process.env.PATH}`,
    `DRIVEPLUS_APT_FALLBACK_MARKER=${join(temporary, 'fallback')}`,
    'DEBIAN_FRONTEND=noninteractive',
  ]
  run('sudo', [
    ...environment,
    process.execPath,
    join(root, 'node_modules/playwright/cli.js'),
    'install-deps',
    'chromium',
    'webkit',
  ])
  run('sudo', [
    ...environment,
    join(temporary, 'apt-get'),
    'install',
    '--no-install-recommends',
    '-y',
    'fonts-noto-cjk',
  ])
} finally {
  rmSync(temporary, { recursive: true, force: true })
}
