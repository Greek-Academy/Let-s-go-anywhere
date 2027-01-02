import { MapPinCheck } from 'lucide-react'
import { moveSavedPlace } from '../domain/moveSavedPlace'
import { MAX_VISITED_PLACES, sameDestination, type VisitDestination } from '../domain/visitedPlaces'
import { useApp, type AppState } from '../state/AppState'
import { PrimaryButton } from './ui'
import './moveToVisited.css'

export function MoveToVisited({ destination }: { destination: VisitDestination }) {
  const { state, updateAndSave, update, toast, storageProtected, storagePending, storageError } =
    useApp()
  const disabled = storageProtected || storagePending || storageError
  const move = async () => {
    if (disabled) return
    if (
      state.visitedPlaces.length >= MAX_VISITED_PLACES &&
      !state.visitedPlaces.some((p) => sameDestination(p, destination))
    ) {
      toast(`「行ったところ」は${MAX_VISITED_PLACES}件までです。先に不要な記録を削除してください。`)
      return
    }
    let undo: ((current: AppState) => AppState) | undefined
    let alreadyVisited = false
    const ok = await updateAndSave((s) => {
      const result = moveSavedPlace(s, destination, new Date().toISOString())
      if (!result) return s
      undo = result.undo
      alreadyVisited = result.alreadyVisited
      return result.next
    })
    if (!ok || !undo) {
      if (undo) update(undo)
      toast('移動できませんでした。保存の状態を確認してください。')
      return
    }
    const restore = undo
    toast(
      alreadyVisited
        ? '訪問記録を残して「行きたい」から外しました'
        : '「行ったところ」に移動しました',
      {
        label: '元に戻す',
        run: async () => {
          let changed = false
          const saved = await updateAndSave((s) => {
            const next = restore(s)
            changed = s !== next
            return next
          })
          toast(
            saved && changed
              ? '「行きたい」に戻しました'
              : '元に戻せませんでした。保存の状態を確認してください。',
          )
        },
      },
    )
  }
  return (
    <PrimaryButton
      className="move-to-visited"
      icon={MapPinCheck}
      variant="ghost"
      disabled={disabled}
      onClick={move}
    >
      行ったところへ移動
    </PrimaryButton>
  )
}
