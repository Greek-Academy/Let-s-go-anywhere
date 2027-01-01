import { useEffect, useRef, useState } from 'react'
import type { CSSProperties } from 'react'
import { Navigate, useLocation, useNavigate, useNavigationType } from 'react-router-dom'
import { CheckCircle2, RotateCcw, SlidersHorizontal, TrainFront, Trees } from 'lucide-react'
import { BottomSheet, Brand, PrimaryButton } from '../components/ui'
import { StartingStationSheet } from '../components/StartingStationSheet'
import { driveQuery, homeDriveMode } from '../domain/driveSearch'
import { seasonalEmptyMessage } from '../domain/seasonalSearch'
import { SearchJourneyCar } from '../components/SearchJourneyCar'
import { searchJourneyPhotos } from '../data/searchJourneyPhotos'
import { railStation } from '../domain/railStations'
import { useApp } from '../state/AppState'
import { useDiscoveryLocation } from '../state/DiscoveryLocationState'
import { useWebSearch } from '../state/WebSearchState'
import type { SearchPhase } from '../state/WebSearchState'
import './searchJourney.css'

type Phase = SearchPhase | 'locating' | 'done'
const stages: Record<Phase, { title: string; detail: string; from: number; to: number }> = {
  idle: {
    title: '出発の準備をしています',
    detail: '選んだ趣味や気分を、ドライブのきっかけに。',
    from: 0,
    to: 4,
  },
  locating: {
    title: '現在地を確認しています',
    detail: '位置情報の許可が表示されたら、選択してください。',
    from: 4,
    to: 12,
  },
  connecting: {
    title: '行き先を探す準備をしています',
    detail: '検索サービスに接続しています。',
    from: 14,
    to: 22,
  },
  waiting: {
    title: '検索の順番を待っています',
    detail: 'このままお待ちください。順番が来たら検索します。',
    from: 22,
    to: 28,
  },
  searching: {
    title: '候補を探しています',
    detail: '検索には2分ほどかかる場合があります。',
    from: 28,
    to: 92,
  },
  preparing: {
    title: '候補をまとめています',
    detail: '届いた情報を確認しています。',
    from: 94,
    to: 98,
  },
  complete: {
    title: '候補をまとめています',
    detail: '届いた情報を確認しています。',
    from: 98,
    to: 99,
  },
  error: { title: '検索を一度止めています', detail: '', from: 0, to: 0 },
  done: {
    title: '出発の準備ができました',
    detail: 'おすすめのドライブ先が見つかりました。',
    from: 100,
    to: 100,
  },
}

/** Estimated animation is capped below 100; only a usable completed response finishes it. */
function useJourneyProgress(phase: Phase, attempt: number) {
  const [progress, setProgress] = useState(0)
  useEffect(() => setProgress(0), [attempt])
  useEffect(() => {
    if (phase === 'done') {
      setProgress(100)
      return
    }
    if (phase === 'error') return
    const stage = stages[phase]
    const since = performance.now()
    const advance = () => {
      const fraction =
        1 - Math.exp(-(performance.now() - since) / (phase === 'searching' ? 16000 : 8000))
      setProgress((previous) =>
        Math.max(previous, Math.min(99, stage.from + (stage.to - stage.from) * fraction)),
      )
    }
    advance()
    const timer = setInterval(advance, 200)
    return () => clearInterval(timer)
  }, [phase, attempt])
  return progress
}

export function SearchJourney() {
  const location = useLocation()
  const navigation = useNavigationType()
  const { state } = useApp()
  const { needsParticipation } = useWebSearch()
  const origin = location.state?.stationId
  // Only a fresh choice in the app authorizes a GPS request or paid search.
  // Browser history state can survive reloads, so an origin alone is insufficient.
  if (!state.onboarded || navigation === 'POP' || (origin !== null && !railStation(origin)))
    return <Navigate to="/onboarding/1" replace />
  if (needsParticipation) return <Navigate to="/onboarding/participation" replace />
  return <ActiveJourney initialStation={origin ?? undefined} />
}

