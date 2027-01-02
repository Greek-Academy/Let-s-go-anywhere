import { useState } from 'react'
import { ArrowLeft, UserRound, Pencil } from 'lucide-react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Header, PrimaryButton, useBack } from '../components/ui'
import { useApp } from '../state/AppState'

/** Common notes stay in the original v1 field. A place note is local to its stable spot ID. */
export function PersonalNotes() {
  const { state, update, storageProtected, memoryOnly } = useApp()
  const navigate = useNavigate()
  const goBack = useBack('/profile')
  const { returnTitle, spotId } = useLocation().state ?? {}
  const destination =
    typeof returnTitle === 'string' &&
    typeof spotId === 'string' &&
    /^web_(live|sample)_[a-f0-9]{64}$/.test(spotId)
      ? { id: spotId, title: returnTitle }
      : null
  const [selected, setSelected] = useState(destination)
  // Keep both the original destination and the active entry selectable even when cleared.
  const places = new Map(Object.entries(state.placeNotes).map(([id, note]) => [id, note.title]))
  if (destination) places.set(destination.id, destination.title)
  if (selected) places.set(selected.id, selected.title)
  const edit = (text: string) => {
    update((current) => {
      if (!selected) return { ...current, memo: { ...current.memo, questions: text } }
      const placeNotes = { ...current.placeNotes }
      if (text) placeNotes[selected.id] = { title: selected.title, text }
      else delete placeNotes[selected.id]
      return { ...current, placeNotes }
    })
  }
  return (
    <div className="screen">
      <Header back={goBack} title="自分用メモ" />
      <div className="page-pad">
        <div className="feature-icon">
          <Pencil size={28} />
        </div>
        <h1>
          気になったことを、
          <br />
          自分の言葉で。
        </h1>
        <p className="body-copy">
          {selected
            ? `「${selected.title}」で確認したいことを、この場所だけのメモに残せます。`
            : '行き先を問わず、ドライブで気づいたことを共通メモに残せます。'}
        </p>
        {places.size > 0 && (
          <label className="field-label">
            メモを選ぶ
            <select
              value={selected?.id ?? ''}
              onChange={(event) => {
                const id = event.currentTarget.value
                const title = places.get(id)
                setSelected(title ? { id, title } : null)
              }}
            >
              <option value="">共通メモ</option>
              {Array.from(places, ([id, title]) => (
                <option key={id} value={id}>
                  {title}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="field-label">
          自分用メモ
          <textarea
            rows={10}
            maxLength={20000}
            readOnly={storageProtected}
            value={selected ? (state.placeNotes[selected.id]?.text ?? '') : state.memo.questions}
            onChange={(event) => edit(event.currentTarget.value)}
            placeholder="例：次のドライブで寄りたいカフェや、出発前に確かめたいこと。"
          />
        </label>
        <p className="small muted">
          {memoryOnly
            ? '入力内容はこの確認画面を閉じると消えます。'
            : storageProtected
              ? '保存を停止しています。画面上部の保存状態の案内を確認してください。'
              : '入力内容はこの端末に自動保存します。'}
          外部への送信はありません。
        </p>
        {returnTitle ? (
          <PrimaryButton icon={ArrowLeft} onClick={goBack}>
            {returnTitle}に戻る
          </PrimaryButton>
        ) : (
          <PrimaryButton icon={UserRound} onClick={() => navigate('/profile')}>
            マイページに戻る
          </PrimaryButton>
        )}
      </div>
    </div>
  )
}
