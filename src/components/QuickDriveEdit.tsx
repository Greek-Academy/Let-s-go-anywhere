import { useState } from 'react'
import { Search } from 'lucide-react'
import { driveDurations } from '../domain/driveSearch'
import type { DriveChoices } from '../domain/driveSearch'
import { HobbyChoices } from './DriveSearchControls'
import { BottomSheet, Chip, PrimaryButton } from './ui'

export function QuickDriveEdit({
  origin,
  duration,
  hobbies,
  mood,
  onClose,
  onSearch,
}: {
  origin: string
  duration: DriveChoices['duration']
  hobbies: string[]
  mood: boolean
  onClose: () => void
  onSearch: (interests: string[], duration: DriveChoices['duration'], keepMood: boolean) => void
}) {
  const [next, setNext] = useState(duration)
  const [interests, setInterests] = useState(hobbies)
  const [keepMood, setKeepMood] = useState(mood)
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
        {mood && (
          <label className="quick-mood">
            <input
              type="checkbox"
              checked={keepMood}
              onChange={(e) => setKeepMood(e.target.checked)}
            />
            選んだ気分を趣味より優先する
          </label>
        )}
        {!keepMood && (
          <>
            <h3>好きなこと（任意）</h3>
            <HobbyChoices compact value={interests} onChange={setInterests} />
          </>
        )}
        <p className="small muted">検索するまで、今の条件と結果は変わりません。</p>
        <PrimaryButton icon={Search} onClick={() => onSearch(interests, next, keepMood)}>
          片道{next}で探し直す
        </PrimaryButton>
        <button type="button" className="text-button centered" onClick={onClose}>
          条件を変えずに戻る
        </button>
      </div>
    </BottomSheet>
  )
}
