import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { aptWithFallback } from './ci-apt.mjs'

const install = ['install', '-y', '--no-install-recommends', 'libnss3', 'fonts-noto-cjk']
function fixture(t, statuses) {
  const directory = mkdtempSync(join(tmpdir(), 'driveplus-ci-apt-test-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  const mirrorFile = join(directory, 'mirrors')
  const fallbackMarker = join(directory, 'fallback')
  const original =
    'http://azure.archive.ubuntu.com/ubuntu\tpriority:1\nhttps://archive.ubuntu.com/ubuntu\tpriority:2\n'
  writeFileSync(mirrorFile, original)
  const calls = []
  const run = (command, args) => {
    calls.push({ command, args, mirrors: readFileSync(mirrorFile, 'utf8') })
    assert.ok(statuses.length, 'unexpected extra APT call')
    return statuses.shift()
  }
  return { options: { run, mirrorFile, fallbackMarker }, calls, original, statuses }
}

test('healthy acquisition downloads the entire requested set, then installs offline without a dpkg deadline', (t) => {
  const f = fixture(t, [0, 0, 0])
  assert.equal(aptWithFallback(['update'], f.options), 0)
  assert.equal(aptWithFallback(install, f.options), 0)
  assert.deepEqual(
    f.calls.map((c) => c.command),
    ['/usr/bin/timeout', '/usr/bin/timeout', '/usr/bin/apt-get'],
  )
  assert.ok(f.calls[0].args.includes('60s'))
  assert.ok(f.calls[0].args.includes('APT::Update::Error-Mode=any'))
  assert.ok(f.calls[1].args.includes('120s'))
  assert.deepEqual(f.calls[1].args.slice(-install.length - 1), ['--download-only', ...install])
  assert.deepEqual(f.calls[2].args, ['--no-download', ...install])
  assert.equal(existsSync(f.options.fallbackMarker), false)
  assert.equal(readFileSync(f.options.mirrorFile, 'utf8'), f.original)
})

test('a slow index switches mirrors once and shares that choice with the later installation', (t) => {
  const f = fixture(t, [124, 0, 0, 0])
  assert.equal(aptWithFallback(['update'], f.options), 0)
  assert.equal(aptWithFallback(install, f.options), 0)
  assert.equal(f.calls[0].mirrors, f.original)
  for (const call of f.calls.slice(1))
    assert.equal(call.mirrors, 'https://archive.ubuntu.com/ubuntu/\n')
  assert.equal(readFileSync(f.options.fallbackMarker, 'utf8'), f.original)
})

test('a slow archive download switches mirrors, refreshes indexes and downloads again before installation', (t) => {
  const f = fixture(t, [124, 0, 0, 0])
  assert.equal(aptWithFallback(install, f.options), 0)
  assert.equal(f.calls[1].args.at(-1), 'update')
  assert.ok(f.calls[2].args.includes('--download-only'))
  assert.equal(f.calls[3].command, '/usr/bin/apt-get')
  assert.ok(f.calls.slice(1).every((c) => c.mirrors === 'https://archive.ubuntu.com/ubuntu/\n'))
  assert.ok(f.calls.every((c) => !c.args.includes('clean')))
})

test('failure on both mirrors stops before installation and never retries the bad mirror', (t) => {
  const f = fixture(t, [100, 0, 124, 124])
  assert.equal(aptWithFallback(install, f.options), 124)
  assert.equal(f.calls.length, 3)
  assert.equal(aptWithFallback(['update'], f.options), 124)
  assert.equal(f.calls.length, 4)
  assert.ok(f.calls.every((c) => c.command === '/usr/bin/timeout'))
  assert.ok(f.calls.slice(1).every((c) => c.mirrors === 'https://archive.ubuntu.com/ubuntu/\n'))
})

test('a failed fallback index never proceeds with stale indexes or starts installation', (t) => {
  const f = fixture(t, [124, 100])
  assert.equal(aptWithFallback(install, f.options), 100)
  assert.equal(f.calls.length, 2)
})

test('an installation failure propagates without a mirror retry or hiding the failure', (t) => {
  const f = fixture(t, [0, 100])
  assert.equal(aptWithFallback(install, f.options), 100)
  assert.equal(f.calls.length, 2)
  assert.equal(existsSync(f.options.fallbackMarker), false)
})

test('unsupported operations or missing shared state are rejected without invoking APT', (t) => {
  const f = fixture(t, [])
  assert.throws(() => aptWithFallback(['upgrade'], f.options), /only update\/install/)
  assert.throws(
    () => aptWithFallback(install, { ...f.options, fallbackMarker: '' }),
    /shared fallback marker/,
  )
  assert.deepEqual(f.calls, [])
})
