import { before, beforeEach, after, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from '@firebase/rules-unit-testing'
import {
  doc,
  collection,
  getDoc,
  getDocs,
  setDoc,
  deleteDoc,
  serverTimestamp,
} from 'firebase/firestore'
let env, owner
const client = (uid = owner, verified = true) =>
  env.authenticatedContext(uid, { email_verified: verified }).firestore()
const target = (db) => doc(db, 'personalSync', owner, 'records', 'a'.repeat(64))
const records = (db) => collection(db, 'personalSync', owner, 'records')
const value = {
  kind: 'visited',
  type: 'outing',
  id: 'outing-one',
  spot: null,
  title: '検証施設',
  area: '東京',
  recordedAt: '2026-12-31T00:00:00Z',
  rating: 4,
  location: null,
}
const record = (patch = {}) => ({
  schemaVersion: 1,
  key: 'visited:outing:outing-one',
  revision: 1,
  mutationId: '00000000-0000-4000-8000-000000000001',
  value,
  updatedAt: serverTimestamp(),
  ...patch,
})
before(async () => {
  const host = process.env.FIRESTORE_EMULATOR_HOST ?? ''
  assert.match(host, /^127\.0\.0\.1:[0-9]+$/)
  env = await initializeTestEnvironment({
    projectId: 'demo-driveplus',
    firestore: {
      host: '127.0.0.1',
      port: Number(host.split(':')[1]),
      rules: await readFile(
        process.env.DRIVEPLUS_SYNC_RULES_FILE ?? 'firebase/firestore.rules',
        'utf8',
      ),
    },
  })
})
beforeEach(() => {
  // Keep tests independent without clearing the emulator's other collections.
  owner = 'sync-test-' + crypto.randomUUID()
})
after(() => env.cleanup())
test('verified owner reads and updates; tombstone retains revision; stale recreation and hard delete fail', async () => {
  const db = client(),
    ref = target(db)
  await assertSucceeds(setDoc(ref, record()))
  assert.equal((await getDocs(records(db))).size, 1)
  await assertSucceeds(setDoc(ref, record({ revision: 2, value: { ...value, rating: 5 } })))
  await assertSucceeds(setDoc(ref, record({ revision: 3, value: null })))
  assert.equal((await getDoc(ref)).data().value, null)
  await assertFails(setDoc(ref, record()))
  await assertFails(deleteDoc(ref))
  await assertSucceeds(setDoc(ref, record({ revision: 4 })))
})
test('other accounts, guests and unverified users cannot read or write private records', async () => {
  await setDoc(target(client()), record())
  for (const db of [
    client('bob'),
    client(owner, false),
    env.unauthenticatedContext().firestore(),
  ]) {
    await assertFails(getDoc(target(db)))
    await assertFails(getDocs(records(db)))
    await assertFails(setDoc(target(db), record({ revision: 2 })))
  }
})
test('unexpected fields, spoofed timestamp, wrong version, illegal stars and mismatched key are rejected', async () => {
  const ref = target(client())
  for (const patch of [
    { privateMemo: 'secret' },
    { schemaVersion: 2 },
    { updatedAt: new Date(0) },
    { revision: 2 },
    { value: { ...value, rating: 6 } },
    { value: { ...value, currentLocation: { lat: 35, lng: 139 } } },
    { value: { ...value, kind: 'saved' } },
  ])
    await assertFails(setDoc(ref, record(patch)))
  await setDoc(ref, record())
  await assertFails(setDoc(ref, record({ revision: 2, key: 'different' })))
})
test('web data excludes transient routes, Google ratings and current location', async () => {
  const spot = {
    id: 'web_live_' + 'b'.repeat(64),
    name: '検証場所',
    area: '東京',
    summary: '概要',
    matchReason: '理由',
    sourceUrl: 'https://example.com/place',
    retrievedAt: '2026-12-31T00:00:00Z',
    verification: 'unconfirmed',
    mode: 'live',
    manualCategories: { values: ['自然'], updatedAt: '2026-12-31T00:00:00Z' },
  }
  const web = { ...value, type: 'web', id: spot.id, spot }
  await assertSucceeds(setDoc(target(client()), record({ value: web })))
  for (const extra of [
    { travel: { seconds: 10 } },
    { googleRating: { rating: 4.5 } },
    { currentLocation: { lat: 35, lng: 139 } },
  ])
    await assertFails(
      setDoc(
        target(client()),
        record({ revision: 2, value: { ...web, spot: { ...spot, ...extra } } }),
      ),
    )
})
