import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseExtraction, templatePrompt, userIsInScene, matchCharacters, extractionUser } from './smartimagine.js'
import { mergeLook, mergeScene, applyLookTraining, guessAttempt, blankLook } from './looktrain.js'
import { sortPhotos } from './storyalbums.js'

const june = {
  id: 'june',
  name: 'June Calder',
  description: 'a late-night producer',
  appearance: 'long wavy auburn hair, freckles',
  forcedTexts: ['always a red coat'],
  imageStyle: 'watercolor illustration',
}

test('extraction keeps the current message and parses visual fields', () => {
  const user = extractionUser('She is by the window now, coat on.', ['June: I was thinking about the show.'])
  assert.match(user, /Current message/)
  assert.match(user, /coat on/)
  assert.match(user, /Earlier turns/)
  const fields = parseExtraction('```json\n{"subjects":["June","you"],"action":"standing","expression":"","clothing":"red coat","setting":"by the window","lighting":"night","framing":"","mood":"quiet"}\n```')
  assert.deepEqual(fields.subjects, ['June', 'you'])
  assert.equal(fields.clothing, 'red coat')
  assert.equal(fields.expression, '')
  assert.equal(userIsInScene(fields, 'Corey'), true)
  assert.equal(matchCharacters(fields.subjects, [june])[0].id, 'june')
})

test('template layers style, forced text, user look, and trained corrections', () => {
  const look = mergeLook(blankLook(), { hair: { attempted: 'long wavy auburn hair', vote: 'down', correction: 'shoulder-length black bob' } })
  const scene = mergeScene(null, { setting: { attempted: 'a kitchen', vote: 'down', correction: '' } })
  const juneTrained = { ...june, trainedLook: look }
  const built = templatePrompt({
    fields: parseExtraction('{"subjects":["June","you"],"action":"leaning on the sill","expression":"soft","clothing":"red coat","setting":"by the window","lighting":"night","framing":"medium","mood":"quiet"}'),
    characters: [juneTrained],
    userName: 'Corey',
    userLooks: 'curly red hair, denim jacket',
    globalStyle: 'oil paint',
    sceneTrain: scene,
  })
  assert.match(built.prompt, /watercolor illustration/)
  assert.match(built.prompt, /always a red coat/)
  assert.match(built.prompt, /curly red hair/)
  assert.match(built.prompt, /shoulder-length black bob/)
  assert.match(built.prompt, /by the window/)
  assert.equal(built.prompt.includes('oil paint'), false)
  assert.match(built.negative, /kitchen/)
  assert.ok(built.pieces.some((p) => p.id === 'trained'))
  const plain = applyLookTraining('a photo of June', [juneTrained], scene, 'oil paint')
  assert.match(plain.prompt, /shoulder-length black bob/)
  assert.match(plain.negative, /kitchen/)
})

test('storybook sort order persists as a pure function of the mode', () => {
  const photos = [
    { id: 'a', createdAt: 1, who: 'June' },
    { id: 'b', createdAt: 3, who: 'Ada' },
    { id: 'c', createdAt: 2, who: 'June' },
  ]
  assert.deepEqual(sortPhotos(photos, 'newest').map((p) => p.id), ['b', 'c', 'a'])
  assert.deepEqual(sortPhotos(photos, 'oldest').map((p) => p.id), ['a', 'c', 'b'])
  assert.equal(sortPhotos(photos, 'character')[0].who, 'Ada')
  const albums = [{ id: 'n', name: 'Night', ids: ['c'] }]
  assert.equal(sortPhotos(photos, 'album', albums)[0].id, 'c')
})

test('guessAttempt reads the smart imagine field that was sent', () => {
  const gen = { smart: { clothing: 'red coat', setting: 'by the window', expression: 'soft smile' }, prompt: 'long wavy auburn hair' }
  assert.equal(guessAttempt('clothing', gen), 'red coat')
  assert.equal(guessAttempt('setting', gen), 'by the window')
  assert.match(guessAttempt('hair', gen), /auburn hair/)
})
