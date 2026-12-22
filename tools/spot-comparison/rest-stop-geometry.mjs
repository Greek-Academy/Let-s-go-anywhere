// Google encoded polylines are a coordinate serialization, not stored route data.
export function decodePolyline(encoded) {
  if (typeof encoded !== 'string' || !encoded || encoded.length > 200000)
    throw new Error('Invalid geometry')
  const points = []
  let index = 0,
    lat = 0,
    lng = 0
  const read = () => {
    let result = 0,
      shift = 0,
      byte
    do {
      if (index >= encoded.length || shift > 30) throw new Error('Invalid geometry')
      byte = encoded.charCodeAt(index++) - 63
      if (byte < 0 || byte > 63) throw new Error('Invalid geometry')
      result |= (byte & 31) << shift
      shift += 5
    } while (byte >= 32)
    return result & 1 ? ~(result >> 1) : result >> 1
  }
  while (index < encoded.length) {
    lat += read()
    lng += read()
    if (Math.abs(lat) > 9000000 || Math.abs(lng) > 18000000 || points.length > 20000)
      throw new Error('Invalid geometry')
    points.push({ lat: lat / 1e5, lng: lng / 1e5 })
  }
  if (points.length < 2) throw new Error('Missing geometry')
  return points
}
export function distance(a, b) {
  return Math.hypot(
    (b.lat - a.lat) * 111320,
    (b.lng - a.lng) * 111320 * Math.cos(((a.lat + b.lat) * Math.PI) / 360),
  )
}
export function routePath(points) {
  let meters = 0
  return points.map((p, i) => {
    if (i) meters += distance(points[i - 1], p)
    if (meters > 3_000_000) throw new Error('Route too long')
    return { ...p, meters }
  })
}
const spatialIndexes = new WeakMap()
function nearbySegments(point, path) {
  let grid = spatialIndexes.get(path)
  const cell = (p) => [Math.floor(p.lat / 0.02), Math.floor(p.lng / 0.02)]
  if (!grid) {
    grid = new Map()
    for (let i = 1; i < path.length; i++) {
      const a = path[i - 1],
        b = path[i]
      const samples = Math.max(1, Math.ceil(distance(a, b) / 1000))
      for (let j = 0; j <= samples; j++) {
        const key = cell({
          lat: a.lat + ((b.lat - a.lat) * j) / samples,
          lng: a.lng + ((b.lng - a.lng) * j) / samples,
        }).join(',')
        if (!grid.has(key)) grid.set(key, new Set())
        grid.get(key).add(i)
      }
    }
    spatialIndexes.set(path, grid)
  }
  const [lat, lng] = cell(point),
    indices = new Set()
  for (let y = -1; y <= 1; y++)
    for (let x = -1; x <= 1; x++) {
      for (const i of grid.get(`${lat + y},${lng + x}`) ?? []) indices.add(i)
    }
  return indices
}
export function project(point, path) {
  let best = { distance: Infinity, meters: 0 }
  for (const i of nearbySegments(point, path)) {
    const a = path[i - 1],
      b = path[i]
    const scale = Math.cos((point.lat * Math.PI) / 180)
    const dx = (b.lng - a.lng) * scale,
      dy = b.lat - a.lat
    const t = Math.max(
      0,
      Math.min(
        1,
        ((point.lng - a.lng) * scale * dx + (point.lat - a.lat) * dy) / (dx * dx + dy * dy || 1),
      ),
    )
    const d = distance(point, { lat: a.lat + dy * t, lng: a.lng + (b.lng - a.lng) * t })
    if (d < best.distance) best = { distance: d, meters: a.meters + t * (b.meters - a.meters) }
  }
  return best
}
export function seconds(value) {
  if (typeof value !== 'string' || !/^\d+(\.\d+)?s$/.test(value))
    throw new Error('Missing duration')
  const n = Number(value.slice(0, -1))
  if (n > 172800) throw new Error('Invalid duration')
  return n
}
export function timedRoute(route) {
  const points = []
  let elapsed = 0
  for (const leg of route.legs ?? []) {
    for (const step of leg.steps ?? []) {
      const duration = seconds(step.staticDuration)
      const path = routePath(decodePolyline(step.polyline?.encodedPolyline))
      const length = path.at(-1).meters
      for (const point of path)
        points.push({
          ...point,
          seconds: elapsed + (length ? point.meters / length : 0) * duration,
        })
      elapsed += duration
    }
  }
  const duration = seconds(route.duration)
  if (
    points.length < 2 ||
    elapsed <= 0 ||
    Math.abs(elapsed - duration) > Math.max(60, duration * 0.05)
  )
    throw new Error('Incomplete route timing')
  return points.map((p) => ({ ...p, seconds: (p.seconds * duration) / elapsed }))
}
export function pointAtTime(points, seconds) {
  const index = points.findIndex((p) => p.seconds >= seconds)
  if (index <= 0) return points[Math.max(0, index)]
  const a = points[index - 1],
    b = points[index]
  const t = (seconds - a.seconds) / (b.seconds - a.seconds || 1)
  return { lat: a.lat + (b.lat - a.lat) * t, lng: a.lng + (b.lng - a.lng) * t }
}
export function followsRoute(route, baseline) {
  // Reject materially different routes and returning in the opposite direction.
  // Sampling along segments, rather than counting vertices, avoids dense junction bias.
  let total = 0,
    near = 0,
    furthest = 0
  if (
    route.legs?.length !== 2 ||
    route.legs.some((leg) => !Array.isArray(leg.steps) || !leg.steps.length)
  )
    return false
  for (const leg of route.legs ?? []) {
    for (const step of leg.steps ?? []) {
      if (/^UTURN_(LEFT|RIGHT)$/.test(step.navigationInstruction?.maneuver ?? '')) return false
      const points = decodePolyline(step.polyline?.encodedPolyline)
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1],
          b = points[i],
          length = distance(a, b)
        const samples = Math.max(1, Math.ceil(length / 300))
        for (let j = 1; j <= samples; j++) {
          const p = project(
            {
              lat: a.lat + ((b.lat - a.lat) * j) / samples,
              lng: a.lng + ((b.lng - a.lng) * j) / samples,
            },
            baseline,
          )
          total += length / samples
          if (p.distance <= 500) {
            near += length / samples
            if (p.meters < furthest - 400) return false
            furthest = Math.max(furthest, p.meters)
          }
        }
      }
    }
  }
  return total > 0 && near / total >= 0.9
}
