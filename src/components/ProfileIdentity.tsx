import { Camera, CarFront, Check, Coffee, MountainSnow, UserRound } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { profileAvatars, type ProfileAvatar, type UserProfile } from '../data/types'
import './profileIdentity.css'

const avatars: Record<ProfileAvatar, { label: string; icon: LucideIcon }> = {
  person: { label: '標準', icon: UserRound },
  car: { label: '車', icon: CarFront },
  mountain: { label: '山', icon: MountainSnow },
  camera: { label: 'カメラ', icon: Camera },
  coffee: { label: 'コーヒー', icon: Coffee },
}

export const profileIcon = (avatar: ProfileAvatar = 'person') => avatars[avatar].icon

type Identity = Pick<UserProfile, 'name' | 'avatar'>

export function editableIdentity({ name, avatar }: Identity): Identity {
  return { name: name === 'ゲスト' ? '' : name, avatar }
}

export function ProfileIdentityFields({
  value,
  onChange,
}: {
  value: Identity
  onChange: (identity: Identity) => void
}) {
  return (
    <div className="profile-identity">
      <label className="field-label">
        呼ばれたい名前 <span>任意</span>
        <input
          value={value.name}
          maxLength={30}
          autoComplete="nickname"
          placeholder="ゲスト"
          onChange={(event) => onChange({ ...value, name: event.target.value })}
        />
      </label>
      <fieldset>
        <legend>アイコンを選ぶ</legend>
        <div className="profile-options">
          {profileAvatars.map((id) => {
            const { label, icon: Icon } = avatars[id]
            return (
              <label key={id} title={label}>
                <input
                  type="radio"
                  name="profile-avatar"
                  aria-label={label}
                  checked={(value.avatar ?? 'person') === id}
                  onChange={() => onChange({ ...value, avatar: id })}
                />
                <span data-avatar={id}>
                  <Icon size={24} aria-hidden="true" />
                  <Check size={14} className="avatar-check" aria-hidden="true" />
                </span>
              </label>
            )
          })}
        </div>
      </fieldset>
      <p className="small">
        名前とアイコンはこの端末だけに保存されます。マイページからいつでも変更できます。
      </p>
    </div>
  )
}
