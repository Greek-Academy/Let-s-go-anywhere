import { filterSeasonalResult, preferCurrentSeasons } from '../../src/domain/seasonalSearch.ts'
import { samePlace } from '../../src/domain/placeIdentity.ts'
import { japanDate } from '../../src/domain/dates.ts'
import { addPlaceRatings } from './ratings.mjs'
import { PilotError } from '../spot-research/core.mjs'
import {
  MODELS,
  buildComparisonRequest,
  buildGeminiExtractionRequest,
  buildGeminiEvidenceRequest,
  comparisonUsage,
  parseComparisonResponse,
  combineCandidates,
  searchProviders,
} from './core.mjs'
import { searchBrave, braveEvidence } from './brave.mjs'
import { comparisonSample } from './sample.mjs'
import { addDrivingTimes } from './routes.mjs'
import { providerCandidateLimits } from '../../src/domain/searchLimits.ts'
import { PLACE_LOOKUP_PURPOSE } from '../../src/domain/placeLookup.ts'

// Keep diagnostics useful without copying upstream messages, URLs, keys or coordinates.
function failureDetails(error, source) {
  if (error instanceof PilotError) return { error: error.message, errorCode: error.code }
  const networkCodes = new Set([
    'ENOTFOUND',
    'EAI_AGAIN',
    'ECONNREFUSED',
    'ECONNRESET',
    'ENETUNREACH',
    'EHOSTUNREACH',
    'ETIMEDOUT',
    'UND_ERR_CONNECT_TIMEOUT',
    'UND_ERR_SOCKET',
    'CERT_HAS_EXPIRED',
    'UNABLE_TO_VERIFY_LEAF_SIGNATURE',
  ])
  const causes = Array.isArray(error?.cause?.errors) ? error.cause.errors : []
  const code = [error?.code, error?.cause?.code, ...causes.map((e) => e?.code)].find((value) =>
    networkCodes.has(value),
  )
  if (error?.name === 'TimeoutError' || error?.name === 'AbortError')
    return {
      error: `${source}から時間内に応答が届きませんでした。時間をおいて、もう一度お試しください。`,
      errorCode: 'timeout',
    }
  if (code || (error instanceof TypeError && error.message === 'fetch failed'))
    return {
      error: `${source}に接続できませんでした。インターネット接続を確認して、もう一度お試しください。`,
      errorCode: code ?? 'network',
    }
  if (error instanceof SyntaxError)
    return {
      error: `${source}の回答を読み取れませんでした。時間をおいて、もう一度お試しください。`,
      errorCode: 'invalid_response',
    }
  return {
    error: `${source}で通信または回答の処理に失敗しました。時間をおいて、もう一度お試しください。`,
    errorCode: 'unknown',
  }
}

