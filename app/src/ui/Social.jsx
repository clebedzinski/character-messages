// Stories (the row at the top of your chats and the full-screen viewer) and
// the social feed screen.
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useApp } from '../store.js'
import { Avatar, IconBack, ViewableImage, fileToDataUrl } from '../main.js'
import { useBackHandler } from '../backstack.js'
import { liveStories } from '../social.js'
import { Confirm } from './Floating.jsx'

function ago(t) {
  const m = Math.max(1, Math.round((Date.now() - t) / 60_000))
  if (m < 60) return `${m}m`
  const h = Math.round(m / 60)
  return h < 24 ? `${h}h` : `${Math.round(h / 24)}d`
}
const av = (c, size, press) => <Avatar id={c.id} name={c.name} description={c.description} category={c.category} gender={c.gender} override={c.avatarOverride} size={size} press={press} />

export function IconFeed() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true">
      <path fill="currentColor" d="M4 4h16a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Zm1 2v12h14V6H5Zm2 2h4v4H7V8Zm6 0h4v1.5h-4V8Zm0 3h4v1.5h-4V11Zm-6 3.5h10V16H7v-1.5Z" />
    </svg>
  )
}

// ---------- stories ----------
export function StoriesRow() {
  const app = useApp()
  const [open, setOpen] = useState(null)
  const people = useMemo(
    () =>
      app.characters
        .filter((c) => !c.blocked && liveStories(c).length)
        .sort((a, b) => Number(liveStories(a).every((x) => x.seen)) - Number(liveStories(b).every((x) => x.seen)) || (b.storyAt ?? 0) - (a.storyAt ?? 0)),
    [app.characters],
  )
  if (app.settings.stories === false || !people.length) return null
  return (
    <>
      <div className="stories-row" data-testid="stories-row">
        {people.map((c) => {
          const unseen = liveStories(c).some((x) => !x.seen)
          return (
            <button key={c.id} type="button" className={`story-bubble ${unseen ? 'unseen' : ''}`} onClick={() => setOpen(c.id)} data-testid="story-bubble">
              <span className="story-ring">{av(c, 56)}</span>
              <small>{c.name.split(' ')[0]}</small>
            </button>
          )
        })}
      </div>
      {open && <StoryViewer people={people.map((c) => c.id)} startId={open} onClose={() => setOpen(null)} />}
    </>
  )
}

