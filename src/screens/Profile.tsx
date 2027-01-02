import { PersonalSyncStatus } from '../components/PersonalSyncStatus'
import { editableIdentity, profileIcon, ProfileIdentityFields } from '../components/ProfileIdentity'
import { StationPicker } from '../components/StationPicker'
import { railStation, stationRegion } from '../domain/railStations'
import { groupPlaces } from '../domain/placeIdentity'
import { useSharing } from '../sharing/SharingProvider'
import { firebasePilot } from '../firebase/config'
import { StorageDetails } from '../components/StorageStatus'
import { useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  ArrowRight,
  Check,
  ClipboardList,
  Heart,
  EyeOff,
  Leaf,
  MapPin,
  Pencil,
  Settings,
  Sparkles,
  Trash2,
  UserRound,
} from 'lucide-react'
import { companions, interests } from '../data/options'
import { useApp } from '../state/AppState'
import { Chip, Header, MenuRow, Modal, PrimaryButton, SectionHeading, Tag } from '../components/ui'

export function Profile() {
  const { state } = useApp()
  const Avatar = profileIcon(state.profile.avatar)
  const lastStation = railStation(state.discover.stationId)
  const navigate = useNavigate()
  const editProfile = () => navigate('/profile/edit', { state: { fromProfile: true } })
  return (
    <div className="screen profile-screen">
      <Header
        back
        title="マイページ"
        right={
          <button
            className="icon-button"
            aria-label="設定を開く"
            onClick={() => navigate('/settings')}
          >
            <Settings size={21} />
          </button>
        }
      />
      <div className="page-pad">
        <PersonalSyncStatus />
        <div className="profile-hero">
          <button
            className="profile-avatar"
            onClick={editProfile}
            aria-label="プロフィールを編集"
            data-avatar={state.profile.avatar ?? 'person'}
          >
            <Avatar size={36} strokeWidth={1.7} />
            <span className="profile-edit-mark">
              <Pencil size={13} />
            </span>
          </button>
          <div>
            <h1>{state.profile.name || 'ゲスト'}さん</h1>
            <button className="profile-edit-link" onClick={editProfile}>
              名前とアイコンを編集
            </button>
            <p>
              <MapPin size={12} />
              {state.profile.area ||
                (lastStation ? `前回の出発駅：${lastStation.name}駅` : 'エリア未設定')}
            </p>
          </div>
        </div>
        <div className="profile-stats">
          <button onClick={() => navigate('/saved')}>
            <Heart size={20} />
            <strong>
              {state.savedEvents.length +
                state.links.length +
                groupPlaces(state.savedWebSpots).length}
            </strong>
            <small>行きたい</small>
          </button>
        </div>
        <div className="profile-interests">
          <div className="section-heading">
            <h2>あなたの「好き」</h2>
            <button className="text-button" onClick={editProfile}>
              <Pencil size={14} />
              編集
            </button>
          </div>
          <div className="tags">
            {state.profile.interests.length ? (
              state.profile.interests.map((t) => <Tag key={t}>{t}</Tag>)
            ) : (
              <p className="muted small">気になるものを登録してみましょう。</p>
            )}
          </div>
        </div>
        <div className="menu-group">
          <MenuRow icon={UserRound} title="プロフィール・出発エリア" onClick={editProfile} />
          <MenuRow
            icon={Heart}
            title="行きたいリスト"
            value={`${state.savedEvents.length + state.links.length + groupPlaces(state.savedWebSpots).length}件`}
            onClick={() => navigate('/saved')}
          />
          <MenuRow
            icon={EyeOff}
            title="非表示にしたスポット"
            value={`${state.hiddenWebSpots.length}件`}
            onClick={() => navigate('/profile/hidden-spots')}
          />
          <MenuRow icon={Pencil} title="自分用メモ" onClick={() => navigate('/profile/notes')} />
          <MenuRow
            icon={ClipboardList}
            title="お出かけ・練習の振り返り"
            onClick={() => navigate('/reflection')}
          />
          <MenuRow icon={Settings} title="設定" onClick={() => navigate('/settings')} />
        </div>
        <div className="profile-footer">
          <Leaf size={22} strokeWidth={1.3} />
          <p>
            少しずつ、自分のペースで。
            <br />
            次の休日が、楽しみになりますように。
          </p>
          <span>Drive+（試験版）</span>
        </div>
      </div>
    </div>
  )
}
export function ProfileEdit() {
  const { state, update, toast } = useApp()
  const [draft, setDraft] = useState(() => ({
    ...state.profile,
    ...editableIdentity(state.profile),
  }))
  const navigate = useNavigate()
  const location = useLocation()
  return (
    <div className="screen">
      <Header
        back
        title="プロフィールの編集"
        right={
          <button className="profile-quick-save" type="submit" form="profile-edit">
            保存
          </button>
        }
      />
      <div className="page-pad">
        <h1>名前とアイコン</h1>
        <form
          id="profile-edit"
          onSubmit={(e) => {
            e.preventDefault()
            update((s) => ({
              ...s,
              profile: { ...draft, name: draft.name.trim(), area: draft.area.trim() },
            }))
            toast('プロフィールを保存しました')
            if (location.state?.fromProfile) navigate(-1)
            else navigate('/profile', { replace: true })
          }}
        >
          <ProfileIdentityFields
            value={draft}
            onChange={(value) => setDraft({ ...draft, ...value })}
          />
          <SectionHeading title="出発地と好み" />
          <StationPicker
            label="出発する最寄駅"
            value={draft.stationId}
            onChange={(stationId) => {
              const station = railStation(stationId)
              setDraft({
                ...draft,
                stationId,
                ...(station ? { area: stationRegion(station) } : {}),
              })
            }}
          />
          {!draft.stationId && !!draft.area && (
            <p className="small muted">以前の設定：{draft.area}。駅を選ぶと更新されます。</p>
          )}
          <label className="field-label">
            一緒に出かけたい人
            <select
              value={draft.companion}
              onChange={(e) => setDraft({ ...draft, companion: e.target.value })}
            >
              <option value="">未設定</option>
              {companions.map((c) => (
                <option key={c.name}>{c.name}</option>
              ))}
            </select>
          </label>
          <label className="field-label">
            興味・趣味 <span>複数選択可</span>
          </label>
          <div className="chips wrap edit-interests">
            {interests.map((i) => (
              <Chip
                key={i.name}
                selected={draft.interests.includes(i.name)}
                onClick={() =>
                  setDraft({
                    ...draft,
                    interests: draft.interests.includes(i.name)
                      ? draft.interests.filter((v) => v !== i.name)
                      : [...draft.interests, i.name],
                  })
                }
              >
                {i.name}
              </Chip>
            ))}
          </div>
          <PrimaryButton type="submit" icon={Check}>
            変更を保存
          </PrimaryButton>
        </form>
      </div>
    </div>
  )
}
export function AppSettings() {
  const sharing = useSharing()
  const { state, update, reset, toast, memoryOnly, storageProtected, storageError } = useApp()
  const navigate = useNavigate()
  const [resetOpen, setResetOpen] = useState(false)
  return (
    <div className="screen">
      <Header back title="設定" />
      <div className="page-pad">
        <h1>
          使いやすく、
          <br />
          あなたに合わせて。
        </h1>
        <SectionHeading title="表示" />
        <fieldset className="text-size-setting">
          <legend>文字の大きさ</legend>
          <div>
            {['標準', '大きめ', 'さらに大きく'].map((label, index) => (
              <label key={label}>
                <input
                  type="radio"
                  name="text-size"
                  checked={
                    index ===
                    (state.settings.largeText ? (state.settings.extraLargeText ? 2 : 1) : 0)
                  }
                  onChange={() =>
                    update((s) => ({
                      ...s,
                      settings: {
                        ...s.settings,
                        largeText: index > 0,
                        extraLargeText: index === 2,
                      },
                    }))
                  }
                />
                <span>{label}</span>
              </label>
            ))}
          </div>
          <p className="body-copy">表示例　車で片道 約1時間12分</p>
        </fieldset>
        <label className="setting-toggle">
          <span>
            <strong>画面の動きを抑える</strong>
            <small>アニメーションを控えめにします</small>
          </span>
          <input
            role="switch"
            type="checkbox"
            checked={state.settings.reducedMotion}
            onChange={(e) =>
              update((s) => ({
                ...s,
                settings: { ...s.settings, reducedMotion: e.target.checked },
              }))
            }
          />
          <span className="switch-track" />
        </label>
        <SectionHeading title="プロフィールと保存" />
        <div className="menu-group">
          <MenuRow
            icon={UserRound}
            title="プロフィールを変更"
            onClick={() => navigate('/profile/edit')}
          />
          <MenuRow
            icon={EyeOff}
            title="非表示にしたスポット"
            value={`${state.hiddenWebSpots.length}件`}
            onClick={() => navigate('/profile/hidden-spots')}
          />
          <MenuRow icon={Pencil} title="自分用メモ" onClick={() => navigate('/profile/notes')} />
        </div>
        {state.hiddenEvents.length > 0 && (
          <PrimaryButton
            variant="secondary"
            disabled={storageProtected || storageError}
            onClick={() => {
              update((s) => ({ ...s, hiddenEvents: [] }))
              toast('サンプルのお出かけを再び表示しました')
            }}
          >
            お出かけ・旧登録スポットの非表示をリセット
          </PrimaryButton>
        )}
        <StorageDetails />
        <SectionHeading title="このアプリについて" />
        <div className="settings-about">
          <p>Drive+（試験版）</p>
          <p>
            {memoryOnly
              ? '入力候補の確認用です。操作内容はこの確認画面を閉じると消えます。'
              : firebasePilot
                ? '個人データの同期を有効にした場合、行きたい・訪問記録・評価を本人のアカウントに保存します。プロフィールや自分用メモは端末内に保存します。'
                : '個人の保存データはこの端末のアプリまたはブラウザ内に保存され、相互に同期しません。'}
            {firebasePilot && !memoryOnly
              ? '共有の準備でログインした場合、明示して作成したリスト名・色はFirebaseに保存します。'
              : '共有用のログインとクラウド保存は、この通常版では無効です。'}
            予約、決済、通知の配信はありません。
          </p>
        </div>
        <PrimaryButton variant="danger" icon={Trash2} onClick={() => setResetOpen(true)}>
          この端末の保存データを削除
        </PrimaryButton>
      </div>
      {resetOpen && (
        <Modal title="保存データを削除しますか？" onClose={() => setResetOpen(false)}>
          <p className="body-copy">
            初回設定、行きたい、行ったところ、非表示にしたスポット、車候補、自分用メモ、振り返り、旧版の学習履歴、旧版の相談記録、共有リストの端末内デモを含むデータをこの保存領域から削除し、最初の画面に戻ります。読み込めなかった元のデータと、保存されていない変更も失われます。この操作は取り消せません。
          </p>
          {firebasePilot && !memoryOnly && (
            <p className="small muted">
              共有用アカウントからもログアウトします。Firebase側の個人データ・リスト・アカウントは削除されません。クラウドの個人データを削除する場合は「個人データの同期」を開いてください。
            </p>
          )}
          <PrimaryButton
            variant="danger"
            onClick={async () => {
              if (firebasePilot && !memoryOnly) {
                try {
                  const { signOutFirebaseIfStarted } = await import('../firebase/client')
                  await signOutFirebaseIfStarted()
                } catch {
                  toast('ログアウトできませんでした。もう一度お試しください。')
                  return
                }
              }
              if (!(await sharing.clear())) {
                toast('共有デモの削除ができませんでした。もう一度お試しください。')
                return
              }
              if (!(await reset())) {
                toast(
                  '共有デモは削除しましたが、個人データは削除できませんでした。もう一度削除をお試しください。',
                )
                return
              }
              setResetOpen(false)
              navigate('/welcome', { replace: true })
            }}
          >
            削除して最初から始める
          </PrimaryButton>
          <PrimaryButton variant="secondary" onClick={() => setResetOpen(false)}>
            キャンセル
          </PrimaryButton>
        </Modal>
      )}
    </div>
  )
}
const reflectionTypes = ['お出かけ', '練習'] as const
const blankDraft = { outcome: '', note: '', advice: '' }

