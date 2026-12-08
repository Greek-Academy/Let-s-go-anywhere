import { useEffect, useRef, useState } from 'react'
import {
  getIdTokenResult,
  onIdTokenChanged,
  signInWithEmailAndPassword,
  signOut,
} from 'firebase/auth'
import { firebaseMessage, getFirebaseClient } from '../firebase/client'
import { savePromotedSpot, watchPromotedSpots } from '../firebase/promotedSpots'
import { emptyPromotedSpot } from '../domain/promotedSpots'
import type { PromotedSpot, PromotedSpotInput } from '../domain/promotedSpots'
import { driveActivities } from '../domain/driveSearch'
import { Header, PrimaryButton, Tag } from '../components/ui'
import '../components/promotedSpots.css'

export default function PromotedSpotAdmin() {
  const [{ auth }] = useState(getFirebaseClient)
  const [session, setSession] = useState<{ uid: string; admin: boolean } | null>(null)
  const [ready, setReady] = useState(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    let generation = 0
    const unsubscribe = onIdTokenChanged(auth, (user) => {
      const request = ++generation
      setSession((previous) => (previous?.uid === user?.uid ? previous : null))
      setError('')
      if (!user) {
        setReady(true)
        return
      }
      void getIdTokenResult(user)
        .then((token) => {
          if (request !== generation) return
          setSession({
            uid: user.uid,
            admin: token.claims.spotAdmin === true && token.claims.email_verified === true,
          })
          setReady(true)
        })
        .catch(() => {
          if (request === generation) {
            setReady(true)
            setError('管理者権限を確認できませんでした。ログインし直してください。')
          }
        })
    })
    return () => {
      generation++
      unsubscribe()
    }
  }, [auth])
  return (
    <div className="screen promoted-admin">
      <Header back title="スポット管理" />
      <div className="page-pad">
        <h1>運営から紹介する場所</h1>
        <p className="body-copy">
          表示対象の気分を選び、条件が合う検索結果の先頭にスポットを紹介できます。
        </p>
        {!ready && <p role="status">管理者権限を確認中…</p>}
        {ready && !session && (
          <form
            onSubmit={async (event) => {
              event.preventDefault()
              if (busy) return
              setBusy(true)
              setError('')
              try {
                await signInWithEmailAndPassword(auth, email.trim(), password)
              } catch (e) {
                setError(firebaseMessage(e))
              } finally {
                setBusy(false)
                setPassword('')
              }
            }}
          >
            <p>管理者として登録されたアカウントでログインしてください。</p>
            <label className="field-label">
              メールアドレス
              <input
                type="email"
                autoComplete="username"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={busy}
              />
            </label>
            <label className="field-label">
              パスワード
              <input
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={busy}
              />
            </label>
            <PrimaryButton type="submit" disabled={busy}>
              {busy ? 'ログイン中…' : '管理者としてログイン'}
            </PrimaryButton>
          </form>
        )}
        {error && (
          <p role="alert" className="field-error">
            {error}
          </p>
        )}
        {session && !session.admin && (
          <p role="alert" className="notice">
            このアカウントにはスポット管理者の権限がありません。
          </p>
        )}
        {session?.admin && <SpotManager key={session.uid} />}
        {(session || auth.currentUser) && (
          <PrimaryButton
            variant="secondary"
            disabled={busy}
            onClick={async () => {
              setBusy(true)
              try {
                await signOut(auth)
              } catch (e) {
                setError(firebaseMessage(e))
              } finally {
                setBusy(false)
              }
            }}
          >
            ログアウト
          </PrimaryButton>
        )}
      </div>
    </div>
  )
}

