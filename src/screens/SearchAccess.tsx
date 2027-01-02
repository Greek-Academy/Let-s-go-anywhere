import { useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { usePlaceSearchDraft } from '../state/PlaceSearchDraft'
import { useApp } from '../state/AppState'
import FirebasePreparation from './FirebasePreparation'
import { joinPublicSearch } from '../firebase/publicSearch'
import { PrimaryButton } from '../components/ui'

export default function SearchAccess() {
  return (
    <FirebasePreparation purpose="search">
      {(uid, busy) => <Participation key={uid} parentBusy={busy} />}
    </FirebasePreparation>
  )
}
function Participation({ parentBusy }: { parentBusy: boolean }) {
  const [code, setCode] = useState('')
  const [agreed, setAgreed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const navigate = useNavigate()
  const { state } = useApp()
  const location = useLocation()
  const { draft } = usePlaceSearchDraft()
  const fromGuide = location.state?.fromGuide === true
  const next = state.onboarded ? '/discover' : fromGuide ? '/onboarding/1' : '/onboarding/guide'
  return (
    <form
      onSubmit={async (event) => {
        event.preventDefault()
        if (busy || parentBusy || !agreed) return
        setBusy(true)
        setError('')
        try {
          await joinPublicSearch(code.trim())
          if (draft) {
            navigate(-1)
            return
          }
          navigate(next, {
            replace: true,
            state: fromGuide ? { fromGuide, guidePage: location.state.guidePage } : null,
          })
        } catch (error) {
          setError(error instanceof Error ? error.message : '参加できませんでした。')
        } finally {
          setBusy(false)
          setCode('')
        }
      }}
    >
      <h2>AI検索の公開テストに参加</h2>
      <p className="body-copy">
        案内された参加コードを入力してください。検索回数の上限はありません。
        {draft
          ? '場所名は元の画面に戻り、「場所を検索」を押すまで送信されません。'
          : '検索は出発地と条件を選んでから始めます。'}
      </p>
      <label className="field-label">
        参加コード
        <input
          type="password"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          value={code}
          onChange={(e) => setCode(e.target.value)}
          maxLength={64}
          required
          disabled={busy || parentBusy}
        />
      </label>
      <p className="small muted">
        ドライブ先は出発地と趣味、自由入力または選択した条件をOpenAIとAnthropicへ送信して調べます。検索条件と結果はCloudflareに7日間、本人用として保存します。回数台帳は残ります。現在地は約100m単位に丸めて検索時に送信します。所要時間の計算が有効な場合は、出発地と候補名・地域をGoogle
        Mapsへ送ります。保管する結果からは座標と経路計算の結果を除きます。自分用メモ・チェックの回答・共有相手の情報は自動送信しません。
      </p>
      <p className="small muted">
        検索費用は運営側の利用枠を使います。検索に失敗しても費用がかかることがあるため、自動では再検索しません。結果の再表示・保存・並び替えには追加検索がありません。
      </p>
      <label className="firebase-consent">
        <input
          type="checkbox"
          checked={agreed}
          onChange={(e) => setAgreed(e.target.checked)}
          disabled={busy || parentBusy}
        />
        <span>検索条件の送信・保存と、検索費用を確認しました</span>
      </label>
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
      <PrimaryButton type="submit" disabled={!agreed || busy || parentBusy}>
        {busy
          ? '参加状態を確認中…'
          : draft
            ? '参加して場所の検索に戻る'
            : state.onboarded
              ? '参加して見つけるへ'
              : fromGuide
                ? '参加して趣味を選ぶ'
                : '参加して使い方を見る'}
      </PrimaryButton>
      <p className="small muted">再読み込み後は、ログインと参加コードを入力し直してください。</p>
    </form>
  )
}