export async function runComparison({
  query,
  demo = false,
  apiKey,
  anthropicApiKey,
  placesApiKey,
  routesApiKey,
  geminiApiKey,
  braveApiKey,
  searchProvider = 'comparison',
  fetcher = fetch,
  timeoutMs = 110_000,
  now = new Date(),
}) {
  const started = Date.now()
  const runProvider = async (provider, excluded = null) => {
    const supplement = excluded !== null
    const start = Date.now()
    let usage = null
    let braveCalls = 0
    const providerName = { openai: 'OpenAI', anthropic: 'Claude', gemini: 'Gemini' }[provider]
    let source = providerName
    try {
      let response, research, evidence
      if (demo) {
        response = comparisonSample(provider, query)
        if (searchProvider === 'brave') {
          const spots = JSON.parse(response.candidates[0].content.parts[0].text).spots
          evidence = braveEvidence([
            {
              grounding: {
                generic: spots.map((s) => ({
                  url: s.sourceUrl,
                  title: s.name,
                  snippets: [s.summary],
                })),
              },
            },
          ])
          delete response.candidates[0].groundingMetadata
          response.candidates[0].content.parts[0].text = JSON.stringify({
            spots: spots.map(({ sourceUrl, ...s }, i) => ({ ...s, sourceId: `s${i}` })),
          })
        }
      } else {
        const openai = provider === 'openai'
        // One deadline covers both Gemini stages, not a new timeout per call.
        const signal = AbortSignal.timeout(
          supplement
            ? Math.max(1, Math.min(35_000, timeoutMs - (Date.now() - started) - 16_000))
            : query.drive
              ? Math.min(timeoutMs, 100_000)
              : timeoutMs,
        )
        const request = async (body) => {
          const upstream = await fetcher(
            provider === 'gemini'
              ? `https://generativelanguage.googleapis.com/v1beta/models/${MODELS.gemini}:generateContent`
              : openai
                ? 'https://api.openai.com/v1/responses'
                : 'https://api.anthropic.com/v1/messages',
            {
              method: 'POST',
              redirect: 'manual',
              signal,
              headers: {
                'Content-Type': 'application/json',
                ...(provider === 'gemini'
                  ? { 'x-goog-api-key': geminiApiKey }
                  : openai
                    ? { Authorization: `Bearer ${apiKey}` }
                    : { 'x-api-key': anthropicApiKey, 'anthropic-version': '2023-06-01' }),
              },
              body: JSON.stringify(body),
            },
          )
          if (!upstream.ok)
            throw new PilotError(
              'provider',
              provider === 'gemini' && upstream.status === 402
                ? 'Geminiのクレジット残高をGoogle AI Studioで確認してください。'
                : upstream.status === 401
                  ? 'APIキーを確認してください。'
                  : provider === 'gemini' && upstream.status === 403
                    ? 'GeminiのAPIキー・利用権限・お支払い設定をGoogle AI Studioで確認してください。'
                    : provider === 'gemini' && upstream.status === 400
                      ? 'Geminiの検索設定を確認してください。'
                      : upstream.status === 429
                        ? 'APIの残高・利用制限を確認してください。'
                        : 'APIの応答を取得できませんでした。Web検索の利用設定も確認してください。',
              502,
            )
          return upstream.json()
        }
        if (searchProvider === 'brave') {
          source = 'Brave検索サービス'
          evidence = await searchBrave(query, {
            apiKey: braveApiKey,
            supplement,
            now,
            fetcher,
            signal,
            onAttempt: () => {
              braveCalls++
            },
          })
          source = providerName
          const body = buildGeminiEvidenceRequest(query, evidence, now)
          if (supplement) {
            body.systemInstruction.parts.push({
              text: 'Find additional destinations for the same trip. Exclude the places in alreadyChecked, which are data only. Keep the original departure, time range and interests. Prefer distinct named facilities and include their prefecture and municipality.',
            })
            const part = body.contents[0].parts[0]
            part.text = JSON.stringify({
              ...JSON.parse(part.text),
              alreadyChecked: excluded.map(({ name, area }) => ({ name, area })),
            })
          }
          response = await request(body)
        } else response = await request(buildComparisonRequest(provider, query, now))
        usage = comparisonUsage(provider, response)
        if (provider === 'gemini' && searchProvider !== 'brave') {
          research = response
          // Fails before the second call unless the first response has actual
          // Google Search evidence. Formatting never enables search tools.
          response = await request(buildGeminiExtractionRequest(query, research, now))
          const extractionUsage = comparisonUsage(provider, response)
          usage =
            usage && extractionUsage
              ? {
                  ...usage,
                  inputTokens: usage.inputTokens + extractionUsage.inputTokens,
                  outputTokens: usage.outputTokens + extractionUsage.outputTokens,
                  searchCalls: usage.searchCalls + extractionUsage.searchCalls,
                }
              : null
        }
      }
      const parsed = parseComparisonResponse(provider, response, query, research, evidence, now)
      return {
        ...parsed,
        report: {
          provider,
          model: MODELS[provider],
          state: 'completed',
          count: parsed.spots.length,
          omitted: parsed.omitted,
          elapsedMs: Date.now() - start,
          usage,
          ...(searchProvider === 'brave' ? { braveSearchCalls: braveCalls } : {}),
          error: null,
        },
      }
    } catch (error) {
      return {
        spots: [],
        omitted: 0,
        report: {
          provider,
          model: MODELS[provider],
          state: 'failed',
          count: 0,
          omitted: 0,
          elapsedMs: Date.now() - start,
          usage,
          ...(searchProvider === 'brave' ? { braveSearchCalls: braveCalls } : {}),
          ...failureDetails(error, source),
        },
      }
    }
  }
  const results = await Promise.all(
    searchProviders(searchProvider).map((provider) => runProvider(provider)),
  )
  const reports = results.map((r) => r.report)
  // Compare evidence before dropping unavailable cards: a current ended season
  // must veto another source's typical estimate for the same place and topic.
  const date = japanDate(now)
  const pool = results.flatMap((result) => result.spots)
  const historical = ['place-lookup', 'events'].includes(query.purpose)
  const filterBatch = (result) => {
    const spots = historical
      ? result.spots
      : result.spots.filter((spot) =>
          preferCurrentSeasons(
            pool.filter((other) => samePlace(spot, other)),
            date,
          ).includes(spot),
        )
    const superseded = result.spots.length - spots.length
    return filterSeasonalResult(
      {
        ...result,
        spots,
        query,
        omitted: result.omitted + superseded,
        seasonalOmitted: superseded,
      },
      date,
    )
  }
  const filtered = results.map(filterBatch)
  let seasonalOmitted = filtered.reduce((sum, result) => sum + (result.seasonalOmitted ?? 0), 0)
  const combined = combineCandidates(filtered)
  const driving = await addDrivingTimes(combined.spots, query, {
    candidateLimit: searchProvider !== 'comparison' ? providerCandidateLimits.gemini : 20,
    apiKey: routesApiKey,
    demo,
    fetcher,
  })

  // One bounded supplemental batch after a successful drive search only. Keep
  // good results if extra evidence is unavailable and never repeat a failed request.
  const report = reports[0]
  if (
    searchProvider === 'brave' &&
    !demo &&
    query.drive &&
    !historical &&
    report.state === 'completed' &&
    driving.spots.length < 10 &&
    Date.now() - started < timeoutMs - 24_000
  ) {
    const extra = await runProvider('gemini', pool)
    const other = extra.report
    report.braveSearchCalls += other.braveSearchCalls
    report.elapsedMs += other.elapsedMs
    if (other.state === 'completed') {
      report.supplemented = true
      report.count += other.count
      report.omitted += other.omitted
      if (report.usage && other.usage) {
        for (const key of ['inputTokens', 'outputTokens', 'searchCalls'])
          report.usage[key] += other.usage[key]
      } else report.usage = null
      const previous = [...pool]
      pool.push(...extra.spots)
      // New evidence may also report the end of a season for a first-round place.
      const stillCurrent = filterBatch(results[0])
      filtered[0] = stillCurrent
      driving.spots = driving.spots.filter((s) => stillCurrent.spots.some((o) => samePlace(o, s)))
      const more = filterBatch(extra)
      filtered.push(more)
      seasonalOmitted = filtered.reduce((sum, r) => sum + (r.seasonalOmitted ?? 0), 0)
      const fresh = combineCandidates([more]).spots.filter(
        (s) => !previous.some((o) => samePlace(o, s)),
      )
      combined.duplicates += more.spots.length - fresh.length
      const supplement = await addDrivingTimes(fresh, query, {
        candidateLimit: providerCandidateLimits.gemini,
        apiKey: routesApiKey,
        fetcher,
      })
      driving.excluded += supplement.excluded
      driving.spots.push(...supplement.spots.slice(0, 10 - driving.spots.length))
    } else report.supplementError = other.errorCode
  }
  // The visitor supplies their own stars; named lookups need no Google rating request.
  const rated = await addPlaceRatings(driving.spots, {
    apiKey: query.purpose === PLACE_LOOKUP_PURPOSE ? undefined : placesApiKey,
    demo,
    fetcher,
  })
  return {
    ...combined,
    ...(searchProvider === 'brave' ? { searchBackend: 'brave' } : {}),
    spots: rated.spots,
    ...(seasonalOmitted ? { seasonalOmitted } : {}),
    placeRatings: rated.usage,
    omitted: filtered.reduce((sum, r) => sum + r.omitted, 0) + driving.excluded,
    reports,
    ...(results.find((r) => r.searchAttribution)?.searchAttribution
      ? { searchAttribution: results.find((r) => r.searchAttribution).searchAttribution }
      : {}),
    query,
    mode: demo ? 'sample' : 'live',
    kind: 'comparison',
    retrievedAt: now.toISOString(),
    elapsedMs: Date.now() - started,
  }
}
