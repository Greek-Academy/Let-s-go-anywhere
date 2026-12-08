import { expect, test } from '@playwright/test'
import { emulatorSearch } from '../build/emulatorSearch'

test('emulator searches stay isolated by default, even with a backend port configured', () => {
  expect(emulatorSearch().name).toBe('driveplus-emulator-sample-search')
  expect(emulatorSearch({ DRIVEPLUS_SEARCH_BACKEND_PORT: '4228' }).name).toBe(
    'driveplus-emulator-sample-search',
  )
})

test('live search requires an explicit valid backend and supports dev and preview', () => {
  for (const port of [undefined, '', ' ', '0', '-1', '1.5', '65536', 'invalid'])
    expect(() =>
      emulatorSearch({ DRIVEPLUS_SPOTS_SEARCH: 'live', DRIVEPLUS_SEARCH_BACKEND_PORT: port }),
    ).toThrow()
  const plugin = emulatorSearch({
    DRIVEPLUS_SPOTS_SEARCH: 'live',
    DRIVEPLUS_SEARCH_BACKEND_PORT: '4228',
  })
  expect(plugin.name).toBe('driveplus-emulator-live-search')
  expect(plugin.configureServer).toBe(plugin.configurePreviewServer)
  expect(() => emulatorSearch({ DRIVEPLUS_SPOTS_SEARCH: 'unknown' })).toThrow()
})