function ActiveJourney({ initialStation }: { initialStation?: string }) {
  const { state, update } = useApp()
  const web = useWebSearch()
  const gps = useDiscoveryLocation()
  const navigate = useNavigate()
  const [photoIndex, setPhotoIndex] = useState(0)
  const [broken, setBroken] = useState<string[]>([])
  const [creditsOpen, setCreditsOpen] = useState(false)
  const [stationOpen, setStationOpen] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [stationId, setStationId] = useState(initialStation)
  const station = railStation(stationId)
  const origin = station ? station.name + '駅' : '現在地'
  const drive = driveQuery(
    homeDriveMode(state.driveChoices),
    state.driveChoices,
    state.profile.interests,
  )
  const topics = drive.activities.length ? drive.activities : drive.hobbies
  const summary =
    (topics.length ? topics.join('・') : 'ジャンルを問わず') + '　／　片道' + drive.duration
  const actions = useRef(web)
  actions.current = web
  const [initiated, setInitiated] = useState(false)
  const started = useRef(false)
  const finished = useRef(false)
  // The ordinary results are usable while the separate preference search continues.
  const ready =
    initiated &&
    !web.previous &&
    !web.error &&
    !!(web.result?.spots.length || web.personal?.result?.spots.length)
  const settled = initiated && web.homeSearchState === 'done' && !web.loading && !gps.loading
  const empty = settled && !!web.result && !web.result.spots.length
  const failure = !ready && settled
  const phase: Phase = ready
    ? 'done'
    : failure
      ? 'error'
      : gps.loading || web.homeSearchState === 'locating'
        ? 'locating'
        : web.searchPhase
  const progress = useJourneyProgress(phase, attempt)
  const photo = searchJourneyPhotos[photoIndex]
  const failedReport = web.result?.reports?.some((report) => report.state === 'failed')
  const locationFailed = failure && !web.active && !web.result
  const searchFailed = !locationFailed && (!!web.error || !!failedReport)
  const failureDetail =
    web.error ||
    web.result?.reports
      ?.filter((report) => report.state === 'failed' && report.error)
      .map((report) => report.error)
      .join('\n') ||
    gps.error
  const seasonal =
    empty && !searchFailed && web.result?.seasonalOmitted
      ? seasonalEmptyMessage(web.result.query, web.result.seasonalOmitted)
      : null
  const offerNature =
    seasonal &&
    drive.mode === 'default' &&
    drive.hobbies.includes('季節イベント') &&
    !drive.hobbies.includes('自然')
  const failureTitle = locationFailed
    ? '出発地を選んで、旅をはじめよう'
    : empty && !searchFailed
      ? (seasonal ?? 'この条件の行き先が見つかりませんでした')
      : '検索を完了できませんでした'

  useEffect(() => {
    // The deferred start survives StrictMode without issuing a second location/API request.
    const timer = setTimeout(() => {
      started.current = true
      actions.current.startHomeSearch({ retry: true, interactive: true, stationId })
      setInitiated(true)
    }, 0)
    return () => clearTimeout(timer)
  }, [attempt, stationId])
  useEffect(() => {
    return () => {
      if (started.current && !finished.current) actions.current.cancelHomeSearch()
    }
  }, [])
  useEffect(() => {
    if (ready || failure || creditsOpen || stationOpen) return
    const timer = setInterval(() => {
      if (!document.hidden) setPhotoIndex((i) => (i + 1) % searchJourneyPhotos.length)
    }, 7500)
    return () => clearInterval(timer)
  }, [ready, failure, creditsOpen, stationOpen])
  useEffect(() => {
    if (!ready || creditsOpen || stationOpen) return
    const timer = setTimeout(() => {
      finished.current = true
      navigate('/discover', { replace: true })
    }, 1100)
    return () => clearTimeout(timer)
  }, [ready, creditsOpen, stationOpen, navigate])

  const retry = (nextStation = stationId) => {
    setInitiated(false)
    setStationId(nextStation)
    setAttempt((n) => n + 1)
  }
  const exit = (editConditions = false) => {
    // Cancel before navigation can yield to a pending location or fetch callback.
    finished.current = true
    web.cancelHomeSearch()
    navigate('/discover', { replace: true, state: { editConditions } })
  }
  return (
    <section
      className={`search-journey ${ready ? 'journey-ready' : ''} ${failure ? 'journey-stopped' : ''}`}
      aria-label="ドライブ先を探しています"
    >
      <header className="journey-top">
        <Brand small />
        {!ready && (
          <button type="button" onClick={() => exit()} className="journey-exit">
            {failure ? 'ホームへ' : '検索をやめる'}
          </button>
        )}
      </header>
      <div className="journey-story">
        <h1>
          {failure ? (
            origin + 'からのドライブ'
          ) : ready ? (
            'ドライブ先が見つかりました'
          ) : (
            <>
              {origin}から行ける
              <br />
              ドライブ先を探しています
            </>
          )}
        </h1>
        <p>{summary}</p>
      </div>
      {failure ? (
        <div className="journey-recovery">
          <h2 role="alert">{failureTitle}</h2>
          <p>
            {locationFailed
              ? gps.stale
                ? gps.error
                : '位置情報を使わず、駅からも探せます。'
              : searchFailed
                ? '通信環境や下の状況を確認して、もう一度お試しください。'
                : seasonal
                  ? '時期が合わないものや、期間を確認できない候補を除いています。別の楽しみ方も試してみましょう。'
                  : '趣味や気分、片道の時間を変えて探せます。'}
          </p>
          {failureDetail && !(locationFailed && gps.stale) && (
            <details>
              <summary>詳しい状況</summary>
              <p>{failureDetail}</p>
            </details>
          )}
          {locationFailed ? (
            <>
              <PrimaryButton icon={TrainFront} onClick={() => setStationOpen(true)}>
                駅を選んで探す
              </PrimaryButton>
              <PrimaryButton variant="secondary" icon={RotateCcw} onClick={() => retry()}>
                現在地をもう一度取得する
              </PrimaryButton>
            </>
          ) : (
            <>
              {searchFailed && (
                <PrimaryButton icon={RotateCcw} onClick={() => retry()}>
                  同じ条件でもう一度探す
                </PrimaryButton>
              )}
              {offerNature && (
                <PrimaryButton
                  icon={Trees}
                  onClick={() => {
                    update((s) => ({
                      ...s,
                      profile: { ...s.profile, interests: [...s.profile.interests, '自然'] },
                    }))
                    retry()
                  }}
                >
                  「自然」も含めて探す
                </PrimaryButton>
              )}
              <PrimaryButton
                icon={SlidersHorizontal}
                variant={searchFailed || offerNature ? 'secondary' : 'primary'}
                onClick={() => exit(true)}
              >
                条件を変更する
              </PrimaryButton>
              {!searchFailed && (
                <button type="button" className="journey-retry" onClick={() => retry()}>
                  同じ条件でもう一度探す
                </button>
              )}
              <button type="button" className="journey-retry" onClick={() => setStationOpen(true)}>
                <TrainFront size={17} aria-hidden="true" />
                駅を選んで探す
              </button>
            </>
          )}
        </div>
      ) : (
        <div className="journey-progress">
          <div className="journey-progress-label">
            <strong>{stages[phase].title}</strong>
            <span className="journey-number" aria-hidden="true">
              {Math.floor(progress)}
              <small>%</small>
            </span>
          </div>
          <div
            className="journey-road"
            role="progressbar"
            aria-label="ドライブ先の検索の進み具合（目安）"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.floor(progress)}
            style={{ '--journey-progress': progress } as CSSProperties}
          >
            <div className="journey-road-bed">
              <div className="journey-road-fill" />
              <div className="journey-road-dashes" />
            </div>
            <svg className="journey-finish" viewBox="0 0 14 20" aria-hidden="true">
              <path
                d="M2 20V2m0 1c4-4 6 4 11 0v8c-5 4-7-4-11 0"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.3"
              />
            </svg>
            <div className="journey-car-lane">
              <SearchJourneyCar />
            </div>
          </div>
          <div className="journey-road-labels">
            <span>START</span>
            <span>{ready ? 'READY TO GO' : '進み具合の目安'}</span>
          </div>
          <p className="journey-activity" role="status" aria-live="polite">
            {ready ? (
              <CheckCircle2 size={14} aria-hidden="true" />
            ) : (
              <span className="journey-activity-dots" aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
            )}
            {stages[phase].detail}
          </p>
        </div>
      )}
      {!failure && (
        <figure className="journey-postcard">
          <div
            className="journey-scenery"
            role="img"
            aria-label={photo.region + '、' + photo.name + 'の風景写真'}
          >
            {searchJourneyPhotos.map((scene, i) => (
              <div
                key={scene.id}
                className={i === photoIndex ? 'journey-scene active' : 'journey-scene'}
              >
                {broken.includes(scene.id) ? (
                  <span className="journey-photo-missing">写真を読み込めませんでした</span>
                ) : (
                  <img
                    src={scene.src}
                    alt=""
                    style={{ objectPosition: scene.position }}
                    decoding="async"
                    onError={() => setBroken((items) => [...items, scene.id])}
                  />
                )}
              </div>
            ))}
          </div>
          <figcaption>
            <strong>待ち時間の風景　｜　{photo.name}</strong>
            <p>検索結果とは別の写真です。</p>
            <button
              type="button"
              className="text-button"
              onClick={() => setCreditsOpen(true)}
              aria-label={'写真の出典：' + photo.author}
            >
              写真　{photo.author} ／ {photo.license} ↗
            </button>
          </figcaption>
        </figure>
      )}
      {stationOpen && (
        <StartingStationSheet
          onClose={() => setStationOpen(false)}
          onSearch={(station) => {
            setStationOpen(false)
            retry(station)
          }}
        />
      )}
      {creditsOpen && (
        <BottomSheet title="写真について" onClose={() => setCreditsOpen(false)}>
          <p className="body-copy">
            日本各地の風景です。検索結果や現地の現在の様子を表すものではありません。
          </p>
          <div className="journey-credits">
            {searchJourneyPhotos.map((scene) => (
              <article key={scene.id}>
                <h3>{scene.name}</h3>
                <p>撮影：{scene.author}</p>
                <a href={scene.sourceUrl} target="_blank" rel="noreferrer">
                  写真の出典 ↗
                </a>
                {' · '}
                <a href={scene.licenseUrl} target="_blank" rel="noreferrer">
                  {scene.license}
                </a>
              </article>
            ))}
          </div>
          <p className="small muted">
            写真は画面に合わせてトリミング・拡大表示しています。各写真には表示したライセンスが適用されます。
          </p>
        </BottomSheet>
      )}
    </section>
  )
}
