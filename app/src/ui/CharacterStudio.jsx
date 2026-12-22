// Character generator, refinement, opening scene, profile pictures, and story arcs.
import { useState } from 'react'
import { useApp } from '../store.js'

export function CharacterStudio({ character, draft, onDraft }) {
  const app = useApp()
  const c = character
  const [idea, setIdea] = useState('')
  const [scene, setScene] = useState(c?.openingScene || '')
  const [picPrompt, setPicPrompt] = useState('')
  const [busy, setBusy] = useState('')
  const [arcGoal, setArcGoal] = useState('')
  const [beatDraft, setBeatDraft] = useState({})

  async function run(label, fn) {
    setBusy(label)
    try {
      await fn()
    } catch (err) {
      app.showToast(err instanceof Error ? err.message : String(err), 6000)
    } finally {
      setBusy('')
    }
  }

  return (
    <section className="cc-section char-studio" data-testid="char-studio">
      <h2>{c ? `Shape ${c.name}` : 'Generate a character'}</h2>
      <label className="field">
        {c ? 'Add more detail, traits, quirks…' : 'A vague idea is enough'}
        <textarea
          rows={3}
          value={idea}
          onChange={(e) => setIdea(e.target.value)}
          placeholder={c ? 'She hates being late, collects motel keys, and never says sorry first.' : 'a night-shift baker who talks to the ovens'}
          data-testid="char-gen-prompt"
        />
      </label>
      <button
        type="button"
        className="primary"
        disabled={!idea.trim() || !!busy}
        data-testid="char-gen-go"
        onClick={() =>
          run('gen', async () => {
            const next = await app.generateCharacterProfile(idea, c || draft)
            if (c) await app.patchCharacter(c.id, next)
            else onDraft?.(next)
            setIdea('')
          })
        }
      >
        {busy === 'gen' ? 'Writing…' : c ? 'Refine this character' : 'Generate character'}
      </button>

      <label className="field">
        Opening scene
        <textarea
          rows={3}
          value={scene}
          onChange={(e) => setScene(e.target.value)}
          placeholder="They text you from the closed bakery, flour on their sleeves."
          data-testid="char-scene-prompt"
        />
      </label>
      <button
        type="button"
        disabled={!scene.trim() || !!busy}
        data-testid="char-scene-go"
        onClick={() =>
          run('scene', async () => {
            const openingScene = await app.generateOpeningScene(scene, c || draft)
            setScene(openingScene)
            if (c) await app.patchCharacter(c.id, { openingScene })
            else onDraft?.({ openingScene })
          })
        }
      >
        {busy === 'scene' ? 'Writing…' : 'Generate opening scene'}
      </button>

      <label className="field">
        Profile pictures
        <textarea
          rows={2}
          value={picPrompt}
          onChange={(e) => setPicPrompt(e.target.value)}
          placeholder="head and shoulders, warm kitchen light, slight smile"
          data-testid="char-pic-prompt"
        />
      </label>
      <button
        type="button"
        disabled={!c || !picPrompt.trim() || !!busy}
        data-testid="char-pic-go"
        onClick={() =>
          run('pic', async () => {
            await app.generateProfileImages(c.id, picPrompt, app.settings.imagesPerRequest || 1)
          })
        }
      >
        {busy === 'pic' ? 'Making…' : c ? 'Generate profile pictures' : 'Save the character first'}
      </button>

      {c && (
        <div className="story-arcs" data-testid="story-arcs">
          <h3>Story arcs</h3>
          <p className="hint">A planned event unfolds in beats over many messages, instead of happening all at once.</p>
          <label className="field">
            What should eventually happen
            <input value={arcGoal} onChange={(e) => setArcGoal(e.target.value)} placeholder="he becomes the manager of a bank" data-testid="arc-goal" />
          </label>
          <button
            type="button"
            disabled={!arcGoal.trim()}
            data-testid="arc-add"
            onClick={() => {
              app.addStoryArc(c.id, arcGoal)
              setArcGoal('')
            }}
          >
            Plan this arc
          </button>
          {(c.storyArcs ?? []).map((arc) => (
            <article key={arc.id} className="arc-card" data-testid="arc-card">
              <header>
                <b>{arc.title}</b>
                <small>{arc.status}</small>
              </header>
              <ol>
                {(arc.beats ?? []).map((b, i) => (
                  <li key={b.id} className={b.status}>
                    <textarea
                      rows={2}
                      value={beatDraft[b.id] ?? b.text}
                      onChange={(e) => {
                        const text = e.target.value
                        setBeatDraft((d) => ({ ...d, [b.id]: text }))
                        app.editStoryBeat(c.id, arc.id, b.id, text)
                      }}
                      aria-label={`Beat ${i + 1}`}
                    />
                  </li>
                ))}
              </ol>
              <div className="story-actions">
                <button type="button" onClick={() => app.advanceStoryArc(c.id, arc.id)}>
                  Next beat
                </button>
                <button type="button" className="danger-text" onClick={() => app.deleteStoryArc(c.id, arc.id)}>
                  Remove
                </button>
              </div>
            </article>
          ))}
        </div>
      )}
    </section>
  )
}
