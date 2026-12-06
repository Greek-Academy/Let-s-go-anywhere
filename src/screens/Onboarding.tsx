import { HobbyChoices, MoodChoices } from '../components/DriveSearchControls'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import { Navigate, useLocation, useNavigate, useParams } from 'react-router-dom'
import { useApp } from '../state/AppState'
import { Brand, IconButton, PrimaryButton } from '../components/ui'

export function Welcome() {
  const navigate = useNavigate()
  return (
    <div className="welcome">
      <img className="welcome-photo" src="/images/fuji.jpg" alt="富士山の見える風景" />
      <div className="welcome-shade" />
      <div className="welcome-top">
        <Brand />
        <span className="welcome-edition">YOUR NEXT WEEKEND</span>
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
        <PrimaryButton icon={ArrowRight} onClick={() => navigate('/onboarding/guide')}>
          はじめる
        </PrimaryButton>
        <p>登録不要 · あなたのペースで始められます</p>
      </div>
    </div>
  )
}
export function Onboarding() {
  const { step } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const { state, update } = useApp()
  if (step !== '1') return <Navigate to={state.onboarded ? '/discover' : '/onboarding/1'} replace />
  const finish = () => {
    update((s) => ({ ...s, onboarded: true }))
    navigate('/search/journey', { replace: true })
  }
  return (
    <div className="onboarding-page hobbies-onboarding">
      <div className="onboarding-header">
        <IconButton
          icon={ArrowLeft}
          label="戻る"
          onClick={() =>
            location.state?.fromGuide
              ? navigate('/onboarding/guide', { replace: true, state: { guidePage: 5 } })
              : navigate('/welcome')
          }
        />
        <span className="onboarding-label">趣味と気分の設定</span>
      </div>
      <div className="onboarding-content">
        <span className="eyebrow teal">DRIVE TO SOMETHING YOU LOVE</span>
        <h1>
          好きなことを、
          <br />
          ドライブのきっかけに。
        </h1>
        <p className="body-copy">
          趣味と、今日の気分からドライブ先を探します。気分は選ばなくても大丈夫。あとから変更もできます。
        </p>
        <HobbyChoices
          value={state.profile.interests}
          onChange={(values) =>
            update((s) => ({ ...s, profile: { ...s.profile, interests: values } }))
          }
        />
        <p className="small muted" aria-live="polite">
          {state.profile.interests.length}個の趣味を選択中
        </p>
        <MoodChoices
          hobbyFallback
          value={state.driveChoices.activities}
          onChange={(activities) =>
            update((s) => ({ ...s, driveChoices: { ...s.driveChoices, activities } }))
          }
        />
      </div>
      <div className="onboarding-footer">
        <p className="small muted">
          次の画面で現在地を取得しておすすめを探します。約100m単位の位置と趣味・気分の検索条件をAI検索に、位置を経路計算に使用します。許可しない場合は駅からも探せます。
        </p>
        <PrimaryButton onClick={finish} icon={ArrowRight}>
          ドライブ先を見つける
        </PrimaryButton>
        <button className="text-button skip-button" onClick={finish}>
          スキップ
        </button>
      </div>
    </div>
  )
}
