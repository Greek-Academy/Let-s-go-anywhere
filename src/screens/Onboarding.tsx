import { useState } from 'react'
import { ArrowLeft, ArrowRight, KeyRound, LocateFixed, MailCheck, TrainFront } from 'lucide-react'
import { Navigate, useLocation, useNavigate, useParams } from 'react-router-dom'
import { HobbyChoices, MoodChoices } from '../components/DriveSearchControls'
import { editableIdentity, profileIcon, ProfileIdentityFields } from '../components/ProfileIdentity'
import { BottomSheet, Brand, IconButton, PrimaryButton } from '../components/ui'
import { railStation } from '../domain/railStations'
import { publicSearchOrigin } from '../domain/publicSearchConfig'
import { useApp } from '../state/AppState'
import { useWebSearch } from '../state/WebSearchState'
import { StartingStationSheet } from '../components/StartingStationSheet'
import './onboarding.css'

export function Welcome() {
  const navigate = useNavigate()
  const { needsParticipation } = useWebSearch()
  return (
    <div className="welcome">
      <img className="welcome-photo" src="/images/fuji.jpg" alt="富士山の見える風景" />
      <div className="welcome-shade" />
      <div className="welcome-top">
        <Brand />
        <span className="welcome-edition">
          {publicSearchOrigin ? '公開テスト版' : 'YOUR NEXT WEEKEND'}
        </span>
      </div>
      <div className="welcome-copy">
        <p className="eyebrow">もっと、行ける場所が増える。</p>
        <h1>
          行きたいを、
          <br />
          行けるに。
        </h1>
        <p>
          いつか行きたかった、あの場所へ。
          <br />
          あなたの次の一歩を、一緒に。
        </p>
      </div>
      <div className="welcome-bottom">
        <PrimaryButton
          icon={ArrowRight}
          onClick={() =>
            navigate(needsParticipation ? '/onboarding/participation' : '/onboarding/guide')
          }
        >
          はじめる
        </PrimaryButton>
        <p>
          {needsParticipation
            ? 'AI検索にはログインと参加コードが必要です。'
            : publicSearchOrigin
              ? 'AI検索の公開テストに参加済みです。'
              : '登録不要 · あなたのペースで始められます'}
        </p>
      </div>
    </div>
  )
}

function ParticipationGuide() {
  const navigate = useNavigate()
  return (
    <div className="onboarding-page participation-guide">
      <header>
        <IconButton
          icon={ArrowLeft}
          label="戻る"
          onClick={() => navigate('/welcome', { replace: true })}
        />
        <Brand small />
        <span>公開テスト版</span>
      </header>
      <div className="participation-art" aria-hidden="true" />
      <h1>ドライブ先を探す前に</h1>
      <p>公開テストで検索するには、ログインと参加コードが必要です。</p>
      <ol>
        <li>
          <MailCheck size={20} aria-hidden="true" />
          ログインしてメールを確認
        </li>
        <li>
          <KeyRound size={20} aria-hidden="true" />
          案内された参加コードを入力
        </li>
      </ol>
      <p className="small">再読み込み後は、もう一度ログインして参加コードを入力してください。</p>
      <div>
        <PrimaryButton icon={ArrowRight} onClick={() => navigate('/search/access')}>
          ログインに進む
        </PrimaryButton>
        <button className="text-button" onClick={() => navigate('/onboarding/guide')}>
          先に使い方を見る
        </button>
      </div>
    </div>
  )
}