export function StoryViewer({ people, startId, onClose }) {
  const app = useApp()
  const [who, setWho] = useState(startId)
  const c = app.characters.find((x) => x.id === who)
  const stories = c ? liveStories(c) : []
  const [i, setI] = useState(() => Math.max(0, stories.findIndex((x) => !x.seen)))
  const [reply, setReply] = useState('')
  const [paused, setPaused] = useState(false)
  const [t, setT] = useState(0)
  useBackHandler(true, onClose)
  const story = stories[i]
  const img = story ? app.images.find((x) => x.id === story.imageId) : null
  function nextPerson(dir) {
    const k = people.indexOf(who) + dir
    if (k < 0 || k >= people.length) return onClose()
    const n = app.characters.find((x) => x.id === people[k])
    setWho(people[k])
    const list = n ? liveStories(n) : []
    setI(dir > 0 ? Math.max(0, list.findIndex((x) => !x.seen)) : Math.max(0, list.length - 1))
    setT(0)
  }
  function step(dir) {
    setT(0)
    if (i + dir < 0) return nextPerson(-1)
    if (i + dir >= stories.length) return nextPerson(1)
    setI(i + dir)
  }
  useEffect(() => {
    if (story) app.markStorySeen(who, story.id)
  }, [who, story?.id])
  useEffect(() => {
    if (paused || !story) return
    const id = window.setInterval(() => setT((x) => x + 100), 100)
    return () => window.clearInterval(id)
  }, [paused, story?.id])
  useEffect(() => {
    if (t >= 6000) step(1)
  }, [t])
  if (!c || !story) {
    if (c && !story) window.setTimeout(onClose, 0)
    return null
  }
  return createPortal(
    <div className="story-viewer" data-testid="story-viewer">
      <div className="story-bars">
        {stories.map((x, k) => (
          <span key={x.id}>
            <i style={{ width: k < i ? '100%' : k === i ? `${Math.min(100, t / 60)}%` : '0%' }} />
          </span>
        ))}
      </div>
      <div className="story-head">
        {av(c, 32)}
        <b>{c.name}</b>
        <small>{ago(story.at)}</small>
        <button type="button" className="icon-btn" aria-label="Close stories" onClick={onClose} data-testid="story-close">
          ✕
        </button>
      </div>
      <div
        className="story-stage"
        onPointerDown={() => setPaused(true)}
        onPointerUp={(e) => {
          setPaused(false)
          const r = e.currentTarget.getBoundingClientRect()
          step(e.clientX - r.left < r.width / 3 ? -1 : 1)
        }}
        onPointerCancel={() => setPaused(false)}
        data-testid="story-stage"
      >
        {img?.src ? <img src={img.src} alt={story.caption} draggable={false} /> : <div className="story-missing">📷</div>}
        {story.caption && <p className="story-caption">{story.caption}</p>}
      </div>
      <form
        className="story-reply"
        onSubmit={(e) => {
          e.preventDefault()
          const text = reply.trim()
          if (!text) return
          setReply('')
          app.replyToStory(c.id, story, text)
          setPaused(false)
        }}
      >
        <input
          value={reply}
          onChange={(e) => setReply(e.target.value)}
          onFocus={() => setPaused(true)}
          onBlur={() => setPaused(false)}
          placeholder={`Reply to ${c.name.split(' ')[0]}…`}
          data-testid="story-reply"
        />
        {['😍', '😂', '🔥'].map((e) => (
          <button key={e} type="button" className="story-quick" onClick={() => app.replyToStory(c.id, story, e)}>
            {e}
          </button>
        ))}
        <button type="submit" className="story-send" disabled={!reply.trim()} data-testid="story-send">
          Send
        </button>
      </form>
    </div>,
    document.body,
  )
}

// ---------- feed ----------
function PostCard({ post }) {
  const app = useApp()
  const [text, setText] = useState('')
  const [showAll, setShowAll] = useState(false)
  const [doomed, setDoomed] = useState(false)
  const me = app.personaFor(null)?.name || app.settings.displayName || 'You'
  const author = post.authorId === 'user' ? null : app.characters.find((c) => c.id === post.authorId)
  const img = post.imageId ? app.images.find((x) => x.id === post.imageId) : null
  const name = (id) => (id === 'user' ? me : app.characters.find((c) => c.id === id)?.name ?? 'Someone')
  const liked = post.likes.includes('user')
  const comments = showAll ? post.comments : post.comments.slice(-3)
  return (
    <article className="post" data-testid="post">
      <header className="post-head">
        {author ? (
          <button type="button" className="post-who" onClick={() => app.go({ name: 'contact', id: author.id })}>
            {av(author, 40)}
          </button>
        ) : (
          <span className="letter-avatar post-me">{me.slice(0, 1).toUpperCase()}</span>
        )}
        <span className="post-copy">
          <b>{author?.name ?? me}</b>
          <small>{ago(post.at)}</small>
        </span>
        {post.authorId === 'user' && (
          <button type="button" className="icon-btn small" aria-label="Delete post" onClick={() => setDoomed(true)}>
            ✕
          </button>
        )}
      </header>
      {post.text && <p className="post-text">{post.text}</p>}
      {img?.src && <ViewableImage src={img.src} name="post" alt={post.photo ?? ''} className="post-pic" />}
      <div className="post-actions">
        <button type="button" className={liked ? 'liked' : ''} onClick={() => app.toggleLike(post.id)} data-testid="post-like" aria-pressed={liked}>
          {liked ? '❤️' : '🤍'} {post.likes.length || ''}
        </button>
        <span className="post-likers">{post.likes.length ? `Liked by ${post.likes.slice(0, 3).map(name).map((n) => n.split(' ')[0]).join(', ')}${post.likes.length > 3 ? ` and ${post.likes.length - 3} more` : ''}` : ''}</span>
      </div>
      {post.comments.length > 3 && !showAll && (
        <button type="button" className="link post-more" onClick={() => setShowAll(true)}>
          View all {post.comments.length} comments
        </button>
      )}
      <ul className="post-comments">
        {comments.map((cm) => (
          <li key={cm.id} data-testid="post-comment">
            <b>{name(cm.authorId).split(' ')[0]}</b> {cm.text}
          </li>
        ))}
      </ul>
      <form
        className="post-reply"
        onSubmit={(e) => {
          e.preventDefault()
          app.comment(post.id, text)
          setText('')
        }}
      >
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Add a comment…" data-testid="post-comment-input" />
        <button type="submit" className="text-action" disabled={!text.trim()}>
          Post
        </button>
      </form>
      {doomed && (
        <Confirm
          title="Delete this post?"
          confirmLabel="Delete"
          danger
          onCancel={() => setDoomed(false)}
          onConfirm={() => {
            app.deletePost(post.id)
            setDoomed(false)
          }}
        />
      )}
    </article>
  )
}

