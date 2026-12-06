// Characters' social lives: 24-hour stories (photos from their day you tap
// through and reply to) and a feed where they post, comment on each other's
// posts and like yours. Runs inside useLife(); the feed is one 'meta' record.
import { useEffect, useRef, useState } from 'react'
import { completeOnce, stripHiddenTags, clip, makeId, hasUsableModel, getDb } from './main.js'
import { makePhoto, imageRecordSrc, genWith } from './images.js'

const DAY = 86_400_000
const STORY_GAP = 25 * 60_000 // between any two stories
const STORY_EACH = 5 * 3_600_000 // per character
const POST_GAP = 150 * 60_000 // between character posts
const SNAP_STYLE =
  'Photorealistic smartphone photo, natural light, candid, slight grain, vertical framing, like an Instagram story. No people, no faces, no text or watermarks.'

export function liveStories(c, now = Date.now()) {
  return (c?.stories ?? []).filter((x) => now - x.at < DAY)
}

export function useSocial(core, { saveImage, bumpBond, s, once, json }) {
  const [feed, setFeedState] = useState(null)
  const feedRef = useRef(null)
  const started = useRef(Date.now())
  const lastRun = useRef(0)
  const setFeed = async (next) => {
    feedRef.current = next
    setFeedState(next)
    await (await getDb()).put('meta', { id: 'feed', ...next })
  }
  async function loadFeed() {
    if (feedRef.current) return feedRef.current
    const rec = await (await getDb()).get('meta', 'feed')
    const f = { posts: rec?.posts ?? [] }
    feedRef.current = f
    setFeedState(f)
    return f
  }
  useEffect(() => {
    loadFeed().catch(() => null)
  }, [])
  const mutatePost = async (postId, fn) => {
    const f = await loadFeed()
    await setFeed({ ...f, posts: f.posts.map((p) => (p.id === postId ? fn(p) : p)) })
  }

  // A reply is usable only when it is JSON with these fields filled in.
  const has = (keys) => (v) => {
    try {
      const j = json(v)
      return keys.every((k) => (Array.isArray(j[k]) ? true : String(j[k] ?? '').trim()))
    } catch {
      return false
    }
  }
  // People you actually talk to one-on-one, who aren't blocked.
  function circle() {
    const ids = new Set(core.conversationsRef.current.filter((c) => c.characterIds.length === 1 && !c.archived).map((c) => c.characterIds[0]))
    return core.charactersRef.current.filter((c) => ids.has(c.id) && !c.blocked)
  }
  const brief = (c) => `${c.name}: ${clip(c.description || c.persona || '', 160)}`

  // ---------- stories ----------
  async function postStory(c) {
    const sys = 'You write social media stories for characters. Reply with JSON only.'
    const input = `${brief(c)}\nPersona: ${clip(c.persona ?? '', 800)}${c.growth ? `\nLately: ${c.growth}` : ''}\nIt's ${new Date().toLocaleString([], { weekday: 'long', hour: 'numeric', minute: '2-digit' })}.\n\nWhat would ${c.name} post to their 24-hour story right now, from their day? Return {"photo":"what the photo shows: a place, food, an object, a view, a pet; no people","caption":"short caption in their voice, emoji welcome, under 12 words"}.`
    const out = await completeOnce(s(), sys, input, 200, { temperature: 0.95, validate: has(['photo', 'caption']), maxAttempts: 3, priority: 'low' })
    const j = json(out)
    const prompt = `${String(j.photo).slice(0, 300)}. ${SNAP_STYLE}`
    const r = await makePhoto(s(), prompt, { shape: 'portrait' })
    if (r.demo) throw new Error('No image service answered')
    const rec = await saveImage({
      id: makeId('img'),
      from: c.id,
      kind: 'story',
      prompt,
      blob: r.blob,
      dataUrl: r.blob ? undefined : r.url,
      createdAt: Date.now(),
      provider: `📸 ${c.name.split(' ')[0]} · ${r.provider}`,
      gen: genWith(r, { brief: `A story photo ${c.name} posted: ${String(j.photo).slice(0, 300)}`, writer: { system: sys, input, output: out } }),
    })
    const story = { id: makeId('st'), at: Date.now(), imageId: rec.id, caption: stripHiddenTags(String(j.caption ?? '')).slice(0, 120) }
    const fresh = core.findCharacter(c.id)
    await core.patchCharacter(c.id, { stories: [...liveStories(fresh), story], storyAt: story.at })
    return story
  }
  async function storyNow(characterId) {
    const c = core.findCharacter(characterId)
    if (!c) return
    return once(`story:${c.id}`, () => postStory(c).catch((err) => core.fail(err)))
  }
  async function markStorySeen(characterId, storyId) {
    const c = core.findCharacter(characterId)
    if (!c?.stories?.some((x) => x.id === storyId && !x.seen)) return
    await core.patchCharacter(characterId, { stories: c.stories.map((x) => (x.id === storyId ? { ...x, seen: true } : x)) })
  }
  async function replyToStory(characterId, story, text) {
    let conv = core.conversationsRef.current.find((c) => c.characterIds.length === 1 && c.characterIds[0] === characterId && !c.archived)
    if (!conv) {
      await core.startChat([characterId])
      conv = core.conversationsRef.current.find((c) => c.characterIds.length === 1 && c.characterIds[0] === characterId)
    }
    if (!conv) return
    await core.send(conv.id, text, null, null, { storyReply: { characterId, caption: story.caption, imageId: story.imageId } })
    core.showToast('Reply sent', 2000, { label: 'Open chat', run: () => core.go({ name: 'chat', id: conv.id, tab: 'chat' }) })
  }

  // ---------- feed ----------
  async function reactToPost(postId, { onlyAuthorReply = false, userComment = '' } = {}) {
    const f = await loadFeed()
    const post = f.posts.find((p) => p.id === postId)
    if (!post) return
    const author = post.authorId === 'user' ? null : core.findCharacter(post.authorId)
    const userName = core.userNameFor(null)
    const crowd = onlyAuthorReply ? (author ? [author] : []) : circle().filter((c) => c.id !== post.authorId).sort(() => Math.random() - 0.5).slice(0, 3)
    if (!crowd.length) return
    const thread = post.comments.map((cm) => `${cm.authorId === 'user' ? userName : core.findCharacter(cm.authorId)?.name ?? 'Someone'}: ${cm.text}`).join('\n')
    const out = await completeOnce(
      s(),
      'You write social media reactions for a group of characters who know each other. Reply with JSON only.',
      [
        `Post by ${author ? author.name : `${userName} (the user)`}: "${post.text}"${post.photo ? ` [photo: ${post.photo}]` : ''}`,
        thread ? `Comments so far:\n${thread}` : 'No comments yet.',
        userComment ? `${userName} just commented: "${userComment}". ${author?.name ?? 'The author'} replies to it.` : '',
        `Characters reacting:\n${crowd.map(brief).join('\n')}`,
        `For each, return whether they like the post and an optional short comment in their own voice (empty if they'd just like it). They can tease each other and reply to other comments: a little group drama is good. Return {"reactions":[{"name":"exact name","like":true,"comment":"..."}]}`,
      ]
        .filter(Boolean)
        .join('\n\n'),
      500,
      { temperature: 0.9, validate: has(['reactions']), maxAttempts: 3, priority: 'low' },
    )
    const j = json(out)
    const now = Date.now()
    await mutatePost(postId, (p) => {
      const likes = new Set(p.likes)
      const comments = [...p.comments]
      ;(j.reactions ?? []).forEach((r, i) => {
        const c = crowd.find((x) => x.name.toLowerCase() === String(r.name ?? '').toLowerCase()) ?? crowd[i]
        if (!c) return
        if (r.like) likes.add(c.id)
        const text = stripHiddenTags(String(r.comment ?? '')).trim()
        if (text) comments.push({ id: makeId('cm'), authorId: c.id, text: text.slice(0, 280), at: now + i * 1000 })
      })
      return { ...p, likes: [...likes], comments, reacted: true }
    })
    if (post.authorId === 'user') {
      const after = feedRef.current.posts.find((p) => p.id === postId)
      const n = after ? after.likes.length : 0
      if (n) core.showToast(`❤️ ${n} like${n > 1 ? 's' : ''} on your post`, 3000, { label: 'See', run: () => core.go({ name: 'feed' }) })
    }
  }
  async function characterPost(c) {
    const sys = 'You write social media posts for characters. Reply with JSON only.'
    const input = `${brief(c)}\nPersona: ${clip(c.persona ?? '', 800)}${c.growth ? `\nLately: ${c.growth}` : ''}\nIt's ${new Date().toLocaleString([], { weekday: 'long', hour: 'numeric' })}.\n\nWrite a post ${c.name} would share on their feed right now: a thought, news, a hot take, something from their day. Return {"text":"the post, 1 to 3 sentences, their voice","photo":"what an attached photo shows (no people), or empty for text only"}.`
    const out = await completeOnce(s(), sys, input, 300, { temperature: 0.95, validate: has(['text']), maxAttempts: 3, priority: 'low' })
    const j = json(out)
    let imageId = null
    const photo = String(j.photo ?? '').trim()
    if (photo) {
      try {
        const prompt = `${photo.slice(0, 300)}. ${SNAP_STYLE.replace('vertical framing, like an Instagram story', 'square framing')}`
        const r = await makePhoto(s(), prompt, { shape: 'square' })
        if (!r.demo)
          imageId = (
            await saveImage({
              id: makeId('img'),
              from: c.id,
              kind: 'post',
              prompt,
              blob: r.blob,
              dataUrl: r.blob ? undefined : r.url,
              createdAt: Date.now(),
              provider: `📰 ${c.name.split(' ')[0]} · ${r.provider}`,
              gen: genWith(r, { brief: `The photo on ${c.name}'s post: ${photo.slice(0, 300)}`, writer: { system: sys, input, output: out } }),
            })
          ).id
      } catch {
        /* text-only is fine */
      }
    }
    const post = { id: makeId('post'), authorId: c.id, at: Date.now(), text: stripHiddenTags(String(j.text ?? '')).slice(0, 600), photo, imageId, likes: [], comments: [], reactAt: Date.now() + 60_000 + Math.random() * 240_000 }
    if (!post.text) return
    const f = await loadFeed()
    await setFeed({ ...f, posts: [post, ...f.posts].slice(0, 200) })
    return post
  }
  async function postNow(characterId) {
    const c = core.findCharacter(characterId)
    if (c) return once(`post:${c.id}`, () => characterPost(c).catch((err) => core.fail(err)))
  }
  async function userPost(text, imageDataUrl) {
    const f = await loadFeed()
    let imageId = null
    if (imageDataUrl) imageId = (await saveImage({ id: makeId('img'), from: 'user', kind: 'post', prompt: text.slice(0, 200), dataUrl: imageDataUrl, createdAt: Date.now(), provider: '📰 You' })).id
    const post = { id: makeId('post'), authorId: 'user', at: Date.now(), text: text.trim().slice(0, 1000), imageId, likes: [], comments: [], reactAt: Date.now() + 15_000 + Math.random() * 45_000 }
    await setFeed({ ...f, posts: [post, ...f.posts] })
    core.noteEvent?.('feed-post')
    return post
  }
  async function toggleLike(postId) {
    await mutatePost(postId, (p) => ({ ...p, likes: p.likes.includes('user') ? p.likes.filter((x) => x !== 'user') : [...p.likes, 'user'] }))
    const p = feedRef.current.posts.find((x) => x.id === postId)
    if (p?.authorId !== 'user' && p.likes.includes('user') && !p.likedOnce) {
      await mutatePost(postId, (x) => ({ ...x, likedOnce: true }))
      const conv = core.conversationsRef.current.find((c) => c.characterIds.length === 1 && c.characterIds[0] === p.authorId)
      if (conv) bumpBond(conv.id, p.authorId, { closeness: 1 }, 'You liked their post')
    }
  }
  async function comment(postId, text) {
    const t = text.trim()
    if (!t) return
    await mutatePost(postId, (p) => ({ ...p, comments: [...p.comments, { id: makeId('cm'), authorId: 'user', text: t.slice(0, 500), at: Date.now() }] }))
    const p = feedRef.current.posts.find((x) => x.id === postId)
    if (p && p.authorId !== 'user' && hasUsableModel(s())) {
      window.setTimeout(() => once(`react:${postId}`, () => reactToPost(postId, { onlyAuthorReply: true, userComment: t }).catch(() => null)), 4000 + Math.random() * 6000)
    }
  }
  async function deletePost(postId) {
    const f = await loadFeed()
    await setFeed({ ...f, posts: f.posts.filter((p) => p.id !== postId) })
  }

  // ---------- the clock ----------
  async function tick() {
    const now = Date.now()
    if (now - lastRun.current < 30_000 || !hasUsableModel(s())) return
    lastRun.current = now
    const f = await loadFeed()
    for (const p of f.posts.filter((x) => !x.reacted && x.reactAt && x.reactAt <= now).slice(0, 1)) await once(`react:${p.id}`, () => reactToPost(p.id).catch(() => mutatePost(p.id, (x) => ({ ...x, reacted: true }))))
    if (now - started.current < 90_000) return
    const hour = new Date(now).getHours()
    if (hour < 8 || hour >= 23) return
    const people = circle().sort(() => Math.random() - 0.5)
    const clock = s().socialClock ?? {}
    if (s().stories !== false && now - (clock.story ?? 0) > STORY_GAP) {
      const c = people.find((x) => now - (x.storyAt ?? 0) > STORY_EACH && (core.availabilityOf?.(x.id)?.state ?? 'free') !== 'asleep')
      if (c) {
        core.commitSettings({ ...s(), socialClock: { ...clock, story: now } })
        await once(`story:${c.id}`, () => postStory(c).catch((err) => console.warn('Story failed:', err)))
        return
      }
    }
    if (s().feed !== false && now - (clock.post ?? 0) > POST_GAP) {
      const c = people.find((x) => (core.availabilityOf?.(x.id)?.state ?? 'free') !== 'asleep')
      if (c) {
        core.commitSettings({ ...s(), socialClock: { ...(s().socialClock ?? {}), post: now } })
        await once(`post:${c.id}`, () => characterPost(c).catch((err) => console.warn('Post failed:', err)))
      }
    }
  }

  // A post's photo swapped for a newer one (Generate another).
  async function swapPostImage(oldId, newId) {
    const f = await loadFeed()
    if (!f.posts.some((p) => p.imageId === oldId)) return false
    await setFeed({ ...f, posts: f.posts.map((p) => (p.imageId === oldId ? { ...p, imageId: newId } : p)) })
    return true
  }
  return { feed, loadFeed, swapPostImage, storyNow, markStorySeen, replyToStory, postNow, userPost, toggleLike, comment, deletePost, socialTick: tick }
}