function SpotManager() {
  const [spots, setSpots] = useState<PromotedSpot[]>([])
  const [loading, setLoading] = useState(true)
  const [readError, setReadError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [editor, setEditor] = useState<{
    previous?: PromotedSpot
    input: PromotedSpotInput
  } | null>(null)
  useEffect(() => {
    setLoading(true)
    setReadError('')
    const fail = (e: unknown) => {
      setSpots([])
      setLoading(false)
      setReadError(firebaseMessage(e))
    }
    let timer = setTimeout(() => fail(new Error('read-timeout')), 12000)
    const unsubscribe = watchPromotedSpots(
      true,
      (value, fromCache) => {
        clearTimeout(timer)
        if (fromCache) {
          setSpots([])
          setLoading(true)
          timer = setTimeout(() => fail(new Error('read-timeout')), 12000)
          return
        }
        setSpots(
          value.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id)),
        )
        setLoading(false)
        setReadError('')
      },
      fail,
    )
    return () => {
      clearTimeout(timer)
      unsubscribe()
    }
  }, [attempt])
  if (editor)
    return (
      <SpotEditor key={editor.previous?.id ?? 'new'} {...editor} onClose={() => setEditor(null)} />
    )
  return (
    <>
      <PrimaryButton onClick={() => setEditor({ input: emptyPromotedSpot() })}>
        スポットを追加
      </PrimaryButton>
      <p className="small muted">
        公開した情報は利用者に表示されます。連絡先などの非公開情報は入力しないでください。
      </p>
      {loading && <p role="status">登録内容を読み込み中…</p>}
      {readError && (
        <>
          <p role="alert">{readError}</p>
          <PrimaryButton variant="secondary" onClick={() => setAttempt((v) => v + 1)}>
            一覧を再読み込み
          </PrimaryButton>
        </>
      )}
      {!loading && !readError && !spots.length && <p>登録されたスポットはありません。</p>}
      <div className="promoted-admin-list">
        {spots.map((spot) => (
          <article key={spot.id}>
            <Tag tone={spot.published ? 'mint' : 'neutral'}>
              {spot.published ? '公開' : '非公開'}
            </Tag>
            <h2>{spot.name}</h2>
            <p className="small muted">{spot.address}</p>
            <p className="small muted">
              {spot.targetActivities.length
                ? `表示対象の気分：${spot.targetActivities.join('・')}`
                : '表示対象の気分が未設定です。編集して設定すると検索結果に表示されます。'}
            </p>
            <PrimaryButton
              variant="secondary"
              aria-label={`${spot.name}を編集`}
              onClick={() => {
                const { id: _id, revision: _revision, updatedAt: _updatedAt, ...input } = spot
                setEditor({ previous: spot, input })
              }}
            >
              編集・公開設定
            </PrimaryButton>
          </article>
        ))}
      </div>
    </>
  )
}

