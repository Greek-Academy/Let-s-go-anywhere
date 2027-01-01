import { collection, doc, onSnapshot, runTransaction, serverTimestamp } from 'firebase/firestore'
import type { Firestore } from 'firebase/firestore'
import { decodeValue, valueKey } from './model'
import type { PersonalChange, PersonalRecord } from './model'

export class SyncConflict extends Error {
  constructor() {
    super('別の端末で同じ記録が変更されました。内容を確認して選んでください。')
  }
}
export async function documentKey(key: string) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key)))]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}
export function personalRepository(db: Firestore, uid: string) {
  const ref = collection(db, 'personalSync', uid, 'records')
  return {
    watch(next: (records: Record<string, PersonalRecord>) => void, fail: (error: unknown) => void) {
      return onSnapshot(
        ref,
        { includeMetadataChanges: true },
        (snap) => {
          if (snap.metadata.fromCache || snap.metadata.hasPendingWrites) return
          try {
            const records: Record<string, PersonalRecord> = {}
            for (const d of snap.docs) {
              const r = d.data()
              if (
                r.schemaVersion !== 1 ||
                typeof r.key !== 'string' ||
                !Number.isInteger(r.revision) ||
                r.revision < 1
              )
                throw new Error('同期データを読み取れません。')
              const value = r.value === null ? null : decodeValue(r.value)
              if (value && valueKey(value) !== r.key) throw new Error('同期のキーが一致しません。')
              records[r.key] = { revision: r.revision, mutationId: r.mutationId, value }
            }
            next(records)
          } catch (error) {
            fail(error)
          }
        },
        fail,
      )
    },
    async apply(change: PersonalChange, active: () => boolean): Promise<PersonalRecord> {
      const target = doc(ref, await documentKey(change.key))
      return runTransaction(db, async (transaction) => {
        if (!active()) throw new Error('アカウントが変更されました。')
        const snapshot = await transaction.get(target)
        const previous = snapshot.exists() ? (snapshot.data() as PersonalRecord) : null
        if (previous?.mutationId === change.id) return previous
        if (
          change.predecessor
            ? previous?.mutationId !== change.predecessor
            : (previous?.revision ?? 0) !== change.revision
        )
          throw new SyncConflict()
        const next = {
          revision: (previous?.revision ?? 0) + 1,
          mutationId: change.id,
          value: change.value,
        }
        if (!active()) throw new Error('アカウントが変更されました。')
        transaction.set(target, {
          ...next,
          schemaVersion: 1,
          key: change.key,
          updatedAt: serverTimestamp(),
        })
        return next
      })
    },
  }
}
