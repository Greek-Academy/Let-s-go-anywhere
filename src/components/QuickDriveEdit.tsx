import { useState } from 'react'
import { Search } from 'lucide-react'
import { driveDurations } from '../domain/driveSearch'
import type { DriveChoices, DriveMode } from '../domain/driveSearch'
import { HobbyChoices } from './DriveSearchControls'
import { BottomSheet, Chip, PrimaryButton } from './ui'

export function QuickDriveEdit({
  origin,
  duration,
  hobbies,
  mode,
  currentLabel,
  onClose,
  onSearch,
}: {
  origin: string
  duration: DriveChoices['duration']
  hobbies: string[]
  mode: DriveMode
  currentLabel: string
  onClose: () => void
  onSearch: (interests: string[], duration: DriveChoices['duration'], nextMode: DriveMode) => void
}) {
  const [next, setNext] = useState(duration)
  const [interests, setInterests] = useState(hobbies)
  const [keepSearch, setKeepSearch] = useState(mode !== 'default')
  return (
    <BottomSheet title="条件を変更する" onClose={onClose}>
      <div className="quick-drive-edit">
        <p className="body-copy">出発地　{origin}</p>
        <fieldset>
          <legend>車で片道どのくらい？</legend>
          <div className="chips wrap">
            {driveDurations.map((time) => (
              <Chip key={time} selected={time === next} onClick={() => setNext(time)}>
                {time}
              </Chip>
            ))}
          </div>
        </fieldset>
        {mode !== 'default' && (
          <p className="quick-search-label">
            {mode === 'free' ? '入力した希望' : '選んだ条件'}　{currentLabel}
          </p>
        )}
        {mode !== 'default' && (
          <label className="quick-mood">
            <input
              type="checkbox"
              checked={keepSearch}
              onChange={(e) => setKeepSearch(e.target.checked)}
            />
            {mode === 'free'
              ? '入力した希望を引き継ぐ'
              : '選んだ気分・道・時間帯・ペースを引き継ぐ'}
          </label>
        )}
        {!keepSearch && (
          <>
            <h3>好きなこと（任意）</h3>
            <HobbyChoices compact value={interests} onChange={setInterests} />
          </>
        )}
        <p className="small muted">検索するまで、今の条件と結果は変わりません。</p>
        <PrimaryButton
          icon={Search}
          onClick={() => onSearch(interests, next, keepSearch ? mode : 'default')}
        >
          片道{next}で探し直す
        </PrimaryButton>
        <button type="button" className="text-button centered" onClick={onClose}>
          条件を変えずに戻る
        </button>
      </div>
    </BottomSheet>
  )
}
