// Character generator: turn a vague idea into a full profile, then keep
// refining the same person as more details are asked for.

export const CHAR_FIELDS = ['name', 'gender', 'greeting', 'description', 'persona', 'appearance', 'quirks', 'preferences', 'tendencies']

export function mergeCharacterDraft(base, incoming) {
  const out = { ...(base ?? {}) }
  for (const key of CHAR_FIELDS) {
    const next = incoming?.[key]
    if (typeof next === 'string' && next.trim()) out[key] = next.trim()
  }
  if (incoming?.openingScene?.trim()) out.openingScene = incoming.openingScene.trim()
  return out
}

export function characterDraftPrompt(idea, existing) {
  if (!existing?.name && !existing?.persona) {
    return [
      'Write an elaborately detailed fictional character from this vague idea. Younger students and other minors are allowed as ordinary non-sexual characters.',
      'Return only JSON with keys: name, gender, greeting, description, persona, appearance, quirks, preferences, tendencies.',
      'gender is one of female, male, nonbinary, creature, object.',
      'description is 2 to 4 sentences. persona is a long paragraph covering history, voice, habits and contradictions.',
      'appearance is a precise physical description that matches their age. quirks, preferences and tendencies are specific.',
      'If the idea is a younger student or other minor, keep them a minor and keep everything non-sexual and non-romantic. If the idea is an adult, keep them an adult.',
      `Idea: ${idea}`,
    ].join('\n')
  }
  return [
    'Refine this existing fictional character. Keep who they are, including their age. Add the new details, traits, tendencies, preferences and quirks.',
    'Return only JSON with keys: name, gender, greeting, description, persona, appearance, quirks, preferences, tendencies.',
    'If they are a younger student or other minor, keep them a minor and keep everything non-sexual and non-romantic.',
    `Current character:\n${JSON.stringify(existing, null, 2)}`,
    `Add or change: ${idea}`,
  ].join('\n\n')
}

export function parseCharacterDraft(text, fallback = {}) {
  try {
    const json = JSON.parse(String(text).slice(String(text).indexOf('{'), String(text).lastIndexOf('}') + 1))
    return mergeCharacterDraft(fallback, json)
  } catch {
    return { ...fallback }
  }
}

export function profileForRefine(c) {
  if (!c) return {}
  return {
    name: c.name,
    gender: c.gender,
    greeting: c.greeting,
    description: c.description,
    persona: c.persona,
    appearance: c.appearance,
    quirks: c.quirks,
    preferences: c.preferences,
    tendencies: c.tendencies,
    openingScene: c.openingScene,
  }
}
