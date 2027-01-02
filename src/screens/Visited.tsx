import { PersonalSyncStatus } from '../components/PersonalSyncStatus'
import { usePersonalSync } from '../firebase/personal/PersonalSyncProvider'
import { ChevronRight, MapPinCheck, Search, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useContent } from '../content/ContentProvider'
import { useApp } from '../state/AppState'
import type { AppState } from '../state/model'
import { sameWebSpot } from '../domain/webSearch'
import { saveWebPlace } from '../domain/placeCategoryState'
import { sameDestination, visitTitle } from '../domain/visitedPlaces'
import type { VisitedPlace } from '../domain/visitedPlaces'
import { OutingImage, OutingPhotoCredit, OutingStatus } from '../components/OutingStatus'
import { WebSpotImage, WebSpotStatus } from '../components/WebSpotCard'
import { EmptyState, Header, IconButton, Modal, PrimaryButton } from '../components/ui'
import { VisitRating } from '../components/VisitRating'
import { usePlaceSearchDraft } from '../state/PlaceSearchDraft'
import { VisitedPlaceSearch } from '../components/VisitedPlaceSearch'

function onWishlist(state: AppState, place: VisitedPlace) {
  return place.kind === 'outing'
    ? state.savedEvents.includes(place.id)
    : state.savedWebSpots.some((spot) => sameWebSpot(spot, place.spot))
}