function SpotEditor({
  input,
  previous,
  onClose,
}: {
  input: PromotedSpotInput
  previous?: PromotedSpot
  onClose: () => void
}) {
  const [draft, setDraft] = useState(input)
  const [coordinates, setCoordinates] = useState({
    lat: previous ? String(input.lat) : '',
    lng: previous ? String(input.lng) : '',
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const locked = useRef(false)
  const patch = (value: Partial<PromotedSpotInput>) => setDraft((v) => ({ ...v, ...value }))
  const fields = [
    ['name', 'スポット名', 100],
    ['area', '地域（例：京都府 京都市）', 100],
    ['address', '所在地', 200],
    ['summary', '紹介文', 300],
    ['officialUrl', '公式URL', 2048],
  ] as const
  return (
    <form
      onSubmit={async (event) => {
        event.preventDefault()
        if (locked.current) return
        locked.current = true
        setBusy(true)
        setError('')
        try {
          await savePromotedSpot(
            {
              ...draft,
              lat: coordinates.lat.trim() ? Number(coordinates.lat) : NaN,
              lng: coordinates.lng.trim() ? Number(coordinates.lng) : NaN,
            },
            previous,
          )
          onClose()
        } catch (e) {
          setError(
            e && typeof e === 'object' && 'code' in e
              ? firebaseMessage(e)
              : e instanceof Error
                ? e.message
                : '保存できませんでした。入力内容は残っています。',
          )
        } finally {
          locked.current = false
          setBusy(false)
        }
      }}
    >
      <h2>{previous ? 'スポットを編集' : 'スポットを追加'}</h2>
      <fieldset disabled={busy} className="promoted-fields">
        {fields.map(([field, label, max]) => (
          <label className="field-label" key={field}>
            {label}
            <input
              type={field === 'officialUrl' ? 'url' : 'text'}
              required
              maxLength={max}
              value={draft[field]}
              onChange={(e) => patch({ [field]: e.target.value })}
            />
          </label>
        ))}
        <fieldset className="promoted-targets" aria-describedby="promoted-targets-help">
          <legend>表示対象の気分（複数選択可）</legend>
          <p className="small muted" id="promoted-targets-help">
            「気分から選ぶ」で、いずれか1つを含む条件で検索したときに表示します。
            公開する場合は1つ以上選んでください。出発地と距離の条件も満たす必要があります。
          </p>
          <div className="promoted-target-options">
            {driveActivities.map((activity) => (
              <label className="promoted-checkbox" key={activity}>
                <input
                  type="checkbox"
                  checked={draft.targetActivities.includes(activity)}
                  onChange={(e) =>
                    patch({
                      targetActivities: e.target.checked
                        ? [...draft.targetActivities, activity]
                        : draft.targetActivities.filter((value) => value !== activity),
                    })
                  }
                />
                {activity}
              </label>
            ))}
          </div>
        </fieldset>
        <div className="promoted-coordinate-fields">
          {(['lat', 'lng'] as const).map((field) => (
            <label className="field-label" key={field}>
              {field === 'lat' ? '緯度' : '経度'}
              <input
                type="number"
                step="any"
                min={field === 'lat' ? 20 : 122}
                max={field === 'lat' ? 46 : 154}
                required
                value={coordinates[field]}
                onChange={(e) => setCoordinates((v) => ({ ...v, [field]: e.target.value }))}
              />
            </label>
          ))}
        </div>
        <p className="small muted">
          施設の座標を入力してください。所在地からの自動変換は行いません。
        </p>
        <label className="field-label">
          紹介画像（任意・JPEG / PNG / WebP、200KB以内）
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={async (e) => {
              const file = e.target.files?.[0]
              if (!file) return
              e.target.value = ''
              setError('')
              if (
                file.size > 200 * 1024 ||
                !['image/jpeg', 'image/png', 'image/webp'].includes(file.type)
              ) {
                setError('画像はJPEG・PNG・WebPで200KB以内にしてください。')
                return
              }
              locked.current = true
              setBusy(true)
              try {
                const data = await new Promise<string>((resolve, reject) => {
                  const reader = new FileReader()
                  reader.onload = () => resolve(String(reader.result))
                  reader.onerror = () => reject(new Error('画像を読み込めませんでした。'))
                  reader.readAsDataURL(file)
                })
                patch({ image: data })
              } catch {
                setError('画像を読み込めませんでした。')
              } finally {
                locked.current = false
                setBusy(false)
              }
            }}
          />
        </label>
        {draft.image && (
          <>
            <img className="promoted-editor-image" src={draft.image} alt="紹介画像の確認" />
            <button
              type="button"
              className="text-button"
              onClick={() => patch({ image: '', imageCredit: '' })}
            >
              画像を削除
            </button>
          </>
        )}
        <label className="field-label">
          画像の提供元・利用許諾（画像を使う場合は必須）
          <input
            maxLength={200}
            required={!!draft.image}
            value={draft.imageCredit}
            onChange={(e) => patch({ imageCredit: e.target.value })}
          />
        </label>
        <label className="field-label">
          掲載開始日（任意）
          <input
            type="date"
            value={draft.startsOn}
            onChange={(e) => patch({ startsOn: e.target.value })}
          />
        </label>
        <label className="field-label">
          掲載終了日（任意）
          <input
            type="date"
            value={draft.endsOn}
            onChange={(e) => patch({ endsOn: e.target.value })}
          />
        </label>
        <p className="small muted">
          期間は日本時間・両日を含みます。季節限定の紹介には期間を設定してください。
        </p>
        <label className="promoted-checkbox">
          <input
            type="checkbox"
            checked={draft.sponsored}
            onChange={(e) => patch({ sponsored: e.target.checked })}
          />
          広告・有料掲載として「PR」を表示する
        </label>
        <label className="promoted-checkbox">
          <input
            type="checkbox"
            checked={draft.published}
            onChange={(e) => patch({ published: e.target.checked })}
          />
          公開する
        </label>
      </fieldset>
      {error && (
        <p role="alert" className="field-error">
          {error}
        </p>
      )}
      <PrimaryButton type="submit" disabled={busy}>
        {busy ? '保存中…' : 'スポットを保存'}
      </PrimaryButton>
      <PrimaryButton variant="secondary" disabled={busy} onClick={onClose}>
        一覧に戻る
      </PrimaryButton>
    </form>
  )
}
