import { CarFront, Compass, Sparkles } from 'lucide-react'
import { useWebSearch } from '../state/WebSearchState'

export function DiscoverIntro() {
  const { discoverTab, result, submittedQuery } = useWebSearch()
  const personal = discoverTab === 'personal'
  // Describe the displayed results, even after the next search's inputs are edited.
  const query = result?.query ?? submittedQuery
  const drive = query?.drive
  const basis = personal
    ? 'あなたの「好き」から'
    : drive?.mode === 'default' && drive.hobbies.length > 0
      ? '選んだ趣味から'
      : drive?.mode === 'conditions'
        ? '選んだ気分・条件から'
        : drive?.mode === 'default'
          ? '出発地から'
          : query
            ? 'あなたの希望から'
            : '出発地や希望から'
  const Symbol = personal ? Sparkles : Compass
  return (
    <header className="drive-results-intro">
      <p className="drive-results-kicker">
        <span className="drive-results-symbol" aria-hidden="true">
          <Symbol size={14} strokeWidth={1.7} />
        </span>
        {basis}
        <span className="drive-results-rule" aria-hidden="true" />
      </p>
      <h2>
        <span>次のドライブ、</span>
        <span className="drive-results-accent">ここから。</span>
      </h2>
      {personal ? (
        <p className="drive-results-caption">
          「行きたい」と行った場所・評価をもとに、ご飯や次のお出かけ先を探します。
        </p>
      ) : drive ? (
        <p className="drive-results-distance">
          <CarFront size={15} strokeWidth={1.7} aria-hidden="true" />
          <span>
            片道 <strong>{drive.duration}</strong> を目安に
          </span>
        </p>
      ) : (
        <p className="drive-results-caption">出発地や希望を選んで、次の行き先を見つけましょう。</p>
      )}
    </header>
  )
}