export function Visited() {
  const sync = usePersonalSync()
  const { state, updateAndSave, toast, storageProtected, storagePending } = useApp()
  const { outings } = useContent()
  const navigate = useNavigate()
  const [selected, setSelected] = useState<VisitedPlace | null>(null)
  const [keep, setKeep] = useState(false)
  const removing =
    selected &&
    state.visitedPlaces.find(
      (p) => sameDestination(p, selected) && p.recordedAt === selected.recordedAt,
    )
  const saved = removing && onWishlist(state, removing)
  const missing = removing?.kind === 'outing' && !outings.some((o) => o.id === removing.id)
  const full =
    removing?.kind === 'outing'
      ? state.savedEvents.length >= 1000
      : state.savedWebSpots.length >= 500
  const canKeep = !saved && !missing && !full
  const { draft } = usePlaceSearchDraft()
  const [searchOpen, setSearchOpen] = useState(draft?.purpose === 'visited')
  const places = [...state.visitedPlaces].sort(
    (a, b) => Date.parse(b.recordedAt) - Date.parse(a.recordedAt),
  )
  return (
    <div className="screen">
      <Header />
      <div className="page-pad">
        <PersonalSyncStatus />
        <p className="eyebrow teal">YOUR PLACES, YOUR MEMORIES</p>
        <div className="title-with-icon">
          <h1>行ったところ</h1>
          <MapPinCheck size={35} strokeWidth={1.2} aria-hidden="true" />
        </div>
        <p className="body-copy">出かけた場所を、ひとつずつ。思い出をここに残そう。</p>
        <p className="small muted">
          {sync
            ? '「行きたい」の保存とは別に残ります。同期を有効にすると、同じアカウントの端末にも反映します。'
            : 'この端末に記録します。「行きたい」の保存とは別に残ります。'}
        </p>
        <PrimaryButton icon={Search} onClick={() => setSearchOpen(true)}>
          場所を検索して追加
        </PrimaryButton>
        {places.length > 0 ? (
          <>
            <h2 className="saved-subheading">{places.length}か所の思い出</h2>
            <p className="small muted">記録した日が新しい順</p>
            <div className="saved-list visited-list">
              {places.map((place) => {
                const outing =
                  place.kind === 'outing' ? outings.find((o) => o.id === place.id) : null
                const title = visitTitle(place)
                return (
                  <div className="visited-record" key={`${place.kind}:${place.id}`}>
                    <article className="saved-outing">
                      <button
                        data-focus-key={`visited:${place.kind}:${place.id}`}
                        aria-label={`${title}の詳細を見る`}
                        onClick={() =>
                          navigate(
                            place.kind === 'web' ? `/web-spots/${place.id}` : `/events/${place.id}`,
                            { state: { tab: 'visited' } },
                          )
                        }
                      >
                        {place.kind === 'web' ? (
                          <WebSpotImage spot={place.spot} compact />
                        ) : outing ? (
                          <OutingImage outing={outing} decorative />
                        ) : (
                          <span className="round-icon" aria-hidden="true">
                            <MapPinCheck />
                          </span>
                        )}
                        <span>
                          {place.kind === 'web' ? (
                            <WebSpotStatus spot={place.spot} />
                          ) : (
                            outing && <OutingStatus outing={outing} />
                          )}
                          <strong>{title}</strong>
                          <small>{place.kind === 'web' ? place.spot.area : place.area}</small>
                          <small>
                            <time dateTime={place.recordedAt}>
                              {new Date(place.recordedAt).toLocaleDateString('ja-JP')}
                            </time>
                            に記録
                          </small>
                          {outing && <OutingPhotoCredit outing={outing} />}
                          {place.kind === 'outing' && !outing && (
                            <small>現在の掲載情報はありません</small>
                          )}
                        </span>
                        <ChevronRight size={16} aria-hidden="true" />
                      </button>
                      <IconButton
                        icon={Trash2}
                        label={`${title}の訪問記録を削除`}
                        disabled={storageProtected}
                        onClick={() => {
                          setKeep(false)
                          setSelected(place)
                        }}
                      />
                    </article>
                    <VisitRating place={place} />
                  </div>
                )
              })}
            </div>
          </>
        ) : (
          <EmptyState
            title="最初の思い出を残そう"
            description={
              '場所の名前で検索するか、場所の詳細で\n「行ったところに追加」を押して記録しましょう。'
            }
            action="行きたいから選ぶ"
            onAction={() => navigate('/saved')}
          />
        )}
        <PrimaryButton variant="secondary" onClick={() => navigate('/discover')}>
          場所を探す
        </PrimaryButton>
      </div>
      {searchOpen && <VisitedPlaceSearch onClose={() => setSearchOpen(false)} />}
      {removing && (
        <Modal title="訪問記録を削除しますか？" onClose={() => setSelected(null)}>
          <p className="body-copy">
            「{visitTitle(removing)}」の訪問記録{removing.rating && `と星${removing.rating}の評価`}
            を削除します。
            {saved
              ? '「行きたい」の保存は残ります。'
              : 'この場所は「行きたい」に保存していません。'}
          </p>
          {canKeep ? (
            <label className="visited-keep">
              <input
                type="checkbox"
                checked={keep}
                onChange={(event) => setKeep(event.target.checked)}
              />
              行きたいに残す
            </label>
          ) : (
            !saved && (
              <p className="small muted">
                {missing ? '掲載終了のため' : '保存件数が上限のため'}
                、この場所を「行きたい」に追加できません。
              </p>
            )
          )}
          <PrimaryButton
            variant="danger"
            disabled={storageProtected || storagePending}
            onClick={async () => {
              if (storageProtected || storagePending) return
              const preserve = canKeep && keep
              let removed = false
              // Save and remove in one change so the location and categories keep their owner.
              const ok = await updateAndSave((s) => {
                const visit = s.visitedPlaces.find((p) => sameDestination(p, removing))
                if (
                  !visit ||
                  visit.recordedAt !== removing.recordedAt ||
                  visit.rating !== removing.rating ||
                  onWishlist(s, visit) !== saved
                )
                  return s
                let next = s
                if (preserve) {
                  if (visit.kind === 'web') next = saveWebPlace(s, visit.spot)
                  else if (s.savedEvents.length < 1000)
                    next = { ...s, savedEvents: [...s.savedEvents, visit.id] }
                  if (!onWishlist(next, visit)) return s
                }
                removed = true
                return { ...next, visitedPlaces: s.visitedPlaces.filter((p) => p !== visit) }
              })
              setSelected(null)
              if (!ok || !removed) toast('削除を完了できませんでした。保存状態を確認してください。')
              else
                toast(
                  preserve ? '行きたいに残して訪問記録を削除しました' : '訪問記録を削除しました',
                )
            }}
          >
            {canKeep && keep ? '行きたいに残して訪問記録を削除' : '訪問記録を削除'}
          </PrimaryButton>
          <PrimaryButton variant="secondary" onClick={() => setSelected(null)}>
            キャンセル
          </PrimaryButton>
        </Modal>
      )}
    </div>
  )
}
