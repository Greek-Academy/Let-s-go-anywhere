import { usePersonalSync } from '../firebase/personal/PersonalSyncProvider'
import { firebasePilot } from '../firebase/config'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { ChevronRight, Heart, Users } from 'lucide-react'
import { SpotIllustration } from '../components/SpotIllustration'
import { BottomSheet, Chip, PrimaryButton, Tag } from '../components/ui'
import { OutingImage, OutingPhotoCredit, OutingStatus } from '../components/OutingStatus'
import { useContent } from '../content/ContentProvider'
import { useApp } from '../state/AppState'
import { actors } from './model'
import type { Candidate } from './model'
import type { SavedLink } from '../data/types'
import { normalizeSavedUrl, savedUrlKey } from '../domain/savedUrls'
import { useSharing } from './SharingProvider'
import { canRead } from './domain'

export function SharingStatus() {
  const { error, pending, refresh } = useSharing()
  return (
    <>
      {pending && (
        <p className="small muted" role="status">
          処理中…
        </p>
      )}
      {error && (
        <div className="sharing-error" role="alert">
          <p>{error}</p>
          <p className="small">保存済みのデータは上書きしていません。</p>
          <button className="text-button" onClick={() => void refresh()} disabled={pending}>
            最新の内容を読み直す
          </button>
        </div>
      )}
    </>
  )
}
export function DemoNotice({ switcher = true }: { switcher?: boolean }) {
  const { actor, setActor, pending } = useSharing()
  const navigate = useNavigate()
  return (
    <aside className="sharing-demo">
      <strong>この端末だけの共有体験デモ</strong>
      <p>別のスマホへの送信・同期はまだ行いません。</p>
      {switcher && (
        <div className="sharing-actors" aria-label="デモの操作役">
          {(Object.keys(actors) as (keyof typeof actors)[]).map((id) => (
            <Chip
              key={id}
              selected={actor === id}
              disabled={pending}
              onClick={() => {
                setActor(id)
                navigate('/saved/lists', { replace: true })
              }}
            >
              {actors[id]}として試す
            </Chip>
          ))}
        </div>
      )}
    </aside>
  )
}
function useSharingLabel(action: string) {
  const { memoryOnly } = useApp()
  const sync = usePersonalSync()
  return !firebasePilot || memoryOnly
    ? '共有を試す（この端末のみ）'
    : sync?.email
      ? action
      : 'ログインして共有'
}

export function PrivateListSelector() {
  const share = useSharingLabel('共有リストを見る')
  const { memoryOnly } = useApp()
  const navigate = useNavigate()
  const { setActor } = useSharing()
  return (
    <button
      className="sharing-selector"
      onClick={() => {
        setActor('self')
        navigate(firebasePilot && !memoryOnly ? '/saved/cloud' : '/saved/lists')
      }}
    >
      <span className="round-icon">
        <Users size={21} />
      </span>
      <span>
        <strong>友だちと計画する</strong>
        <small>{share}</small>
      </span>
      <ChevronRight size={18} />
    </button>
  )
}
export function SaveListCandidate({
  candidate,
  savedFrom,
}: {
  candidate: Candidate
  savedFrom: NonNullable<SavedLink['savedFrom']>
}) {
  const { state, updateAndSave, toast, storageProtected } = useApp()
  const { outings } = useContent()
  const [error, setError] = useState('')
  const publicList = savedFrom === 'みんなのリスト'
  const catalogId =
    candidate.kind === 'catalog' && outings.some((o) => o.id === candidate.catalogId)
      ? candidate.catalogId
      : null
  const linkKey = candidate.url && savedUrlKey(candidate.url)
  const saved = catalogId
    ? state.savedEvents.includes(catalogId)
    : !!linkKey &&
      (state.links.some((l) => savedUrlKey(l.url) === linkKey) ||
        (publicList && state.savedWebSpots.some((s) => savedUrlKey(s.sourceUrl) === linkKey)))
  const save = async () => {
    setError('')
    try {
      let ok: boolean
      if (catalogId) {
        ok = await updateAndSave((s) => ({
          ...s,
          savedEvents: [...new Set([...s.savedEvents, catalogId])],
        }))
      } else {
        if (!candidate.url) return
        if (publicList && state.links.length >= 300)
          throw new Error('保存リンクは300件までです。不要なリンクを削除してください。')
        const link = normalizeSavedUrl(candidate.url)
        const item: SavedLink = {
          id: crypto.randomUUID(),
          title: candidate.title,
          url: link.url,
          source: link.source,
          savedFrom,
          addedAt: new Date().toISOString(),
        }
        ok = await updateAndSave((s) =>
          s.links.some((l) => savedUrlKey(l.url) === link.key)
            ? s
            : { ...s, links: [...s.links, item] },
        )
      }
      if (ok)
        toast(
          catalogId ? '「行きたい」に保存しました' : 'この端末の「行きたい」にリンクを保存しました',
        )
      else setError('保存を確認できませんでした。保存状態を確認してください。')
    } catch (e) {
      setError((e as Error).message)
    }
  }
  return (
    <>
      {!catalogId && candidate.url && !saved && (
        <p className="small muted">
          リンクとしてこの端末に保存します。ほかの端末には同期されません。
        </p>
      )}
      <PrimaryButton
        icon={Heart}
        variant="secondary"
        disabled={saved || storageProtected || (!catalogId && !candidate.url)}
        onClick={() => void save()}
      >
        {publicList
          ? saved
            ? '行きたいに追加済み'
            : '自分の行きたいに追加'
          : saved
            ? '私の行きたいに保存済み'
            : '私の行きたいにも保存'}
      </PrimaryButton>
      {error && (
        <p className="sharing-error" role="alert">
          {error}
        </p>
      )}
    </>
  )
}

