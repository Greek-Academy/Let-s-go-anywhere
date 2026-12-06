export const preferenceGroups = [
  { key: 'food', label: 'ご飯・カフェ' },
  { key: 'places', label: 'お出かけスポット' },
] as const

const foodTags = new Set(['カフェ', 'コーヒー', 'スイーツ', '和食', '洋食', 'グルメ'])
const placeTags = new Set(['自然', '景色', 'アート'])

/** Use the place's supplied characteristics, never private annotations or name guesses. */
export function preferenceGroup(spot: { tags?: readonly string[] }) {
  if (spot.tags?.some((tag) => foodTags.has(tag))) return 'food'
  if (spot.tags?.some((tag) => placeTags.has(tag))) return 'places'
  return null
}

/** Only choose from already eligible candidates; unfilled slots are never backfilled. */
export function balancePreferenceCandidates<T extends { tags?: readonly string[] }>(
  candidates: T[],
  perGroup = 3,
): T[] {
  const groups = preferenceGroups.map(({ key }) =>
    candidates.filter((spot) => preferenceGroup(spot) === key).slice(0, perGroup),
  )
  return Array.from({ length: perGroup }, (_, index) =>
    groups.flatMap((group) => (group[index] ? [group[index]] : [])),
  ).flat()
}
