import { PersonalSyncStatus } from '../components/PersonalSyncStatus'
import { firebasePilot } from '../firebase/config'
import './publicLists.css'
import './savedSpots.css'
import { useCarDeparture } from '../hooks/useCarDeparture'
import { SpotDirections } from '../components/SpotDirections'
import { MoveToVisited } from '../components/MoveToVisited'
import { outingDestination, webDestination } from '../domain/visitedPlaces'
import { normalizePlaceText } from '../domain/placeIdentity'
import { matchingSearch } from '../domain/savedSearch'
import { restoreLocation } from '../domain/savedMap'
import { savedUrlKey } from '../domain/savedUrls'
import { PrivateListSelector } from '../sharing/components'
import { realStations, type RealStation } from '../domain/realStations'
import { RealStationCard } from './RealCars'
import { ExternalModal } from '../components/ExternalLinkModal'
import { OutingImage, OutingStatus, OutingPhotoCredit } from '../components/OutingStatus'
import { useContent } from '../content/ContentProvider'
import { useLayoutEffect, useMemo, useState } from 'react'
import { carLandmark } from '../domain/carLandmark'
import { usePersonalSync } from '../firebase/personal/PersonalSyncProvider'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import {
  ArrowRight,
  CarFront,
  ChevronRight,
  Heart,
  Link2,
  MapPin,
  Plus,
  Search,
  Trash2,
} from 'lucide-react'
import { PlaceCategorySummary } from '../components/PlaceCategoryEditor'

import { useApp } from '../state/AppState'
import { StationCard } from '../components/Cards'
import { Chip, EmptyState, Header, IconButton, PrimaryButton, Tag } from '../components/ui'
import { SnsSheet } from './Discover'
import { useWebSearch } from '../state/WebSearchState'
import { WebSpotImage, WebSpotStatus, WebSpotSource } from '../components/WebSpotCard'

function SavedCar({ station }: { station: RealStation }) {
  const navigate = useNavigate()
  const [map, setMap] = useState(false)
  const landmark = carLandmark(station)
  return (
    <div className="wishlist-car">
      <RealStationCard
        station={station}
        landmark={landmark}
        onClick={() => navigate(`/cars/places/${station.id}`, { state: { tab: 'saved' } })}
      />
      <button
        className="text-button"
        aria-label={`${station.name}（${landmark}）の位置を外部地図で確認`}
        onClick={() => setMap(true)}
      >
        <MapPin size={17} aria-hidden="true" /> 外部地図で位置を確認
      </button>
      {map && (
        <ExternalModal
          title={`${station.name}（${landmark}）`}
          request={{ type: 'station-snapshot', id: station.id, target: 'map' }}
          onClose={() => setMap(false)}
        />
      )}
    </div>
  )
}

type SavedView = { filter: string; events: boolean; cars: boolean }

// Keep filters with the list's navigation entry, never in the URL, history state or storage.
export function useSavedViews() {
  const { state } = useApp()
  const sync = usePersonalSync()
  const scope = JSON.stringify([sync?.controller?.uid, sync?.enabled, state.onboarded])
  return useMemo(() => ({ scope, entries: new Map<string, SavedView>() }), [scope])
}

