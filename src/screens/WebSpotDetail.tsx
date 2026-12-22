import { WebSpotSeason } from '../components/WebSpotSeason'
import { filterSeasonalResult, preferCurrentSeasons } from '../domain/seasonalSearch'
import { selectSeasonalVariants } from '../domain/seasonalVariants'
import { japanDate } from '../domain/dates'
import { GoogleSearchAttribution } from '../components/GoogleSearchAttribution'
import { VisitButton } from '../components/VisitButton'
import { webDestination } from '../domain/visitedPlaces'
import { WebEventSchedule } from '../components/WebEventSchedule'
import { WebSpotFacts } from '../components/WebSpotFacts'
import { WebSpotReservation } from '../components/WebSpotReservation'
import { RestStops } from '../components/RestStops'
import { RouteComparison } from '../components/RouteComparison'
import { RecommendationBadges, RecommendationFeatures } from '../components/RecommendationFeedback'
import { providerNames } from '../domain/recommendations'
import { ShareCandidateButton } from '../sharing/components'
import { fromWebSpot } from '../sharing/candidates'
import { ArrowLeft, ArrowRight, CarFront, Heart } from 'lucide-react'
import { useRef } from 'react'
import type { WebSpot } from '../domain/webSearch'
import { sameWebSpot } from '../domain/webSearch'
import { mergePlace } from '../domain/placeIdentity'
import { withStoredCategories } from '../domain/placeCategoryState'
import { PlaceCategoryEditor } from '../components/PlaceCategoryEditor'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import { useApp } from '../state/AppState'
import { useWebSearch } from '../state/WebSearchState'
import {
  EmptyState,
  Header,
  IconButton,
  InfoRows,
  PrimaryButton,
  SectionHeading,
  useBack,
} from '../components/ui'
import {
  WebSpotLabels,
  WebSpotImage,
  WebSpotSource,
  WebSpotStatus,
  searchDate,
} from '../components/WebSpotCard'

