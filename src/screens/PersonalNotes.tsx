import { ArrowLeft, UserRound, Pencil } from 'lucide-react'
import { useLocation, useNavigate } from 'react-router-dom'
import { Header, PrimaryButton, useBack } from '../components/ui'
import { useApp } from '../state/AppState'

/** Reuse the v1 questions field so existing personal notes remain readable. */
export function PersonalNotes() {
  const { state, update, storageProtected, memoryOnly } = useApp()
  const navigate = useNavigate()
  const goBack = useBack('/profile')
  const returnTitle = useLocation().state?.returnTitle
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
          {returnTitle
            ? `「${returnTitle}」について、あとで確認したいことを残せます。ほかの行き先と共通のメモです。`
            : '行きたい場所や、ドライブで気づいたことを自由に残せます。'}
        </p>
        <label className="field-label">
          自分用メモ
          <textarea
            rows={10}
            maxLength={20000}
            readOnly={storageProtected}
            value={state.memo.questions}
            onChange={(event) =>
              update((current) => ({
                ...current,
                memo: { ...current.memo, questions: event.target.value },
              }))
            }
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
