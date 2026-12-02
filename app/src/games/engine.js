// Five fast rhythm games. Each game is a small class driven by a shared
// canvas loop: update(now), draw(ctx, now), and pointer handlers. Times are in
// milliseconds since the music started.

export const GAMES = {
  tap: { name: 'Tempo', icon: '🥁', how: 'Tap anywhere the moment each beat hits the line.' },
  hold: { name: 'Hold On', icon: '✊', how: 'Press as a bar reaches the line, hold it, let go when it ends.' },
  swipe: { name: 'Follow My Lead', icon: '👉', how: 'Swipe the way each arrow points, right on the beat.' },
  trace: { name: 'Stay With Me', icon: '🌀', how: 'Keep your finger on the glowing orb as it moves.' },
  surge: { name: 'Build It Up', icon: '📈', how: 'Tap to push the meter up. Keep it inside the moving zone.' },
}

export function gameConfig({ type, difficulty = 5, speed = 5, scale = 0 }) {
  const d = Math.max(1, Math.min(10, Math.round(difficulty + scale * 1.5)))
  const s = Math.max(1, Math.min(10, Math.round(speed + scale)))
  return {
    type: GAMES[type] ? type : 'tap',
    difficulty: d,
    speed: s,
    bpm: 70 + s * 12,
    duration: Math.round(16000 + d * 1700),
    travel: Math.max(700, 1900 - s * 100),
    perfect: Math.max(32, 75 - d * 4),
    good: Math.max(80, 165 - d * 7),
  }
}

export function rating(acc) {
  return acc >= 95 ? 'Perfect' : acc >= 85 ? 'Amazing' : acc >= 70 ? 'Great' : acc >= 50 ? 'Good' : acc >= 30 ? 'Shaky' : 'Missed it'
}

// ---------- sound ----------
export class Beat {
  constructor(enabled) {
    this.enabled = enabled
    this.ctx = null
  }
  start() {
    if (!this.enabled) return
    try {
      this.ctx = this.ctx ?? new (window.AudioContext || window.webkitAudioContext)()
      this.ctx.resume?.()
    } catch {
      this.ctx = null
    }
  }
  kick(strong = true) {
    const c = this.ctx
    if (!c) return
    const o = c.createOscillator()
    const g = c.createGain()
    o.frequency.setValueAtTime(strong ? 150 : 110, c.currentTime)
    o.frequency.exponentialRampToValueAtTime(40, c.currentTime + 0.12)
    g.gain.setValueAtTime(strong ? 0.7 : 0.35, c.currentTime)
    g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + 0.15)
    o.connect(g).connect(c.destination)
    o.start()
    o.stop(c.currentTime + 0.16)
  }
  blip(good = true) {
    const c = this.ctx
    if (!c) return
    const o = c.createOscillator()
    const g = c.createGain()
    o.type = good ? 'triangle' : 'sawtooth'
    o.frequency.setValueAtTime(good ? 880 : 160, c.currentTime)
    g.gain.setValueAtTime(0.18, c.currentTime)
    g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + 0.09)
    o.connect(g).connect(c.destination)
    o.start()
    o.stop(c.currentTime + 0.1)
  }
  stop() {
    this.ctx?.close?.().catch(() => {})
    this.ctx = null
  }
}

// ---------- charts ----------
function rng(seed) {
  let s = seed >>> 0
  return () => {
    s = (Math.imul(s ^ (s >>> 15), 2246822507) + 0x9e3779b9) >>> 0
    return s / 4294967296
  }
}
// Beat-grid note times. Harder games add off-beats and quick doubles.
function chart(cfg, rand, lead = 1600) {
  const beat = 60000 / cfg.bpm
  const out = []
  const d = cfg.difficulty
  for (let t = lead; t < cfg.duration - 400; t += beat) {
    const restChance = d <= 3 ? 0.22 : d <= 6 ? 0.1 : 0.04
    if (rand() > restChance) out.push(t)
    if (d >= 4 && rand() < (d - 3) * 0.07) out.push(t + beat / 2)
    if (d >= 7 && rand() < (d - 6) * 0.06) out.push(t + beat / 4)
  }
  return out.sort((a, b) => a - b)
}