export function Onboarding() {
  const { step } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const { state, update } = useApp()
  const { needsParticipation, loading } = useWebSearch()
  const [sheet, setSheet] = useState<'station' | 'privacy' | 'profile' | null>(null)
  const [identity, setIdentity] = useState(() => editableIdentity(state.profile))
  const Avatar = profileIcon(state.profile.avatar)
  const { interests } = state.profile
  const { activities } = state.driveChoices
  const [moodOpen, setMoodOpen] = useState(activities.length > 0)
  if (step === 'participation' && needsParticipation) return <ParticipationGuide />
  if (step !== '1') return <Navigate to={state.onboarded ? '/discover' : '/onboarding/1'} replace />
  if (needsParticipation) return <Navigate to="/onboarding/participation" replace />
  const finish = (stationId: string | null) => {
    if (loading || (stationId !== null && !railStation(stationId))) return
    update((s) => ({ ...s, onboarded: true }))
    navigate('/search/journey', { replace: true, state: { stationId } })
  }
  return (
    <div className="onboarding-page hobbies-onboarding">
      <div className="onboarding-header">
        <IconButton
          icon={ArrowLeft}
          label="戻る"
          onClick={() =>
            location.state?.fromGuide
              ? navigate('/onboarding/guide', {
                  replace: true,
                  state: { guidePage: location.state.guidePage },
                })
              : navigate('/welcome')
          }
        />
        <span className="onboarding-label">初期設定</span>
        <button
          className="profile-setup"
          aria-haspopup="dialog"
          onClick={() => {
            setIdentity(editableIdentity(state.profile))
            setSheet('profile')
          }}
        >
          <span data-avatar={state.profile.avatar ?? 'person'}>
            <Avatar size={18} />
          </span>
          名前とアイコン（任意）
        </button>
      </div>
      <div className="onboarding-content">
        <h1>好きなことはありますか？</h1>
        <div className="hobby-status">
          <span>趣味は任意です。複数選べます。</span>
          <strong aria-live="polite">{interests.length}個選択中</strong>
        </div>
        <HobbyChoices
          compact
          value={interests}
          onChange={(values) =>
            update((s) => ({ ...s, profile: { ...s.profile, interests: values } }))
          }
        />
        <details
          className="onboarding-mood"
          open={moodOpen}
          onToggle={(event) => setMoodOpen(event.currentTarget.open)}
        >
          <summary>
            今日の気分も選ぶ（任意）
            {activities.length > 0 && <span>{activities.length}個選択中</span>}
          </summary>
          <MoodChoices
            hobbyFallback
            value={activities}
            onChange={(activities) =>
              update((s) => ({ ...s, driveChoices: { ...s.driveChoices, activities } }))
            }
          />
        </details>
      </div>
      <div className="onboarding-footer">
        <h2>どこから出発しますか？</h2>
        <p className="onboarding-purpose">
          {activities.length
            ? '今日の気分を優先して探します。'
            : interests.length
              ? '選んだ趣味に合うドライブ先を探します。'
              : '趣味を選ばずに、幅広いドライブ先を探せます。'}
        </p>
        <PrimaryButton onClick={() => finish(null)} icon={LocateFixed} disabled={loading}>
          現在地から探す
        </PrimaryButton>
        <PrimaryButton
          variant="secondary"
          icon={TrainFront}
          onClick={() => setSheet('station')}
          disabled={loading}
        >
          駅を選んで探す
        </PrimaryButton>
        <p className="onboarding-privacy">
          駅を選ぶと現在地は使いません。現在地は約100m単位で検索・経路計算・車探しに使い、10分で破棄します。
        </p>
        <button className="text-button" onClick={() => setSheet('privacy')}>
          位置情報の使い方を見る
        </button>
      </div>
      {sheet === 'profile' && (
        <BottomSheet title="名前とアイコン" onClose={() => setSheet(null)}>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              update((s) => ({
                ...s,
                profile: { ...s.profile, ...identity, name: identity.name.trim() },
              }))
              setSheet(null)
            }}
          >
            <ProfileIdentityFields value={identity} onChange={setIdentity} />
            <PrimaryButton type="submit">設定して戻る</PrimaryButton>
          </form>
        </BottomSheet>
      )}
      {sheet === 'station' && (
        <StartingStationSheet onClose={() => setSheet(null)} onSearch={finish} />
      )}
      {sheet === 'privacy' && (
        <BottomSheet title="位置情報の使い方" onClose={() => setSheet(null)}>
          <p className="body-copy">
            「現在地から探す」を選ぶと、現在地を一度だけ取得します。移動は追跡せず、座標は端末に保存しません。取得から10分後、または再読み込みや終了時に破棄します。
          </p>
          <p className="body-copy">
            現在地は約100m単位に丸めて、趣味・気分などの条件とともに接続先のAI検索に使います。経路計算が有効な場合はGoogle
            Mapsにも位置を送信します。車探しの地図を開くと、地図の配信元に表示する区画が伝わります。駅から探す場合は選んだ駅を使い、次回のために駅名をこの端末に記憶します。
          </p>
        </BottomSheet>
      )}
    </div>
  )
}
