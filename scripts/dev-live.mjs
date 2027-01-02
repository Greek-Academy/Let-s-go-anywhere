import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs, parseEnv } from 'node:util'

function readSettings(path) {
  try {
    return parseEnv(readFileSync(path, 'utf8'))
  } catch (error) {
    if (error.code === 'ENOENT') return null
    throw new Error(`設定ファイルを読み取れません: ${path}`)
  }
}

async function main() {
  const { values } = parseArgs({
    options: {
      project: { type: 'string', default: process.cwd() },
      port: { type: 'string' },
      mode: { type: 'string' },
      check: { type: 'boolean', default: false },
    },
  })
  const project = resolve(values.project)
  // Git's first worktree is the original checkout. Never search unrelated projects for keys.
  const worktrees = execFileSync('git', ['worktree', 'list', '--porcelain', '-z'], {
    cwd: project,
    encoding: 'utf8',
  })
  const original = worktrees.split('\0')[0].replace(/^worktree /, '')
  const local = readSettings(resolve(project, '.env.live.local')) ?? {}
  // Prefer the existing local list database without starting it, changing it or
  // ever selecting a cloud project implicitly. Explicit modes always win.
  const requestedMode = values.mode ?? local.DRIVEPLUS_LIVE_MODE
  let emulators
  if (!requestedMode || requestedMode === 'emulator') {
    try {
      const response = await fetch('http://127.0.0.1:4400/emulators', {
        signal: AbortSignal.timeout(1500),
        redirect: 'error',
      })
      if (response.ok) emulators = await response.json()
    } catch {
      // A missing hub is normal for browser-only previews.
    }
  }
  const databaseReady = emulators?.auth?.port === 9099 && emulators?.firestore?.port === 8086
  const mode = requestedMode ?? (databaseReady ? 'emulator' : 'development')
  const port = Number(values.port ?? local.DRIVEPLUS_LIVE_PORT ?? '5173')
  if (!['development', 'emulator', 'firebase'].includes(mode))
    throw new Error('実検索の確認モードは development / emulator / firebase を指定してください。')
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw new Error('確認画面のポートは1〜65535で指定してください。')

  const keys = [
    ['.env.brave.local', 'BRAVE_SEARCH_API_KEY', 'braveApiKey'],
    ['.env.gemini.local', 'GEMINI_API_KEY', 'geminiApiKey'],
    ['.env.routes.local', 'GOOGLE_ROUTES_API_KEY', 'routesApiKey'],
    ['.env.photos.local', 'GOOGLE_PLACES_API_KEY', 'placesApiKey'],
  ]
  const credentials = {}
  for (const [file, key, option] of keys) {
    const settings =
      readSettings(resolve(project, file)) ?? readSettings(resolve(original, file)) ?? {}
    const value = (process.env[key] ?? settings[key] ?? '').trim()
    if (!value)
      throw new Error(`${file} の ${key} が未設定です。サンプル検索への切り替えは行いません。`)
    credentials[option] = value
  }

  if (mode === 'firebase') {
    const settings =
      readSettings(resolve(project, '.env.firebase.local')) ??
      readSettings(resolve(original, '.env.firebase.local')) ??
      {}
    for (const key of [
      'DRIVEPLUS_FIREBASE_API_KEY',
      'DRIVEPLUS_FIREBASE_APP_ID',
      'DRIVEPLUS_FIREBASE_PROJECT_ID',
    ]) {
      const value = (process.env[key] ?? settings[key] ?? '').trim()
      if (!value) throw new Error(`Firebaseの接続設定がありません: ${key}`)
      process.env[key] = value
    }
  }

  if (mode === 'emulator' && !databaseReady)
    throw new Error(
      '既存の Auth:9099 / Firestore:8086 エミュレーターを起動してください。既存データは保持してください。',
    )
  if (mode === 'development')
    console.log(
      'みんなのリストは未接続です。利用するには Auth / Firestore を起動し --mode emulator を指定します。',
    )

  console.log(`実検索の確認: ${project}`)
  console.log(
    `Brave / Gemini / Routes / Places: 設定あり。保存先: ${mode === 'emulator' ? 'ローカルエミュレーター' : mode === 'firebase' ? 'クラウドFirebase（ログイン・同期開始後）' : 'ブラウザ内'}`,
  )
  if (values.check) {
    console.log('設定の読み込みを確認しました。API検索は実行していません。')
    return
  }

  // Import the backend AND Vite from this branch, even when this launcher lives in the original.
  process.chdir(project)
  const { createPilot } = await import(
    pathToFileURL(resolve(project, 'tools/spot-research/server.mjs'))
  )
  const backend = createPilot({
    ...credentials,
    demo: false,
    searchProvider: 'brave',
    locationEndpoint: local.DRIVEPLUS_GEOCODER_URL ?? process.env.DRIVEPLUS_GEOCODER_URL,
    locationCacheDirectory: resolve(original, '.local-research/saved-locations'),
    directory: resolve(project, '.local-research/live'),
  })
  let app
  const close = async () => {
    await app?.close()
    backend.closeAllConnections()
    await new Promise((done) => backend.close(done))
  }
  try {
    await new Promise((done, reject) => {
      backend.once('error', reject)
      backend.listen(0, '127.0.0.1', () => {
        backend.off('error', reject)
        done()
      })
    })
    process.env.DRIVEPLUS_SEARCH_BACKEND_PORT = String(backend.address().port)
    process.env.DRIVEPLUS_SPOTS_SEARCH = 'live'
    // Keep this local preview on its branch's backend, even if a shell has cloud settings.
    process.env.DRIVEPLUS_SEARCH_ORIGIN = ''
    const require = createRequire(resolve(project, 'package.json'))
    const { createServer } = await import(pathToFileURL(require.resolve('vite')))
    app = await createServer({
      root: project,
      configFile: resolve(project, 'vite.config.ts'),
      mode,
      server: { host: '127.0.0.1', port, strictPort: true, open: false },
    })
    await app.listen()
    const statusResponse = await fetch(
      `http://127.0.0.1:${port}/api/spot-search/comparison-status`,
      {
        signal: AbortSignal.timeout(5000),
        redirect: 'error',
      },
    )
    const status = await statusResponse.json()
    if (
      !statusResponse.ok ||
      status.demo !== false ||
      !status.configured ||
      status.searchProvider !== 'brave'
    )
      throw new Error('実検索への接続を確認できません。確認画面を停止します。')
    console.log(`確認URL: http://127.0.0.1:${port}/#/discover`)
    console.log('実検索接続を確認済み。画面の自動検索・検索操作には通常のAPI利用料金がかかります。')
  } catch (error) {
    await close()
    throw error
  }
  let stopping = false
  for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => {
      if (stopping) return
      stopping = true
      void close().then(() => process.exit(0))
    })
  }
}

main().catch((error) => {
  console.error(error.message)
  process.exitCode = 1
})
