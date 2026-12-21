import { after, before, beforeEach, test } from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} from '@firebase/rules-unit-testing'
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  where,
  setDoc,
  updateDoc,
  deleteDoc,
  writeBatch,
  serverTimestamp,
} from 'firebase/firestore'

let env
const id = 'a'.repeat(32),
  otherId = 'b'.repeat(32),
  key = 'c'.repeat(64)
const db = (uid = 'alice', verified = true) =>
  uid
    ? env.authenticatedContext(uid, { email_verified: verified }).firestore()
    : env.unauthenticatedContext().firestore()
const list = (client, listId = id) => doc(client, 'personalLists', listId)
const slot = (client, uid = 'alice') => doc(client, 'personalListSlots', uid, 'slots', '1')
const place = (client) => doc(list(client), 'places', key)
const reaction = (client, kind = 'bookmarks', uid = 'bob') =>
  doc(client, 'listProfiles', uid, kind, id)
const fields = () => ({
  schemaVersion: 1,
  ownerId: 'alice',
  slot: '1',
  title: '夏に行きたいリスト',
  tags: '雨の日 日帰り',
  description: '公開用の説明',
  authorName: 'あおい',
  area: '東京',
  visibility: 'private',
  itemCount: 0,
  changedPlace: '',
  revision: 1,
  searchTokens: ['夏', '雨', '雨の', '雨の日', '日帰り'],
  createdAt: serverTimestamp(),
  updatedAt: serverTimestamp(),
})
const candidate = {
  kind: 'link',
  catalogId: null,
  title: '海の公園',
  area: '東京',
  url: 'https://example.com/park',
  status: '内容未確認',
  sample: false,
  capturedAt: '2026-12-07T00:00:00.000Z',
}
async function create(client = db(), extra = {}) {
  const batch = writeBatch(client)
  batch.set(list(client), { ...fields(), ...extra })
  batch.set(slot(client), { listId: id })
  await batch.commit()
}
async function publish(client = db()) {
  await updateDoc(list(client), { visibility: 'public', revision: 2, updatedAt: serverTimestamp() })
}
async function add(client = db(), extra = {}) {
  const current = (await getDoc(list(client))).data(),
    batch = writeBatch(client)
  batch.set(place(client), { candidate, introduction: '海を見ながら散歩', ...extra })
  batch.update(list(client), {
    itemCount: 1,
    changedPlace: key,
    revision: current.revision + 1,
    updatedAt: serverTimestamp(),
  })
  await batch.commit()
}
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
beforeEach(async () => env.clearFirestore())
after(async () => env?.cleanup())