export function CandidatePreview({
  candidate,
  photo = true,
}: {
  candidate: Candidate
  photo?: boolean
}) {
  const { outings } = useContent()
  const outing =
    candidate.kind === 'catalog' ? outings.find((o) => o.id === candidate.catalogId) : undefined
  return (
    <div className="sharing-candidate">
      {photo && (
        <div className="sharing-photo">
          {outing ? <OutingImage outing={outing} decorative /> : <SpotIllustration />}
        </div>
      )}
      <div className="sharing-candidate-body">
        {outing ? <OutingStatus outing={outing} /> : <Tag tone="peach">{candidate.status}</Tag>}
        <h3>{candidate.title}</h3>
        {candidate.area && <p className="small muted">{candidate.area}</p>}
        {outing && <OutingPhotoCredit outing={outing} />}
        {candidate.url && <p className="link-url">{candidate.url}</p>}
      </div>
    </div>
  )
}
export function ShareCandidateButton({ candidate }: { candidate: Candidate }) {
  const share = useSharingLabel('共有リストに追加')
  const navigate = useNavigate()
  const { memoryOnly } = useApp()
  const [open, setOpen] = useState(false)
  const { setActor } = useSharing()
  return (
    <>
      <PrimaryButton
        icon={Users}
        variant="secondary"
        onClick={() => {
          if (firebasePilot && !memoryOnly) {
            navigate('/saved/cloud', { state: { candidate } })
            return
          }
          setActor('self')
          setOpen(true)
        }}
      >
        {share}
      </PrimaryButton>
      {open && <ShareCandidateSheet candidate={candidate} onClose={() => setOpen(false)} />}
    </>
  )
}
export function ShareCandidateSheet({
  candidate,
  listId,
  onClose,
}: {
  candidate: Candidate
  listId?: string
  onClose: () => void
}) {
  const { state, actor, pending, ready, run } = useSharing()
  const [selected, setSelected] = useState(listId ?? '')
  const [note, setNote] = useState('')
  const navigate = useNavigate()
  const { toast } = useApp()
  const lists = state.lists.filter((l) => canRead(l, actor))
  // The exact snapshot displayed here is the one stored; do not copy all personal app state.
  return (
    <BottomSheet title="共有する内容を確認" onClose={onClose}>
      <DemoNotice switcher={false} />
      <p className="body-copy">
        選んだ候補と、ここで書く共有メモだけを追加します。自分用メモ・チェックの回答・運転の不安は含めません。
      </p>
      <CandidatePreview candidate={candidate} photo={false} />
      <p className="small muted">
        {candidate.kind === 'web' ? '検索日時' : '候補を取り出した日時'}：
        {new Date(candidate.capturedAt).toLocaleString('ja-JP')}。最新情報の確認日ではありません。
      </p>
      <label className="field-label">
        追加先のリスト
        <select
          value={selected}
          onChange={(e) => setSelected(e.target.value)}
          disabled={!!listId || pending}
        >
          <option value="">リストを選んでください</option>
          {lists.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
      </label>
      <label className="field-label">
        共有メモ（任意）
        <textarea
          maxLength={300}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          placeholder="みんなに伝えたいことだけを書きましょう"
        />
      </label>
      <p className="small muted">
        タイトルやURLに個人情報が含まれていないか確認してください。元の個人保存はそのまま残ります。
      </p>
      <SharingStatus />
      <PrimaryButton
        disabled={!selected || pending || !ready}
        onClick={async () => {
          const result = await run({ type: 'add', listId: selected, candidate, note })
          if (!result) return
          toast(result.duplicate ? 'この候補は追加済みです' : '共有デモのリストに追加しました')
          onClose()
          navigate(`/saved/lists/${result.listId}/items/${result.itemId}`)
        }}
      >
        この内容をリストに追加
      </PrimaryButton>
      {!lists.length && (
        <PrimaryButton
          variant="secondary"
          onClick={() => {
            onClose()
            navigate('/saved/lists/new')
          }}
        >
          先に共有リストを作る
        </PrimaryButton>
      )}
    </BottomSheet>
  )
}
