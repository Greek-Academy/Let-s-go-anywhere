import {
  collection,
  doc,
  documentId,
  getDocFromServer,
  getDocsFromServer,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  startAfter,
  where,
} from 'firebase/firestore'
import type { Firestore, QueryConstraint } from 'firebase/firestore'
import type { Candidate } from '../../sharing/model'
import { sharedText } from '../../sharing/domain'
import { DraftConflict } from '../client'
import { candidateId, onlineRead } from '../sharing/repository'
import { randomHex } from '../sharing/model'
import {
  cleanListFields,
  decodePersonalList,
  decodePublicItem,
  listSearchTokens,
  normalizeListSearch,
  personalSlots,
} from './model'
import type { ListFields, PersonalList, PublicItem } from './model'

export const PUBLIC_PAGE_SIZE = 40
export function publicListsRepository(db: Firestore) {
  const ref = (id: string) => {
    if (!/^[a-f0-9]{32}$/.test(id)) throw new DraftConflict('現在表示できません。')
    return doc(db, 'personalLists', id)
  }
  const slotRef = (uid: string, slot: string) => doc(db, 'personalListSlots', uid, 'slots', slot)
  const relation = (uid: string, kind: 'bookmarks' | 'likes', id: string) =>
    doc(db, 'listProfiles', uid, kind, ref(id).id)
  const check = (current: PersonalList, expected: PersonalList, uid: string) => {
    if (current.ownerId !== uid || current.visibility === 'deleted')
      throw new DraftConflict('作成者だけが変更できます。')
    if (current.revision !== expected.revision)
      throw new DraftConflict('別の画面で変更されました。最新の内容を読み直してください。')
  }
  return {
    // Every query includes public visibility. Rules are authorization, not a post-query filter.
    search(
      term: string,
      after: string | null,
      change: (lists: PersonalList[]) => void,
      fail: (e: unknown) => void,
    ) {
      const constraints: QueryConstraint[] = [where('visibility', '==', 'public')]
      const normalized = normalizeListSearch(term)
      if (normalized)
        constraints.push(
          where('searchTokens', 'array-contains', Array.from(normalized).slice(0, 3).join('')),
        )
      constraints.push(
        orderBy(documentId()),
        ...(after ? [startAfter(after)] : []),
        limit(PUBLIC_PAGE_SIZE),
      )
      let confirmed = false
      return onSnapshot(
        query(collection(db, 'personalLists'), ...constraints),
        { includeMetadataChanges: true },
        (s) => {
          if (s.metadata.hasPendingWrites) return
          if (s.metadata.fromCache) {
            if (confirmed) fail({ code: 'unavailable' })
            return
          }
          confirmed = true
          try {
            change(s.docs.map((d) => decodePersonalList(d.id, d.data())))
          } catch (e) {
            fail(e)
          }
        },
        fail,
      )
    },
    watch(id: string, change: (list: PersonalList | null) => void, fail: (e: unknown) => void) {
      let confirmed = false
      return onSnapshot(
        ref(id),
        { includeMetadataChanges: true },
        (s) => {
          if (s.metadata.hasPendingWrites) return
          if (s.metadata.fromCache) {
            if (confirmed) fail({ code: 'unavailable' })
            return
          }
          confirmed = true
          try {
            change(s.exists() ? decodePersonalList(s.id, s.data()) : null)
          } catch (e) {
            fail(e)
          }
        },
        fail,
      )
    },
    async items(id: string) {
      const result = await onlineRead(
        getDocsFromServer(query(collection(ref(id), 'places'), limit(50))),
      )
      return result.docs.map((d) => decodePublicItem(d.id, d.data()))
    },
    async read(id: string) {
      const result = await onlineRead(getDocFromServer(ref(id)))
      return result.exists() ? decodePersonalList(result.id, result.data()) : null
    },
    own(uid: string, change: (lists: PersonalList[]) => void, fail: (e: unknown) => void) {
      return onSnapshot(
        query(
          collection(db, 'personalLists'),
          where('ownerId', '==', uid),
          where('visibility', 'in', ['private', 'public']),
          limit(3),
        ),
        { includeMetadataChanges: true },
        (s) => {
          if (s.metadata.fromCache || s.metadata.hasPendingWrites) return
          try {
            change(s.docs.map((d) => decodePersonalList(d.id, d.data())))
          } catch (e) {
            fail(e)
          }
        },
        fail,
      )
    },
    relations(
      uid: string,
      kind: 'bookmarks' | 'likes',
      change: (ids: string[]) => void,
      fail: (e: unknown) => void,
    ) {
      return onSnapshot(
        collection(db, 'listProfiles', uid, kind),
        { includeMetadataChanges: true },
        (s) => {
          if (!s.metadata.fromCache && !s.metadata.hasPendingWrites) change(s.docs.map((d) => d.id))
        },
        fail,
      )
    },
    async setRelation(uid: string, kind: 'bookmarks' | 'likes', id: string, enabled: boolean) {
      // Set a desired state, rather than toggle inside a retryable transaction.
      await runTransaction(db, async (tx) => {
        const target = relation(uid, kind, id)
        const existing = await tx.get(target)
        if (enabled) {
          const list = await tx.get(ref(id))
          if (!list.exists() || list.data().visibility !== 'public')
            throw new DraftConflict('現在表示できません。')
          if (list.data().ownerId === uid)
            throw new DraftConflict('自分のリストは保存・いいねできません。')
          if (!existing.exists()) tx.set(target, { createdAt: serverTimestamp() })
        } else if (existing.exists()) tx.delete(target)
      })
    },
    async create(uid: string, input: ListFields) {
      const fields = cleanListFields(input),
        id = randomHex(16)
      await runTransaction(db, async (tx) => {
        const slots = await Promise.all(personalSlots.map((slot) => tx.get(slotRef(uid, slot))))
        const free = slots.find((s) => !s.exists())
        if (!free)
          throw new DraftConflict('個人リストは3つまでです。不要なリストを削除してください。')
        tx.set(ref(id), {
          ...fields,
          schemaVersion: 1,
          ownerId: uid,
          slot: free.id,
          visibility: 'private',
          itemCount: 0,
          changedPlace: '',
          revision: 1,
          searchTokens: listSearchTokens(fields.title, fields.tags),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        })
        tx.set(free.ref, { listId: id })
      })
      return id
    },
    async edit(
      uid: string,
      expected: PersonalList,
      input: ListFields,
      visibility = expected.visibility,
    ) {
      const fields = cleanListFields(input)
      await runTransaction(db, async (tx) => {
        const s = await tx.get(ref(expected.id))
        if (!s.exists()) throw new DraftConflict('現在表示できません。')
        const current = decodePersonalList(s.id, s.data())
        check(current, expected, uid)
        tx.update(s.ref, {
          ...fields,
          visibility,
          searchTokens: listSearchTokens(fields.title, fields.tags),
          revision: current.revision + 1,
          updatedAt: serverTimestamp(),
        })
      })
    },
    async place(
      uid: string,
      expected: PersonalList,
      candidate: Candidate,
      introduction: string,
      remove = false,
    ) {
      const id = await candidateId(candidate)
      introduction = sharedText(introduction, 300, true)
      await runTransaction(db, async (tx) => {
        const s = await tx.get(ref(expected.id)),
          itemRef = doc(ref(expected.id), 'places', id)
        const item = await tx.get(itemRef)
        if (!s.exists()) throw new DraftConflict('現在表示できません。')
        const current = decodePersonalList(s.id, s.data())
        check(current, expected, uid)
        const itemCount =
          current.itemCount + (remove ? (item.exists() ? -1 : 0) : item.exists() ? 0 : 1)
        if (itemCount > 50) throw new DraftConflict('1リストの場所は50件までです。')
        if (remove) tx.delete(itemRef)
        else tx.set(itemRef, { candidate, introduction })
        tx.update(s.ref, {
          itemCount,
          changedPlace: id,
          revision: current.revision + 1,
          updatedAt: serverTimestamp(),
        })
      })
    },
    async remove(uid: string, expected: PersonalList) {
      // The parent revision guards this item snapshot against concurrent edits. Delete all
      // places with the visibility change, leaving only a content-free, non-reusable ID.
      const items = await onlineRead(
        getDocsFromServer(query(collection(ref(expected.id), 'places'), limit(50))),
      )
      await runTransaction(db, async (tx) => {
        const s = await tx.get(ref(expected.id))
        if (!s.exists()) return
        const current = decodePersonalList(s.id, s.data())
        check(current, expected, uid)
        tx.update(s.ref, {
          visibility: 'deleted',
          title: '削除済み',
          tags: '',
          description: '',
          authorName: '',
          area: '',
          searchTokens: [],
          revision: current.revision + 1,
          updatedAt: serverTimestamp(),
        })
        items.docs.forEach((item) => tx.delete(item.ref))
        tx.delete(slotRef(uid, current.slot))
      })
    },
  }
}
export type PublicListsRepository = ReturnType<typeof publicListsRepository>
export type ListDetail = { list: PersonalList; items: PublicItem[] }
