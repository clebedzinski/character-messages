import { test } from 'node:test'
import assert from 'node:assert/strict'
import { emotionSegments, stripEmotionCues, ssmlFor, prosodyFor, EMOTION_CUE_INSTRUCTIONS } from './emotions.js'
import { makeRegenPlan, strongerRegen, regenInstructions, tooSimilar, similarity, REGEN_ANGLES } from './regenvar.js'
import { friendlyProvenance, piecesFromGen, composePrompt, attemptRows, sourceKind } from './provenance.js'
import { fileSystemAccessWorks, persistIsOptional } from './phonebackup.js'
import { unsortedIds, photosIn, movePhotos, copyPhotos, filenameFor, addAlbum } from './storyalbums.js'
import { markdownStory, jsonArchive, exportBaseName } from './storyexport.js'
import { blankVoice, voiceZip, parseVoiceBundle, lineSsml, VOICE_FORMAT } from './hdvoice.js'
import { dedupePrompt, prepareImagePrompt } from './promptdedupe.js'
import { storybookPhotos, sceneOf } from './storybookshare.js'
import { sortCollection, filterCollection, missingFromCollection, collectionEntry } from './collection.js'
import { blankArc, arcPrompt, advanceArc, defaultBeats } from './storyarcs.js'
import { mergeCharacterDraft, parseCharacterDraft, characterDraftPrompt } from './chargen.js'
import { isEditField } from './nativeblock.js'
import { claimPress, releasePress, armReleaseGuard, releaseGuardActive, pressOwner } from './pressgate.js'
import { adultProblem, guardedPrompt } from './adultimages.js'
import { EXTRACT_SYSTEM } from './smartimagine.js'
import { adultGenerationProblem, isMinorCharacter, pictureSafetyProblem, sensorySafetyProblem, skipAdultImageServices } from './minors.js'

const SAMPLE = '[surprised] omg that happened!! [angry] and NOW I am furious [sad] actually I am a little sad now'

test('emotion tags split one reply into ordered stretches and leave the words', () => {
  const parts = emotionSegments(SAMPLE)
  assert.deepEqual(parts.map((p) => p.emotion), ['surprised', 'angry', 'sad'])
  assert.match(parts[0].text, /omg that happened/)
  assert.equal(stripEmotionCues(SAMPLE).includes('[angry]'), false)
  assert.match(stripEmotionCues(SAMPLE), /NOW I am furious/)
  assert.match(EMOTION_CUE_INSTRUCTIONS, /\[surprised\]/)
  assert.match(EMOTION_CUE_INSTRUCTIONS, /middle of a text/)
})

test('ssml and device prosody follow the feeling', () => {
  const xml = ssmlFor('hello there', 'whisper')
  assert.match(xml, /<prosody/)
  assert.match(xml, /hello there/)
  const loud = prosodyFor('shouting', { pitch: 1, rate: 1 }, null)
  const soft = prosodyFor('whisper', { pitch: 1, rate: 1 }, null)
  assert.ok(loud.volume > soft.volume)
  assert.ok(soft.rate < loud.rate)
})

test('regenerated plans forbid prior openings and rotate angles', () => {
  const first = makeRegenPlan(() => 0.1, 0)
  const second = makeRegenPlan(() => 0.1, 1)
  assert.notEqual(first.angle, second.angle)
  assert.ok(first.temperature >= 1.2)
  assert.ok(first.presence_penalty > 0.5)
  const text = regenInstructions(['Hello there, I missed you so much today.'], first.angle, first.seed, first.nonce)
  assert.match(text, /Hello there/)
  assert.match(text, /opening line/i)
  assert.match(text, /plot beat/i)
  assert.match(text, /Nonce/)
  const harder = strongerRegen(first, () => 0.2)
  assert.ok(harder.temperature > first.temperature)
  assert.match(harder.angle, /too close/)
  assert.equal(REGEN_ANGLES.length >= 8, true)
})

