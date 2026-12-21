#!/usr/bin/env node
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const apt = '/usr/bin/apt-get'
const acquireOptions = [
  '-o',
  'Acquire::Retries=0',
  '-o',
  'Acquire::http::Timeout=15',
  '-o',
  'Acquire::https::Timeout=15',
]
function execute(command, args) {
  const result = spawnSync(command, args, { stdio: 'inherit' })
  if (result.error) throw result.error
  return result.status ?? 1
}

/** Called only by the CI setup's private apt-get shim, including Playwright's own package list. */
export function aptWithFallback(
  args,
  {
    run = execute,
    mirrorFile = '/etc/apt/apt-mirrors.txt',
    fallbackMarker = process.env.DRIVEPLUS_APT_FALLBACK_MARKER,
  } = {},
) {
  if (!fallbackMarker || !['update', 'install'].includes(args[0]))
    throw new Error('CI apt supports only update/install with a shared fallback marker')
  const timed = (seconds, options) =>
    run('/usr/bin/timeout', ['--kill-after=10s', `${seconds}s`, apt, ...acquireOptions, ...options])
  const update = () => timed(60, ['-o', 'APT::Update::Error-Mode=any', 'update'])
  const fallback = () => {
    if (existsSync(fallbackMarker)) return false
    // A trickling mirror never reaches apt's idle timeout. Change the mirror after the wall limit.
    // https://github.com/actions/runner-images/issues/14823
    const previous = readFileSync(mirrorFile, 'utf8')
    writeFileSync(fallbackMarker, previous)
    writeFileSync(mirrorFile, 'https://archive.ubuntu.com/ubuntu/\n')
    console.log('::warning::APT acquisition failed or timed out; switching to archive.ubuntu.com')
    return true
  }
  if (args[0] === 'update') {
    const status = update()
    return status === 0 || !fallback() ? status : update()
  }
  const download = () => timed(120, ['--download-only', ...args])
  let status = download()
  if (status !== 0 && fallback()) {
    status = update()
    if (status === 0) status = download()
  }
  if (status !== 0) return status
  // No network or download deadline during dpkg. Keep cached archives across download attempts.
  return run(apt, ['--no-download', ...args])
}

if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = aptWithFallback(process.argv.slice(2))
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
