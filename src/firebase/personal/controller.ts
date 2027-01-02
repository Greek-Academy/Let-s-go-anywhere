import { stateStore } from '../../platform/stateStore'
import { conflictEdits, decodeCache, emptyCache, enqueue, visibleValues } from './model'
import type { PersonalCache, PersonalValue } from './model'
import { personalRepository, SyncConflict } from './repository'
import type { Firestore } from 'firebase/firestore'

export class PersonalSyncController {
  cache: PersonalCache
  enabled = false
  ready = false
  loaded = false
  readOnly = false
  private releaseWriter: (() => void) | undefined
  private acquiring: Promise<boolean> | undefined
  error = ''
  conflict = false
  online = navigator.onLine
  private alive = true
  private running = false
  private writing = Promise.resolve()
  private storageFailed = false
  private unsubscribe = () => {}
  private repo: ReturnType<typeof personalRepository>
  private timeout: ReturnType<typeof setTimeout> | undefined
  readonly storageKey: string
  constructor(
    db: Firestore,
    readonly uid: string,
    private active: () => boolean,
    private notify: () => void,
  ) {
    this.cache = emptyCache(uid)
    this.repo = personalRepository(db, uid)
    this.storageKey = `driveplus.personal-sync.v1.${db.app.options.projectId}.${uid}`
    window.addEventListener('online', this.connect)
    window.addEventListener('offline', this.disconnect)
  }
  private connect = () => {
    this.online = true
    this.notify()
    void this.retry()
  }
  private disconnect = () => {
    this.online = false
    this.notify()
  }
  private valid = () => this.alive && this.active()
  async load() {
    try {
      const raw = await stateStore.getItem(this.storageKey)
      if (!this.valid()) return
      if (raw !== null) {
        this.cache = decodeCache(raw, this.uid)
        this.enabled = true
        await this.acquireWriter()
      }
      this.loaded = true
      this.notify()
      this.watch()
    } catch {
      this.error = '端末内の同期データを読み取れません。元のデータを保持しています。'
      this.notify()
    }
  }
  private async acquireWriter() {
    if (this.releaseWriter) {
      this.readOnly = false
      return true
    }
    if (this.acquiring) return this.acquiring
    this.acquiring = this.requestWriter()
    try {
      return await this.acquiring
    } finally {
      this.acquiring = undefined
    }
  }
  private async requestWriter() {
    if (!navigator.locks) {
      this.readOnly = true
      this.error =
        'このブラウザでは同期データを安全に保存できません。対応ブラウザで開いてください。'
      return false
    }
    const acquired = await new Promise<boolean>((resolve) => {
      void navigator.locks
        .request(this.storageKey, { ifAvailable: true }, async (lock) => {
          if (!lock || !this.valid()) {
            resolve(false)
            return
          }
          await new Promise<void>((release) => {
            this.releaseWriter = release
            resolve(true)
          })
          this.releaseWriter = undefined
        })
        .catch(() => resolve(false))
    })
    this.readOnly = !acquired
    if (!acquired)
      this.error =
        'このアカウントの同期は別のタブで動作中です。この画面は閲覧専用です。編集する場合は別のタブを閉じて「同期を再試行」を押してください。'
    return acquired
  }
  private watch() {
    this.unsubscribe()
    clearTimeout(this.timeout)
    this.timeout = setTimeout(() => {
      if (!this.ready && this.valid()) {
        this.error = 'Firebaseから取得できません。通信とアクセス権限を確認して再試行してください。'
        this.notify()
      }
    }, 15000)
    this.unsubscribe = this.repo.watch(
      (records) => {
        if (!this.valid()) return
        clearTimeout(this.timeout)
        this.ready = true
        this.cache = { ...this.cache, records }
        if (!this.conflict && !this.storageFailed && !this.readOnly) this.error = ''
        if (this.enabled) void this.persist()
        this.notify()
        void this.drain()
      },
      () => {
        if (!this.valid()) return
        this.ready = false
        this.error = 'Firebaseから読み取れません。通信とログイン状態を確認して再試行してください。'
        this.notify()
      },
    )
  }
  private persist() {
    if (this.readOnly) return Promise.resolve()
    const raw = JSON.stringify(this.cache)
    const task = this.writing.then(async () => {
      try {
        await stateStore.setItem(this.storageKey, raw)
        this.storageFailed = false
      } catch {
        this.storageFailed = true
        this.error = '変更を端末に保存できません。画面を閉じずに再試行してください。'
        this.notify()
      }
    })
    this.writing = task
    return task
  }
  async enable(imported: Record<string, PersonalValue> | null) {
    if (!this.loaded || !this.ready || !this.valid() || this.enabled) return false
    if (!(await this.acquireWriter())) {
      this.notify()
      return false
    }
    this.enabled = true
    if (imported) {
      const before = visibleValues(this.cache)
      // Existing server records (including deletion markers) win during migration.
      // A re-import never resurrects an old deletion or overwrites a newer rating.
      const after = { ...before }
      for (const [key, value] of Object.entries(imported))
        if (!Object.hasOwn(this.cache.records, key)) after[key] = value
      this.cache = enqueue(this.cache, before, after)
    }
    await this.persist()
    this.notify()
    void this.drain()
    return !this.storageFailed
  }
  async change(before: Record<string, PersonalValue>, after: Record<string, PersonalValue>) {
    if (!this.enabled || this.readOnly || !this.valid()) return false
    this.cache = enqueue(this.cache, before, after)
    this.notify()
    await this.persist()
    void this.drain()
    return !this.storageFailed
  }
  private async drain() {
    if (
      this.running ||
      this.readOnly ||
      !this.enabled ||
      !this.ready ||
      this.error ||
      !this.online ||
      !this.valid()
    )
      return
    this.running = true
    try {
      await this.writing
      while (
        !this.storageFailed &&
        this.valid() &&
        this.online &&
        this.cache.pending.length &&
        !this.error
      ) {
        const { id } = this.cache.pending[0]
        const batch = this.cache.pending.filter((p) => p.id === id)
        const applied = await this.repo.apply(batch, this.valid)
        if (!this.valid()) return
        const records = { ...this.cache.records }
        batch.forEach(({ key }, index) => {
          const record = applied[index]
          if (!records[key] || records[key].revision <= record.revision) records[key] = record
        })
        this.cache = {
          ...this.cache,
          records,
          pending: this.cache.pending.filter((p) => p.id !== id),
        }
        await this.persist()
        this.notify()
      }
    } catch (error) {
      if (this.valid()) {
        this.conflict = error instanceof SyncConflict
        this.error =
          error instanceof SyncConflict
            ? error.message
            : '同期できませんでした。変更は送信待ちとしてこの端末に保持しています。'
        this.notify()
      }
    } finally {
      this.running = false
    }
  }
  async retry() {
    if (this.conflict || !this.valid()) return
    if (!this.loaded) {
      if (this.error) await this.load()
      return
    }
    if (this.readOnly) {
      if (!(await this.acquireWriter())) {
        this.notify()
        return
      }
      // The previous writer may have persisted unsent edits while this tab was read-only.
      // Reload them before writing anything to the shared account cache.
      try {
        const raw = await stateStore.getItem(this.storageKey)
        if (!this.valid()) return
        if (raw !== null) {
          this.cache = decodeCache(raw, this.uid)
          this.enabled = true
        }
      } catch {
        this.readOnly = true
        this.error = '端末内の同期データを読み取れません。元のデータを保持しています。'
        this.notify()
        return
      }
    }
    this.error = ''
    if (this.enabled) await this.persist()
    this.watch()
    this.notify()
    void this.drain()
  }
  async resolve(useLocal: boolean) {
    if (!this.conflict || !this.ready || !this.valid()) return
    const edits = conflictEdits(this.cache.pending)
    if (!edits.length) return
    const pending = this.cache.pending.filter((p) => !edits.some((edit) => edit.key === p.key))
    if (useLocal) {
      const id = crypto.randomUUID()
      for (const edit of edits)
        pending.push({
          ...edit,
          id,
          predecessor: null,
          revision: this.cache.records[edit.key]?.revision ?? 0,
        })
    }
    this.cache = { ...this.cache, pending }
    this.conflict = false
    this.error = ''
    await this.persist()
    this.notify()
    void this.drain()
  }
  async deleteAll() {
    if (!this.enabled || !this.ready || this.cache.pending.length || this.error) return false
    return this.change(visibleValues(this.cache), {})
  }
  async clearDeviceCache() {
    if (this.readOnly)
      throw new Error('別のタブで同期中です。そのタブを閉じてからやり直してください。')
    if (this.cache.pending.length)
      throw new Error('送信待ちの変更があります。同期してから端末内データを削除してください。')
    await stateStore.removeItem(this.storageKey)
  }
  dispose() {
    this.alive = false
    void this.writing.finally(() => this.releaseWriter?.())
    this.unsubscribe()
    clearTimeout(this.timeout)
    window.removeEventListener('online', this.connect)
    window.removeEventListener('offline', this.disconnect)
  }
}
export function describeValue(value: PersonalValue | null | undefined) {
  return value
    ? `${value.title}：${value.kind === 'saved' ? '行きたい' : `行ったところ・${value.rating === null ? '未評価' : `星${value.rating}`}`}`
    : '削除済み'
}