// ---------- base ----------
class Game {
  constructor(cfg, w, h, seed = Date.now()) {
    this.cfg = cfg
    this.w = w
    this.h = h
    this.rand = rng(seed)
    this.beatMs = 60000 / cfg.bpm
    this.stats = { perfect: 0, good: 0, miss: 0, combo: 0, best: 0 }
    this.flash = null
    this.hitY = h * 0.78
  }
  judge(kind, now) {
    this.stats[kind] += 1
    if (kind === 'miss') this.stats.combo = 0
    else {
      this.stats.combo += 1
      this.stats.best = Math.max(this.stats.best, this.stats.combo)
    }
    this.flash = { kind, at: now }
    this.onJudge?.(kind)
  }
  // Mashing does not pay: a tap far from any note counts as a miss.
  stray(now, notes) {
    const near = notes.some((n) => !n.done && Math.abs(n.t - now) <= this.cfg.good * 2.5)
    if (!near && now > 1200) this.judge('miss', now)
  }
  accuracy() {
    const { perfect, good, miss } = this.stats
    const n = perfect + good + miss
    return n ? Math.round(((perfect + good * 0.6) / n) * 100) : 0
  }
  result() {
    const accuracy = this.accuracy()
    return { accuracy, rating: rating(accuracy), combo: this.stats.best, ...this.stats }
  }
  drawJudge(ctx, now) {
    if (!this.flash || now - this.flash.at > 450) return
    const a = 1 - (now - this.flash.at) / 450
    const text = this.flash.kind === 'perfect' ? 'Perfect!' : this.flash.kind === 'good' ? 'Good' : 'Miss'
    ctx.save()
    ctx.globalAlpha = a
    ctx.fillStyle = this.flash.kind === 'perfect' ? '#ffe066' : this.flash.kind === 'good' ? '#8ef0c0' : '#ff6b8b'
    ctx.font = `700 ${Math.round(this.w * 0.09)}px Roboto, system-ui, sans-serif`
    ctx.textAlign = 'center'
    ctx.fillText(text, this.w / 2, this.h * 0.42 - (1 - a) * 20)
    ctx.restore()
  }
  drawLine(ctx, now) {
    const pulse = 1 - ((now % this.beatMs) / this.beatMs)
    ctx.strokeStyle = `rgba(255,255,255,${0.35 + pulse * 0.5})`
    ctx.lineWidth = 3 + pulse * 3
    ctx.beginPath()
    ctx.moveTo(this.w * 0.12, this.hitY)
    ctx.lineTo(this.w * 0.88, this.hitY)
    ctx.stroke()
  }
  noteY(t, now) {
    return this.hitY - ((t - now) / this.cfg.travel) * (this.hitY - this.h * 0.06)
  }
  onDown() {}
  onMove() {}
  onUp() {}
  update() {}
}

// 1. Tempo: tap on the beat.
class Tempo extends Game {
  constructor(...a) {
    super(...a)
    this.notes = chart(this.cfg, this.rand).map((t) => ({ t, done: false }))
  }
  update(now) {
    for (const n of this.notes) if (!n.done && now - n.t > this.cfg.good) ((n.done = true), this.judge('miss', now))
  }
  onDown(x, y, now) {
    const n = this.notes.find((n) => !n.done && Math.abs(n.t - now) <= this.cfg.good)
    if (!n) return this.stray(now, this.notes)
    n.done = true
    this.judge(Math.abs(n.t - now) <= this.cfg.perfect ? 'perfect' : 'good', now)
  }
  draw(ctx, now) {
    this.drawLine(ctx, now)
    for (const n of this.notes) {
      if (n.done || n.t - now > this.cfg.travel) continue
      const y = this.noteY(n.t, now)
      const g = ctx.createRadialGradient(this.w / 2, y, 2, this.w / 2, y, this.w * 0.08)
      g.addColorStop(0, '#fff')
      g.addColorStop(1, '#ff3d9a')
      ctx.fillStyle = g
      ctx.beginPath()
      ctx.arc(this.w / 2, y, this.w * 0.07, 0, Math.PI * 2)
      ctx.fill()
    }
    this.drawJudge(ctx, now)
  }
}

