import { useNavigate } from 'react-router-dom'
import { usePersonalSync } from '../firebase/personal/PersonalSyncProvider'

export function PersonalSyncStatus() {
  const sync = usePersonalSync()
  const navigate = useNavigate()
  if (!sync) return null
  const c = sync.controller
  const label = !sync.enabled
    ? '個人データを同期する'
    : c?.error
      ? '同期を確認してください'
      : !c?.online
        ? `オフライン・送信待ち ${c?.cache.pending.length ?? 0}件`
        : !c?.ready
          ? '保存データを確認中…'
          : c.cache.pending.length
            ? `同期中・送信待ち ${c.cache.pending.length}件`
            : '個人データは同期済み'
  return (
    <div className="personal-sync-status" role="status">
      <button className="text-button" onClick={() => navigate('/profile/sync')}>
        {label}
      </button>
    </div>
  )
}

export function PersonalSyncNotice() {
  const sync = usePersonalSync()
  const navigate = useNavigate()
  const c = sync?.controller
  if (!sync?.enabled || (!c?.error && c?.online)) return null
  return (
    <aside className="storage-notice" aria-label="個人データの同期状態">
      <p role="alert">
        {c?.error || `オフラインです。${c?.cache.pending.length ?? 0}件の変更が送信待ちです。`}
      </p>
      <button onClick={() => navigate('/profile/sync')}>同期の状態を確認</button>
    </aside>
  )
}
