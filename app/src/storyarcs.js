// Story arcs: a planned ending is broken into beats that unfold over many
// turns. The character is told only the current beat, never to jump ahead.

export function blankArc({ id, title, goal } = {}) {
  const ending = String(goal || title || '').trim()
  return {
    id: id || `arc-${Date.now()}`,
    title: String(title || ending || 'New arc').trim(),
    goal: ending,
    status: 'active',
    beatIndex: 0,
    turnsOnBeat: 0,
    minTurns: 4,
    beats: defaultBeats(ending),
    createdAt: Date.now(),
    updatedAt: Date.now(),
  }
}

export function defaultBeats(goal) {
  const g = String(goal || 'the planned change').trim()
  return [
    { id: 'b1', text: `Small signs of strain appear around: ${g}. Nothing is decided yet.`, status: 'active' },
    { id: 'b2', text: `Trouble grows. The current situation starts to fail, still short of ${g}.`, status: 'pending' },
    { id: 'b3', text: `A turning point: they lose or leave the old path and start looking for another way.`, status: 'pending' },
    { id: 'b4', text: `They prepare: learning, trying, and taking first steps toward ${g}.`, status: 'pending' },
    { id: 'b5', text: `They reach an early version of ${g}, still new and a bit unsteady.`, status: 'pending' },
    { id: 'b6', text: `Time passes. ${g} becomes ordinary, then they grow into it.`, status: 'pending' },
  ]
}

export function arcPrompt(character) {
  const arcs = (character?.storyArcs ?? []).filter((a) => a.status === 'active' && a.beats?.length)
  if (!arcs.length) return []
  return arcs.map((arc) => {
    const beat = arc.beats[Math.min(arc.beatIndex ?? 0, arc.beats.length - 1)]
    const later = arc.beats.slice((arc.beatIndex ?? 0) + 1).map((b) => b.text)
    return [
      `Story arc "${arc.title}" is underway. The far goal is: ${arc.goal}.`,
      `Right now, only this beat may happen, and only gradually: ${beat?.text}`,
      `Do not skip ahead. Do not announce the ending. Let this beat colour a few messages before anything bigger.`,
      later.length ? `Later beats exist but must not happen yet.` : `This is the last beat; land it softly.`,
    ].join(' ')
  })
}

export function advanceArc(arc, { force = false } = {}) {
  if (!arc || arc.status !== 'active') return arc
  const turns = (arc.turnsOnBeat ?? 0) + 1
  const need = Math.max(2, Number(arc.minTurns) || 4)
  if (!force && turns < need) return { ...arc, turnsOnBeat: turns, updatedAt: Date.now() }
  const next = (arc.beatIndex ?? 0) + 1
  const beats = (arc.beats ?? []).map((b, i) => ({
    ...b,
    status: i < next ? 'done' : i === next ? 'active' : 'pending',
  }))
  if (next >= beats.length) return { ...arc, beats, beatIndex: beats.length - 1, turnsOnBeat: 0, status: 'done', updatedAt: Date.now() }
  return { ...arc, beats, beatIndex: next, turnsOnBeat: 0, updatedAt: Date.now() }
}

export function patchBeat(arc, beatId, text) {
  return {
    ...arc,
    beats: (arc.beats ?? []).map((b) => (b.id === beatId ? { ...b, text } : b)),
    updatedAt: Date.now(),
  }
}