export function WebSpotDetail() {
  const { id } = useParams()
  const { state, update, storageProtected } = useApp()
  const { result, personal, toggleSaved, savedSpots } = useWebSearch()
  const navigate = useNavigate()
  const location = useLocation()
  const back = useBack(
    location.state?.tab === 'map'
      ? '/map'
      : location.state?.tab === 'visited'
        ? '/visited'
        : location.state?.tab === 'saved'
          ? '/saved'
          : '/discover',
  )
  const visited = state.visitedPlaces.find((place) => place.kind === 'web' && place.id === id)
  const visitedSpot = visited?.kind === 'web' ? visited.spot : undefined
  // Keep this view usable after removing a saved item, until leaving the screen.
  const original = state.savedWebSpots.find((s) => s.id === id) ?? visitedSpot
  const searchResults = location.state?.personal
    ? [personal?.result, result]
    : [result, personal?.result]
  const sourceResult = searchResults.find((r) =>
    r?.spots.some((s) => s.id === id || (original && sameWebSpot(s, original))),
  )
  const found = sourceResult?.spots.find(
    (s) => s.id === id || (original && sameWebSpot(s, original)),
  )
  const stored = savedSpots.find((s) => s.id === id || (original && sameWebSpot(s, original)))
  const merged =
    stored && found
      ? mergePlace(
          location.state?.tab === 'saved' ? stored : found,
          location.state?.tab === 'saved' ? found : stored,
        )
      : (stored ?? found ?? visitedSpot)
  // Saved evidence must not reintroduce an expired search purpose into a current result.
  const preferred = merged?.seasonalVariants
    ? preferCurrentSeasons(merged.seasonalVariants, japanDate(new Date()))
    : undefined
  const current =
    merged && found && sourceResult && !['saved', 'visited', 'map'].includes(location.state?.tab)
      ? filterSeasonalResult({ ...sourceResult, spots: [merged] }).spots[0]
      : merged && preferred
        ? selectSeasonalVariants(merged, (variant) => preferred.includes(variant))
        : merged
  const last = useRef<{ id: string | undefined; spot: WebSpot } | null>(null)
  if (current) last.current = { id, spot: current }
  const snapshot = current ?? (last.current && last.current.id === id ? last.current.spot : null)
  const spot = snapshot ? withStoredCategories(snapshot, state) : null
  const saved = Boolean(spot && state.savedWebSpots.some((s) => sameWebSpot(s, spot)))
  if (!spot)
    return (
      <div className="screen">
        <Header back title="Webで見つけた候補" />
        <EmptyState
          title="この候補を表示できません"
          description="未保存の検索結果は、再読み込みすると消えます。「行きたい」や「行ったところ」に保存した候補から開くか、検索画面へ戻ってください。"
          action="行きたいを見る"
          onAction={() => navigate('/saved')}
        />
      </div>
    )
  return (
    <div className="screen event-detail">
      <div className="detail-hero">
        <WebSpotImage spot={spot} eager />
        <div className="detail-hero-actions">
          <IconButton icon={ArrowLeft} label="戻る" onClick={back} />
          <IconButton
            icon={Heart}
            label={saved ? '行きたいから外す' : '行きたいに保存'}
            aria-pressed={saved}
            disabled={storageProtected}
            className={saved ? 'heart-active' : ''}
            onClick={() => toggleSaved(spot)}
          />
        </div>
      </div>
      <div className="detail-body page-pad">
        <WebSpotStatus spot={spot} />
        <RecommendationBadges spot={spot} />
        <WebSpotLabels spot={spot} personal={sourceResult?.query.purpose === 'preferences'} />
        <h1>{spot.name}</h1>
        <p className="detail-subtitle">{spot.area}</p>
        <p className="body-copy">{spot.summary}</p>
        <WebSpotReservation spot={spot} />
        <VisitButton destination={webDestination(spot)} />
        <WebEventSchedule spot={spot} />
        <WebSpotFacts spot={spot} />
        <RestStops spot={spot} query={sourceResult?.query} />
        <RouteComparison spot={spot} query={sourceResult?.query} />
        <WebSpotSeason spot={spot} />
        <SectionHeading title={spot.event ? 'イベントを提案した理由' : '希望に合うと考えた理由'} />
        {spot.recommendations ? (
          spot.recommendations.map((r) => (
            <div className="recommendation-reason" key={r.provider}>
              <h3>{providerNames[r.provider]}の提案理由</h3>
              <p className="body-copy">{r.reason}</p>
            </div>
          ))
        ) : (
          <p className="body-copy">{spot.matchReason}</p>
        )}
        <RecommendationFeatures spot={spot} />
        <PlaceCategoryEditor spot={spot} />
        <p className="notice">
          {spot.mode === 'sample'
            ? '架空の検索サンプルです。出典リンクも動作確認用です。'
            : 'AIが検索情報を整理した候補です。施設への確認は行っていません。訪問前に出典で最新情報を確認してください。'}
        </p>
        <WebSpotSource spot={spot} />
        {found && sourceResult?.searchAttribution && (
          <GoogleSearchAttribution html={sourceResult.searchAttribution.html} />
        )}
        <InfoRows
          rows={[
            ['検索日時', `${searchDate(spot.retrievedAt)}（情報の確認日ではありません）`],
            ['地域', spot.area],
            ['営業状況・営業時間', '未確認'],
            ['料金', '未確認'],
            ['駐車場・車の入口', '未確認'],
            ['画像', 'ジャンルのイメージイラスト'],
            ['実際の場所の写真・利用条件', '未取得・未確認'],
          ]}
        />
        <PrimaryButton
          icon={Heart}
          disabled={storageProtected}
          variant={saved ? 'secondary' : 'primary'}
          onClick={() => toggleSaved(spot)}
        >
          {saved ? '行きたいに保存済み' : '行きたいに保存'}
        </PrimaryButton>
        <p className="small muted">
          この端末に保存します。保存しても確認済み情報には変わりません。
        </p>
        <ShareCandidateButton candidate={fromWebSpot(spot)} />
        <div className="divider" />
        <SectionHeading
          title="このお出かけに向けて"
          subtitle="知識や気になることを、自分のペースで整理しましょう。"
        />
        <PrimaryButton
          icon={ArrowRight}
          onClick={() => {
            update((s) => ({ ...s, memo: { ...s.memo, goal: spot.name } }))
            navigate('/check', { state: { tab: location.state?.tab || 'discover' } })
          }}
        >
          運転の準備を確認
        </PrimaryButton>
        <PrimaryButton
          icon={CarFront}
          variant="secondary"
          onClick={() => {
            update((s) => ({
              ...s,
              map: { ...s.map, area: s.profile.area, query: '', selected: null },
            }))
            navigate('/cars')
          }}
        >
          出発地で車を探す
        </PrimaryButton>
      </div>
    </div>
  )
}