// 2. Hold On: press at the head, hold, release at the tail.
class Hold extends Game {
  constructor(...a) {
    super(...a)
    const times = chart({ ...this.cfg, difficulty: Math.max(1, this.cfg.difficulty - 2) }, this.rand)
    this.notes = []
    let last = 0
    for (const t of times) {
      if (t < last) continue
      const beats = this.cfg.difficulty >= 6 && this.rand() < 0.3 ? 0 : 1 + Math.floor(this.rand() * (this.cfg.difficulty >= 5 ? 3 : 2))
      const len = beats * this.beatMs
      this.notes.push({ t, end: t + len, state: 'wait' })
      last = t + len + this.beatMs * 0.75
    }
    this.holding = null
  }
  update(now) {
    for (const n of this.notes) {
      if (n.state === 'wait' && now - n.t > this.cfg.good) ((n.state = 'done'), this.judge('miss', now))
      if (n.state === 'held' && n.end === n.t) n.state = 'done'
      if (n.state === 'held' && now - n.end > this.cfg.good) {
        n.state = 'done'
        this.holding = null
        this.judge('good', now)
      }
    }
  }
  onDown(x, y, now) {
    const n = this.notes.find((n) => n.state === 'wait' && Math.abs(n.t - now) <= this.cfg.good)
    if (!n) return this.stray(now, this.notes.filter((x) => x.state === 'wait'))
    this.judge(Math.abs(n.t - now) <= this.cfg.perfect ? 'perfect' : 'good', now)
    n.state = n.end > n.t ? 'held' : 'done'
    this.holding = n.end > n.t ? n : null
  }
  onUp(x, y, now) {
    const n = this.holding
    if (!n) return
    this.holding = null
    n.state = 'done'
    const off = Math.abs(now - n.end)
    this.judge(off <= this.cfg.perfect * 1.5 ? 'perfect' : off <= this.cfg.good * 1.5 ? 'good' : 'miss', now)
  }
  draw(ctx, now) {
    this.drawLine(ctx, now)
    const x = this.w / 2
    const r = this.w * 0.07
    for (const n of this.notes) {
      if (n.state === 'done' || n.t - now > this.cfg.travel) continue
      const y1 = Math.min(this.hitY, this.noteY(n.t, now))
      const y2 = this.noteY(n.end, now)
      ctx.fillStyle = n.state === 'held' ? 'rgba(255,224,102,0.9)' : 'rgba(124,77,255,0.75)'
      ctx.beginPath()
      ctx.roundRect(x - r * 0.75, Math.min(y1, y2), r * 1.5, Math.max(4, Math.abs(y1 - y2)), r)
      ctx.fill()
      ctx.fillStyle = '#fff'
      ctx.beginPath()
      ctx.arc(x, y1, r * 0.9, 0, Math.PI * 2)
      ctx.fill()
    }
    this.drawJudge(ctx, now)
  }
}