export function FeedScreen() {
  const app = useApp()
  const [text, setText] = useState('')
  const [pic, setPic] = useState(null)
  const [posting, setPosting] = useState(false)
  const file = useRef(null)
  const posts = app.feed?.posts ?? []
  useEffect(() => {
    app.updateSettings({ feedSeenAt: Date.now() })
  }, [posts.length])
  const people = app.characters.filter((c) => !c.blocked && app.mainConvOf(c.id))
  return (
    <div className="screen feed-screen" data-testid="feed-screen">
      <header className="topbar">
        <button className="icon-btn" aria-label="Back" onClick={app.back}>
          <IconBack />
        </button>
        <h1 className="title">Feed</h1>
      </header>
      <div className="feed-body">
        <StoriesRow />
        {app.settings.feed === false && <p className="hint feed-off">Characters don't post on their own while the feed is off (Settings → Story & relationships).</p>}
        <form
          className="post-new"
          onSubmit={async (e) => {
            e.preventDefault()
            if (!text.trim() && !pic) return
            setPosting(true)
            try {
              await app.userPost(text, pic)
              setText('')
              setPic(null)
            } finally {
              setPosting(false)
            }
          }}
        >
          <textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder="What's on your mind?" data-testid="post-new-text" />
          {pic && (
            <div className="post-new-pic">
              <img src={pic} alt="" />
              <button type="button" className="icon-btn small" aria-label="Remove photo" onClick={() => setPic(null)}>
                ✕
              </button>
            </div>
          )}
          <div className="post-new-bar">
            <button type="button" className="text-action" onClick={() => file.current?.click()}>
              📷 Photo
            </button>
            <input
              ref={file}
              type="file"
              accept="image/*"
              hidden
              onChange={async (e) => {
                const f = e.target.files?.[0]
                e.target.value = ''
                if (f) setPic(await fileToDataUrl(f))
              }}
            />
            <button type="submit" className="btn primary" disabled={posting || (!text.trim() && !pic)} data-testid="post-new-go">
              Post
            </button>
          </div>
        </form>
        {posts.length === 0 && (
          <div className="empty">
            <p>Nothing here yet. Characters you text post here every few hours, and they'll see what you post.</p>
            {people.length > 0 && (
              <button type="button" className="text-action" onClick={() => app.postNow(people[Math.floor(Math.random() * people.length)].id)} data-testid="feed-nudge">
                Ask someone to post
              </button>
            )}
          </div>
        )}
        {posts.map((p) => (
          <PostCard key={p.id} post={p} />
        ))}
      </div>
    </div>
  )
}
