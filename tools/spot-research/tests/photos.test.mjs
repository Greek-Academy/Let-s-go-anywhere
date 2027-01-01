import test from 'node:test'
import assert from 'node:assert/strict'
import { addPlaceRatings } from '../../spot-comparison/ratings.mjs'
import { decodeSearchPlacePhoto } from '../../../src/domain/placePhoto.ts'
import { withoutDriveTravel } from '../../../src/domain/driveSearch.ts'
import { withoutSearchCoordinates } from '../../../src/domain/discoveryLocation.ts'

const spot = { name: '架空の森公園', area: '長野県松本市' }
const imageUrl = 'https://lh3.googleusercontent.com/fixture-photo'
function place() {
  return {
    id: 'ChIJ_photo_fixture',
    displayName: { text: spot.name },
    addressComponents: [
      { shortText: 'JP', types: ['country'] },
      { longText: '長野県', types: ['administrative_area_level_1'] },
      { longText: '松本市', types: ['locality'] },
    ],
    rating: 4.3,
    userRatingCount: 128,
    googleMapsUri: 'https://maps.google.com/?cid=123',
    photos: [
      {
        name: 'places/ChIJ_photo_fixture/photos/fixture',
        googleMapsUri: 'https://www.google.com/maps/photoviewer?photo=fixture',
        authorAttributions: [
          { displayName: 'テスト撮影者', uri: 'https://www.google.com/maps/contrib/123' },
        ],
      },
    ],
  }
}

test('one photo per matched place, with attribution; no rating is required and neither is persisted', async () => {
  for (const rating of [4.3, undefined]) {
    const p = { ...place(), rating }
    let calls = 0
    const result = await addPlaceRatings([spot], {
      apiKey: 'secret',
      fetcher: async (url, options) => {
        calls++
        assert.equal(options.headers['X-Goog-Api-Key'], 'secret')
        assert.equal(options.redirect, 'error')
        if (calls === 1) return Response.json({ places: [p] })
        assert.equal(
          url,
          `https://places.googleapis.com/v1/${p.photos[0].name}/media?maxWidthPx=960&skipHttpRedirect=true`,
        )
        return Response.json({ photoUri: imageUrl })
      },
    })
    assert.equal(calls, 2)
    assert.equal(result.usage.photoAttempted, 1)
    assert.equal(result.usage.photoMatched, 1)
    const photographed = result.spots[0]
    assert.equal(photographed.googlePhoto.imageUrl, imageUrl)
    assert.equal(photographed.googlePhoto.authors[0].name, 'テスト撮影者')
    assert.deepEqual(withoutDriveTravel(photographed), spot)
    assert.deepEqual(
      withoutSearchCoordinates({ query: { region: '長野県', theme: '公園' }, spots: result.spots })
        .spots,
      [spot],
    )
    assert.equal(
      decodeSearchPlacePhoto(
        photographed.googlePhoto,
        Date.parse(photographed.googlePhoto.expiresAt),
      ),
      undefined,
    )
    assert.ok(!JSON.stringify(result).includes('secret'))
  }
})

test('never fetch photos for ambiguous places, mismatched names/areas or invalid references/attributions', async () => {
  const badName = place()
  badName.displayName.text += '支店'
  const badArea = place()
  badArea.addressComponents[2].longText = '長野市'
  const badReference = place()
  badReference.photos[0].name = 'places/other_place/photos/fixture'
  const badSource = place()
  badSource.photos[0].googleMapsUri = 'https://example.com/'
  const badAuthor = place()
  badAuthor.photos[0].authorAttributions[0].uri = 'javascript:alert(1)'
  for (const places of [
    [place(), place()],
    [badName],
    [badArea],
    [badReference],
    [badSource],
    [badAuthor],
    [{ ...place(), photos: [] }],
  ]) {
    let calls = 0
    const r = await addPlaceRatings([spot], {
      apiKey: 'secret',
      fetcher: async () => {
        calls++
        return Response.json({ places })
      },
    })
    assert.equal(calls, 1)
    assert.equal(r.spots[0].googlePhoto, undefined)
  }
})

test('photo failures preserve successful ratings, have no retries and share a bounded deadline', async () => {
  for (const media of [
    async () => Response.json({}, { status: 403 }),
    async () => Response.json({ photoUri: 'https://evil.example/photo' }),
    async () => new Response('x'.repeat(256001)),
    async () => new Promise(() => {}),
  ]) {
    let calls = 0
    const started = Date.now()
    const r = await addPlaceRatings([spot], {
      apiKey: 'secret',
      timeoutMs: 30,
      fetcher: async () => {
        calls++
        return calls === 1 ? Response.json({ places: [place()] }) : media()
      },
    })
    assert.equal(calls, 2)
    assert.equal(r.spots[0].googleRating.rating, 4.3)
    assert.equal(r.spots[0].googlePhoto, undefined)
    assert.equal(r.usage.photoFailed, 1)
    assert.ok(Date.now() - started < 1000)
  }
})

test('at most ten photo calls, and none for demos/missing keys; injected photos are stripped', async () => {
  const spots = Array.from({ length: 15 }, () => ({ ...spot, googlePhoto: { imageUrl } }))
  let calls = 0
  const fetcher = async (url) => {
    calls++
    return Response.json(
      url.endsWith(':searchText') ? { places: [place()] } : { photoUri: imageUrl },
    )
  }
  for (const options of [{}, { apiKey: 'secret', demo: true }]) {
    const r = await addPlaceRatings(spots, { ...options, fetcher })
    assert.equal(calls, 0)
    assert.ok(r.spots.every((s) => !s.googlePhoto))
  }
  const r = await addPlaceRatings(spots, { apiKey: 'secret', fetcher })
  assert.equal(calls, 20)
  assert.equal(r.usage.photoAttempted, 10)
  assert.equal(r.usage.photoMatched, 10)
  assert.equal(r.usage.skipped, 5)
})
