import { AutoLocations } from './state/AutoLocations'
import { PersonalSyncProvider } from './firebase/personal/PersonalSyncProvider'
import { SavedMap } from './screens/SavedMap'
import { HiddenSpots } from './screens/HiddenSpots'
import { SharingProvider } from './sharing/SharingProvider'
import { lazy, Suspense } from 'react'
import { publicSearchOrigin } from './domain/publicSearchConfig'
import { firebasePilot } from './firebase/config'
import {
  SharedListHub,
  CreateSharedList,
  SharedListDetail,
  SharedCandidateDetail,
  SharedListSettings,
  SharedInvitation,
} from './screens/SharedLists'
import { ContentProvider } from './content/ContentProvider'
import { sampleCatalog } from './content/sampleCatalog'
import type { ContentCatalog } from './content/catalog'
import { PlaceSearchDraftProvider } from './state/PlaceSearchDraft'
import { HashRouter, Navigate, Route, Routes, useNavigate } from 'react-router-dom'
import { AppStateProvider, useApp } from './state/AppState'
import { WebSearchProvider } from './state/WebSearchState'
import { PromotedSpotsProvider } from './state/PromotedSpotsState'
import { DiscoveryLocationProvider } from './state/DiscoveryLocationState'
import { LocationSearchProvider } from './state/LocationSearchState'
import { WebSpotDetail } from './screens/WebSpotDetail'
import type { AppState } from './state/model'
import { MobileFrame } from './components/MobileFrame'
import { EmptyState, Header } from './components/ui'
import { Onboarding, Welcome } from './screens/Onboarding'
import { Discover, EventDetail } from './screens/Discover'
import { SearchJourney } from './screens/SearchJourney'
import { DriveGuide } from './screens/DriveGuide'
import { Arrival } from './screens/Arrival'
import { Saved, useSavedViews } from './screens/Saved'
import { Visited } from './screens/Visited'
import { RealCars, RealStationDetail, CarMapSources } from './screens/RealCars'
import { Cars, StationDetail } from './screens/Cars'
import { CarSearch } from './screens/CarSearch'
import { PersonalNotes } from './screens/PersonalNotes'
import { AppSettings, Profile, ProfileEdit, Reflection } from './screens/Profile'

const PersonalSync = lazy(() => import('./screens/PersonalSync'))

const PlacePhotoPilot = __PLACE_PHOTO_PILOT__
  ? lazy(() => import('./screens/PlacePhotoPilot'))
  : () => null
const SearchAccess = lazy(() => import('./screens/SearchAccess'))
const PublicLists = lazy(() => import('./screens/PublicLists'))
const CloudSharing = lazy(() => import('./screens/CloudSharing'))
const FirebasePreparation = lazy(() => import('./screens/FirebasePreparation'))
const PromotedSpotAdmin = lazy(() => import('./screens/PromotedSpotAdmin'))
const PromotedSpotDetail = lazy(() => import('./screens/PromotedSpotDetail'))

