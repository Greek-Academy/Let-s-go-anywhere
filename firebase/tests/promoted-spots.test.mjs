import { after, before, beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from '@firebase/rules-unit-testing'
import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  where,
  serverTimestamp,
  setDoc,
  updateDoc,
  deleteDoc,
} from 'firebase/firestore'

let env
const id = 'a'.repeat(20)
const ref = (db, key = id) => doc(db, 'promotedSpots', key)
const admin = () =>
  env.authenticatedContext('operator', { email_verified: true, spotAdmin: true }).firestore()
const guest = () => env.unauthenticatedContext().firestore()
const data = (extra = {}) => ({
  name: 'サンプル施設',
  area: '京都府 京都市',
  address: '確認用の所在地',
  lat: 35,
  lng: 135.5,
  summary: '新しくできた施設の紹介',
  officialUrl: 'https://example.com/spot',
  image: '',
  imageCredit: '',
  startsOn: '',
  endsOn: '',
  published: false,
  sponsored: false,
  targetActivities: ['おいしいものを食べたい', 'カフェでゆっくりしたい'],
  revision: 1,
  createdAt: serverTimestamp(),
  updatedAt: serverTimestamp(),
  ...extra,
})
const change = (extra = {}) => ({ revision: 2, updatedAt: serverTimestamp(), ...extra })
before(async () => {
  assert.match(process.env.FIRESTORE_EMULATOR_HOST ?? '', /^127\.0\.0\.1:[0-9]+$/)
  env = await initializeTestEnvironment({
    projectId: 'demo-driveplus',
    firestore: {
      host: '127.0.0.1',
      port: Number(process.env.FIRESTORE_EMULATOR_HOST.split(':')[1]),
      rules: await readFile('firebase/firestore.rules', 'utf8'),
    },
  })
})
beforeEach(() => env.clearFirestore())
after(() => env?.cleanup())

test('administrator can create, reread, edit and publish; guest sees published data only', async () => {
  const db = admin(),
    publicDb = guest()
  await assertSucceeds(setDoc(ref(db), data()))
  assert.equal((await assertSucceeds(getDoc(ref(db)))).data().name, 'サンプル施設')
  await assertSucceeds(getDocs(collection(db, 'promotedSpots')))
  await assertFails(getDoc(ref(publicDb)))
  await assertFails(getDocs(collection(publicDb, 'promotedSpots')))
  await assertSucceeds(updateDoc(ref(db), change({ name: '変更した施設', published: true })))
  assert.equal((await assertSucceeds(getDoc(ref(publicDb)))).data().name, '変更した施設')
  assert.equal(
    (
      await assertSucceeds(
        getDocs(query(collection(publicDb, 'promotedSpots'), where('published', '==', true))),
      )
    ).size,
    1,
  )
  await assertSucceeds(updateDoc(ref(db), change({ revision: 3, published: false })))
  await assertFails(getDoc(ref(publicDb)))
  assert.equal(
    (
      await assertSucceeds(
        getDocs(query(collection(publicDb, 'promotedSpots'), where('published', '==', true))),
      )
    ).size,
    0,
  )
  await assertFails(deleteDoc(ref(db)))
})

test('guests, ordinary and unverified users cannot create, edit, publish or delete via direct writes', async () => {
  await setDoc(ref(admin()), data())
  for (const db of [
    guest(),
    env.authenticatedContext('user', { email_verified: true }).firestore(),
    env.authenticatedContext('unverified', { spotAdmin: true, email_verified: false }).firestore(),
    env.authenticatedContext('fake', { spotAdmin: 'true', email_verified: true }).firestore(),
  ]) {
    await assertFails(setDoc(ref(db, 'b'.repeat(20)), data()))
    await assertFails(updateDoc(ref(db), change({ published: true })))
    await assertFails(updateDoc(ref(db), change({ name: '変更' })))
    await assertFails(deleteDoc(ref(db)))
    await assertFails(getDoc(ref(db)))
  }
})

test('rules reject stale revisions, extra fields, invalid coordinates, images and publication periods', async () => {
  const db = admin()
  await setDoc(ref(db), data())
  for (const invalid of [
    { revision: 1 },
    { revision: 3 },
    { secret: 'private' },
    { lat: 200 },
    { lng: '135' },
    { name: '' },
    { summary: 'x'.repeat(301) },
    { published: 'true' },
    { targetActivities: 'カフェでゆっくりしたい' },
    { targetActivities: ['未定義の気分'] },
    { targetActivities: ['カフェでゆっくりしたい', 'カフェでゆっくりしたい'] },
    { targetActivities: [42] },
    { targetActivities: [], published: true },
    { officialUrl: 'javascript:alert(1)' },
    { image: 'data:image/svg+xml;base64,AAAA' },
    { image: 'data:image/png;base64,AAAA', imageCredit: '' },
    { image: 'x'.repeat(280001) },
    { startsOn: 'tomorrow' },
    { startsOn: '2026-12-07', endsOn: '2026-12-06' },
  ])
    await assertFails(updateDoc(ref(db), change(invalid)))
  await assertSucceeds(
    updateDoc(
      ref(db),
      change({ image: 'data:image/png;base64,AAAA', imageCredit: '施設提供・掲載許諾済み' }),
    ),
  )
  await assertFails(updateDoc(ref(db), change({ name: '古い編集内容' })))
})

test('a draft may omit target choices, but publication requires a supported mood', async () => {
  const db = admin()
  await assertSucceeds(setDoc(ref(db), data({ targetActivities: [] })))
  await assertFails(updateDoc(ref(db), change({ published: true })))
  await assertSucceeds(
    updateDoc(ref(db), change({ published: true, targetActivities: ['カフェでゆっくりしたい'] })),
  )
  const { targetActivities: _targets, ...legacy } = data()
  await assertFails(setDoc(ref(db, 'b'.repeat(20)), legacy))
})
