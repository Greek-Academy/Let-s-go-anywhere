import { useState } from 'react'
import { useApp } from '../state/AppState'
import { PersonalSyncStatus } from '../components/PersonalSyncStatus'
import { useNavigate } from 'react-router-dom'
import FirebasePreparation from './FirebasePreparation'
import { usePersonalSync } from '../firebase/personal/PersonalSyncProvider'
import { describeValue } from '../firebase/personal/controller'
import { conflictEdits, valuesFromState } from '../firebase/personal/model'
import { firebasePilot } from '../firebase/config'
import { Modal, PrimaryButton } from '../components/ui'

export default function PersonalSync() {
  return <FirebasePreparation purpose="sync">{() => <SyncPanel />}</FirebasePreparation>
}
function SyncPanel() {
  const sync = usePersonalSync()!
  const { toast } = useApp()
  const c = sync.controller
  const [removing, setRemoving] = useState(false)
  const [starting, setStarting] = useState(false)
  const navigate = useNavigate()
  const count = sync.guest.savedEvents.length + sync.guest.savedWebSpots.length
  const begin = async (importGuest: boolean) => {
    if (!c || starting) return
    setStarting(true)
    try {
      await c.enable(importGuest ? valuesFromState(sync.guest) : null)
    } finally {
      setStarting(false)
    }
  }
  const conflicts = c?.conflict ? conflictEdits(c.cache.pending) : []
  return (
    <section aria-label="個人データの同期">
      <h2>個人データの同期</h2>
      <p>
        「行きたい」「行ったところ」「自分の星評価」と、場所に付けたカテゴリー・確認済みの場所の位置を同期します。同じアカウントで別の端末からも使えます。
      </p>
      <p className="small muted">
        個人データは本人だけが閲覧できます。車候補、SNSリンク単独の保存、プロフィール、自分用メモ、検索中の現在地・経路は同期しません。
      </p>
      <p>
        保存先：
        {firebasePilot?.mode === 'emulator'
          ? 'このMacのテスト用Firebase（クラウドではありません）'
          : 'クラウドFirebase'}
      </p>
      <p>アカウント：{sync.email}</p>
      {(!c?.loaded || !c.ready) && <p role="status">保存先を確認中…</p>}
      {c?.error && (
        <p role="alert" className="sharing-error">
          {c.error}
        </p>
      )}
      {c?.conflict && conflicts.length > 0 && (
        <div className="firebase-message">
          {conflicts.map(({ key, value }) => (
            <div key={key}>
              {conflicts.length > 1 && (
                <strong>{key.startsWith('saved:') ? '行きたい' : '行ったところ'}</strong>
              )}
              <p>この端末の変更：{describeValue(value)}</p>
              <p>クラウドの記録：{describeValue(c.cache.records[key]?.value)}</p>
            </div>
          ))}
          <p>
            {conflicts.length > 1
              ? '移動前と移動後の記録をまとめて更新します。どちらの内容を残しますか？'
              : 'この記録への送信待ち変更を、どちらの内容にするか選んでください。'}
          </p>
          <PrimaryButton onClick={() => void c.resolve(false)}>クラウドの内容を使う</PrimaryButton>
          <PrimaryButton variant="secondary" onClick={() => void c.resolve(true)}>
            この端末の変更を送る
          </PrimaryButton>
        </div>
      )}
      {c?.error && !c.conflict && (
        <PrimaryButton onClick={() => void c.retry()}>同期を再試行</PrimaryButton>
      )}
      {!sync.enabled && (
        <>
          <h3>この端末の記録を引き継ぎますか？</h3>
          <p>
            行きたい {count}件・行ったところ {sync.guest.visitedPlaces.length}件
          </p>
          <p className="small muted">
            上のアカウントに引き継ぎます。同じ場所がすでにクラウドにある場合はクラウド側を優先します。端末内の元データは残します。
          </p>
          <PrimaryButton
            disabled={!c?.ready || !!c.error || starting}
            onClick={() => void begin(true)}
          >
            このアカウントに引き継いで同期する
          </PrimaryButton>
          <PrimaryButton
            variant="secondary"
            disabled={!c?.ready || !!c.error || starting}
            onClick={() => void begin(false)}
          >
            引き継がずクラウドのデータを使う
          </PrimaryButton>
        </>
      )}
      {sync.enabled && (
        <>
          <PersonalSyncStatus />
          <p className="small muted">
            追加・変更・削除は自動で同期します。送信待ちの変更はこのアカウント用に端末内へ保持し、通信回復後に再試行します。再読み込み後は同じアカウントでログインしてください。
          </p>
          <PrimaryButton onClick={() => navigate('/saved')}>行きたいを開く</PrimaryButton>
          <PrimaryButton variant="secondary" onClick={() => navigate('/visited')}>
            行ったところを開く
          </PrimaryButton>
          <PrimaryButton
            variant="danger"
            disabled={!c?.ready || !c.online || !!c.error || !!c.cache.pending.length}
            onClick={() => setRemoving(true)}
          >
            同期した個人データをすべて削除
          </PrimaryButton>
        </>
      )}
      {removing && (
        <Modal title="同期した個人データを削除しますか？" onClose={() => setRemoving(false)}>
          <p>
            このアカウントの「行きたい」「行ったところ」「星評価」をクラウドと同期中の端末から削除します。共有リスト・ゲストの元データは削除しません。取り消せません。
          </p>
          <p className="small muted">
            古い端末からの復活を防ぐため、場所名や評価を含まない削除済みの識別子・更新番号・更新日時を保持します。
          </p>
          <PrimaryButton
            variant="danger"
            onClick={async () => {
              toast('')
              await c?.deleteAll()
              setRemoving(false)
            }}
          >
            クラウドの個人データを削除する
          </PrimaryButton>
        </Modal>
      )}
    </section>
  )
}
