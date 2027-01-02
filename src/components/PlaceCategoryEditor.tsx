import { useState } from 'react'
import { Pencil } from 'lucide-react'
import type { WebSpot } from '../domain/webSearch'
import { sameWebSpot } from '../domain/webSearch'
import { placeCategoryOptions } from '../domain/placeCategories'
import { setPlaceCategories, withStoredCategories } from '../domain/placeCategoryState'
import { useApp } from '../state/AppState'
import { BottomSheet, PrimaryButton, Tag } from './ui'
import './placeCategories.css'

export function PlaceCategorySummary({ spot }: { spot: WebSpot }) {
  return (
    <span className="place-category-summary">
      自分のカテゴリー：
      {spot.manualCategories?.values.length ? spot.manualCategories.values.join('・') : '未指定'}
    </span>
  )
}

export function PlaceCategoryFields({
  spot,
  values,
  onChange,
  disabled = false,
}: {
  spot: WebSpot
  values: string[]
  onChange: (values: string[]) => void
  disabled?: boolean
}) {
  return (
    <div className="place-category-fields">
      <p className="small muted">
        当てはまるカテゴリーをいくつでも選べます。選ばずに保存することもできます。
      </p>
      <fieldset disabled={disabled}>
        <legend>自分のカテゴリー</legend>
        <div className="place-category-options">
          {placeCategoryOptions.map((value) => (
            <label key={value}>
              <input
                type="checkbox"
                checked={values.includes(value)}
                onChange={(event) =>
                  onChange(
                    event.target.checked ? [...values, value] : values.filter((v) => v !== value),
                  )
                }
              />
              <span>{value}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <button
        className="text-button"
        disabled={disabled || !values.length}
        onClick={() => onChange([])}
      >
        カテゴリーを未指定にする
      </button>
      <p className="small muted">
        選んだカテゴリーは次のおすすめに使います。選ばなかった場合は、AIが分類した特徴を参考にします。
      </p>
      {!!spot.tags?.length && (
        <div aria-label="参考の自動分類">
          <p className="small muted">AIが見つけた特徴（参考）</p>
          <div className="chips wrap">
            {spot.tags.map((tag) => (
              <Tag key={tag} tone="neutral">
                {tag}
              </Tag>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

export function PlaceCategoryEditor({ spot }: { spot: WebSpot }) {
  const { state, update, toast, storageProtected } = useApp()
  const [editing, setEditing] = useState(false)
  const [values, setValues] = useState<string[]>([])
  const current = withStoredCategories(spot, state)
  const retained =
    state.savedWebSpots.some((s) => sameWebSpot(s, spot)) ||
    state.visitedPlaces.some((v) => v.kind === 'web' && sameWebSpot(v.spot, spot))
  if (!retained) return null
  return (
    <section className="place-category-editor" aria-label="本人のカテゴリー">
      <PlaceCategorySummary spot={current} />
      <PrimaryButton
        icon={Pencil}
        className="place-category-edit-button"
        disabled={storageProtected}
        onClick={() => {
          setValues(current.manualCategories?.values ?? [])
          setEditing(true)
        }}
      >
        カテゴリーを編集
      </PrimaryButton>
      {editing && (
        <BottomSheet title="カテゴリーを編集" onClose={() => setEditing(false)}>
          <h3>{spot.name}</h3>
          <p className="small muted">{spot.area}</p>
          <PlaceCategoryFields
            spot={spot}
            values={values}
            onChange={setValues}
            disabled={storageProtected}
          />
          <PrimaryButton
            disabled={storageProtected}
            onClick={() => {
              if (storageProtected) return
              update((s) => setPlaceCategories(s, spot, values))
              setEditing(false)
              toast('カテゴリーを保存しました')
            }}
          >
            カテゴリーを保存
          </PrimaryButton>
          <PrimaryButton variant="secondary" onClick={() => setEditing(false)}>
            キャンセル
          </PrimaryButton>
        </BottomSheet>
      )}
    </section>
  )
}