test('private creation, anonymous substring search, public detail and owner update', async () => {
  const owner = db(),
    guest = db(null)
  await assertSucceeds(create(owner))
  await assertFails(getDoc(list(guest)))
  await assertFails(getDoc(place(guest)))
  await assertSucceeds(add(owner))
  await updateDoc(list(owner), { visibility: 'public', revision: 3, updatedAt: serverTimestamp() })
  for (const term of ['夏', '雨の日']) {
    const result = await assertSucceeds(
      getDocs(
        query(
          collection(guest, 'personalLists'),
          where('visibility', '==', 'public'),
          where('searchTokens', 'array-contains', term),
          limit(40),
        ),
      ),
    )
    assert.equal(result.size, 1)
    assert.equal(result.docs[0].data().itemCount, 1)
  }
  await assertSucceeds(getDoc(place(guest)))
  await assertFails(getDocs(collection(guest, 'personalLists')))
  await updateDoc(list(owner), {
    description: '更新された紹介',
    revision: 4,
    updatedAt: serverTimestamp(),
  })
  assert.equal((await getDoc(list(guest))).data().description, '更新された紹介')
})
test('only verified owner can create or edit; creation always private and bounded', async () => {
  await assertFails(create(db(null)))
  await assertFails(create(db('alice', false)))
  await assertFails(create(db('bob')))
  await assertFails(create(db(), { visibility: 'public' }))
  await assertFails(create(db(), { slot: '4' }))
  await create()
  for (const client of [db(null), db('bob'), db('alice', false)]) {
    await assertFails(
      updateDoc(list(client), { visibility: 'public', revision: 2, updatedAt: serverTimestamp() }),
    )
    await assertFails(deleteDoc(list(client)))
    await assertFails(setDoc(place(client), { candidate, introduction: '' }))
  }
  await assertFails(
    updateDoc(list(db()), { ownerId: 'bob', revision: 2, updatedAt: serverTimestamp() }),
  )
})
test('whitelisted metadata and places reject private fields and count tampering', async () => {
  for (const extra of [
    { note: '個人メモ' },
    { members: ['bob'] },
    { reactions: {} },
    { email: 'private@example.test' },
    { searchTokens: [{ privateNote: 'secret' }] },
    { searchTokens: [42] },
    { searchTokens: ['x'.repeat(1441)] },
  ])
    await assertFails(create(db(), extra))
  await create()
  await assertFails(add(db(), { note: '個人メモ' }))
  await assertFails(add(db(), { candidate: { ...candidate, personalNote: '秘密' } }))
  await assertFails(add(db(), { candidate: { ...candidate, url: 'javascript:alert(1)' } }))
  await assertFails(setDoc(place(db()), { candidate, introduction: '' }))
  await assertFails(
    updateDoc(list(db()), { itemCount: 1, revision: 2, updatedAt: serverTimestamp() }),
  )
  await assertSucceeds(add())
})
test('bookmarks and likes are independent, private per account and unique by list ID', async () => {
  await create()
  await publish()
  const bob = db('bob')
  await setDoc(reaction(bob), { createdAt: serverTimestamp() })
  assert.equal((await getDoc(reaction(bob, 'likes'))).exists(), false)
  await setDoc(reaction(bob, 'likes'), { createdAt: serverTimestamp() })
  await assertFails(setDoc(reaction(bob), { createdAt: serverTimestamp() }))
  assert.equal((await getDocs(collection(bob, 'listProfiles/bob/bookmarks'))).size, 1)
  assert.equal((await getDocs(collection(bob, 'listProfiles/bob/likes'))).size, 1)
  for (const client of [db(null), db('alice'), db('bob', false)]) {
    await assertFails(getDoc(reaction(client)))
    await assertFails(deleteDoc(reaction(client)))
  }
  await deleteDoc(reaction(bob))
  assert.equal((await getDoc(reaction(bob, 'likes'))).exists(), true)
  await assertFails(getDoc(doc(bob, 'sharedLists', id)))
  await assertFails(
    updateDoc(list(bob), { title: '変更', revision: 3, updatedAt: serverTimestamp() }),
  )
})
test('owners cannot bookmark or like their own list, but can remove legacy reactions', async () => {
  await create()
  await publish()
  const owner = db()
  for (const kind of ['bookmarks', 'likes']) {
    const target = reaction(owner, kind, 'alice')
    await assertFails(setDoc(target, { createdAt: serverTimestamp() }))
    await env.withSecurityRulesDisabled(async (context) => {
      await setDoc(reaction(context.firestore(), kind, 'alice'), {
        createdAt: serverTimestamp(),
      })
    })
    await assertSucceeds(deleteDoc(target))
    await assertFails(setDoc(target, { createdAt: serverTimestamp() }))
  }
})
test('anonymous/unverified cannot react and forged bookmark metadata is rejected', async () => {
  await create()
  await publish()
  for (const client of [db(null), db('bob', false)])
    for (const kind of ['bookmarks', 'likes'])
      await assertFails(setDoc(reaction(client, kind), { createdAt: serverTimestamp() }))
  await assertFails(
    setDoc(reaction(db('bob')), { createdAt: serverTimestamp(), title: 'secret copy' }),
  )
  await assertFails(setDoc(reaction(db('bob'), 'members'), { createdAt: serverTimestamp() }))
})
test('unpublishing denies detail, places, search and new reactions; existing references removable', async () => {
  await create()
  await publish()
  await add()
  const bob = db('bob'),
    guest = db(null)
  for (const kind of ['bookmarks', 'likes'])
    await setDoc(reaction(bob, kind), { createdAt: serverTimestamp() })
  await updateDoc(list(db()), { visibility: 'private', revision: 4, updatedAt: serverTimestamp() })
  for (const client of [bob, guest]) {
    await assertFails(getDoc(list(client)))
    await assertFails(getDoc(place(client)))
    await assertFails(getDocs(collection(list(client), 'places')))
    assert.equal(
      (
        await getDocs(
          query(
            collection(client, 'personalLists'),
            where('visibility', '==', 'public'),
            limit(40),
          ),
        )
      ).size,
      0,
    )
  }
  for (const kind of ['bookmarks', 'likes']) {
    await assertSucceeds(deleteDoc(reaction(bob, kind)))
    await assertFails(setDoc(reaction(bob, kind), { createdAt: serverTimestamp() }))
  }
})
test('deletion revokes access atomically, frees slot and cannot resurrect an old saved reference', async () => {
  await create()
  await publish()
  await add()
  const owner = db(),
    bob = db('bob'),
    batch = writeBatch(owner)
  await setDoc(reaction(bob), { createdAt: serverTimestamp() })
  batch.update(list(owner), {
    visibility: 'deleted',
    title: '削除済み',
    tags: '',
    description: '',
    authorName: '',
    area: '',
    searchTokens: [],
    revision: 4,
    updatedAt: serverTimestamp(),
  })
  batch.delete(slot(owner))
  batch.delete(place(owner))
  await assertSucceeds(batch.commit())
  await assertFails(getDoc(list(bob)))
  await assertFails(getDoc(place(bob)))
  assert.equal((await getDoc(place(owner))).exists(), false)
  await assertFails(updateDoc(list(owner), { ...fields(), revision: 5, visibility: 'public' }))
  const next = writeBatch(owner)
  next.set(list(owner, otherId), fields())
  next.set(slot(owner), { listId: otherId })
  await assertSucceeds(next.commit())
  await assertSucceeds(deleteDoc(reaction(bob)))
})
test('stale revisions and arbitrary place count edits are refused', async () => {
  await create()
  await publish()
  await assertFails(
    updateDoc(list(db()), { revision: 2, title: '古い変更', updatedAt: serverTimestamp() }),
  )
  await assertFails(
    updateDoc(list(db()), {
      revision: 3,
      itemCount: 50,
      changedPlace: key,
      updatedAt: serverTimestamp(),
    }),
  )
})
