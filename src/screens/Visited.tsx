import { PersonalSyncStatus } from '../components/PersonalSyncStatus'
import { usePersonalSync } from '../firebase/personal/PersonalSyncProvider'
import { ChevronRight, MapPinCheck, Search, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useContent } from '../content/ContentProvider'
import { useApp } from '../state/AppState'
import { sameDestination, visitTitle } from '../domain/visitedPlaces'
import type { VisitedPlace } from '../domain/visitedPlaces'
import { OutingImage, OutingPhotoCredit, OutingStatus } from '../components/OutingStatus'
import { WebSpotImage, WebSpotStatus } from '../components/WebSpotCard'
import { EmptyState, Header, IconButton, Modal, PrimaryButton } from '../components/ui'
import { VisitRating } from '../components/VisitRating'
import { VisitedPlaceSearch } from '../components/VisitedPlaceSearch'

export function Visited() {
  const sync = usePersonalSync()
  const { state, update, toast, storageProtected } = useApp()
  const { outings } = useContent()
  const navigate = useNavigate()
  const [removing, setRemoving] = useState<VisitedPlace | null>(null)
  const [searchOpen, setSearchOpen] = useState(false)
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
                        onClick={() => setRemoving(place)}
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
        <Modal title="訪問記録を削除しますか？" onClose={() => setRemoving(null)}>
          <p className="body-copy">
            「{visitTitle(removing)}」を行ったところから削除します。「行きたい」の保存は残ります。
          </p>
          <PrimaryButton
            variant="danger"
            disabled={storageProtected}
            onClick={() => {
              if (storageProtected) return
              update((s) => ({
                ...s,
                visitedPlaces: s.visitedPlaces.filter((place) => !sameDestination(place, removing)),
              }))
              setRemoving(null)
              toast('訪問記録を削除しました')
            }}
          >
            訪問記録を削除
          </PrimaryButton>
          <PrimaryButton variant="secondary" onClick={() => setRemoving(null)}>
            キャンセル
          </PrimaryButton>
        </Modal>
      )}
    </div>
  )
}
