import { useLocationProgress } from '../state/AutoLocations'
import { useMemo, useRef, useState, useEffect } from 'react'
import { useNavigate } from 'react-router-dom'
import { MapPin, X } from 'lucide-react'
import { useApp } from '../state/AppState'
import { useContent } from '../content/ContentProvider'
import {
  filterSavedMapPlaces,
  mapPlaceRating,
  mapPlaceStatus,
  savedMapPlaces,
} from '../domain/savedMap'
import type { SavedMapPlace, SavedMapRating } from '../domain/savedMap'
import { Header, Chip, PrimaryButton, EmptyState, BottomSheet, IconButton } from '../components/ui'
import { SavedPlacesMap } from '../components/SavedPlacesMap'
import { PlaceLocationPicker } from '../components/PlaceLocationPicker'
import { locationSourceUrl } from '../domain/placeLocation'
import './savedMap.css'

export function SavedMap() {
  const { state, update, storageProtected } = useApp()
  const { outings } = useContent()
  const navigate = useNavigate()
  const view = state.savedMap
  const all = useMemo(() => savedMapPlaces(state, outings), [state, outings])
  const places = filterSavedMapPlaces(all, view)
  const located = places.filter((p) => p.location)
  const unknown = places.filter((p) => !p.location)
  const selected = located.find(
    (p) => p.key === view.selected || p.recordKeys.includes(view.selected ?? ''),
  )
  const [fitRequest, setFitRequest] = useState(!view.positioned && located.length ? 1 : 0)
  const { count: locating, remaining, more } = useLocationProgress()
  const previousLocations = useRef(located.length)
  useEffect(() => {
    if (!view.positioned && located.length > previousLocations.current) setFitRequest((n) => n + 1)
    previousLocations.current = located.length
  }, [located.length, view.positioned])
  const [list, setList] = useState<'unknown' | 'all' | string[] | null>(null)
  const [resolving, setResolving] = useState<SavedMapPlace | null>(null)
  const card = useRef<HTMLElement>(null)
  const select = (place: SavedMapPlace) => {
    update((s) => ({ ...s, savedMap: { ...s.savedMap, selected: place.key } }))
    setList(null)
    requestAnimationFrame(() =>
      card.current?.scrollIntoView({ block: 'nearest', behavior: 'instant' }),
    )
  }
  const listPlaces =
    list === 'unknown'
      ? unknown
      : list === 'all'
        ? located
        : Array.isArray(list)
          ? located.filter((p) => list.includes(p.key))
          : []
  return (
    <div className="screen saved-map-screen">
      <Header />
      <div className="saved-map-heading page-pad">
        <p className="eyebrow teal">YOUR PLACES ON THE MAP</p>
        <h1>地図で見る</h1>
        <p className="body-copy">保存した場所と訪れた場所を地図で見られます。</p>
        <div className="segmented" role="group" aria-label="表示する場所">
          {(
            [
              ['all', 'すべて'],
              ['saved', '行きたい'],
              ['visited', '行ったところ'],
            ] as const
          ).map(([id, label]) => (
            <Chip
              key={id}
              selected={view.filter === id}
              onClick={() => {
                update((s) => ({ ...s, savedMap: { ...s.savedMap, filter: id, selected: null } }))
                setList(null)
              }}
            >
              {label}
            </Chip>
          ))}
        </div>
        {view.filter === 'visited' && (
          <fieldset className="saved-map-ratings">
            <legend>
              自分の評価 <span>複数選択できます</span>
            </legend>
            <Chip
              selected={!view.ratings.length}
              onClick={() =>
                update((s) => ({ ...s, savedMap: { ...s.savedMap, ratings: [], selected: null } }))
              }
            >
              すべて
            </Chip>
            {([5, 4, 3, 2, 1, 'unrated'] as SavedMapRating[]).map((r) => (
              <Chip
                key={r}
                selected={view.ratings.includes(r)}
                onClick={() =>
                  update((s) => ({
                    ...s,
                    savedMap: {
                      ...s.savedMap,
                      selected: null,
                      ratings: s.savedMap.ratings.includes(r)
                        ? s.savedMap.ratings.filter((x) => x !== r)
                        : [...s.savedMap.ratings, r],
                    },
                  }))
                }
              >
                {r === 'unrated' ? '未評価' : `★${r}`}
              </Chip>
            ))}
          </fieldset>
        )}
        <div className="saved-map-summary">
          <p role="status">
            表示対象 <strong>{places.length}</strong>か所 · 位置確認済み {located.length}か所
          </p>
          {unknown.length > 0 && (
            <button className="text-button" onClick={() => setList('unknown')}>
              位置未確認 {unknown.length}件
            </button>
          )}
        </div>
        {locating > 0 && (
          <p className="small muted" role="status">
            保存した場所を地図で探しています（残り{locating}件）
          </p>
        )}
        {!locating && remaining > 0 && (
          <PrimaryButton variant="secondary" onClick={more}>
            続けて位置を探す（残り{remaining}件）
          </PrimaryButton>
        )}
        {places.length > 0 && !located.length && !locating && !remaining && (
          <section className="saved-map-first" aria-label="地図にピンを表示するには">
            <p>
              保存した{places.length}
              件の位置を特定できませんでした。場所を選ぶとピンを追加できます。
            </p>
            <PrimaryButton icon={MapPin} onClick={() => setList('unknown')}>
              最初の1件を確認する
            </PrimaryButton>
          </section>
        )}
      </div>
      {all.length > 0 ? (
        <>
          <div className="saved-map-legend">
            <span>♥ 行きたい</span>
            <span>✓ 行ったところ</span>
            <span>♥✓ 両方</span>
          </div>
          <SavedPlacesMap
            places={located}
            view={view}
            fitRequest={fitRequest}
            onMove={(center, zoom) =>
              update((s) => ({ ...s, savedMap: { ...s.savedMap, center, zoom, positioned: true } }))
            }
            onSelect={select}
            onCluster={(group) => setList(group.map((p) => p.key))}
          />
          <div className="saved-map-toolbar page-pad">
            <button
              className="text-button"
              disabled={!located.length}
              onClick={() => setFitRequest((n) => n + 1)}
            >
              表示対象を地図に収める
            </button>
            <button
              className="text-button"
              disabled={!located.length}
              onClick={() => setList('all')}
            >
              場所の一覧 {located.length}件
            </button>
          </div>
          {places.length === 0 && (
            <p className="notice" role="status">
              この条件に合う場所は0件です。表示対象や自分の評価を変えてください。
            </p>
          )}
          {selected && (
            <article ref={card} className="saved-map-card" aria-label="選択した場所">
              <div className="saved-map-card-title">
                <h2>{selected.title}</h2>
                <IconButton
                  icon={X}
                  label="場所のカードを閉じる"
                  onClick={() =>
                    update((s) => ({ ...s, savedMap: { ...s.savedMap, selected: null } }))
                  }
                />
              </div>
              <p>{selected.area}</p>
              <p className="saved-map-state">{mapPlaceStatus(selected)}</p>
              <p>{mapPlaceRating(selected)}</p>
              {selected.ratings.length > 1 && (
                <p className="small muted">
                  同じ場所に複数の訪問記録があります。評価は各記録の値です。
                </p>
              )}
              <PrimaryButton onClick={() => navigate(selected.href, { state: { tab: 'map' } })}>
                詳細を見る
              </PrimaryButton>
              <button
                className="text-button"
                disabled={storageProtected}
                onClick={() => setResolving(selected)}
              >
                位置を確認・変更
              </button>
              {selected.location && (
                <p className="small muted">
                  位置：{selected.location.name}
                  <br />
                  {selected.location.address}
                  <br />
                  <a href={locationSourceUrl(selected.location)} target="_blank" rel="noreferrer">
                    OpenStreetMapの施設情報 ↗
                  </a>
                </p>
              )}
            </article>
          )}
        </>
      ) : (
        <EmptyState
          icon={MapPin}
          title="保存した場所を、地図に。"
          description="「行きたい」や「行ったところ」に場所を追加すると、ここで位置を確認できます。"
          action="行きたいを開く"
          onAction={() => navigate('/saved')}
        />
      )}
      <p className="saved-map-attribution">
        施設データ：©{' '}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
          OpenStreetMap contributors
        </a>
        <br />
        背景地図：
        <a href="https://maps.gsi.go.jp/development/vt.html" target="_blank" rel="noreferrer">
          国土地理院ベクトルタイル提供実験
        </a>
        （加工）。市区町村名は国土地理院の市区町村コード表を加工して使用。
      </p>
      <p className="small muted page-pad">
        保存時や地図を開いたときに、施設名と市区町村をOpenStreetMapで検索します。ピンは施設のおおよその位置です。違う場所にある場合はピンを選んで変更できます。
      </p>
      {list && (
        <BottomSheet
          title={
            list === 'unknown'
              ? `位置未確認 ${unknown.length}件`
              : `場所の一覧 ${listPlaces.length}件`
          }
          onClose={() => setList(null)}
        >
          {!listPlaces.length && <p className="body-copy">該当する場所はありません。</p>}
          {listPlaces.map((p) => (
            <article className="saved-map-list-item" key={p.key}>
              <h3>{p.title}</h3>
              <p>{p.area}</p>
              <p>{mapPlaceStatus(p)}</p>
              <p>{mapPlaceRating(p)}</p>
              <PrimaryButton
                variant="secondary"
                disabled={list === 'unknown' && storageProtected}
                onClick={() => {
                  if (list === 'unknown') {
                    setList(null)
                    setResolving(p)
                  } else select(p)
                }}
              >
                {list === 'unknown' ? '位置を確認する' : 'この場所を選ぶ'}
              </PrimaryButton>
            </article>
          ))}
        </BottomSheet>
      )}
      {resolving && (
        <PlaceLocationPicker
          place={resolving}
          onClose={() => setResolving(null)}
          onConfirmed={() => {
            update((s) => ({ ...s, savedMap: { ...s.savedMap, selected: resolving.key } }))
            setResolving(null)
            setFitRequest((n) => n + 1)
          }}
        />
      )}
    </div>
  )
}
