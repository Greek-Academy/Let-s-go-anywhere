import {
  fetchLocationCandidates,
  locationQueryKey,
  LOCATION_CACHE_TTL,
} from '../saved-locations/service.mjs'
import { decodeLocationQuery } from '../../src/domain/placeLocation.ts'
import { filterSeasonalResult } from '../../src/domain/seasonalSearch.ts'
import { japanDate } from '../../src/domain/dates.ts'
import { withoutSearchCoordinates } from '../../src/domain/discoveryLocation.ts'
import { PLACE_LOOKUP_PURPOSE } from '../../src/domain/placeLookup.ts'
import { PREFERENCE_PURPOSE } from '../../src/domain/preferenceQuery.ts'
import { PilotError } from '../spot-research/core.mjs'
import { validateComparisonQuery } from '../spot-comparison/core.mjs'
import { compareRoutes, validateRouteQuery } from '../spot-comparison/route-comparison.mjs'
import { findDetailPhotos, validateDetailPhotoQuery } from '../spot-comparison/ratings.mjs'
import { findRestStops } from '../spot-comparison/rest-stops.mjs'
import { runComparison } from '../spot-comparison/providers.mjs'

const SEARCH_LEASE = 130_000
const TTL = 7 * 24 * 60 * 60 * 1000
const PROJECT = 'driveplus-fbc33'
const ORIGINS = new Set([
  'https://driveplus-fbc33.web.app',
  'https://driveplus-fbc33.firebaseapp.com',
  // Bundled Capacitor iOS app (default scheme/host), not a LAN development server.
  // Origin is only a CORS boundary: verified Firebase auth + invite are still required.
  'capacitor://localhost',
])
const PREFIX = '/api/spot-search/'
const codePattern = /^[A-Za-z0-9_-]{43}$/
const encoder = new TextEncoder()
const sha = async (value) =>
  [...new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(value)))]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
async function limitedJson(response, maximum) {
  if (Number(response.headers.get('content-length') ?? 0) > maximum)
    throw new PilotError('size', '受信データが大きすぎます。', 413)
  const reader = response.body?.getReader()
  if (!reader) throw new PilotError('body', '入力を確認してください。')
  let total = 0,
    value = ''
  const decoder = new TextDecoder()
  try {
    while (true) {
      const next = await reader.read()
      if (next.done) break
      total += next.value.byteLength
      if (total > maximum) throw new PilotError('size', '受信データが大きすぎます。', 413)
      value += decoder.decode(next.value, { stream: true })
    }
    return JSON.parse(value + decoder.decode())
  } catch (error) {
    await reader.cancel().catch(() => {})
    if (error instanceof PilotError) throw error
    throw new PilotError('json', '入力形式を確認してください。')
  } finally {
    reader.releaseLock()
  }
}