// 3. Follow My Lead: swipe the arrow's direction on the beat.
const DIRS = ['up', 'down', 'left', 'right']
const ARROW = { up: '↑', down: '↓', left: '←', right: '→' }
class Swipe extends Game {
  constructor(...a) {
    super(...a)
    const times = chart({ ...this.cfg, difficulty: Math.max(1, this.cfg.difficulty - 1) }, this.rand)
    const min = this.beatMs * (this.cfg.difficulty >= 7 ? 0.45 : 0.9)
    let last = -1e9
    this.notes = times.filter((t) => (t - last >= min ? ((last = t), true) : false)).map((t) => ({ t, dir: DIRS[Math.floor(this.rand() * 4)], done: false }))
    this.start = null
  }
  update(now) {
    for (const n of this.notes) if (!n.done && now - n.t > this.cfg.good * 1.3) ((n.done = true), this.judge('miss', now))
  }
  onDown(x, y) {
    this.start = { x, y, fired: false }
  }
  onMove(x, y, now) {
    const s = this.start
    if (!s || s.fired) return
    const dx = x - s.x
    const dy = y - s.y
    if (Math.hypot(dx, dy) < 28) return
    s.fired = true
    const dir = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up'
    const n = this.notes.find((n) => !n.done && Math.abs(n.t - now) <= this.cfg.good * 1.3)
    if (!n) return this.stray(now, this.notes)
    n.done = true
    const off = Math.abs(n.t - now)
    this.judge(n.dir !== dir ? 'miss' : off <= this.cfg.perfect * 1.3 ? 'perfect' : 'good', now)
  }
  onUp() {
    this.start = null
  }
  draw(ctx, now) {
    this.drawLine(ctx, now)
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    for (const n of this.notes) {
      if (n.done || n.t - now > this.cfg.travel) continue
      const y = this.noteY(n.t, now)
      ctx.fillStyle = 'rgba(0,229,255,0.2)'
      ctx.beginPath()
      ctx.arc(this.w / 2, y, this.w * 0.085, 0, Math.PI * 2)
      ctx.fill()
      ctx.fillStyle = '#7ff6ff'
      ctx.font = `700 ${Math.round(this.w * 0.12)}px Roboto, system-ui, sans-serif`
      ctx.fillText(ARROW[n.dir], this.w / 2, y + 2)
    }
    this.drawJudge(ctx, now)
  }
}

// 4. Stay With Me: keep your finger on a moving orb that pulses on the beat.
class Trace extends Game {
  constructor(...a) {
    super(...a)
    this.finger = null
    this.inside = 0
    this.total = 0
    this.lastNow = null
    this.nextBeat = 1600
    this.a = 0.9 + this.rand() * 0.6
    this.b = 1.3 + this.rand() * 0.9
    this.phase = this.rand() * Math.PI * 2
  }
  radius(now) {
    const base = this.w * (0.16 - this.cfg.difficulty * 0.009)
    const pulse = 1 - ((now % this.beatMs) / this.beatMs)
    return base * (1 + pulse * 0.25)
  }
  pos(now) {
    const k = (now / 1000) * (0.55 + this.cfg.speed * 0.09)
    const jitter = this.cfg.difficulty >= 6 ? 0.18 * Math.sin(k * 3.1 + this.phase) : 0
    return {
      x: this.w / 2 + this.w * 0.33 * Math.sin(this.a * k + this.phase + jitter),
      y: this.h * 0.47 + this.h * 0.3 * Math.sin(this.b * k + jitter),
    }
  }
  update(now) {
    if (now < 1600) return (this.lastNow = now)
    const dt = this.lastNow == null ? 0 : now - this.lastNow
    this.lastNow = now
    const p = this.pos(now)
    const on = this.finger && Math.hypot(this.finger.x - p.x, this.finger.y - p.y) <= this.radius(now) * 1.15
    this.total += dt
    if (on) this.inside += dt
    if (now >= this.nextBeat) {
      this.nextBeat += this.beatMs
      this.judge(on ? 'perfect' : this.finger && Math.hypot(this.finger.x - p.x, this.finger.y - p.y) <= this.radius(now) * 1.8 ? 'good' : 'miss', now)
    }
  }
  onDown(x, y) {
    this.finger = { x, y }
  }
  onMove(x, y) {
    if (this.finger) this.finger = { x, y }
  }
  onUp() {
    this.finger = null
  }
  accuracy() {
    const time = this.total ? (this.inside / this.total) * 100 : 0
    return Math.round(time * 0.6 + super.accuracy() * 0.4)
  }
  draw(ctx, now) {
    const p = this.pos(now)
    const r = this.radius(now)
    // trail
    for (let i = 8; i > 0; i -= 1) {
      const q = this.pos(now - i * 45)
      ctx.fillStyle = `rgba(255,61,154,${0.05 * (9 - i)})`
      ctx.beginPath()
      ctx.arc(q.x, q.y, r * (1 - i * 0.06), 0, Math.PI * 2)
      ctx.fill()
    }
    const on = this.finger && Math.hypot(this.finger.x - p.x, this.finger.y - p.y) <= r * 1.15
    const g = ctx.createRadialGradient(p.x, p.y, 2, p.x, p.y, r)
    g.addColorStop(0, '#fff')
    g.addColorStop(1, on ? '#ffe066' : '#ff3d9a')
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.arc(p.x, p.y, r, 0, Math.PI * 2)
    ctx.fill()
    if (this.finger) {
      ctx.strokeStyle = 'rgba(255,255,255,0.6)'
      ctx.lineWidth = 2
      ctx.beginPath()
      ctx.arc(this.finger.x, this.finger.y, 18, 0, Math.PI * 2)
      ctx.stroke()
    }
    this.drawJudge(ctx, now)
  }
}