export function Reflection() {
  const { state, updateAndSave, storageProtected, storageError, toast } = useApp()
  const [type, setType] = useState<(typeof reflectionTypes)[number]>('お出かけ')
  const [drafts, setDrafts] = useState({ お出かけ: blankDraft, 練習: blankDraft })
  const [saving, setSaving] = useState(false)
  const draft = drafts[type]
  const { outcome, note, advice } = draft
  const edit = (patch: Partial<typeof blankDraft>) =>
    setDrafts((current) => ({ ...current, [type]: { ...current[type], ...patch } }))
  const canSave =
    !saving &&
    !storageProtected &&
    !storageError &&
    Boolean(outcome || note.trim() || (type === '練習' && advice.trim()))
  const navigate = useNavigate()
  const outcomes =
    type === 'お出かけ'
      ? ['行けた', '別の交通手段を選んだ', '今回は見送った', 'これから考えたい']
      : ['教わったことを振り返りたい', '次に確かめたいことがある', 'これから練習する']
  return (
    <div className="screen">
      <Header back title="休日と学びの振り返り" />
      <div className="page-pad">
        <div className="feature-icon">
          <Leaf size={30} />
        </div>
        <h1>どんな一日でしたか？</h1>
        <p className="body-copy">
          行けた日も、見送った日も。
          <br />
          あなたの選択を、あなたの言葉で。
        </p>
        <div className="segmented">
          {reflectionTypes.map((t) => (
            <Chip key={t} selected={type === t} onClick={() => setType(t)}>
              {t}の振り返り
            </Chip>
          ))}
        </div>
        <form
          onSubmit={async (e) => {
            e.preventDefault()
            if (!canSave) return
            setSaving(true)
            const ok = await updateAndSave((s) => ({
              ...s,
              reflections: [
                {
                  id: crypto.randomUUID(),
                  type,
                  outcome: outcome || '自由メモ',
                  note,
                  advice: type === '練習' ? advice : '',
                  createdAt: new Date().toISOString(),
                },
                ...s.reflections,
              ],
            }))
            setSaving(false)
            // A slow device write must not clear a newer draft or the other tab.
            if (ok)
              setDrafts((current) =>
                current[type] === draft ? { ...current, [type]: blankDraft } : current,
              )
            toast(
              ok
                ? '振り返りを保存しました'
                : '保存できませんでした。画面上部の保存状態をご確認ください。',
            )
          }}
        >
          <div className="chips wrap reflection-chips">
            {outcomes.map((o) => (
              <Chip key={o} selected={outcome === o} onClick={() => edit({ outcome: o })}>
                {o}
              </Chip>
            ))}
          </div>
          <label className="field-label">
            思ったこと・学んだこと
            <textarea
              value={note}
              maxLength={20000}
              onChange={(e) => edit({ note: e.target.value })}
              placeholder="小さなことから、自由にどうぞ。"
            />
          </label>
          {type === '練習' && (
            <label className="field-label">
              教わったこと <span>自分の記録と分けて残せます</span>
              <textarea
                value={advice}
                maxLength={20000}
                onChange={(e) => edit({ advice: e.target.value })}
                placeholder="練習中に教わったこと"
              />
            </label>
          )}
          <PrimaryButton type="submit" icon={Check} disabled={!canSave}>
            振り返りを保存
          </PrimaryButton>
        </form>
        {state.reflections.length > 0 && (
          <>
            <SectionHeading title="これまでの振り返り" />
            {state.reflections.map((r) => (
              <article key={r.id} className="reflection-card">
                <div>
                  <Tag>{r.type}</Tag>
                  <small>{new Date(r.createdAt).toLocaleDateString('ja-JP')}</small>
                </div>
                <h3>{r.outcome}</h3>
                <p>{r.note}</p>
                {r.advice && (
                  <div className="reflection-advice">
                    <strong>教わったこと（本人の記録）</strong>
                    <p>{r.advice}</p>
                  </div>
                )}
              </article>
            ))}
          </>
        )}
        <button className="check-banner" onClick={() => navigate('/profile/notes')}>
          <Sparkles size={24} />
          <span>
            <strong>気づいたことを、メモに残そう。</strong>
            <small>自分用メモを開く</small>
          </span>
          <ArrowRight size={17} />
        </button>
      </div>
    </div>
  )
}