// The Auth REST endpoint verifies the token and account. Never trust a decoded JWT alone.
async function authenticate(request, env, fetcher, now) {
  const bearer = request.headers.get('Authorization') ?? ''
  if (!/^Bearer [A-Za-z0-9_.-]{20,4096}$/.test(bearer))
    throw new PilotError('auth', 'ログインしてから検索してください。', 401)
  const idToken = bearer.slice(7)
  let claims
  try {
    claims = JSON.parse(atob(idToken.split('.')[1].replaceAll('-', '+').replaceAll('_', '/')))
  } catch {
    throw new PilotError('auth', 'ログインし直してください。', 401)
  }
  if (
    claims.aud !== PROJECT ||
    claims.iss !== `https://securetoken.google.com/${PROJECT}` ||
    typeof claims.sub !== 'string' ||
    !claims.sub ||
    claims.sub.length > 128 ||
    !Number.isFinite(claims.exp) ||
    claims.exp * 1000 <= now ||
    !Number.isFinite(claims.auth_time) ||
    claims.auth_time * 1000 > now + 60_000
  )
    throw new PilotError('auth', 'ログインし直してください。', 401)
  const response = await fetcher(
    `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(env.FIREBASE_API_KEY)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ idToken }),
      redirect: 'manual',
      signal: AbortSignal.timeout(10_000),
    },
  )
  if (!response.ok)
    throw new PilotError(
      'auth',
      'ログイン状態を確認できません。もう一度ログインしてください。',
      401,
    )
  const account = (await limitedJson(response, 65_536)).users
  if (
    !Array.isArray(account) ||
    account.length !== 1 ||
    account[0].localId !== claims.sub ||
    account[0].disabled ||
    account[0].emailVerified !== true ||
    (account[0].validSince &&
      (!Number.isFinite(Number(account[0].validSince)) ||
        claims.auth_time < Number(account[0].validSince)))
  )
    throw new PilotError('auth', 'メール確認済みのアカウントでログインしてください。', 401)
  return sha(`${PROJECT}:${claims.sub}`)
}

export function createPublicSearch({ fetcher = fetch, now = Date.now } = {}) {
  return {
    async fetch(request, env) {
      const origin = request.headers.get('Origin') ?? ''
      const headers = {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'no-referrer',
        Vary: 'Origin',
        ...(ORIGINS.has(origin) ? { 'Access-Control-Allow-Origin': origin } : {}),
      }
      const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers })
      try {
        const url = new URL(request.url)
        if (!ORIGINS.has(origin))
          throw new PilotError('origin', 'この公開検証画面から利用してください。', 403)
        if (
          url.search ||
          ![
            'comparison-status',
            'comparison-result',
            'compare',
            'routes',
            'rest-stops',
            'detail-photos',
            'saved-location',
          ].some((p) => url.pathname === PREFIX + p)
        )
          throw new PilotError('path', 'ページが見つかりません。', 404)
        const gallery = url.pathname === PREFIX + 'detail-photos'
        const resting = url.pathname === PREFIX + 'rest-stops'
        const routing = resting || url.pathname === PREFIX + 'routes'
        const method =
          gallery ||
          routing ||
          url.pathname.endsWith('/compare') ||
          url.pathname.endsWith('/saved-location')
            ? 'POST'
            : 'GET'
        if (request.method === 'OPTIONS') {
          const asked = (request.headers.get('Access-Control-Request-Headers') ?? '')
            .toLowerCase()
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
          if (
            request.headers.get('Access-Control-Request-Method') !== method ||
            asked.some((h) => !['authorization', 'content-type', 'x-test-code'].includes(h))
          )
            throw new PilotError('cors', '許可されていないリクエストです。', 403)
          return new Response(null, {
            status: 204,
            headers: {
              ...headers,
              'Access-Control-Allow-Methods': method,
              'Access-Control-Allow-Headers': 'Authorization, Content-Type, X-Test-Code',
              'Access-Control-Max-Age': '600',
            },
          })
        }
        if (request.method !== method)
          throw new PilotError('method', '許可されていない操作です。', 405)
        if (!env.DB || !env.FIREBASE_API_KEY || !codePattern.test(env.TESTER_CODE ?? ''))
          throw new PilotError('config', '公開検索の接続準備中です。', 503)
        const code = request.headers.get('X-Test-Code') ?? ''
        if (!codePattern.test(code) || (await sha(code)) !== (await sha(env.TESTER_CODE)))
          throw new PilotError('invite', '参加コードを確認してください。', 403)
        const time = now()
        const owner = await authenticate(request, env, fetcher, time)
        if (url.pathname.endsWith('/saved-location')) {
          // Deployment is opt-in: choose and operate a provider before enabling location lookup.
          if (!env.SAVED_LOCATION_ENDPOINT)
            throw new PilotError(
              'config',
              'この公開版の位置検索は準備中です。登録済みの位置は利用できます。',
              503,
            )
          if (!request.headers.get('Content-Type')?.startsWith('application/json'))
            throw new PilotError('type', '入力形式を確認してください。', 415)
          let query
          try {
            query = decodeLocationQuery(await limitedJson(request, 2048))
          } catch {
            throw new PilotError('input', '施設名と所在地を確認してください。', 400)
          }
          const cacheKey = await sha(env.SAVED_LOCATION_ENDPOINT + locationQueryKey(query))
          const cached = await env.DB.prepare(
            'SELECT created_at, result FROM saved_location_cache WHERE cache_key = ?',
          )
            .bind(cacheKey)
            .first()
          if (!query.refresh && cached && time - cached.created_at < LOCATION_CACHE_TTL)
            return json(JSON.parse(cached.result))
          const lease = crypto.randomUUID()
          const reserved = await env.DB.prepare(
            `INSERT INTO saved_location_gate (id, lease, next_at) VALUES (1, ?, ?)
            ON CONFLICT(id) DO UPDATE SET lease = excluded.lease, next_at = excluded.next_at
            WHERE saved_location_gate.next_at <= ? RETURNING lease`,
          )
            .bind(lease, time + 20000, time)
            .first()
          if (!reserved)
            throw new PilotError(
              'busy',
              '位置検索が混み合っています。少し待って再検索してください。',
              429,
            )
          try {
            const result = await fetchLocationCandidates(query, {
              endpoint: env.SAVED_LOCATION_ENDPOINT,
              fetcher,
              now,
            })
            await env.DB.prepare(
              'INSERT OR REPLACE INTO saved_location_cache (cache_key, created_at, result) VALUES (?, ?, ?)',
            )
              .bind(cacheKey, now(), JSON.stringify(result))
              .run()
            return json(result)
          } finally {
            await env.DB.prepare(
              'UPDATE saved_location_gate SET next_at = ? WHERE id = 1 AND lease = ?',
            )
              .bind(now() + 1100, lease)
              .run()
          }
        }
        await env.DB.prepare(
          'UPDATE attempts SET result = NULL WHERE result IS NOT NULL AND result_created_at <= ?',
        )
          .bind(time - TTL)
          .run()
        const attempt = await env.DB.prepare(
          'SELECT created_at, state, result, attempt_count FROM attempts WHERE owner = ?',
        )
          .bind(owner)
          .first()
        if (url.pathname.endsWith('/comparison-status')) {
          return json({
            kind: 'comparison',
            demo: false,
            configured: Boolean(env.OPENAI_API_KEY && env.ANTHROPIC_API_KEY),
            enabled: env.SEARCH_ENABLED === 'true',
            busy: attempt?.state === 'reserved' && time - attempt.created_at < SEARCH_LEASE,
            maxAttempts: null,
            attemptCount: attempt?.attempt_count ?? 0,
            attempts: attempt ? [{ state: attempt.state }] : [],
            globalRemaining: null,
            hasResult: Boolean(attempt?.result),
          })
        }
        if (url.pathname.endsWith('/comparison-result'))
          return json(
            attempt?.result
              ? filterSeasonalResult(JSON.parse(attempt.result), japanDate(new Date(time)))
              : null,
          )
        if (
          env.SEARCH_ENABLED !== 'true' ||
          (gallery
            ? !env.GOOGLE_PLACES_API_KEY
            : routing
              ? !env.GOOGLE_ROUTES_API_KEY || (resting && !env.GOOGLE_PLACES_API_KEY)
              : !env.OPENAI_API_KEY || !env.ANTHROPIC_API_KEY)
        )
          throw new PilotError(
            'disabled',
            '新しい検索は現在停止しています。前回の結果は開けます。',
            503,
          )
        if (!request.headers.get('Content-Type')?.startsWith('application/json'))
          throw new PilotError('type', '入力形式を確認してください。', 415)
        const input = await limitedJson(request, 2048)
        const query = gallery
          ? validateDetailPhotoQuery(input)
          : routing
            ? validateRouteQuery(input)
            : validateComparisonQuery(input)
        // Count usage and atomically acquire one in-flight request per account; no lifetime cap.
        // Keep the last restorable result and its original expiry while the new request runs.
        const reserved = await env.DB.prepare(
          `INSERT INTO attempts (owner, request_id, created_at, state, attempt_count)
          VALUES (?, ?, ?, 'reserved', 1)
          ON CONFLICT(owner) DO UPDATE SET
            request_id = excluded.request_id, created_at = excluded.created_at,
            state = 'reserved', attempt_count = attempts.attempt_count + 1
          WHERE attempts.state != 'reserved' OR attempts.created_at <= ?
          RETURNING request_id`,
        )
          .bind(owner, crypto.randomUUID(), time, time - SEARCH_LEASE)
          .first()
        if (!reserved) {
          throw new PilotError('busy', '別の検索を実行中です。完了してから操作してください。', 409)
        }
        if (routing || gallery) {
          try {
            const content = gallery
              ? await findDetailPhotos(query, {
                  apiKey: env.GOOGLE_PLACES_API_KEY,
                  fetcher,
                  signal: request.signal,
                })
              : resting
                ? await findRestStops(query, {
                    routesApiKey: env.GOOGLE_ROUTES_API_KEY,
                    placesApiKey: env.GOOGLE_PLACES_API_KEY,
                    fetcher,
                    now,
                    signal: request.signal,
                  })
                : await compareRoutes(query, {
                    apiKey: env.GOOGLE_ROUTES_API_KEY,
                    fetcher,
                    now,
                  })
            await env.DB.prepare(
              "UPDATE attempts SET state = 'completed' WHERE owner = ? AND request_id = ?",
            )
              .bind(owner, reserved.request_id)
              .run()
            return json(content)
          } catch (error) {
            await env.DB.prepare(
              "UPDATE attempts SET state = 'failed' WHERE owner = ? AND request_id = ?",
            )
              .bind(owner, reserved.request_id)
              .run()
            throw error
          }
        }
        let result
        try {
          result = await runComparison({
            query,
            now: new Date(time),
            apiKey: env.OPENAI_API_KEY,
            anthropicApiKey: env.ANTHROPIC_API_KEY,
            routesApiKey: env.GOOGLE_ROUTES_API_KEY,
            fetcher: async (...args) => {
              const response = await fetcher(...args)
              return {
                ok: response.ok,
                status: response.status,
                json: () => limitedJson(response, 1_048_576),
              }
            },
          })
        } catch {
          await env.DB.prepare(
            "UPDATE attempts SET state = 'failed' WHERE owner = ? AND request_id = ?",
          )
            .bind(owner, reserved.request_id)
            .run()
          throw new PilotError(
            'failed',
            '検索を完了できませんでした。料金が発生する場合があります。自動の再検索はしません。',
            502,
          )
        }
        const state = result.reports.every((r) => r.state === 'completed') ? 'completed' : 'failed'
        // A personal lookup must not replace the last restorable discovery search.
        const rememberResult =
          result.spots.length > 0 &&
          ![PLACE_LOOKUP_PURPOSE, PREFERENCE_PURPOSE].includes(query.purpose)
        await env.DB.prepare(
          `UPDATE attempts SET state = ?,
           result = CASE WHEN ? THEN ? ELSE result END,
           result_created_at = CASE WHEN ? THEN ? ELSE result_created_at END
           WHERE owner = ? AND request_id = ?`,
        )
          .bind(
            state,
            rememberResult ? 1 : 0,
            JSON.stringify(withoutSearchCoordinates(result)),
            rememberResult ? 1 : 0,
            time,
            owner,
            reserved.request_id,
          )
          .run()
        return json(result)
      } catch (error) {
        return json(
          {
            error:
              error instanceof PilotError
                ? error.message
                : '処理を確認できませんでした。再検索せず、前回の結果を確認してください。',
          },
          error instanceof PilotError ? error.status : 503,
        )
      }
    },
    async scheduled(_event, env) {
      if (env.SAVED_LOCATION_ENDPOINT)
        await env.DB.prepare('DELETE FROM saved_location_cache WHERE created_at <= ?')
          .bind(now() - LOCATION_CACHE_TTL)
          .run()
      await env.DB.prepare(
        'UPDATE attempts SET result = NULL WHERE result IS NOT NULL AND result_created_at <= ?',
      )
        .bind(now() - TTL)
        .run()
    },
  }
}
export default createPublicSearch()