// 5. Build It Up: taps push a meter up, it drains, keep it inside the zone.
class Surge extends Game {
  constructor(...a) {
    super(...a)
    this.level = 0.15
    this.inside = 0
    this.total = 0
    this.lastNow = null
    this.nextBeat = 1600
  }
  zone(now) {
    const p = Math.min(1, Math.max(0, (now - 1600) / (this.cfg.duration - 1600)))
    const sway = 0.1 * Math.sin((now / this.beatMs) * Math.PI * (0.5 + this.cfg.difficulty * 0.05))
    const center = Math.min(0.9, 0.28 + p * 0.58 + sway)
    const half = Math.max(0.05, 0.15 - this.cfg.difficulty * 0.009)
    return { lo: center - half, hi: center + half }
  }
  update(now) {
    const dt = this.lastNow == null ? 0 : now - this.lastNow
    this.lastNow = now
    const decay = (0.22 + this.cfg.speed * 0.035) * (dt / 1000)
    this.level = Math.max(0, this.level - decay)
    if (now < 1600) return
    const z = this.zone(now)
    const on = this.level >= z.lo && this.level <= z.hi
    this.total += dt
    if (on) this.inside += dt
    if (now >= this.nextBeat) {
      this.nextBeat += this.beatMs
      const miss = Math.min(Math.abs(this.level - z.lo), Math.abs(this.level - z.hi))
      this.judge(on ? 'perfect' : miss < 0.06 ? 'good' : 'miss', now)
    }
  }
  onDown() {
    this.level = Math.min(1, this.level + Math.max(0.035, 0.075 - this.cfg.difficulty * 0.003))
  }
  accuracy() {
    const time = this.total ? (this.inside / this.total) * 100 : 0
    return Math.round(time * 0.6 + super.accuracy() * 0.4)
  }
  draw(ctx, now) {
    const x = this.w * 0.36
    const wBar = this.w * 0.28
    const top = this.h * 0.12
    const bottom = this.h * 0.86
    const H = bottom - top
    ctx.fillStyle = 'rgba(255,255,255,0.08)'
    ctx.beginPath()
    ctx.roundRect(x, top, wBar, H, 18)
    ctx.fill()
    const z = this.zone(now)
    ctx.fillStyle = 'rgba(142,240,192,0.28)'
    ctx.fillRect(x - 10, bottom - z.hi * H, wBar + 20, (z.hi - z.lo) * H)
    const on = this.level >= z.lo && this.level <= z.hi
    const g = ctx.createLinearGradient(0, bottom, 0, top)
    g.addColorStop(0, '#7c4dff')
    g.addColorStop(1, on ? '#ffe066' : '#ff3d9a')
    ctx.fillStyle = g
    ctx.beginPath()
    ctx.roundRect(x + 6, bottom - this.level * H, wBar - 12, Math.max(6, this.level * H - 6), 12)
    ctx.fill()
    const pulse = 1 - ((now % this.beatMs) / this.beatMs)
    ctx.strokeStyle = `rgba(255,255,255,${0.2 + pulse * 0.5})`
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.roundRect(x, top, wBar, H, 18)
    ctx.stroke()
    this.drawJudge(ctx, now)
  }
}

const CLASSES = { tap: Tempo, hold: Hold, swipe: Swipe, trace: Trace, surge: Surge }
export function createGame(cfg, w, h, seed) {
  const C = CLASSES[cfg.type] ?? Tempo
  return new C(cfg, w, h, seed)
}
