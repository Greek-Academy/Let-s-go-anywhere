import { createSavedMapState } from '../domain/savedMap'
import type { SavedMapState } from '../domain/savedMap'
import type { LocationBinding } from '../domain/placeLocation'
import type { EventSelection } from '../domain/eventSearch'
import { emptyDriveChoices } from '../domain/driveSearch'
import type { DriveChoices } from '../domain/driveSearch'
import { createRealMapState } from '../domain/realStations'
import type { RealMapState } from '../domain/realStations'
import { userProfile } from '../data/options'
import type { HiddenWebSpot } from '../domain/hiddenSpots'
import type { WebSpot } from '../domain/webSearch'
import type { VisitedPlace } from '../domain/visitedPlaces'
import type { DiscoveryRegion } from '../data/regions'
import type { CarSearchConditions } from '../domain/carSearch'
import type {
  Consultation,
  ConsultationMemo,
  Reflection,
  SavedLink,
  StationType,
  UserProfile,
} from '../data/types'

import { emptyConditions } from '../domain/tripConditions'
import type { TripConditions, ConditionFilter } from '../domain/tripConditions'

export interface AppState {
  savedMap: SavedMapState
  placeLocations: LocationBinding[]
  driveChoices: DriveChoices
  realMap: RealMapState
  carSearch: CarSearchConditions
  searchConditions: TripConditions
  conditionFilter: ConditionFilter
  outingConditions: Record<string, TripConditions>
  onboarded: boolean
  profile: UserProfile
  savedEvents: string[]
  savedWebSpots: WebSpot[]
  visitedPlaces: VisitedPlace[]
  savedStations: string[]
  hiddenEvents: string[]
  hiddenWebSpots: HiddenWebSpot[]
  links: SavedLink[]
  /** Retired learning records remain in device storage; no active lesson UI. */
  learned: string[]
  learningDates: Record<string, string>
  /** Retained only to preserve existing answers on older devices. */
  quiz: {
    experience: string
    concerns: string[]
    answers: Record<string, number | null>
    completed: boolean
  }
  memo: ConsultationMemo
  placeNotes: Record<string, { title: string; text: string }>
  /** Retired demo records: preserve for v1 compatibility; no active UI or sending. */
  consultations: Consultation[]
  reflections: Reflection[]
  goals: Record<string, { companion: string; when: string; note: string }>
  map: {
    type: StationType
    providers: string[]
    area: string
    query: string
    mode: 'map' | 'list'
    selected: string | null
    offset: { x: number; y: number }
  }
  discover: {
    driveMode?: 'default' | 'free' | 'conditions'
    usageSamples?: boolean
    category: string
    /** Retired date selector, accepted only when migrating old device data. */
    eventSelection?: EventSelection
    search: string
    tag: string
    region: DiscoveryRegion
    stationId?: string | null
  }
  /** Retired filters retained only for v1 storage compatibility. */
  schoolFilters: { area: string; practice: string; budget: string; vehicle: string }
  settings: { largeText: boolean; extraLargeText?: boolean; reducedMotion: boolean }
}
export const createInitialState = (): AppState => ({
  savedMap: createSavedMapState(),
  placeLocations: [],
  driveChoices: emptyDriveChoices(),
  realMap: createRealMapState(),
  carSearch: { area: null, type: 'すべて', provider: null },
  searchConditions: emptyConditions(),
  conditionFilter: 'all',
  outingConditions: {},
  onboarded: false,
  profile: { ...userProfile, area: '', stationId: null, interests: [] },
  savedEvents: [],
  savedWebSpots: [],
  visitedPlaces: [],
  savedStations: [],
  hiddenEvents: [],
  hiddenWebSpots: [],
  links: [],
  learned: [],
  learningDates: {},
  quiz: { experience: '', concerns: [], answers: {}, completed: false },
  memo: { goal: '', when: '', vehicle: '相談して決めたい', questions: '' },
  placeNotes: {},
  consultations: [],
  reflections: [],
  goals: {},
  map: {
    type: 'すべて',
    providers: [],
    area: '東京・渋谷駅周辺',
    query: '',
    mode: 'map',
    selected: null,
    offset: { x: 0, y: 0 },
  },
  discover: {
    driveMode: 'default',
    usageSamples: false,
    category: 'おすすめ',
    search: '',
    tag: '',
    region: 'origin',
    stationId: null,
  },
  schoolFilters: { area: 'すべて', practice: 'すべて', budget: 'すべて', vehicle: 'すべて' },
  settings: { largeText: false, reducedMotion: false },
})