test('similarity catches a light rephrase and lets a different reply through', () => {
  const prior = 'I missed you today and I wish you were here beside me right now'
  const close = 'I missed you today and I wish you were here beside me right now too'
  const other = 'The kettle screamed. I burned my thumb and laughed at the ceiling instead of answering you.'
  assert.equal(tooSimilar(close, [prior]), true)
  assert.equal(tooSimilar(other, [prior]), false)
  assert.ok(similarity(close, [prior]) > similarity(other, [prior]))
})

test('provenance explains the source and keeps an attempt log', () => {
  const gen = {
    provider: 'Pollinations',
    source: { type: 'message', text: 'blah blah blah' },
    character: { name: 'June', detail: 'a producer' },
    refCount: 1,
    refs: ['data:image/gif;base64,xx'],
    forced: { texts: ['always wearing a red coat'] },
    attempts: [
      { provider: 'OpenAI', model: 'gpt-image-1', status: 'fail', error: '400' },
      { provider: 'Pollinations', model: 'flux', status: 'ok' },
    ],
  }
  const story = friendlyProvenance(gen, {})
  assert.match(story, /Imagine on the message/)
  assert.match(story, /blah blah blah/)
  assert.match(story, /Pollinations/)
  assert.match(story, /profile image/)
  assert.equal(sourceKind({ brief: 'Imagine: a picture of this narration.' }), 'narration')
  const rows = attemptRows(gen, {})
  assert.equal(rows[0].status, 'fail')
  assert.equal(rows[1].status, 'ok')
  const pieces = piecesFromGen(gen, {})
  assert.ok(pieces.some((p) => /blah blah/.test(p.text)))
  assert.ok(pieces.some((p) => /red coat/.test(p.text)))
  const off = pieces.map((p, i) => (i === 0 ? { ...p, on: false } : p))
  assert.equal(composePrompt(off).includes('blah blah'), false)
})

test('older pictures still explain themselves from whatever was saved', () => {
  const story = friendlyProvenance({}, { prompt: 'a rainy window', provider: 'Gemini', createdAt: 1 })
  assert.match(story, /rainy window|picture was made/)
  const rows = attemptRows({}, { provider: 'Gemini', createdAt: 1 })
  assert.equal(rows.length, 1)
  assert.equal(rows[0].status, 'ok')
})