export function Saved({ views }: { views: Map<string, SavedView> }) {
  const { outings, stations } = useContent()
  const { state, update, toggleEvent, toggleStation, toast, storageProtected } = useApp()
  const { toggleSaved, savedSpots, recentResults } = useWebSearch()
  const cars = useCarDeparture('行きたい')
  const { key } = useLocation()
  const [params, setParams] = useSearchParams()
  const current = params.get('type') === 'cars' ? 'cars' : 'events'
  const [view, setView] = useState<SavedView>(
    () => views.get(key) ?? { filter: '', events: true, cars: true },
  )
  const newest = view[current]
  const filter = view.filter
  const setFilter = (filter: string) => setView({ ...view, filter })
  useLayoutEffect(() => {
    views.set(key, view)
    if (views.size > 100) views.delete(views.keys().next().value!)
  }, [views, key, view])
  const term = normalizePlaceText(filter)
  const matches = (...fields: string[]) =>
    !term || fields.some((field) => normalizePlaceText(field).includes(term))
  const order = <T,>(items: T[]) => (newest ? [...items].reverse() : items)
  const navigate = useNavigate()
  const [sns, setSns] = useState(false)
  const [external, setExternal] = useState<string | null>(() => params.get('link'))
  const externalLink = state.links.find((link) => link.id === external)
  const eventList = state.savedEvents.flatMap((id) => {
    const outing = outings.find((o) => o.id === id)
    return outing ? [outing] : []
  })
  const total = eventList.length + state.links.length + savedSpots.length
  const events = order(eventList).filter((o) => matches(o.title, o.area, ...o.tags))
  const spots = order(savedSpots).filter((spot) =>
    matches(
      spot.name,
      spot.area,
      ...(spot.manualCategories?.values ?? []),
      ...(spot.tags ?? []),
      ...(spot.matchedHobbies ?? []),
      ...(spot.matchedActivities ?? []),
    ),
  )
  const links = order(state.links).filter((link) => matches(link.title, link.source, link.url))
  const count = spots.length + events.length + links.length
  const realStationList = state.savedStations.flatMap((id) => {
    const station = realStations.find((s) => s.id === id)
    return station ? [station] : []
  })
  const missingStations = state.savedStations.filter(
    (id) => id.startsWith('osm-') && !realStations.some((station) => station.id === id),
  )
  const stationList = state.savedStations.flatMap((id) => {
    const station = stations.find((s) => s.id === id)
    return station ? [station] : []
  })
  return (
    <div className="screen wishlist-screen">
      <Header />
      <div className="page-pad">
        <PersonalSyncStatus />
        <div className="wishlist-heading">
          <h1>行きたい</h1>
          {(current === 'events' ? total : state.savedStations.length) > 0 && (
            <select
              aria-label="種類ごとの並び順"
              value={newest ? 'newest' : 'oldest'}
              onChange={(e) => setView({ ...view, [current]: e.target.value === 'newest' })}
            >
              <option value="newest">新しい順</option>
              <option value="oldest">古い順</option>
            </select>
          )}
        </div>
        <p className="wishlist-intro">
          {current === 'cars'
            ? '保存したレンタカーやカーシェアの場所を見返せます。'
            : '気になる場所を保存して、友だちと計画を立てられます。'}
        </p>
        <div className="wishlist-actions" role="group" aria-label="追加とリスト">
          <div className="wishlist-action-row">
            <PrimaryButton icon={Search} onClick={() => navigate('/saved/explore')}>
              場所・リストを探す
            </PrimaryButton>
            <PrimaryButton variant="secondary" icon={Plus} onClick={() => setSns(true)}>
              SNSで見つけた
              <wbr />
              場所を追加
            </PrimaryButton>
          </div>
          <PrivateListSelector />
          {firebasePilot && (
            <div className="wishlist-action-row">
              <PrimaryButton variant="secondary" onClick={() => navigate('/saved/explore/mine')}>
                作ったリスト
              </PrimaryButton>
              <PrimaryButton
                variant="secondary"
                onClick={() => navigate('/saved/explore/bookmarks')}
              >
                みんなから保存したリスト
              </PrimaryButton>
            </div>
          )}
        </div>
        <div className="segmented">
          <Chip
            selected={current === 'events'}
            onClick={() => setParams({ type: 'events' }, { replace: true })}
          >
            お出かけ <span>{total}</span>
          </Chip>
          <Chip
            selected={current === 'cars'}
            onClick={() => setParams({ type: 'cars' }, { replace: true })}
          >
            車候補{' '}
            <span>{stationList.length + realStationList.length + missingStations.length}</span>
          </Chip>
        </div>
        {current === 'events' ? (
          <>
            {total > 0 && (
              <>
                <label className="wishlist-filter">
                  <Search size={18} aria-hidden="true" />
                  <input
                    type="search"
                    aria-label="保存した場所を絞り込む"
                    placeholder="保存した場所を絞り込む"
                    maxLength={100}
                    value={filter}
                    onChange={(e) => setFilter(e.target.value)}
                  />
                </label>
                <p className="small muted" role="status">
                  {term ? count + '件が一致しました' : '名前・地域・カテゴリーで絞り込めます。'}
                </p>
                {term && (
                  <button type="button" className="text-button" onClick={() => setFilter('')}>
                    絞り込みを解除
                  </button>
                )}
              </>
            )}
            {spots.length > 0 && (
              <>
                <h2 className="saved-subheading">Webで見つけた候補</h2>
                <div className="saved-list">
                  {spots.map((spot) => {
                    const match = matchingSearch(recentResults, spot)
                    const open = () =>
                      navigate('/web-spots/' + spot.id, { state: { tab: 'saved' } })
                    return (
                      <div key={spot.id} className="saved-web-spot">
                        {match?.spot.googlePhoto && (
                          <WebSpotImage spot={match.spot} onOpen={open} />
                        )}
                        <article className="saved-outing">
                          <button data-focus-key={'saved-web:' + spot.id} onClick={open}>
                            {!match?.spot.googlePhoto && <WebSpotImage spot={spot} compact />}
                            <span>
                              <strong>{spot.name}</strong>
                              <small>{spot.area}</small>
                              <PlaceCategorySummary spot={spot} />
                              {spot.event && (
                                <small>
                                  開催予定：{spot.event.startDate}〜{spot.event.endDate}（未確認）
                                </small>
                              )}
                            </span>
                          </button>
                          <IconButton
                            icon={Heart}
                            label={spot.name + 'を保存解除'}
                            disabled={storageProtected}
                            className="heart-active"
                            onClick={() => toggleSaved(spot)}
                          />
                        </article>
                        <div className="saved-destination-actions">
                          <SpotDirections spot={spot} query={match?.result.query} compact />
                          <MoveToVisited destination={webDestination(spot)} />
                        </div>
                        <div className="saved-spot-sources">
                          <WebSpotStatus spot={spot} />
                          <WebSpotSource spot={spot} />
                        </div>
                      </div>
                    )
                  })}
                </div>
              </>
            )}
            {events.length > 0 && (
              <div className="saved-list">
                {events.map((o) => (
                  <article className="saved-outing" key={o.id}>
                    <button
                      data-focus-key={`saved-event:${o.id}`}
                      onClick={() => navigate(`/events/${o.id}`, { state: { tab: 'saved' } })}
                    >
                      <OutingImage outing={o} decorative />
                      <span>
                        <OutingStatus outing={o} />
                        <strong>{o.title}</strong>
                        <small>{o.area}</small>
                        <OutingPhotoCredit outing={o} />
                        {state.goals[o.id]?.when && <small>{state.goals[o.id].when}</small>}
                      </span>
                      <ChevronRight size={16} />
                    </button>
                    <IconButton
                      icon={Heart}
                      label={`${o.title}を保存解除`}
                      className="heart-active"
                      disabled={storageProtected}
                      onClick={() => toggleEvent(o.id)}
                    />
                    <MoveToVisited destination={outingDestination(o)} />
                  </article>
                ))}
              </div>
            )}
            {links.length > 0 && (
              <>
                <h2 className="saved-subheading">保存したリンク</h2>
                {links.map((link) => (
                  <article className="saved-link" key={link.id}>
                    <div className="saved-link-top">
                      <span className="round-icon small-round">
                        <Link2 size={19} />
                      </span>
                      <div>
                        <Tag tone="peach">内容未確認</Tag>
                        <h3>{link.title}</h3>
                        <small className="saved-link-scope">
                          {link.savedFrom ?? link.source}から追加
                          <br />
                          リンクとしてこの端末に保存・同期対象外
                        </small>
                      </div>
                      <IconButton
                        icon={Trash2}
                        label={`${link.title}を削除`}
                        disabled={storageProtected}
                        onClick={() => {
                          const location = state.placeLocations.find(
                            (b) => b.recordKey === 'link_' + link.id,
                          )
                          const index = state.links.indexOf(link)
                          update((s) => ({ ...s, links: s.links.filter((l) => l.id !== link.id) }))
                          toast('保存リンクを削除しました', {
                            label: '元に戻す',
                            run: () => {
                              update((s) => {
                                if (
                                  s.links.some(
                                    (l) =>
                                      l.id === link.id ||
                                      savedUrlKey(l.url) === savedUrlKey(link.url),
                                  )
                                )
                                  return s
                                const restored = [...s.links]
                                restored.splice(index, 0, link)
                                return restoreLocation({ ...s, links: restored }, location)
                              })
                              toast('行きたいに戻しました')
                            },
                          })
                        }}
                      />
                    </div>
                    <p className="link-url">{link.url}</p>
                    <button className="text-button" onClick={() => setExternal(link.id)}>
                      {link.savedFrom ? '元のリンクを確認' : '元の投稿を確認'}{' '}
                      <ArrowRight size={14} />
                    </button>
                  </article>
                ))}
              </>
            )}
            {total === 0 && (
              <EmptyState
                icon={Heart}
                title="最初の「行きたい」を見つけよう"
                description="気になったお出かけのハートを押すと、ここに保存されます。"
                action="お出かけを見つける"
                onAction={() => navigate('/discover')}
              />
            )}
          </>
        ) : (
          <>
            <div className="station-list">
              {order(realStationList).map((station) => (
                <SavedCar station={station} key={station.id} />
              ))}
              {order(missingStations).map((id) => (
                <article className="real-source-card" key={id}>
                  <h3>保存した拠点の情報を確認できません</h3>
                  <p className="small muted">
                    現在の掲載データに見つかりません。閉店を意味するものではありません。保存記録は残っています。
                  </p>
                  <button
                    className="text-button"
                    disabled={storageProtected}
                    onClick={() => toggleStation(id)}
                  >
                    この車候補の保存を解除
                  </button>
                </article>
              ))}
              {order(stationList).map((s) => (
                <StationCard
                  key={s.id}
                  station={s}
                  savedAction
                  onClick={() => navigate(`/stations/${s.id}`, { state: { tab: 'saved' } })}
                />
              ))}
            </div>
            {!stationList.length && !realStationList.length && !missingStations.length && (
              <EmptyState
                icon={CarFront}
                title="借りる場所も、保存できます"
                description="車を探す地図から、気になる拠点を車候補に保存してみましょう。保存は予約ではありません。"
                action={cars.label}
                onAction={cars.open}
              />
            )}
            <p className="muted small">空き状況・料金・予約は公式サービスで確認します。</p>
          </>
        )}
        <button className="car-banner" onClick={cars.open}>
          <CarFront size={27} />
          <span>
            <strong>{cars.label}</strong>
            <small>レンタカー・カーシェアの場所を確認</small>
          </span>
          <ArrowRight size={17} />
        </button>
      </div>
      {sns && <SnsSheet onClose={() => setSns(false)} />}
      {externalLink && (
        <ExternalModal
          title={externalLink.title}
          kind="sns"
          request={{ type: 'personal', url: externalLink.url }}
          onClose={() => setExternal(null)}
        />
      )}
    </div>
  )
}
