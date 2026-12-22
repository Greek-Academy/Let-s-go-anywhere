import { createContext, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'
import { onIdTokenChanged } from 'firebase/auth'
import {
  Navigate,
  Route,
  Routes,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from 'react-router-dom'
import { Bookmark, Heart, Plus, Search } from 'lucide-react'
import { Header, PrimaryButton, BottomSheet, Modal, Tag } from '../components/ui'
import { PlaceSearch } from '../components/PlaceSearch'
import { useApp } from '../state/AppState'
import { useContent } from '../content/ContentProvider'
import { firebasePilot } from '../firebase/config'
import { firebaseMessage, getFirebaseClient } from '../firebase/client'
import { publicListsRepository, PUBLIC_PAGE_SIZE } from '../firebase/publicLists/repository'
import type { PublicListsRepository } from '../firebase/publicLists/repository'
import { matchesList } from '../firebase/publicLists/model'
import type { ListFields, PersonalList, PublicItem } from '../firebase/publicLists/model'
import { useListAction, useListDetail } from '../firebase/publicLists/hooks'
import { CandidatePreview } from '../sharing/components'
import { fromLink, fromOuting, fromWebSpot } from '../sharing/candidates'
import type { Candidate } from '../sharing/model'
import { candidateKey } from '../sharing/domain'
import { normalizeSavedUrl, savedUrlKey } from '../domain/savedUrls'
import FirebasePreparation from './FirebasePreparation'
import '../sharing/sharing.css'
import './publicLists.css'

const root = '/saved/explore'
const listPath = (id: string) => `${root}/list/${id}`
type Session = {
  repo: PublicListsRepository
  uid: string | null
  bookmarks: string[]
  likes: string[]
  relationsReady: boolean
  relationError: string
  login: () => void
}
const Context = createContext<Session | null>(null)
function useLists() {
  const value = useContext(Context)
  if (!value) throw new Error('List session missing')
  return value
}
function ErrorText({ children }: { children: ReactNode }) {
  return children ? (
    <p className="sharing-error" role="alert">
      {children}
    </p>
  ) : null
}
function Page({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="screen public-lists">
      <Header back title={title} />
      <div className="page-pad">{children}</div>
    </div>
  )
}
export default function PublicLists() {
  const { memoryOnly } = useApp()
  if (!firebasePilot || memoryOnly) return <Explore available={false} />
  return <ListSession />
}
function ListSession() {
  const [{ auth, db }] = useState(getFirebaseClient)
  const repo = useMemo(() => publicListsRepository(db), [db])
  const [uid, setUid] = useState<string | null>(null)
  const [ready, setReady] = useState(false)
  const [active, setActive] = useState(!document.hidden)
  const [relations, setRelations] = useState<{
    uid: string
    bookmarks?: string[]
    likes?: string[]
    error: string
  } | null>(null)
  const [retry, setRetry] = useState(0)
  const navigate = useNavigate(),
    location = useLocation()
  useEffect(
    () =>
      onIdTokenChanged(auth, (user) => {
        setUid(user?.emailVerified ? user.uid : null)
        setReady(true)
      }),
    [auth],
  )
  useEffect(() => {
    const show = () => setActive(!document.hidden)
    const hide = () => setActive(false)
    document.addEventListener('visibilitychange', show)
    window.addEventListener('pagehide', hide)
    window.addEventListener('pageshow', show)
    return () => {
      document.removeEventListener('visibilitychange', show)
      window.removeEventListener('pagehide', hide)
      window.removeEventListener('pageshow', show)
    }
  }, [])
  useEffect(() => {
    setRelations(null)
    if (!uid || !active) return
    let alive = true
    const fail = (e: unknown) => {
      if (alive) setRelations({ uid, error: firebaseMessage(e) })
    }
    const timer = setTimeout(() => fail({ code: 'unavailable' }), 12000)
    const unsubs = (['bookmarks', 'likes'] as const).map((kind) =>
      repo.relations(
        uid,
        kind,
        (ids) => {
          if (!alive) return
          setRelations((old) => {
            const next: NonNullable<typeof relations> = {
              ...(old?.uid === uid ? old : { uid }),
              [kind]: ids,
              error: old?.error ?? '',
            }
            if (next.bookmarks && next.likes) {
              clearTimeout(timer)
              next.error = ''
            }
            return next
          })
        },
        fail,
      ),
    )
    return () => {
      alive = false
      clearTimeout(timer)
      unsubs.forEach((u) => u())
    }
  }, [repo, uid, active, retry])
  const current = relations?.uid === uid ? relations : null
  const value: Session = {
    repo,
    uid,
    bookmarks: current?.bookmarks ?? [],
    likes: current?.likes ?? [],
    relationsReady: !uid || !!(current?.bookmarks && current?.likes),
    relationError: current?.error ?? '',
    login: () =>
      navigate(`${root}/login?return=${encodeURIComponent(location.pathname + location.search)}`),
  }
  if (!ready || !active)
    return (
      <Page title="みんなのリスト">
        <p role="status">{!active ? '画面へ戻ると最新の内容を読み直します。' : '読み込み中…'}</p>
      </Page>
    )
  return (
    <Context.Provider value={value}>
      {current?.error && (
        <div className="page-pad">
          <ErrorText>{current.error}</ErrorText>
          <PrimaryButton variant="secondary" onClick={() => setRetry((v) => v + 1)}>
            保存・いいねを読み直す
          </PrimaryButton>
        </div>
      )}
      <Routes>
        <Route index element={<Explore available />} />
        <Route path="login" element={<ListLogin />} />
        <Route path="mine" element={<OwnLists key={uid ?? 'guest'} />} />
        <Route path="bookmarks" element={<Bookmarks key={uid ?? 'guest'} />} />
        <Route path="list/:id" element={<Detail key={uid ?? 'guest'} />} />
        <Route path="*" element={<Navigate to={root} replace />} />
      </Routes>
    </Context.Provider>
  )
}
function ListLogin() {
  const [params] = useSearchParams()
  const back = params.get('return') ?? `${root}/mine`
  const target =
    (back === root || back.startsWith(`${root}?`) || back.startsWith(`${root}/`)) &&
    !back.startsWith(`${root}/login`)
      ? back
      : root
  return (
    <FirebasePreparation purpose="lists" shared>
      {() => <Navigate to={target} replace />}
    </FirebasePreparation>
  )
}
function Explore({ available }: { available: boolean }) {
  const navigate = useNavigate()
  const [params, setParams] = useSearchParams()
  const lists = params.get('tab') === 'lists'
  const [placeOpen, setPlaceOpen] = useState(!lists)
  return (
    <Page title="場所・リストを探す">
      <h1>次の行き先を探そう</h1>
      <div className="segmented public-search-tabs" role="tablist" aria-label="検索対象">
        <button
          role="tab"
          aria-selected={!lists}
          onClick={() => {
            setParams({ tab: 'places' })
            setPlaceOpen(true)
          }}
        >
          場所
        </button>
        <button
          role="tab"
          aria-selected={lists}
          onClick={() => {
            setPlaceOpen(false)
            setParams({ tab: 'lists' })
          }}
        >
          みんなのリスト
        </button>
      </div>
      {lists ? (
        available ? (
          <ListSearch />
        ) : (
          <p className="notice">
            この確認用画面では公開リストに接続していません。場所の検索は「場所」から利用できます。
          </p>
        )
      ) : (
        <>
          <p className="body-copy">場所の名前から探して、自分の「行きたい」に追加できます。</p>
          <PrimaryButton icon={Search} onClick={() => setPlaceOpen(true)}>
            場所の検索を開く
          </PrimaryButton>
          {placeOpen && (
            <PlaceSearch
              purpose="saved"
              onClose={() => navigate('/saved')}
              onFindLists={() => {
                setPlaceOpen(false)
                setParams({ tab: 'lists' })
              }}
            />
          )}
        </>
      )}
    </Page>
  )
}
function ListSearch() {
  const { repo } = useLists()
  const [params, setParams] = useSearchParams()
  const term = params.get('q') ?? ''
  const [input, setInput] = useState(term),
    [after, setAfter] = useState<string | null>(null)
  const [lists, setLists] = useState<PersonalList[] | null>(null),
    [error, setError] = useState(''),
    [retry, setRetry] = useState(0)
  useEffect(() => {
    let alive = true
    setLists(null)
    setError('')
    const fail = (e: unknown) => {
      if (alive) {
        setLists(null)
        setError(firebaseMessage(e))
      }
    }
    const timer = setTimeout(() => fail({ code: 'unavailable' }), 12000)
    const stop = repo.search(
      term,
      after,
      (rows) => {
        if (alive) {
          clearTimeout(timer)
          setLists(rows)
          setError('')
        }
      },
      fail,
    )
    const offline = () => fail({ code: 'unavailable' })
    window.addEventListener('offline', offline)
    return () => {
      alive = false
      clearTimeout(timer)
      stop()
      window.removeEventListener('offline', offline)
    }
  }, [repo, term, after, retry])
  const matches = lists?.filter((l) => matchesList(l, term))
  return (
    <>
      <p className="body-copy">季節やテーマから、誰かの「行きたい」を見つけよう。</p>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          setAfter(null)
          setParams({ tab: 'lists', q: input.trim() })
          setRetry((v) => v + 1)
        }}
      >
        <label className="field-label">
          タイトル・タグ
          <input
            type="search"
            maxLength={60}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="夏、雨の日、日帰り"
          />
        </label>
        <PrimaryButton type="submit" icon={Search}>
          リストを検索
        </PrimaryButton>
      </form>
      <ErrorText>{error}</ErrorText>
      {error && (
        <PrimaryButton variant="secondary" onClick={() => setRetry((v) => v + 1)}>
          もう一度検索
        </PrimaryButton>
      )}
      {!lists && !error && <p role="status">リストを検索中…</p>}
      {matches && (
        <section aria-label="リストの検索結果">
          <p role="status">
            {matches.length
              ? `${matches.length}件のリスト`
              : lists?.length === PUBLIC_PAGE_SIZE
                ? 'このページに一致するリストはありません。続きを検索できます。'
                : after
                  ? 'このページに一致するリストはありません。'
                  : '該当するリストはありません。'}
          </p>
          {matches.map((l) => (
            <ListCard key={l.id} list={l} />
          ))}
          {lists?.length === PUBLIC_PAGE_SIZE && (
            <PrimaryButton variant="secondary" onClick={() => setAfter(lists.at(-1)!.id)}>
              続きを検索
            </PrimaryButton>
          )}
          {after && (
            <PrimaryButton variant="ghost" onClick={() => setAfter(null)}>
              最初の検索結果に戻る
            </PrimaryButton>
          )}
        </section>
      )}
    </>
  )
}
function ListCard({ list, saved = false }: { list: PersonalList; saved?: boolean }) {
  const navigate = useNavigate(),
    { uid } = useLists()
  const owner = list.ownerId === uid
  return (
    <article className="public-list-card">
      {owner && <Tag>自分のリスト</Tag>}
      <button className="public-list-open" onClick={() => navigate(listPath(list.id))}>
        <h2>{list.title}</h2>
        <p>
          {list.authorName} · {list.area} · {list.itemCount}スポット
        </p>
        <p className="small muted">{list.tags}</p>
      </button>
      {/* Legacy self-bookmarks can only be removed from the saved-list screen. */}
      {(!owner || saved) && <Reaction id={list.id} kind="bookmarks" unavailable={owner} />}
    </article>
  )
}
function Reaction({
  id,
  kind,
  unavailable = false,
}: {
  id: string
  kind: 'bookmarks' | 'likes'
  unavailable?: boolean
}) {
  const session = useLists(),
    action = useListAction()
  const enabled = (kind === 'bookmarks' ? session.bookmarks : session.likes).includes(id)
  const label =
    kind === 'bookmarks'
      ? enabled
        ? 'リストの保存を解除'
        : 'リストを保存'
      : enabled
        ? 'いいねを取り消す'
        : 'リストにいいね'
  return (
    <>
      <PrimaryButton
        icon={kind === 'bookmarks' ? Bookmark : Heart}
        variant="secondary"
        aria-pressed={enabled}
        disabled={
          action.busy ||
          (session.uid !== null && !session.relationsReady) ||
          (unavailable && !enabled)
        }
        onClick={() => {
          if (!session.uid) {
            session.login()
            return
          }
          void action.run(() => session.repo.setRelation(session.uid!, kind, id, !enabled))
        }}
      >
        {action.busy ? '保存先と通信中…' : label}
      </PrimaryButton>
      <ErrorText>{action.error}</ErrorText>
    </>
  )
}
function NeedLogin({ text }: { text: string }) {
  const { login } = useLists()
  return (
    <>
      <p className="body-copy">{text}</p>
      <PrimaryButton onClick={login}>ログイン・新規登録</PrimaryButton>
    </>
  )
}
function Bookmarks() {
  const { uid, bookmarks, relationsReady, relationError } = useLists()
  return (
    <Page title="保存したリスト">
      <h1>保存したリスト</h1>
      <p className="body-copy">作成者が更新すると、ここからも最新の内容を確認できます。</p>
      {!uid ? (
        <NeedLogin text="リストの保存はログインして利用できます。" />
      ) : !relationsReady ? (
        !relationError && <p role="status">保存したリストを読み込み中…</p>
      ) : (
        <>
          {!bookmarks.length && <p>保存したリストはまだありません。</p>}
          {bookmarks.map((id) => (
            <BookmarkEntry key={id} id={id} />
          ))}
        </>
      )}
    </Page>
  )
}
function BookmarkEntry({ id }: { id: string }) {
  const { repo, uid } = useLists()
  const [list, setList] = useState<PersonalList | null>(null),
    [status, setStatus] = useState('読み込み中…'),
    [retry, setRetry] = useState(0)
  useEffect(() => {
    let alive = true
    setList(null)
    setStatus('読み込み中…')
    const fail = (e: unknown) => {
      if (alive) {
        setList(null)
        setStatus(
          (e as { code?: string })?.code === 'permission-denied'
            ? '現在表示できません'
            : firebaseMessage(e),
        )
      }
    }
    const timer = setTimeout(() => fail({ code: 'unavailable' }), 12000)
    const stop = repo.watch(
      id,
      (value) => {
        if (!alive) return
        clearTimeout(timer)
        setList(value?.visibility === 'public' ? value : null)
        setStatus('現在表示できません')
      },
      fail,
    )
    const offline = () => fail({ code: 'unavailable' })
    window.addEventListener('offline', offline)
    return () => {
      alive = false
      clearTimeout(timer)
      stop()
      window.removeEventListener('offline', offline)
    }
  }, [repo, id, uid, retry])
  return list ? (
    <ListCard list={list} saved />
  ) : (
    <article className="public-list-card">
      <p role="status">{status}</p>
      <Reaction id={id} kind="bookmarks" unavailable />
      <button className="text-button" onClick={() => setRetry((v) => v + 1)}>
        表示を確認し直す
      </button>
    </article>
  )
}
function OwnLists() {
  const { uid, repo } = useLists(),
    navigate = useNavigate()
  const [lists, setLists] = useState<PersonalList[] | null>(null),
    [error, setError] = useState(''),
    [retry, setRetry] = useState(0),
    [create, setCreate] = useState(false)
  useEffect(() => {
    if (!uid) return
    let alive = true
    setLists(null)
    setError('')
    const fail = (e: unknown) => {
      if (alive) {
        setLists(null)
        setError(firebaseMessage(e))
      }
    }
    const timer = setTimeout(() => fail({ code: 'unavailable' }), 12000)
    const stop = repo.own(
      uid,
      (rows) => {
        if (alive) {
          clearTimeout(timer)
          setLists(rows)
          setError('')
        }
      },
      fail,
    )
    return () => {
      alive = false
      clearTimeout(timer)
      stop()
    }
  }, [uid, repo, retry])
  return (
    <Page title="自分のリスト">
      <h1>自分のリスト</h1>
      <p className="body-copy">
        テーマを決めて、行きたい場所をまとめよう。最初は自分だけに見える非公開リストです。
      </p>
      {!uid ? (
        <NeedLogin text="名前付きリストの作成・公開にはログインが必要です。" />
      ) : (
        <>
          <ErrorText>{error}</ErrorText>
          {error && (
            <PrimaryButton onClick={() => setRetry((v) => v + 1)}>
              最新の内容を読み直す
            </PrimaryButton>
          )}
          {!lists && !error && <p role="status">読み込み中…</p>}
          {lists?.map((l) => (
            <button
              key={l.id}
              className="sharing-list-tile"
              onClick={() => navigate(listPath(l.id))}
            >
              <span>
                <strong>{l.title}</strong>
                <small>
                  {l.visibility === 'public' ? '公開中' : '非公開'} · {l.itemCount}スポット
                </small>
              </span>
            </button>
          ))}
          <PrimaryButton
            icon={Plus}
            disabled={!lists || lists.length >= 3}
            onClick={() => setCreate(true)}
          >
            個人リストを作る
          </PrimaryButton>
          <p className="small muted">
            3リストまで作成できます。招待制の共有リストとは別に保存します。
          </p>
          {create && (
            <ListEditor
              onClose={() => setCreate(false)}
              onCreated={(id) => navigate(listPath(id))}
            />
          )}
        </>
      )}
    </Page>
  )
}
function ListEditor({
  list,
  onClose,
  onCreated,
}: {
  list?: PersonalList
  onClose: () => void
  onCreated?: (id: string) => void
}) {
  const { repo, uid } = useLists(),
    action = useListAction()
  const [expected] = useState(list)
  const [fields, setFields] = useState<ListFields>(
    list ?? { title: '', tags: '', description: '', authorName: '', area: '' },
  )
  const labels = {
    title: 'リストのタイトル',
    tags: 'タグ（空白・読点で区切る）',
    description: 'リストの説明・紹介',
    authorName: '公開用の作成者表示名',
    area: '地域',
  }
  const max = { title: 60, tags: 100, description: 600, authorName: 30, area: 100 }
  return (
    <BottomSheet
      title={list ? 'リストを編集' : '非公開リストを作成'}
      onClose={() => !action.busy && onClose()}
    >
      <p className="body-copy">
        {list?.visibility === 'public'
          ? '変更は公開中のリストに反映されます。'
          : '公開を選ぶまでは自分だけに表示されます。'}
      </p>
      <form
        onSubmit={async (e) => {
          e.preventDefault()
          if (!uid) return
          const r = await action.run(async () => {
            if (expected) {
              await repo.edit(uid, expected, fields)
              return expected.id
            }
            return repo.create(uid, fields)
          })
          if (r) {
            onCreated?.(r.value)
            onClose()
          }
        }}
      >
        {(Object.keys(labels) as (keyof ListFields)[]).map((key) => (
          <label key={key} className="field-label">
            {labels[key]}
            {key === 'description' ? (
              <textarea
                aria-label={labels[key]}
                maxLength={max[key]}
                value={fields[key]}
                disabled={action.busy}
                onChange={(e) => setFields({ ...fields, [key]: e.target.value })}
              />
            ) : (
              <input
                required={!['tags'].includes(key)}
                maxLength={max[key]}
                value={fields[key]}
                disabled={action.busy}
                onChange={(e) => setFields({ ...fields, [key]: e.target.value })}
              />
            )}
          </label>
        ))}
        <ErrorText>{action.error}</ErrorText>
        <PrimaryButton type="submit" disabled={action.busy}>
          {list ? '変更を保存' : '非公開で作成'}
        </PrimaryButton>
      </form>
    </BottomSheet>
  )
}
function Detail() {
  const { id = '' } = useParams(),
    { uid, repo } = useLists(),
    navigate = useNavigate()
  const detail = useListDetail(repo, id, uid),
    action = useListAction()
  const [edit, setEdit] = useState(false),
    [place, setPlace] = useState<PublicItem | 'new' | null>(null),
    [confirm, setConfirm] = useState<'publish' | 'private' | 'delete' | null>(null)
  const list = detail.data?.list,
    owner = !!uid && list?.ownerId === uid
  return (
    <Page title="リストの詳細">
      {detail.loading && <p role="status">リストを読み込み中…</p>}
      <ErrorText>{detail.error}</ErrorText>
      {detail.error && (
        <>
          <PrimaryButton variant="secondary" onClick={detail.refresh}>
            最新の内容を読み直す
          </PrimaryButton>
          <Reaction id={id} kind="bookmarks" unavailable />
          <Reaction id={id} kind="likes" unavailable />
        </>
      )}
      {list && (
        <>
          <Tag>{list.visibility === 'public' ? '公開リスト' : '非公開・自分だけ'}</Tag>
          <h1>{list.title}</h1>
          <p>
            {list.authorName} · {list.area} · {list.itemCount}スポット
          </p>
          <p className="small muted">{list.tags}</p>
          <p className="body-copy public-list-description">{list.description}</p>
          {list.visibility === 'public' && !owner && (
            <div className="public-list-actions">
              <Reaction id={id} kind="bookmarks" />
              <Reaction id={id} kind="likes" />
            </div>
          )}
          {owner && (
            <>
              <div className="public-list-actions">
                <PrimaryButton variant="secondary" onClick={() => setEdit(true)}>
                  リストを編集
                </PrimaryButton>
                <PrimaryButton
                  variant="secondary"
                  onClick={() => setConfirm(list.visibility === 'public' ? 'private' : 'publish')}
                >
                  {list.visibility === 'public' ? '非公開にする' : 'リストを公開'}
                </PrimaryButton>
              </div>
              <PrimaryButton
                icon={Plus}
                disabled={list.itemCount >= 50}
                onClick={() => setPlace('new')}
              >
                場所をリストに追加
              </PrimaryButton>
            </>
          )}
          <ErrorText>{action.error}</ErrorText>
          <section aria-label="リストの場所">
            {!detail.data?.items.length && <p>まだ場所がありません。</p>}
            {detail.data?.items.map((item) => (
              <article className="public-list-card" key={item.id}>
                <CandidatePreview candidate={item.candidate} />
                <p className="body-copy public-list-description">{item.introduction}</p>
                {!owner && <SavePlace candidate={item.candidate} />}
                {owner && (
                  <>
                    <button className="text-button" onClick={() => setPlace(item)}>
                      紹介文を編集
                    </button>
                    <button
                      className="text-button"
                      disabled={action.busy}
                      onClick={() =>
                        void action.run(() => repo.place(uid!, list, item.candidate, '', true))
                      }
                    >
                      リストから場所を外す
                    </button>
                  </>
                )}
              </article>
            ))}
          </section>
          {owner && (
            <PrimaryButton variant="ghost" onClick={() => setConfirm('delete')}>
              個人リストを削除
            </PrimaryButton>
          )}
        </>
      )}
      {owner && list && edit && <ListEditor list={list} onClose={() => setEdit(false)} />}
      {owner && list && place && (
        <PlaceEditor
          list={list}
          item={place === 'new' ? undefined : place}
          onClose={() => setPlace(null)}
        />
      )}
      {owner && list && confirm && (
        <Modal
          title={
            confirm === 'publish'
              ? 'このリストを公開しますか？'
              : confirm === 'private'
                ? '非公開にしますか？'
                : 'リストを削除しますか？'
          }
          onClose={() => !action.busy && setConfirm(null)}
        >
          <p className="body-copy">
            {confirm === 'publish'
              ? 'タイトル・タグ・説明・表示名・地域・選んだ場所と紹介文を、ログインしていない人も閲覧できます。個人メモや招待制リストの情報は含めません。'
              : confirm === 'private'
                ? '検索や保存した人の画面から内容を閲覧できなくなります。'
                : 'リストと中の場所を削除します。元に戻せません。各自の「行きたい」に追加済みの場所は残ります。'}
          </p>
          <ErrorText>{action.error}</ErrorText>
          <PrimaryButton
            disabled={action.busy}
            onClick={async () => {
              const result = await action.run(() =>
                confirm === 'delete'
                  ? repo.remove(uid!, list)
                  : repo.edit(uid!, list, list, confirm === 'publish' ? 'public' : 'private'),
              )
              if (result) {
                setConfirm(null)
                if (confirm === 'delete') navigate(`${root}/mine`, { replace: true })
              }
            }}
          >
            確認して
            {confirm === 'publish'
              ? '公開する'
              : confirm === 'private'
                ? '非公開にする'
                : '削除する'}
          </PrimaryButton>
        </Modal>
      )}
    </Page>
  )
}
function PlaceEditor({
  list,
  item,
  onClose,
}: {
  list: PersonalList
  item?: PublicItem
  onClose: () => void
}) {
  const { uid, repo } = useLists(),
    { state } = useApp(),
    { outings } = useContent(),
    action = useListAction()
  const [expected] = useState(list)
  const candidates = [
    ...outings.filter((o) => state.savedEvents.includes(o.id)).map((o) => fromOuting(o)),
    ...state.savedWebSpots.map(fromWebSpot),
    ...state.links.map((l) => fromLink(l)),
  ]
  const unique = [...new Map(candidates.map((c) => [candidateKey(c), c])).values()]
  const [candidate, setCandidate] = useState<Candidate | null>(item?.candidate ?? null)
  const [title, setTitle] = useState(''),
    [url, setUrl] = useState(''),
    [area, setArea] = useState(''),
    [introduction, setIntroduction] = useState(item?.introduction ?? ''),
    [inputError, setInputError] = useState('')
  return (
    <BottomSheet
      title={item ? '場所の紹介文を編集' : 'リストに追加する場所'}
      onClose={() => !action.busy && onClose()}
    >
      <p className="body-copy">
        選んだ場所の名前・地域・URLと、ここで書く紹介文だけを保存します。個人メモは含めません。公開中のリストへの変更はすぐ反映されます。
      </p>
      {!candidate ? (
        <>
          <h2>自分の「行きたい」から選ぶ</h2>
          {unique.map((c) => (
            <button
              className="sharing-list-tile"
              key={candidateKey(c)}
              onClick={() => setCandidate(c)}
            >
              {c.title}
            </button>
          ))}
          <h2>場所のリンクを入力</h2>
          <label className="field-label">
            場所の名前
            <input maxLength={300} value={title} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <label className="field-label">
            場所の地域
            <input maxLength={300} value={area} onChange={(e) => setArea(e.target.value)} />
          </label>
          <label className="field-label">
            公開ページのURL
            <input
              type="url"
              maxLength={2048}
              value={url}
              onChange={(e) => setUrl(e.target.value)}
            />
          </label>
          <ErrorText>{inputError}</ErrorText>
          <PrimaryButton
            onClick={() => {
              try {
                if (!title.trim()) throw new Error('場所の名前を入力してください。')
                setCandidate({ ...fromLink({ title, url }), area: area.trim() })
                setInputError('')
              } catch (e) {
                setInputError((e as Error).message)
              }
            }}
          >
            追加する内容を確認
          </PrimaryButton>
        </>
      ) : (
        <>
          <CandidatePreview candidate={candidate} />
          <label className="field-label">
            公開用の紹介文（任意）
            <textarea
              aria-label="公開用の紹介文（任意）"
              maxLength={300}
              value={introduction}
              onChange={(e) => setIntroduction(e.target.value)}
              disabled={action.busy}
            />
          </label>
          <ErrorText>{action.error}</ErrorText>
          <PrimaryButton
            disabled={action.busy}
            onClick={async () => {
              if (await action.run(() => repo.place(uid!, expected, candidate, introduction)))
                onClose()
            }}
          >
            {item ? '紹介文を保存' : 'この場所をリストに追加'}
          </PrimaryButton>
          {!item && (
            <PrimaryButton variant="secondary" onClick={() => setCandidate(null)}>
              場所を選び直す
            </PrimaryButton>
          )}
        </>
      )}
    </BottomSheet>
  )
}
function SavePlace({ candidate }: { candidate: Candidate }) {
  const { state, update, toast, storageProtected } = useApp(),
    { outings } = useContent()
  const catalog = candidate.kind === 'catalog' && outings.some((o) => o.id === candidate.catalogId)
  const saved = catalog
    ? state.savedEvents.includes(candidate.catalogId!)
    : !!candidate.url &&
      (state.links.some((l) => savedUrlKey(l.url) === savedUrlKey(candidate.url!)) ||
        state.savedWebSpots.some((s) => savedUrlKey(s.sourceUrl) === savedUrlKey(candidate.url!)))
  const [error, setError] = useState('')
  return (
    <>
      <PrimaryButton
        icon={Heart}
        variant="secondary"
        disabled={saved || storageProtected || (!catalog && !candidate.url)}
        onClick={() => {
          try {
            if (catalog)
              update((s) => ({
                ...s,
                savedEvents: [...new Set([...s.savedEvents, candidate.catalogId!])],
              }))
            else if (candidate.url) {
              if (state.links.length >= 300)
                throw new Error('保存リンクは300件までです。不要なリンクを削除してください。')
              const link = normalizeSavedUrl(candidate.url)
              update((s) =>
                s.links.some((l) => savedUrlKey(l.url) === link.key)
                  ? s
                  : {
                      ...s,
                      links: [
                        ...s.links,
                        {
                          id: crypto.randomUUID(),
                          title: candidate.title,
                          url: link.url,
                          source: link.source,
                          addedAt: new Date().toISOString(),
                        },
                      ],
                    },
              )
            }
            toast('この端末の「行きたい」に追加しました')
          } catch (e) {
            setError((e as Error).message)
          }
        }}
      >
        {saved ? '行きたいに追加済み' : '自分の行きたいに追加'}
      </PrimaryButton>
      <ErrorText>{error}</ErrorText>
    </>
  )
}