test('phone folder picker is not treated as granted on Android, and persist false does not block', () => {
  assert.equal(fileSystemAccessWorks({ showDirectoryPicker() {}, userAgent: 'Mozilla/5.0 (Linux; Android 14) Chrome/120.0 Mobile' }), false)
  assert.equal(fileSystemAccessWorks({ showDirectoryPicker() {}, userAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/120.0' }), true)
  assert.equal(fileSystemAccessWorks({ userAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/120.0' }), false)
  assert.equal(fileSystemAccessWorks({ showDirectoryPicker() {}, userAgent: 'Chrome', userAgentData: { mobile: true } }), false)
  assert.equal(persistIsOptional(false), true)
  assert.equal(persistIsOptional(true), false)
})

test('storybook albums filter, move, and copy', () => {
  const photos = ['a', 'b', 'c']
  let albums = addAlbum([], { id: 'one', name: 'Night', ids: ['a'] })
  assert.deepEqual(unsortedIds(photos, albums), ['b', 'c'])
  assert.deepEqual(photosIn(photos, albums, 'unsorted'), ['b', 'c'])
  assert.deepEqual(photosIn(photos, albums, 'all'), photos)
  albums = copyPhotos(albums, ['b'], 'one')
  assert.deepEqual(photosIn(photos, albums, 'one'), ['a', 'b'])
  albums = addAlbum(albums, { id: 'two', name: 'Day', ids: [] })
  albums = movePhotos(albums, ['a'], 'two')
  assert.deepEqual(photosIn(photos, albums, 'one'), ['b'])
  assert.deepEqual(photosIn(photos, albums, 'two'), ['a'])
  assert.equal(filenameFor('{album}-{index}', { album: 'Night', index: 3, prompt: 'rain' }), 'Night-03')
})

test('story export markdown and json keep provenance when asked', () => {
  const photos = [{ id: 'p1', prompt: 'rain on the window', caption: 'Later', provider: 'Pollinations', gen: { provider: 'Pollinations', source: { type: 'storybook', text: 'rain' }, attempts: [{ provider: 'Pollinations', model: 'flux', status: 'ok' }] } }]
  const md = markdownStory(photos, { includePrompts: true, includeCaptions: true, includeProvenance: true }, 'Night')
  assert.match(md, /rain on the window/)
  assert.match(md, /Later/)
  assert.match(md, /Storybook/)
  assert.match(md, /flux/)
  const json = JSON.parse(jsonArchive(photos, { includeProvenance: false }, 'Night'))
  assert.equal(json.photos[0].provenance, undefined)
  assert.equal(exportBaseName('{prompt}', photos[0], 0, 'Night').toLowerCase().includes('rain'), true)
})

test('voice bundles round-trip through a zip', () => {
  const voice = blankVoice({ name: 'June', provider: 'cartesia', voiceId: 'abc', emotions: { sad: { pitch: 0.7, rate: 0.8, volume: 0.6, pauseMs: 200 } } })
  const zip = voiceZip(voice, [{ name: 'hello.mp3', bytes: new Uint8Array([1, 2, 3]), type: 'audio/mpeg' }])
  const back = parseVoiceBundle(zip, 'june.zip')
  assert.equal(back.profile.name, 'June')
  assert.equal(back.profile.provider, 'cartesia')
  assert.equal(back.profile.format, VOICE_FORMAT)
  assert.equal(back.profile.emotions.sad.pitch, 0.7)
  assert.equal(back.samples.length, 1)
  assert.equal(back.samples[0].bytes[0], 1)
  const ssml = lineSsml(SAMPLE, voice)
  assert.match(ssml, /<speak>/)
  assert.match(ssml, /omg that happened/)
  const json = parseVoiceBundle(new TextEncoder().encode(JSON.stringify(voice)), 'june.voice.json')
  assert.equal(json.profile.voiceId, 'abc')
})

test('image prompts drop repeats and always start with an image of', () => {
  const messy = 'a red door. a red door. a photo of a red door in rain. Stylized illustration, not a photograph'
  const cleaned = dedupePrompt(messy)
  assert.equal(cleaned.toLowerCase().includes('stylized illustration'), false)
  const prompt = prepareImagePrompt(messy)
  assert.match(prompt, /^an image of /)
  assert.equal((prompt.match(/a red door/gi) || []).length <= 2, true)
})

test('storybook photos are shared across a character histories', () => {
  const conv = { id: 'c1', characterIds: ['ann'] }
  const conversations = [conv, { id: 'c2', characterIds: ['ann'] }, { id: 'c3', characterIds: ['bob'] }]
  const images = [
    { id: '1', conversationId: 'c1', src: 'a', createdAt: 2, kind: 'story' },
    { id: '2', conversationId: 'c2', src: 'b', createdAt: 3, kind: 'photo', from: 'ann' },
    { id: '3', conversationId: 'c3', src: 'c', createdAt: 4, kind: 'photo', from: 'bob' },
    { id: '4', conversationId: 'c1', src: 'd', createdAt: 1, kind: 'wallpaper' },
  ]
  const photos = storybookPhotos(images, conv, conversations)
  assert.deepEqual(photos.map((p) => p.id), ['2', '1'])
  assert.equal(sceneOf({ prompt: 'an image of rain on the glass' }), 'rain on the glass')
})

test('collection sort, filter, and grab missing pictures', () => {
  const rows = [
    collectionEntry({ id: 'a', from: 'ann', prompt: 'rain', createdAt: 1, blob: {} }),
    collectionEntry({ id: 'b', from: 'bob', prompt: 'sun', createdAt: 3, blob: {} }),
  ]
  assert.equal(sortCollection(rows, 'newest')[0].id, 'b')
  assert.equal(sortCollection(rows, 'oldest')[0].id, 'a')
  assert.equal(filterCollection(rows, { characterId: 'ann' }).length, 1)
  assert.equal(missingFromCollection([{ id: 'a' }, { id: 'c', blob: {} }], rows).map((r) => r.id).join(), 'c')
})

test('story arcs unfold in beats and only describe the current one', () => {
  const arc = blankArc({ id: 'arc1', goal: 'he becomes the manager of a bank' })
  assert.equal(arc.beats.length, defaultBeats('x').length)
  const lines = arcPrompt({ storyArcs: [arc] }).join(' ')
  assert.match(lines, /Do not skip ahead/)
  assert.match(lines, /Small signs of strain/)
  assert.equal(lines.includes(arc.beats[5].text), false)
  let next = arc
  for (let i = 0; i < 4; i += 1) next = advanceArc(next)
  assert.equal(next.beatIndex, 1)
})

test('character drafts merge refinements without wiping earlier fields', () => {
  const first = parseCharacterDraft('{"name":"Mara","persona":"quiet baker"}')
  const next = mergeCharacterDraft(first, { quirks: 'talks to ovens', persona: '' })
  assert.equal(next.name, 'Mara')
  assert.equal(next.quirks, 'talks to ovens')
  assert.match(characterDraftPrompt('more nervous', next), /Refine this existing/)
})

test('only one long-press owner can claim a press, and the release guard arms', () => {
  releasePress()
  assert.equal(claimPress('bubble'), true)
  assert.equal(claimPress('text'), false)
  assert.equal(pressOwner(), 'bubble')
  releasePress('bubble')
  armReleaseGuard(50)
  assert.equal(releaseGuardActive(), true)
  assert.equal(isEditField({ tagName: 'TEXTAREA' }), true)
  assert.equal(isEditField({ tagName: 'DIV' }), false)
})

test('teen and schoolgirl prompts are allowed for ordinary pictures and skip adult services', () => {
  const prompt = 'a teen schoolgirl in a classroom, school uniform, reading a book'
  assert.equal(pictureSafetyProblem(prompt, []), '')
  assert.equal(skipAdultImageServices(prompt, []), true)
  assert.match(adultProblem(prompt), /schoolgirl|teen/)
  assert.throws(() => guardedPrompt(prompt), /Refused/)
  assert.equal(characterDraftPrompt('a younger student who likes science', {}).includes('21 or older'), false)
  assert.equal(EXTRACT_SYSTEM.includes('Anyone shown is an adult'), false)
})

test('adult generation is still refused for a minor character', () => {
  const student = { name: 'Riley', description: 'a 16 year old younger student', appearance: 'short hair, school uniform' }
  assert.equal(isMinorCharacter(student), true)
  assert.match(adultGenerationProblem({ prompt: 'a portrait in a cafe', character: student, look: student.appearance }), /minor|not clearly an adult|16/)
  assert.equal(skipAdultImageServices('a portrait in a cafe', [student]), true)
  assert.match(pictureSafetyProblem('a sexy photo', [student]), /minor|not clearly an adult/)
  const adult = { name: 'June', description: 'a 28 year old producer', appearance: 'adult, 28 years old' }
  assert.equal(adultGenerationProblem({ prompt: 'a portrait in a cafe', character: adult, look: adult.appearance }), '')
})

test('ordinary sensory notes stay available for minors and sexual ones are blocked', () => {
  const student = { name: 'Riley', description: 'a 16 year old younger student' }
  const adult = { name: 'June', description: 'a 28 year old producer' }
  assert.equal(sensorySafetyProblem('chalk dust and rain on the classroom window', [student]), '')
  assert.match(sensorySafetyProblem('a sexy kiss', [student]), /sensory notes/)
  assert.equal(sensorySafetyProblem('a sexy kiss', [adult]), '')
  assert.equal(pictureSafetyProblem('chalk dust on a classroom desk', [student]), '')
  assert.equal(skipAdultImageServices('chalk dust on a classroom desk', [student]), true)
})
