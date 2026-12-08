import type { AddressInfo } from 'node:net'
import type { Server } from 'node:http'
import { resolve } from 'node:path'
import type { Plugin, PreviewServer, ViteDevServer } from 'vite'
// @ts-expect-error The CLI's JavaScript server is also used by the emulator demo.
import { createPilot } from '../tools/spot-research/server.mjs'
import { searchBridgeMiddleware } from './searchBridge.ts'

/** Samples by default; real searches require an explicit mode and backend port. */
export function emulatorSearch(environment: Record<string, string | undefined> = {}): Plugin {
  const mode = environment.DRIVEPLUS_SPOTS_SEARCH ?? 'sample'
  if (mode !== 'sample' && mode !== 'live')
    throw new Error('DRIVEPLUS_SPOTS_SEARCH must be sample or live')
  if (mode === 'live') {
    const port = environment.DRIVEPLUS_SEARCH_BACKEND_PORT
    if (!port?.trim()) throw new Error('Live spot searches require DRIVEPLUS_SEARCH_BACKEND_PORT')
    const middleware = searchBridgeMiddleware(Number(port))
    const configure = (server: ViteDevServer | PreviewServer) => {
      server.middlewares.use(middleware)
    }
    return {
      name: 'driveplus-emulator-live-search',
      configureServer: configure,
      configurePreviewServer: configure,
    }
  }
  let pilot: Server | undefined
  const close = () => {
    pilot?.close()
    pilot?.closeAllConnections()
    pilot = undefined
  }
  const configure = async (server: ViteDevServer | PreviewServer) => {
    const sampleServer: Server = createPilot({
      demo: true,
      directory: resolve(server.config.root, '.local-research/emulator-samples'),
      // Enforce the no-provider-network contract even if the shared demo changes later.
      fetcher: async () => {
        throw new Error('External search is unavailable in the emulator demo')
      },
    })
    pilot = sampleServer
    await new Promise<void>((resolve, reject) => {
      sampleServer.once('error', reject)
      sampleServer.listen(0, '127.0.0.1', () => {
        sampleServer.off('error', reject)
        resolve()
      })
    })
    sampleServer.unref()
    server.httpServer?.once('close', close)
    server.middlewares.use(searchBridgeMiddleware((sampleServer.address() as AddressInfo).port))
  }
  return {
    name: 'driveplus-emulator-sample-search',
    configureServer: configure,
    configurePreviewServer: configure,
    closeBundle: close,
  }
}
