import { useEffect, useRef, useState } from 'react'
import { BottomSheet, PrimaryButton } from './ui'
import { searchSavedLocation } from '../state/savedLocationSearch'
import { locationSourceUrl, type PlaceLocation } from '../domain/placeLocation'
import type { SavedMapPlace } from '../domain/savedMap'
import { useApp } from '../state/AppState'
import { SavedPlacesMap } from './SavedPlacesMap'

export function PlaceLocationPicker({
  place,
  onClose,
  onConfirmed,
}: {
  place: SavedMapPlace
  onClose: () => void
  onConfirmed: () => void
}) {
  const { updateAndSave, storageProtected, storagePending, toast, memoryOnly } = useApp()
  const [name, setName] = useState(place.key.startsWith('link_') ? '' : place.title)
  const [area, setArea] = useState(place.key.startsWith('link_') ? '' : place.area)
  const [candidates, setCandidates] = useState<PlaceLocation[]>([])
  const [selected, setSelected] = useState<PlaceLocation | null>(null)
  const [phase, setPhase] = useState<'idle' | 'loading' | 'done' | 'edited' | 'error'>('idle')
  const [error, setError] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [saving, setSaving] = useState(false)
  const request = useRef<AbortController | null>(null)
  useEffect(() => () => request.current?.abort(), [])
  const clearSelection = () => {
    setError('')
    setSelected(null)
    setCandidates([])
    setConfirmed(false)
  }
  const edited = () => {
    if (phase === 'idle' || phase === 'edited') return
    clearSelection()
    setPhase('edited')
  }
  const search = async (refresh: boolean) => {
    if (request.current || saving || !name.trim() || memoryOnly || place.sample) return
    const controller = new AbortController()
    request.current = controller
    setPhase('loading')
    clearSelection()
    try {
      const result = await searchSavedLocation(
        { name: name.trim(), area: area.trim(), ...(refresh ? { refresh: true } : {}) },
        controller.signal,
      )
      if (controller.signal.aborted) return
      setCandidates(result)
      setPhase('done')
    } catch (e) {
      if (controller.signal.aborted) return
      setError(e instanceof Error ? e.message : '位置候補を取得できませんでした。')
      setPhase('error')
    } finally {
      if (request.current === controller) request.current = null
    }
  }
  return (
    <BottomSheet title="場所の位置を確認" onClose={onClose}>
      <div className="location-picker">
        <p className="body-copy">
          保存した場所：<strong>{place.title}</strong>
          <br />
          {place.area}
        </p>
        <p className="small muted">
          施設名と所在地で検索し、同名の別施設・支店でないことを確認してください。保存した投稿の場合は、投稿にある施設名を入力します。
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void search(false)
          }}
        >
          <label>
            施設名
            <input
              value={name}
              maxLength={120}
              required
              disabled={phase === 'loading' || saving || place.sample || memoryOnly}
              onChange={(e) => {
                setName(e.target.value)
                edited()
              }}
            />
          </label>
          <label>
            所在地・市区町村
            <input
              value={area}
              maxLength={120}
              disabled={phase === 'loading' || saving || place.sample || memoryOnly}
              onChange={(e) => {
                setArea(e.target.value)
                edited()
              }}
            />
          </label>
          <PrimaryButton
            type="submit"
            disabled={!name.trim() || phase === 'loading' || saving || place.sample || memoryOnly}
          >
            {phase === 'loading' ? '位置候補を取得中…' : '位置候補を検索'}
          </PrimaryButton>
        </form>
        {(place.sample || memoryOnly) && (
          <p className="notice">サンプル・確認用画面では実在する場所の位置を検索しません。</p>
        )}
        <p className="small muted">
          検索した施設名・所在地をOpenStreetMapの検索サービスに送信します。検索ボタンを押すまで通信しません。
        </p>
        {phase === 'edited' && (
          <p role="status" className="notice">
            施設名または所在地が変わりました。もう一度検索してください。
          </p>
        )}
        {phase === 'loading' && <p role="status">位置候補を取得中です。</p>}
        {phase === 'error' && <p role="alert">取得失敗：{error}</p>}
        {phase === 'done' && !candidates.length && (
          <p role="status">
            該当する施設は0件です。施設名や市区町村を変えて検索できます。位置未確認のまま保存は残ります。
          </p>
        )}
        {(phase === 'done' || phase === 'error') && (
          <button className="text-button" disabled={saving} onClick={() => void search(true)}>
            再検索
          </button>
        )}
        {candidates.length > 0 && (
          <div className="location-candidates" aria-label="位置候補">
            <p className="small muted">
              候補の名称・所在地を保存した場所と照合して選んでください。
            </p>
            {candidates.map((c) => (
              <button
                key={c.sourceId}
                className="location-candidate"
                disabled={saving}
                aria-pressed={selected?.sourceId === c.sourceId}
                onClick={() => {
                  setSelected(c)
                  setConfirmed(false)
                }}
              >
                <strong>{c.name}</strong>
                <span>{c.address}</span>
              </button>
            ))}
          </div>
        )}
        {selected && (
          <div className="location-confirmation">
            <SavedPlacesMap
              key={selected.sourceId}
              places={[{ ...place, location: selected }]}
              view={{
                center: { lat: selected.latitude, lng: selected.longitude },
                zoom: 16,
                selected: place.key,
              }}
              fitRequest={0}
              onMove={() => {}}
              onSelect={() => {}}
              onCluster={() => {}}
            />
            <p className="small">
              <a href={locationSourceUrl(selected)} target="_blank" rel="noreferrer">
                OpenStreetMapで施設の位置を確認 ↗
              </a>
            </p>
            <label className="location-confirm-check">
              <input
                type="checkbox"
                checked={confirmed}
                disabled={saving}
                onChange={(e) => setConfirmed(e.target.checked)}
              />
              名称・所在地・地図を確認し、保存した場所と一致しています
            </label>
            <PrimaryButton
              disabled={!confirmed || storageProtected || storagePending || saving}
              onClick={async () => {
                if (!confirmed || storageProtected || saving) return
                setSaving(true)
                const location = { ...selected, confirmedAt: new Date().toISOString() }
                const saved = await updateAndSave((s) => ({
                  ...s,
                  placeLocations: [
                    ...s.placeLocations.filter((b) => !place.recordKeys.includes(b.recordKey)),
                    ...place.recordKeys.map((recordKey) => ({ recordKey, location })),
                  ],
                }))
                setSaving(false)
                if (saved) {
                  toast('確認した位置を登録しました')
                  onConfirmed()
                } else
                  setError(
                    '位置の保存を完了できませんでした。画面上部の保存状態を確認してください。',
                  )
              }}
            >
              この場所の位置を登録
            </PrimaryButton>
            {error && phase !== 'error' && <p role="alert">{error}</p>}
          </div>
        )}
        <p className="saved-map-attribution">
          施設データ：©{' '}
          <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
            OpenStreetMap contributors
          </a>
          <br />
          背景地図：
          <a href="https://maps.gsi.go.jp/development/vt.html" target="_blank" rel="noreferrer">
            国土地理院ベクトルタイル提供実験
          </a>
          （加工）
        </p>
      </div>
    </BottomSheet>
  )
}