function Start() {
  const { state } = useApp()
  return <Navigate to={state.onboarded ? '/discover' : '/welcome'} replace />
}
function NotFound() {
  const navigate = useNavigate()
  return (
    <>
      <Header back />
      <EmptyState
        title="ページが見つかりません"
        description="ホームから、もう一度お出かけを探せます。"
        action="ホームに戻る"
        onAction={() => navigate('/discover', { replace: true })}
      />
    </>
  )
}
function AppRoutes() {
  const savedViews = useSavedViews()
  const { memoryOnly } = useApp()
  return (
    <MobileFrame>
      <Routes>
        <Route path="/" element={<Start />} />
        <Route path="/welcome" element={<Welcome />} />
        <Route path="/onboarding/guide" element={<DriveGuide introductory />} />
        <Route path="/onboarding/:step" element={<Onboarding />} />
        <Route path="/guide" element={<DriveGuide />} />
        <Route path="/discover" element={<Discover />} />
        <Route
          path="/admin/spots"
          element={
            firebasePilot && !memoryOnly ? (
              <Suspense fallback={<p role="status">読み込み中…</p>}>
                <PromotedSpotAdmin />
              </Suspense>
            ) : (
              <Navigate to="/discover" replace />
            )
          }
        />
        <Route
          path="/promoted-spots/:id"
          element={
            firebasePilot && !memoryOnly ? (
              <Suspense fallback={<p role="status">読み込み中…</p>}>
                <PromotedSpotDetail />
              </Suspense>
            ) : (
              <Navigate to="/discover" replace />
            )
          }
        />
        <Route path="/search/journey" element={<SearchJourney />} />
        {/* The unmerged diagnosis pilot was withdrawn; old preview links return home. */}
        <Route path="/ramen/*" element={<Navigate to="/discover" replace />} />
        {__PLACE_PHOTO_PILOT__ && (
          <Route
            path="/photo-pilot"
            element={
              <Suspense fallback={<p className="page-pad">読み込み中…</p>}>
                <PlacePhotoPilot />
              </Suspense>
            }
          />
        )}
        <Route
          path="/search/access"
          element={
            firebasePilot && publicSearchOrigin && !memoryOnly ? (
              <Suspense
                fallback={
                  <p className="page-pad" role="status">
                    読み込み中…
                  </p>
                }
              >
                <SearchAccess />
              </Suspense>
            ) : (
              <Navigate to="/discover" replace />
            )
          }
        />
        <Route path="/events/:id" element={<EventDetail />} />
        <Route path="/web-spots/:id" element={<WebSpotDetail />} />
        <Route path="/events/:id/arrival" element={<Arrival />} />
        <Route
          path="/saved"
          element={<Saved key={savedViews.scope} views={savedViews.entries} />}
        />
        <Route
          path="/saved/explore/*"
          element={
            <Suspense
              fallback={
                <p role="status" className="page-pad">
                  読み込み中…
                </p>
              }
            >
              <PublicLists />
            </Suspense>
          }
        />
        <Route path="/visited" element={<Visited />} />
        <Route path="/map" element={<SavedMap />} />
        <Route
          path="/saved/cloud/preparation"
          element={
            firebasePilot && !memoryOnly ? (
              <Suspense
                fallback={
                  <p className="page-pad" role="status">
                    読み込み中…
                  </p>
                }
              >
                <FirebasePreparation />
              </Suspense>
            ) : (
              <Navigate to="/saved/lists" replace />
            )
          }
        />
        <Route
          path="/saved/cloud/*"
          element={
            firebasePilot && !memoryOnly ? (
              <Suspense
                fallback={
                  <p className="page-pad" role="status">
                    読み込み中…
                  </p>
                }
              >
                <CloudSharing />
              </Suspense>
            ) : (
              <Navigate to="/saved/lists" replace />
            )
          }
        />
        <Route path="/saved/lists" element={<SharedListHub />} />
        <Route path="/saved/lists/new" element={<CreateSharedList />} />
        <Route path="/saved/lists/:listId" element={<SharedListDetail />} />
        <Route path="/saved/lists/:listId/items/:itemId" element={<SharedCandidateDetail />} />
        <Route path="/saved/lists/:listId/settings" element={<SharedListSettings />} />
        <Route path="/saved/invites/:token" element={<SharedInvitation />} />
        <Route path="/cars" element={memoryOnly ? <Cars /> : <RealCars />} />
        <Route path="/cars/sample" element={<Cars />} />
        <Route path="/cars/places/:id" element={<RealStationDetail />} />
        <Route path="/cars/sources" element={<CarMapSources />} />
        <Route path="/cars/search" element={<CarSearch />} />
        <Route path="/stations/:id" element={<StationDetail />} />
        <Route path="/check" element={<Navigate to="/discover" replace />} />
        <Route path="/quiz/*" element={<Navigate to="/discover" replace />} />
        <Route path="/results" element={<Navigate to="/discover" replace />} />
        {/* Preserve access to personal notes; replace other retired URLs without back loops. */}
        <Route path="/learn/notes" element={<Navigate to="/profile/notes" replace />} />
        <Route path="/learn/*" element={<Navigate to="/discover" replace />} />
        <Route path="/schools/*" element={<Navigate to="/discover" replace />} />
        <Route path="/consult/*" element={<Navigate to="/discover" replace />} />
        <Route path="/consultations/*" element={<Navigate to="/discover" replace />} />
        <Route path="/profile" element={<Profile />} />
        <Route
          path="/profile/sync"
          element={
            firebasePilot && !memoryOnly ? (
              <Suspense fallback={<p role="status">読み込み中…</p>}>
                <PersonalSync />
              </Suspense>
            ) : (
              <Navigate to="/profile" replace />
            )
          }
        />
        <Route path="/profile/hidden-spots" element={<HiddenSpots />} />
        <Route path="/profile/edit" element={<ProfileEdit />} />
        <Route path="/profile/notes" element={<PersonalNotes />} />
        <Route path="/profile/learning" element={<Navigate to="/profile" replace />} />
        <Route path="/profile/consultations" element={<Navigate to="/profile" replace />} />
        <Route path="/settings" element={<AppSettings />} />
        <Route path="/reflection" element={<Reflection />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </MobileFrame>
  )
}
export default function App({
  catalog = sampleCatalog,
  persistence = 'device',
  initialState,
}: {
  catalog?: ContentCatalog
  persistence?: 'device' | 'memory'
  initialState?: AppState
}) {
  return (
    <ContentProvider catalog={catalog}>
      <AppStateProvider persistenceMode={persistence} initialState={initialState}>
        <PersonalSyncProvider>
          <DiscoveryLocationProvider>
            <WebSearchProvider>
              <LocationSearchProvider>
                <SharingProvider>
                  <HashRouter>
                    <PromotedSpotsProvider>
                      <PlaceSearchDraftProvider>
                        <AutoLocations>
                          <AppRoutes />
                        </AutoLocations>
                      </PlaceSearchDraftProvider>
                    </PromotedSpotsProvider>
                  </HashRouter>
                </SharingProvider>
              </LocationSearchProvider>
            </WebSearchProvider>
          </DiscoveryLocationProvider>
        </PersonalSyncProvider>
      </AppStateProvider>
    </ContentProvider>
  )
}
