export const PLACE_LOOKUP_PURPOSE = 'place-lookup' as const
export const PLACE_LOOKUP_REGION = '日本全国'
export const PLACE_LOOKUP_LIMIT = 5

/** A named place lookup never inherits the user's origin, interests or driving range. */
export function placeLookupQuery(name: unknown) {
  if (
    typeof name !== 'string' ||
    !name.trim() ||
    name.trim().length > 80 ||
    /[\u0000-\u001f\u007f]/u.test(name)
  )
    throw new Error('場所の名前を1〜80文字で入力してください。')
  return { purpose: PLACE_LOOKUP_PURPOSE, region: PLACE_LOOKUP_REGION, theme: name.trim() }
}
