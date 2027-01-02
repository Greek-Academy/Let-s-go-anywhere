import { useEffect, useRef, useState } from 'react'
import { Check, ExternalLink, Heart, MapPinCheck, Search } from 'lucide-react'
import { useNeedsParticipation } from '../state/participation'
import { usePlaceSearchDraft } from '../state/PlaceSearchDraft'
import { useApp } from '../state/AppState'
import { lookupPlaceByName } from '../state/WebSearchState'
import { placeLookupQuery } from '../domain/placeLookup'
import { publicSearchOrigin } from '../domain/publicSearchConfig'
import {
  addVisitedPlace,
  MAX_VISITED_PLACES,
  sameDestination,
  webDestination,
} from '../domain/visitedPlaces'
import type { WebSearchResult, WebSpot } from '../domain/webSearch'
import { sameWebSpot } from '../domain/webSearch'
import {
  saveWebPlace,
  setPlaceCategories,
  withStoredCategories,
} from '../domain/placeCategoryState'
import { PlaceCategoryFields } from './PlaceCategoryEditor'
import { GoogleSearchAttribution } from './GoogleSearchAttribution'
import { WebSpotStatus } from './WebSpotCard'
import { providerNames } from '../domain/recommendations'
import { PrimaryButton, BottomSheet } from './ui'

