import {
  Bath,
  CalendarDays,
  Camera,
  CarFront,
  Check,
  Music,
  Palette,
  ShoppingBag,
  Tent,
  Trees,
  Utensils,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { interests } from '../data/options'
import {
  driveActivities,
  driveDurations,
  driveRoads,
  driveTimings,
  drivePaces,
  emptyDriveChoices,
} from '../domain/driveSearch'
import type { DriveChoices } from '../domain/driveSearch'
import { Chip } from './ui'

const hobbyIcons: Record<string, LucideIcon> = {
  自然: Trees,
  グルメ: Utensils,
  温泉: Bath,
  アウトドア: Tent,
  季節イベント: CalendarDays,
  買い物: ShoppingBag,
  音楽: Music,
  アート: Palette,
  写真: Camera,
  '車・ドライブ': CarFront,
}

export function HobbyChoices({
  compact = false,
  value,
  onChange,
}: {
  compact?: boolean
  value: string[]
  onChange: (value: string[]) => void
}) {
  return (
    <div
      className={compact ? 'hobby-grid compact-hobbies' : 'hobby-grid'}
      role="group"
      aria-label="趣味を選ぶ"
    >
      {interests.map((h) => {
        const Icon = hobbyIcons[h.name]
        return (
          <button
            key={h.name}
            type="button"
            aria-label={h.name}
            className={`hobby-choice ${value.includes(h.name) ? 'selected' : ''}`}
            aria-pressed={value.includes(h.name)}
            onClick={() =>
              onChange(
                value.includes(h.name) ? value.filter((v) => v !== h.name) : [...value, h.name],
              )
            }
          >
            {compact ? (
              Icon && <Icon className="hobby-symbol" size={20} aria-hidden="true" />
            ) : (
              <img src={h.image} alt="" />
            )}
            <span>
              <strong>{h.name}</strong>
              {!compact && <small>{h.caption}</small>}
            </span>
            {value.includes(h.name) && <Check size={16} aria-hidden="true" />}
          </button>
        )
      })}
    </div>
  )
}
export function MoodChoices({
  value,
  onChange,
  hobbyFallback = false,
}: {
  value: DriveChoices['activities']
  onChange: (value: DriveChoices['activities']) => void
  hobbyFallback?: boolean
}) {
  return (
    <fieldset className="drive-mood-choices">
      <legend>
        今日の気分 <small>任意・6つまで</small>
      </legend>
      <p className="small muted">
        {hobbyFallback
          ? '気分を選ぶと、趣味より優先して探します。選ばなければ趣味から探せます。'
          : '気分は任意です。選択中の気分をもう一度押すと解除できます。'}
      </p>
      <div className="chips wrap">
        {driveActivities.map((activity) => (
          <Chip
            key={activity}
            selected={value.includes(activity)}
            disabled={!value.includes(activity) && value.length >= 6}
            onClick={() =>
              onChange(
                value.includes(activity)
                  ? value.filter((v) => v !== activity)
                  : [...value, activity],
              )
            }
          >
            {activity}
          </Chip>
        ))}
      </div>
      <p className="small muted" aria-live="polite">
        {value.length
          ? `${value.length}個の気分を選択中${hobbyFallback ? '・気分を優先' : ''}`
          : `気分は未選択${hobbyFallback ? '・趣味から検索' : ''}`}
      </p>
      {value.length > 0 && (
        <button type="button" className="text-button" onClick={() => onChange([])}>
          気分をすべて解除
        </button>
      )}
    </fieldset>
  )
}
export function DriveConditions({
  value,
  onChange,
}: {
  value: DriveChoices
  onChange: (value: DriveChoices) => void
}) {
  const patch = (part: Partial<DriveChoices>) => onChange({ ...value, ...part })
  return (
    <div className="drive-conditions">
      <p className="body-copy">
        まだ行き先が浮かばなくても大丈夫。気になる過ごし方から、今日のドライブを想像してみましょう。
      </p>
      <MoodChoices value={value.activities} onChange={(activities) => patch({ activities })} />
      <fieldset>
        <legend>片道どのくらい走りたい？</legend>
        <div className="chips wrap">
          {driveDurations.map((duration) => (
            <Chip
              key={duration}
              selected={value.duration === duration}
              onClick={() => patch({ duration })}
            >
              {duration}
            </Chip>
          ))}
        </div>
        <p className="small muted">
          運転時間の目安です。往復・滞在・休憩には別に時間がかかります。
        </p>
      </fieldset>
      <fieldset>
        <legend>どんな道を走りたい？</legend>
        <div className="chips wrap">
          {driveRoads.map((road) => (
            <Chip key={road} selected={value.road === road} onClick={() => patch({ road })}>
              {road}
            </Chip>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>いつの景色を楽しみたい？</legend>
        <div className="chips wrap">
          {driveTimings.map((timing) => (
            <Chip key={timing} selected={value.timing === timing} onClick={() => patch({ timing })}>
              {timing}
            </Chip>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>どんなペースで過ごしたい？</legend>
        <div className="chips wrap">
          {drivePaces.map((pace) => (
            <Chip key={pace} selected={value.pace === pace} onClick={() => patch({ pace })}>
              {pace}
            </Chip>
          ))}
        </div>
      </fieldset>
      <button type="button" className="text-button" onClick={() => onChange(emptyDriveChoices())}>
        条件をリセット
      </button>
    </div>
  )
}
