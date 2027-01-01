import { Preferences } from '@capacitor/preferences'
import { isNativeApp } from './runtime'

// Device storage: guest data and UID-scoped sync queues use separate keys.
export const stateStore = {
  getItem: async (key: string): Promise<string | null> =>
    isNativeApp ? (await Preferences.get({ key })).value : localStorage.getItem(key),
  setItem: async (key: string, value: string): Promise<void> => {
    if (isNativeApp) await Preferences.set({ key, value })
    else localStorage.setItem(key, value)
  },
  removeItem: async (key: string): Promise<void> => {
    if (isNativeApp) await Preferences.remove({ key })
    else localStorage.removeItem(key)
  },
}