export function PlaceSearch({
  onClose: closeSheet,
  purpose,
  onFindLists,
  initialName = '',
}: {
  onClose: () => void
  purpose: 'visited' | 'saved'
  onFindLists?: (name: string) => void
  initialName?: string
}) {
  const { state, update, toast, storageProtected, memoryOnly } = useApp()
  const needsParticipation = useNeedsParticipation()
  const { draft, pause, clear } = usePlaceSearchDraft()
  const [name, setName] = useState(draft?.purpose === purpose ? draft.name : initialName)
  const onClose = () => {
    clear()
    closeSheet()
  }
  const [result, setResult] = useState<WebSearchResult | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [selected, setSelected] = useState<WebSpot | null>(null)
  const [categories, setCategories] = useState<string[]>([])
  const controller = useRef<AbortController | null>(null)
  const searchVersion = useRef(0)
  useEffect(
    () => () => {
      searchVersion.current++
      controller.current?.abort()
    },
    [],
  )

  const search = async () => {
    if (controller.current || memoryOnly || needsParticipation) return
    setError('')
    setResult(null)
    try {
      placeLookupQuery(name)
    } catch (error) {
      setError((error as Error).message)
      return
    }
    const version = ++searchVersion.current
    const abort = new AbortController()
    controller.current = abort
    const timer = setTimeout(() => abort.abort(), 130_000)
    setLoading(true)
    try {
      const found = await lookupPlaceByName(name, abort.signal)
      if (version === searchVersion.current) setResult(found)
    } catch (error) {
      if (version === searchVersion.current)
        setError(
          abort.signal.aborted
            ? '検索結果を受け取れませんでした。時間をおいてお試しください。自動では再検索しません。'
            : error instanceof Error
              ? error.message
              : '検索を完了できませんでした。',
        )
    } finally {
      clearTimeout(timer)
      if (version === searchVersion.current) {
        controller.current = null
        setLoading(false)
      }
    }
  }
  const add = (spot: WebSpot) => {
    if (storageProtected) return
    if (state.visitedPlaces.length >= MAX_VISITED_PLACES) {
      toast(`行ったところは${MAX_VISITED_PLACES}件までです。不要な記録を削除してください。`)
      return
    }
    const recordedAt = new Date().toISOString()
    update((s) => ({
      ...s,
      visitedPlaces: addVisitedPlace(
        s.visitedPlaces,
        webDestination(spot),
        recordedAt,
        s.savedWebSpots,
      ),
    }))
    toast('行ったところに追加しました。一覧で評価できます。')
  }
  if (selected)
    return (
      <BottomSheet key="categories" title="カテゴリーを選んで保存" onClose={onClose}>
        <h3>{selected.name}</h3>
        <p className="visited-search-area">{selected.area}</p>
        <PlaceCategoryFields
          spot={selected}
          values={categories}
          onChange={setCategories}
          disabled={storageProtected}
        />
        <PrimaryButton
          icon={Heart}
          disabled={storageProtected}
          onClick={() => {
            if (storageProtected) return
            if (
              state.savedWebSpots.length >= 500 &&
              !state.savedWebSpots.some((s) => sameWebSpot(s, selected))
            ) {
              toast('Web候補は500件までです。不要な候補を解除してから保存してください。')
              return
            }
            update((s) => setPlaceCategories(saveWebPlace(s, selected), selected, categories))
            toast('カテゴリーと一緒に行きたいに保存しました')
            onClose()
          }}
        >
          行きたいに保存
        </PrimaryButton>
        <PrimaryButton variant="secondary" onClick={() => setSelected(null)}>
          検索結果に戻る
        </PrimaryButton>
      </BottomSheet>
    )
  return (
    <BottomSheet
      key="search"
      title={purpose === 'visited' ? '行った場所を検索' : '行きたい場所を検索'}
      onClose={onClose}
    >
      {onFindLists && (
        <div className="segmented public-search-tabs" role="tablist" aria-label="検索対象">
          <button type="button" role="tab" aria-selected="true">
            場所
          </button>
          <button type="button" role="tab" aria-selected="false" onClick={() => onFindLists(name)}>
            みんなのリスト
          </button>
        </div>
      )}
      <p className="body-copy">
        {purpose === 'visited'
          ? '場所の名前で探して、所在地を確かめて追加できます。「いいね」していない場所も選べます。'
          : '場所の名前で探して、所在地とカテゴリーを確かめて「行きたい」に保存できます。訪問記録には追加しません。'}
      </p>
      {needsParticipation && (
        <p className="notice">
          場所の検索にはログイン、メール確認と参加コードが必要です。入力した場所名は参加画面から戻るまで残ります。
        </p>
      )}
      <form
        onSubmit={(event) => {
          event.preventDefault()
          if (needsParticipation) pause(purpose, name)
          else void search()
        }}
        className="visited-search-form"
      >
        <label className="field-label" htmlFor="visited-place-name">
          場所の名前
        </label>
        <input
          id="visited-place-name"
          className="text-input"
          type="search"
          placeholder="高尾山、〇〇カフェなど"
          maxLength={80}
          value={name}
          disabled={loading || memoryOnly}
          onChange={(event) => {
            setName(event.target.value)
            setResult(null)
            setError('')
          }}
        />
        <PrimaryButton type="submit" icon={Search} disabled={loading || memoryOnly}>
          {needsParticipation ? '検索の参加・ログインを確認' : loading ? '検索中…' : '場所を検索'}
        </PrimaryButton>
      </form>
      {memoryOnly && <p className="notice">この確認用画面では場所検索を利用できません。</p>}
      {loading && (
        <p role="status" className="small muted">
          名前と所在地を調べています。少しお待ちください。
        </p>
      )}
      {error && (
        <p role="alert" className="notice">
          {error}
        </p>
      )}
      {error && publicSearchOrigin && !needsParticipation && (
        <PrimaryButton variant="secondary" onClick={() => pause(purpose, name)}>
          検索の参加・ログインを確認
        </PrimaryButton>
      )}
      {result && (
        <div className="visited-search-results" role="region" aria-label="場所の検索結果">
          <p role="status" className="small muted">
            「{result.query.theme}」の検索結果：{result.spots.length}件
          </p>
          {result.reports?.some((report) => report.state === 'failed') && (
            <p className="notice">
              一部の検索を完了できませんでした。取得できた候補を表示しています。
            </p>
          )}
          {result.spots.length === 0 && (
            <p className="body-copy">
              場所が見つかりませんでした。正式名称や市区町村名を加えて検索してください。
            </p>
          )}
          {result.spots.map((spot) => {
            const visited = state.visitedPlaces.some((place) =>
              sameDestination(place, webDestination(spot)),
            )
            return (
              <article key={spot.id} className="visited-search-result">
                <WebSpotStatus spot={spot} />
                <h3>{spot.name}</h3>
                <p className="visited-search-area">{spot.area}</p>
                <p className="small muted">{spot.summary}</p>
                {(spot.recommendations ?? [{ provider: null, sourceUrl: spot.sourceUrl }]).map(
                  (source) => (
                    <a
                      key={source.provider ?? 'legacy'}
                      className="text-button web-source"
                      href={source.sourceUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <ExternalLink size={14} aria-hidden="true" />
                      {source.provider ? providerNames[source.provider] + 'の' : ''}出典：
                      {new URL(source.sourceUrl).hostname}
                    </a>
                  ),
                )}
                {purpose === 'visited' ? (
                  <PrimaryButton
                    variant="secondary"
                    icon={visited ? Check : MapPinCheck}
                    disabled={visited || storageProtected}
                    onClick={() => add(spot)}
                  >
                    {visited ? '追加済み' : '行ったところに追加'}
                  </PrimaryButton>
                ) : (
                  <PrimaryButton
                    variant="secondary"
                    icon={Heart}
                    disabled={storageProtected}
                    onClick={() => {
                      const current = withStoredCategories(spot, state)
                      setCategories(current.manualCategories?.values ?? [])
                      setSelected(current)
                    }}
                  >
                    {state.savedWebSpots.some((s) => sameWebSpot(s, spot))
                      ? '保存済み・カテゴリーを編集'
                      : 'カテゴリーを選んで保存'}
                  </PrimaryButton>
                )}
              </article>
            )
          })}
          {result.searchAttribution && (
            <GoogleSearchAttribution html={result.searchAttribution.html} />
          )}
        </div>
      )}
      <PrimaryButton variant="secondary" onClick={onClose}>
        一覧に戻る
      </PrimaryButton>
    </BottomSheet>
  )
}
