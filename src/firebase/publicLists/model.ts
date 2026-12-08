import { Timestamp } from 'firebase/firestore'
import type { Candidate } from '../../sharing/model'
import { checkCandidateFields } from '../../sharing/codec'
import { sharedText, validateCandidate } from '../../sharing/domain'

export interface ListFields {
  title: string
  tags: string
  description: string
  authorName: string
  area: string
}
export interface PersonalList extends ListFields {
  id: string
  ownerId: string
  slot: string
  visibility: 'private' | 'public' | 'deleted'
  itemCount: number
  revision: number
  searchTokens: string[]
}
export interface PublicItem {
  id: string
  candidate: Candidate
  introduction: string
}
export const personalSlots = ['1', '2', '3']
export const normalizeListSearch = (s: string) => s.normalize('NFKC').toLocaleLowerCase('ja').trim()
export function listSearchTokens(title: string, tags: string) {
  const tokens = new Set<string>()
  for (const text of [title, ...tags.split(/[,、\s]+/)]) {
    const chars = Array.from(normalizeListSearch(text))
    for (let i = 0; i < chars.length; i++)
      for (let size = 1; size <= 3 && i + size <= chars.length; size++)
        tokens.add(chars.slice(i, i + size).join(''))
  }
  return [...tokens]
}
export function matchesList(list: ListFields, term: string) {
  const value = normalizeListSearch(term)
  return [list.title, ...list.tags.split(/[,、\s]+/)].some((s) =>
    normalizeListSearch(s).includes(value),
  )
}
export function cleanListFields(fields: ListFields): ListFields {
  return {
    title: sharedText(fields.title, 60),
    tags: sharedText(fields.tags, 100, true),
    description: sharedText(fields.description, 600, true),
    authorName: sharedText(fields.authorName, 30),
    area: sharedText(fields.area, 100),
  }
}
export function decodePersonalList(id: string, raw: unknown): PersonalList {
  const d = raw as PersonalList & {
    schemaVersion: number
    createdAt: Timestamp
    updatedAt: Timestamp
  }
  if (
    !d ||
    d.schemaVersion !== 1 ||
    !/^[a-f0-9]{32}$/.test(id) ||
    typeof d.ownerId !== 'string' ||
    !personalSlots.includes(d.slot) ||
    !['private', 'public', 'deleted'].includes(d.visibility) ||
    !Number.isInteger(d.itemCount) ||
    d.itemCount < 0 ||
    d.itemCount > 50 ||
    !Number.isInteger(d.revision) ||
    d.revision < 1 ||
    !Array.isArray(d.searchTokens) ||
    d.searchTokens.length > 480 ||
    !d.searchTokens.every((t) => typeof t === 'string') ||
    !(d.createdAt instanceof Timestamp) ||
    !(d.updatedAt instanceof Timestamp)
  )
    throw new Error('リストの形式を確認できません。')
  return { ...d, ...cleanListFields(d), id }
}
export function decodePublicItem(id: string, raw: unknown): PublicItem {
  const d = raw as PublicItem
  checkCandidateFields(d.candidate)
  validateCandidate(d.candidate)
  return { id, candidate: d.candidate, introduction: sharedText(d.introduction, 300, true) }
}
