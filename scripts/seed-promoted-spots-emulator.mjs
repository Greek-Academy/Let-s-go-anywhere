import { readFile } from 'node:fs/promises'

// Fixed loopback endpoints and demo project only. Never accept a production URL or credential.
const auth = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/'
const firestore =
  'http://127.0.0.1:8086/v1/projects/demo-driveplus/databases/(default)/documents/promotedSpots/'
const email = 'spot-admin@example.test'
const password = 'Demo-spots-only-123!'
async function request(url, data, method = 'POST', owner = false) {
  const response = await fetch(url, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(owner ? { Authorization: 'Bearer owner' } : {}),
    },
    body: JSON.stringify(data),
    signal: AbortSignal.timeout(10000),
  })
  const value = await response.json()
  if (!response.ok) throw new Error(value.error?.message ?? 'Emulator request failed')
  return value
}
try {
  let user
  try {
    user = await request(`${auth}accounts:signUp?key=demo`, {
      email,
      password,
      returnSecureToken: true,
    })
  } catch (e) {
    if (e.message !== 'EMAIL_EXISTS') throw e
    user = await request(`${auth}accounts:signInWithPassword?key=demo`, {
      email,
      password,
      returnSecureToken: true,
    })
  }
  await request(
    `${auth}accounts:update?key=demo`,
    {
      localId: user.localId,
      emailVerified: true,
      customAttributes: JSON.stringify({ spotAdmin: true }),
    },
    'POST',
    true,
  )
  const image =
    'data:image/jpeg;base64,' +
    (await readFile(new URL('../public/images/coast.jpg', import.meta.url))).toString('base64')
  const now = new Date().toISOString()
  for (const [id, name, published, lat, lng] of [
    ['demoPublishedSpot001', '湖畔の新しい施設（サンプル）', true, 35.5, 135.76],
    ['demoPrivateSpot00001', '準備中の施設（非公開サンプル）', false, 35.5, 135.76],
    ['demoFarawaySpot00001', '遠くの施設（範囲外サンプル）', true, 43.06, 141.35],
  ]) {
    const data = {
      name,
      published,
      lat,
      lng,
      area: 'サンプル地域',
      address: '動作確認用の架空の所在地',
      summary:
        '新しい施設を紹介する架空サンプルです。写真は風景のイメージで、この施設の写真ではありません。',
      officialUrl: 'https://example.com/spot',
      image,
      imageCredit: '同梱の風景イメージ。出典・利用条件は docs/ASSETS.md',
      sponsored: true,
      targetActivities: ['おいしいものを食べたい', 'カフェでゆっくりしたい'],
      startsOn: '',
      endsOn: '',
      revision: 1,
    }
    const fields = Object.fromEntries(
      Object.entries(data).map(([key, value]) => [
        key,
        Array.isArray(value)
          ? { arrayValue: { values: value.map((stringValue) => ({ stringValue })) } }
          : typeof value === 'boolean'
            ? { booleanValue: value }
            : typeof value === 'number'
              ? Number.isInteger(value)
                ? { integerValue: String(value) }
                : { doubleValue: value }
              : { stringValue: value },
      ]),
    )
    fields.createdAt = { timestampValue: now }
    fields.updatedAt = { timestampValue: now }
    await request(firestore + id, { fields }, 'PATCH', true)
  }
  console.log(
    `ローカルのサンプルを用意しました。\n管理画面: http://127.0.0.1:5192/#/admin/spots\nメール: ${email}\nパスワード: ${password}\n「見つける」で京都駅を出発地に選び、「気分から選ぶ」で「カフェでゆっくりしたい」を選んで検索すると、公開サンプルだけが表示されます。`,
  )
} catch (e) {
  console.error(
    'ローカルの Auth / Firestore Emulator を demo-driveplus で起動してください。' +
      '\n' +
      e.message,
  )
  process.exitCode = 1
}
