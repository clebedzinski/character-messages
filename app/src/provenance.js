// Plain-language "where'd this picture come from?", plus the pieces of a
// generation recipe the editor can turn on, off, and rewrite.

const CLIP = (t, n = 220) => {
  const s = String(t ?? '').replace(/\s+/g, ' ').trim()
  return s.length > n ? `${s.slice(0, n - 1)}…` : s
}

export function sourceKind(gen = {}, record = {}) {
  if (gen.smart) return 'smart'
  const named = gen.source?.type
  if (named) return named
  const blob = `${gen.brief ?? ''} ${gen.from ?? ''} ${record.kind ?? ''} ${record.shotKind ?? ''}`
  if (/sensory|touch note|hear note|smell|taste/i.test(blob)) return 'sensory'
  if (/narrat/i.test(blob)) return 'narration'
  if (/profile|avatar/i.test(blob)) return 'profile'
  if (/storybook|snapped|snap photo/i.test(blob)) return 'storybook'
  if (/imagine/i.test(blob)) return 'message'
  if (/upload/i.test(blob) || record.provider === 'Uploaded') return 'upload'
  return 'picture'
}

const LEADS = {
  smart: (q) => `You chose Smart Imagine on the current text: “${q}”`,
  message: (q) => `You chose Imagine on the message: “${q}”`,
  sensory: (q) => `You chose Imagine on the touch / sensory note: “${q}”`,
  narration: (q) => `You chose Imagine on the narration: “${q}”`,
  storybook: (q) => `You snapped this in the Storybook from: “${q}”`,
  profile: (q) => `This is a profile picture, made from: “${q}”`,
  upload: () => 'You added this picture yourself',
  picture: (q) => `This picture was made from: “${q}”`,
}

export function friendlyProvenance(gen = {}, record = {}) {
  const kind = sourceKind(gen, record)
  const quote = CLIP(gen.source?.text || gen.brief || gen.from || record?.prompt || 'the text on screen')
  const lead = (LEADS[kind] ?? LEADS.picture)(quote || 'the text on screen')
  if (kind === 'upload') return `${lead}. Nothing was sent to an image service, so there is no prompt or attempt log.`
  const provider = String(gen.provider || record?.provider || 'the picture service')
    .replace(/\s*·.*$/, '')
    .replace(/\s*\(from profile picture\)$/i, '')
  const refs = Number(gen.refCount ?? gen.refs?.length ?? 0)
  const forcedRefs = Number(gen.forced?.refCount ?? gen.forced?.refs?.length ?? 0)
  const forcedText = (gen.forced?.texts ?? []).filter(Boolean).length
  const who = gen.character?.name
  const bits = []
  if (refs || forcedRefs) {
    const n = Math.max(refs, forcedRefs)
    bits.push(`we sent ${who ? `${who}'s` : 'this character’s'} profile image${n === 1 ? '' : 's'} along with that`)
  } else bits.push('we sent that text')
  if (forcedText) bits.push(`${forcedText} forced line${forcedText === 1 ? '' : 's'} from the character profile ${forcedText === 1 ? 'was' : 'were'} added to the prompt`)
  return `${lead}, and ${bits.join(', and ')} to ${provider}!`
}

export function piecesFromGen(gen = {}, record = {}) {
  if (Array.isArray(gen.pieces) && gen.pieces.length) {
    return gen.pieces.map((p, i) => ({
      id: p.id || `piece-${i}`,
      label: p.label || 'Piece',
      from: p.from || '',
      text: p.text || '',
      on: p.on !== false,
    }))
  }
  const out = []
  const kind = sourceKind(gen, record)
  if (gen.source?.text) {
    out.push({
      id: 'source',
      label: 'Source text',
      from: LEADS[kind] ? kind : 'Where it was asked for',
      text: gen.source.text,
      on: true,
    })
  }
  if (gen.character?.detail) {
    out.push({ id: 'character', label: 'Character', from: gen.character.name || 'Character profile', text: gen.character.detail, on: true })
  }
  for (const [i, t] of (gen.forced?.texts ?? []).entries()) {
    if (t) out.push({ id: `forced-${i}`, label: 'Forced inclusion', from: gen.character?.name ? `${gen.character.name}'s profile` : 'Character profile', text: t, on: true })
  }
  const prompt = gen.prompt || record?.prompt || ''
  if (!out.length && prompt) out.push({ id: 'prompt', label: 'Saved prompt', from: 'Kept with the picture', text: prompt, on: true })
  else if (prompt && !out.some((p) => p.text.trim() === prompt.trim())) {
    out.push({ id: 'final', label: 'Final prompt', from: gen.provider || 'What was sent', text: prompt, on: true })
  }
  return out
}

export function composePrompt(pieces) {
  return (pieces ?? [])
    .filter((p) => p.on !== false && String(p.text ?? '').trim())
    .map((p) => String(p.text).trim())
    .join('\n')
}

export function attemptRows(gen = {}, record = {}) {
  const rows = Array.isArray(gen.attempts) ? gen.attempts : []
  if (rows.length) return rows
  if (gen.provider || record?.provider) {
    return [
      {
        provider: gen.provider || record.provider,
        model: gen.model || '',
        status: record?.demo ? 'fail' : 'ok',
        error: record?.demo ? 'No service answered, so a placeholder was shown.' : '',
        at: gen.at || record?.createdAt || null,
      },
    ]
  }
  return []
}

export function hasProvenance(gen, record) {
  return !!(gen || (record && (record.prompt || record.provider)))
}
