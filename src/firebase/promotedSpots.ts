import { getIdTokenResult } from 'firebase/auth'
import {
  collection,
  doc,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  where,
} from 'firebase/firestore'
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore'
import { decodePromotedSpotInput } from '../domain/promotedSpots'
import type { PromotedSpot, PromotedSpotInput } from '../domain/promotedSpots'
import { DraftConflict, getFirebaseClient } from './client'

const collectionName = 'promotedSpots'
export async function requireSpotAdmin() {
  const { auth } = getFirebaseClient()
  const user = auth.currentUser
  if (
    !user ||
    (await getIdTokenResult(user, true)).claims.spotAdmin !== true ||
    !user.emailVerified ||
    auth.currentUser?.uid !== user.uid
  )
    throw new Error('スポット管理者の権限が必要です。')
  return user.uid
}
function decode(snapshot: QueryDocumentSnapshot<DocumentData>): PromotedSpot {
  const { revision, createdAt, updatedAt, ...input } = snapshot.data()
  if (!Number.isSafeInteger(revision) || revision < 1 || !createdAt?.toDate || !updatedAt?.toDate)
    throw new Error('掲載情報の形式を確認できません。')
  return {
    // Existing listings remain editable; no targets means no search placement until configured.
    ...decodePromotedSpotInput({ targetActivities: [], ...input }),
    id: snapshot.id,
    revision,
    updatedAt: updatedAt.toDate().toISOString(),
  }
}
export function watchPromotedSpots(
  admin: boolean,
  receive: (spots: PromotedSpot[], fromCache: boolean) => void,
  fail: (error: unknown) => void,
) {
  const ref = collection(getFirebaseClient().db, collectionName)
  return onSnapshot(
    admin ? query(ref) : query(ref, where('published', '==', true)),
    { includeMetadataChanges: true },
    (snapshot) => {
      // Never continue showing an unpublished or changed listing from an offline cache.
      if (snapshot.metadata.fromCache) {
        receive([], true)
        return
      }
      try {
        receive(snapshot.docs.map(decode), false)
      } catch (e) {
        fail(e)
      }
    },
    fail,
  )
}
export async function savePromotedSpot(input: PromotedSpotInput, previous?: PromotedSpot) {
  const value = decodePromotedSpotInput(input)
  if (value.published && !value.targetActivities.length)
    throw new Error('公開するには、表示対象の気分を1つ以上選んでください。')
  const uid = await requireSpotAdmin()
  const { auth, db } = getFirebaseClient()
  const ref = previous ? doc(db, collectionName, previous.id) : doc(collection(db, collectionName))
  await runTransaction(db, async (transaction) => {
    if (auth.currentUser?.uid !== uid) throw new Error('ログインし直してください。')
    const current = await transaction.get(ref)
    if (previous && (!current.exists() || current.data().revision !== previous.revision))
      throw new DraftConflict(
        'ほかの画面で更新されました。入力内容を控え、一覧から最新の情報を開き直してください。',
      )
    if (!previous && current.exists()) throw new Error('保存先を作り直してください。')
    transaction.set(ref, {
      ...value,
      revision: (previous?.revision ?? 0) + 1,
      createdAt: current.exists() ? current.data().createdAt : serverTimestamp(),
      updatedAt: serverTimestamp(),
    })
  })
}
