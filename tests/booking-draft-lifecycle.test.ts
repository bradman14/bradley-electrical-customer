import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import { prepareBookingFields } from '../src/lib/booking.ts'
import {
  BookingDraftPersistence,
  BookingDraftSession,
  hasMeaningfulBookingDraftFields,
  hasStoredBookingDraft,
  loadBookingDraftData,
  parseBookingDraft,
  saveBookingDraftFields,
  serializeBookingPhotos,
  type BookingDraftFields,
  type BookingPhotoStore,
  type DraftStorage,
  type PersistedBookingPhoto,
} from '../src/lib/booking-draft.ts'

const NOW = Date.UTC(2026, 11, 24, 12, 0, 0)
const STORAGE_KEY = 'bo_booking_draft_v1'

const baseline: BookingDraftFields = {
  name: '',
  phone: '',
  service: 'Electrical Installation',
  propertyType: 'House',
  location: '',
  landmark: '',
  appointmentDate: '',
  appointmentTime: '',
  description: '',
  gps: null,
}

const filled: BookingDraftFields = {
  ...baseline,
  name: 'Test Customer',
  phone: '0713 616 932',
  location: 'Kilimani, Nairobi',
  description: 'A socket is sparking.',
}

function createStorage(initial: Record<string, string> = {}) {
  const values = new Map(Object.entries(initial))
  const storage: DraftStorage = {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value) },
    removeItem: (key) => { values.delete(key) },
  }
  return { storage, values }
}

function createPhotoStore(initial: PersistedBookingPhoto[] = []) {
  let records = [...initial]
  let loads = 0
  let saves = 0
  let clears = 0
  const store: BookingPhotoStore = {
    async load() {
      loads += 1
      return [...records]
    },
    async save(files) {
      saves += 1
      records = serializeBookingPhotos(files)
    },
    async clear() {
      clears += 1
      records = []
    },
  }
  return {
    store,
    get records() { return records },
    get counts() { return { loads, saves, clears } },
  }
}

function jpeg(name = 'fault.jpg', bytes = 4): File {
  return new File([new Uint8Array(bytes).fill(0xff)], name, {
    type: 'image/jpeg',
    lastModified: NOW,
  })
}

function createDeferred<T>() {
  let resolve: (value: T | PromiseLike<T>) => void = () => {}
  let reject: (reason?: unknown) => void = () => {}
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

test('editing while hydration is pending is blocked until the saved draft is restored', async () => {
  const { storage, values } = createStorage()
  assert.equal(saveBookingDraftFields(filled, storage, NOW, { baseline }), true)
  const savedRaw = values.get(STORAGE_KEY)
  assert.ok(savedRaw)
  const savedGeneration = parseBookingDraft(savedRaw, NOW)?.generation
  assert.ok(savedGeneration)

  const loadGate = createDeferred<PersistedBookingPhoto[]>()
  const loadStarted = createDeferred<void>()
  const photoStore: BookingPhotoStore = {
    async load() {
      loadStarted.resolve()
      return loadGate.promise
    },
    async save() {
      throw new Error('Unexpected photo save during hydration.')
    },
    async clear() {
      throw new Error('Unexpected photo clear during hydration.')
    },
  }
  const persistence = new BookingDraftPersistence({
    storage,
    photoStore,
    now: () => NOW,
  })
  const session = new BookingDraftSession({ persistence, baseline })
  const hydration = session.hydrate()
  await loadStarted.promise

  assert.equal(session.isHydrating(), true)
  assert.equal(session.saveFields({ ...filled, name: 'Edited During Hydration' }, false), false)
  assert.equal(session.savePhotos(filled, [jpeg('new.jpg')]), false)
  assert.equal(session.beginGpsRequest({ ...filled, gps: { lat: -1.2, lng: 36.8 } }, false), null)
  assert.equal(session.lastInteraction, 'none')
  assert.equal(values.get(STORAGE_KEY), savedRaw)

  loadGate.resolve(serializeBookingPhotos([jpeg('saved.jpg')]))
  const restored = await hydration
  assert.ok(restored)
  assert.equal(restored.fields.name, filled.name)
  assert.equal(restored.fields.description, filled.description)
  assert.equal(restored.photos.length, 1)
  assert.equal(restored.photos[0].name, 'saved.jpg')
  assert.notEqual(restored.generation, savedGeneration)
  assert.equal(session.isHydrating(), false)
  assert.equal(session.getGeneration(), restored.generation)
  const storedAfterHydration = parseBookingDraft(values.get(STORAGE_KEY) ?? null, NOW)
  assert.equal(storedAfterHydration?.generation, restored.generation)
  assert.equal(storedAfterHydration?.fields.name, filled.name)
})

test('selecting photos while hydration is pending is blocked and photos can be saved afterwards', async () => {
  const { storage, values } = createStorage()
  assert.equal(saveBookingDraftFields(filled, storage, NOW, { baseline }), true)
  const savedRaw = values.get(STORAGE_KEY)
  const savedGeneration = savedRaw ? parseBookingDraft(savedRaw, NOW)?.generation : null
  assert.ok(savedGeneration)

  const loadGate = createDeferred<PersistedBookingPhoto[]>()
  const loadStarted = createDeferred<void>()
  let records: PersistedBookingPhoto[] = []
  let saveCalls = 0
  let clearCalls = 0
  const photoStore: BookingPhotoStore = {
    async load() {
      loadStarted.resolve()
      return loadGate.promise
    },
    async save(files) {
      saveCalls += 1
      records = serializeBookingPhotos(files)
    },
    async clear() {
      clearCalls += 1
      records = []
    },
  }
  const persistence = new BookingDraftPersistence({
    storage,
    photoStore,
    now: () => NOW,
  })
  const session = new BookingDraftSession({ persistence, baseline })
  const hydration = session.hydrate()
  await loadStarted.promise

  assert.equal(session.isHydrating(), true)
  assert.equal(session.savePhotos(filled, [jpeg('blocked.jpg')]), false)
  assert.equal(saveCalls, 0)
  assert.equal(clearCalls, 0)
  assert.equal(values.get(STORAGE_KEY), savedRaw)

  loadGate.resolve([])
  const restored = await hydration
  assert.ok(restored)
  assert.equal(restored.photos.length, 0)
  assert.notEqual(restored.generation, savedGeneration)
  assert.equal(session.getGeneration(), restored.generation)

  assert.equal(session.savePhotos(filled, [jpeg('allowed.jpg')]), true)
  await session.whenIdle()
  assert.equal(saveCalls, 1)
  assert.equal(records.length, 1)
  assert.equal(records[0].name, 'allowed.jpg')
  const persisted = parseBookingDraft(values.get(STORAGE_KEY) ?? null, NOW)
  assert.equal(persisted?.hasPhotos, true)
  assert.notEqual(session.getGeneration(), restored.generation)
})

test('an older submission does not clear a newer draft generation', async () => {
  const { storage, values } = createStorage()
  const photos = createPhotoStore()
  const persistence = new BookingDraftPersistence({
    storage,
    photoStore: photos.store,
    now: () => NOW,
  })

  const submittingSession = new BookingDraftSession({ persistence, baseline })
  await submittingSession.hydrate()
  assert.equal(submittingSession.savePhotos(filled, [jpeg('old.jpg')]), true)
  const submittedGeneration = submittingSession.getGeneration()
  assert.ok(submittedGeneration)
  await submittingSession.whenIdle()
  assert.equal(hasStoredBookingDraft(storage, NOW), true)

  const newerSession = new BookingDraftSession({ persistence, baseline })
  const restored = await newerSession.hydrate()
  assert.equal(restored?.fields.name, filled.name)
  assert.notEqual(restored?.generation, submittedGeneration)
  const hydratedGeneration = newerSession.getGeneration()
  const newerFields = { ...filled, name: 'Newer Draft', description: 'Created while the old request was in flight.' }
  assert.equal(newerSession.savePhotos(newerFields, [jpeg('newer.jpg')]), true)
  const newerGeneration = newerSession.getGeneration()
  assert.ok(newerGeneration)
  assert.notEqual(newerGeneration, submittedGeneration)
  assert.notEqual(newerGeneration, hydratedGeneration)
  await newerSession.whenIdle()

  assert.equal(await submittingSession.clearAfterSubmission(submittedGeneration), false)
  await persistence.whenIdle()
  const afterOlderSubmission = parseBookingDraft(values.get(STORAGE_KEY) ?? null, NOW)
  assert.equal(afterOlderSubmission?.generation, newerGeneration)
  assert.equal(afterOlderSubmission?.fields.name, 'Newer Draft')
  assert.equal(photos.records.length, 1)
  assert.equal(photos.records[0].name, 'newer.jpg')
  assert.equal(newerSession.getGeneration(), newerGeneration)

  assert.equal(await newerSession.clearAfterSubmission(newerGeneration), true)
  assert.equal(hasStoredBookingDraft(storage, NOW), false)
  assert.equal(values.has(STORAGE_KEY), false)
  assert.equal(photos.records.length, 0)
  assert.equal(newerSession.getGeneration(), null)
})

test('empty default forms are not persisted and returning to defaults clears the draft', async () => {
  const { storage, values } = createStorage()
  assert.equal(hasMeaningfulBookingDraftFields(baseline, baseline), false)
  assert.equal(saveBookingDraftFields(baseline, storage, NOW, { baseline }), false)
  assert.equal(values.has(STORAGE_KEY), false)
  assert.equal(hasStoredBookingDraft(storage, NOW), false)

  const photos = createPhotoStore()
  const persistence = new BookingDraftPersistence({
    storage,
    photoStore: photos.store,
    now: () => NOW,
  })
  const session = new BookingDraftSession({ persistence, baseline })
  await session.hydrate()
  assert.equal(session.saveFields(baseline, false), true)
  await session.whenIdle()
  assert.equal(values.has(STORAGE_KEY), false)
  assert.equal(hasStoredBookingDraft(storage, NOW), false)

  assert.equal(session.saveFields(filled, false), true)
  await session.whenIdle()
  assert.equal(hasStoredBookingDraft(storage, NOW), true)

  assert.equal(session.saveFields(baseline, false), true)
  await session.whenIdle()
  assert.equal(values.has(STORAGE_KEY), false)
  assert.equal(hasStoredBookingDraft(storage, NOW), false)
  assert.equal(session.getGeneration(), null)

  assert.equal(session.savePhotos(baseline, [jpeg('only-photo.jpg')]), true)
  await session.whenIdle()
  const photoOnly = parseBookingDraft(values.get(STORAGE_KEY) ?? null, NOW)
  assert.equal(photoOnly?.hasFieldContent, false)
  assert.equal(photoOnly?.hasPhotos, true)
  assert.equal(hasStoredBookingDraft(storage, NOW), true)

  assert.equal(session.savePhotos(baseline, []), true)
  await session.whenIdle()
  assert.equal(values.has(STORAGE_KEY), false)
  assert.equal(hasStoredBookingDraft(storage, NOW), false)
  assert.equal(photos.records.length, 0)
})

test('startup ignores empty draft records and cleans up a photo-only record with no restorable photos', async () => {
  const { storage, values } = createStorage()
  const emptyRecord = JSON.stringify({
    version: 1,
    generation: 'empty-draft',
    updatedAt: NOW,
    expiresAt: NOW + 24 * 60 * 60 * 1000,
    fields: baseline,
    hasFieldContent: false,
    hasPhotos: false,
  })
  storage.setItem(STORAGE_KEY, emptyRecord)
  assert.equal(hasStoredBookingDraft(storage, NOW), false)

  const missingPhotoRecord = JSON.stringify({
    version: 1,
    generation: 'missing-photo-draft',
    updatedAt: NOW,
    expiresAt: NOW + 24 * 60 * 60 * 1000,
    fields: baseline,
    hasFieldContent: false,
    hasPhotos: true,
  })
  storage.setItem(STORAGE_KEY, missingPhotoRecord)
  const photos = createPhotoStore()
  assert.equal(await loadBookingDraftData(photos.store, storage, NOW), null)
  assert.equal(values.has(STORAGE_KEY), false)
  assert.equal(hasStoredBookingDraft(storage, NOW), false)
  assert.equal(photos.records.length, 0)
})

test('GPS requests are blocked during hydration and clear stale coordinates before a new request', async () => {
  const { storage, values } = createStorage()
  const oldGps = { lat: -1.2921, lng: 36.8219 }
  const savedFields = { ...filled, gps: oldGps }
  assert.equal(saveBookingDraftFields(savedFields, storage, NOW, { baseline }), true)
  const savedRaw = values.get(STORAGE_KEY)

  const loadGate = createDeferred<PersistedBookingPhoto[]>()
  const loadStarted = createDeferred<void>()
  const photoStore: BookingPhotoStore = {
    async load() {
      loadStarted.resolve()
      return loadGate.promise
    },
    async save() {},
    async clear() {},
  }
  const persistence = new BookingDraftPersistence({
    storage,
    photoStore,
    now: () => NOW,
  })
  const session = new BookingDraftSession({ persistence, baseline })
  const hydration = session.hydrate()
  await loadStarted.promise

  assert.equal(session.beginGpsRequest(savedFields, false), null)
  assert.equal(session.lastInteraction, 'none')
  assert.equal(values.get(STORAGE_KEY), savedRaw)

  loadGate.resolve([])
  const restored = await hydration
  assert.ok(restored)
  assert.deepEqual(restored.fields.gps, oldGps)

  const nextFields = session.beginGpsRequest(restored.fields, false)
  assert.ok(nextFields)
  assert.equal(nextFields.gps, null)
  assert.equal(session.lastInteraction, 'gps')
  await session.whenIdle()

  const storedAfterRequest = parseBookingDraft(values.get(STORAGE_KEY) ?? null, NOW)
  assert.ok(storedAfterRequest)
  assert.equal(storedAfterRequest.fields.gps, null)

  // Simulate the new GPS request failing: the cleared snapshot is what validation/submission sees.
  const prepared = prepareBookingFields(nextFields)
  assert.equal(prepared.ok, true)
  if (prepared.ok) {
    assert.equal(prepared.fields.latitude, null)
    assert.equal(prepared.fields.longitude, null)
  }

  const gpsOnlyStorage = createStorage()
  const gpsOnlyFields = { ...baseline, gps: oldGps }
  assert.equal(saveBookingDraftFields(gpsOnlyFields, gpsOnlyStorage.storage, NOW, { baseline }), true)
  const gpsOnlyPhotos = createPhotoStore()
  const gpsOnlyPersistence = new BookingDraftPersistence({
    storage: gpsOnlyStorage.storage,
    photoStore: gpsOnlyPhotos.store,
    now: () => NOW,
  })
  const gpsOnlySession = new BookingDraftSession({ persistence: gpsOnlyPersistence, baseline })
  const gpsOnlyRestored = await gpsOnlySession.hydrate()
  assert.ok(gpsOnlyRestored)
  const clearedGpsOnly = gpsOnlySession.beginGpsRequest(gpsOnlyRestored.fields, false)
  assert.ok(clearedGpsOnly)
  assert.equal(clearedGpsOnly.gps, null)
  await gpsOnlySession.whenIdle()
  assert.equal(hasStoredBookingDraft(gpsOnlyStorage.storage, NOW), false)
})

test('serializes IndexedDB photo saves before later draft cleanup', async () => {
  const { storage, values } = createStorage()
  let records: PersistedBookingPhoto[] = []
  const calls: string[] = []
  const saveStarted = createDeferred<void>()
  const saveGate = createDeferred<void>()

  const photoStore: BookingPhotoStore = {
    async load() {
      calls.push('load')
      return [...records]
    },
    async save(files) {
      calls.push('save:start')
      saveStarted.resolve()
      await saveGate.promise
      records = serializeBookingPhotos(files)
      calls.push('save:end')
    },
    async clear() {
      calls.push('clear')
      records = []
    },
  }
  const persistence = new BookingDraftPersistence({
    storage,
    photoStore,
    now: () => NOW,
  })

  const savePromise = persistence.persist({
    fields: filled,
    photos: [jpeg('queued.jpg')],
    baseline,
    generation: 'gen-save',
  })
  await saveStarted.promise
  const discardPromise = persistence.discard()
  await Promise.resolve()
  await Promise.resolve()

  assert.deepEqual(calls, ['save:start'])
  assert.equal(hasStoredBookingDraft(storage, NOW), true)

  saveGate.resolve()
  const [saveResult] = await Promise.all([savePromise, discardPromise])
  assert.deepEqual(saveResult, { persisted: true, generation: 'gen-save' })
  assert.deepEqual(calls, ['save:start', 'save:end', 'clear'])
  assert.equal(records.length, 0)
  assert.equal(values.has(STORAGE_KEY), false)
  assert.equal(hasStoredBookingDraft(storage, NOW), false)
})

test('a newly mounted session waits for a pending photo save instead of clearing it', async () => {
  const { storage } = createStorage()
  let records: PersistedBookingPhoto[] = []
  const calls: string[] = []
  const saveStarted = createDeferred<void>()
  const saveGate = createDeferred<void>()

  const photoStore: BookingPhotoStore = {
    async load() {
      calls.push('load')
      return [...records]
    },
    async save(files) {
      calls.push('save:start')
      saveStarted.resolve()
      await saveGate.promise
      records = serializeBookingPhotos(files)
      calls.push('save:end')
    },
    async clear() {
      calls.push('clear')
      records = []
    },
  }
  const persistence = new BookingDraftPersistence({
    storage,
    photoStore,
    now: () => NOW,
  })

  const firstSession = new BookingDraftSession({ persistence, baseline })
  await firstSession.hydrate()
  calls.length = 0

  assert.equal(firstSession.savePhotos(filled, [jpeg('fresh.jpg')]), true)
  const savedGeneration = firstSession.getGeneration()
  await saveStarted.promise

  const secondSession = new BookingDraftSession({ persistence, baseline })
  const secondHydration = secondSession.hydrate()
  await Promise.resolve()
  await Promise.resolve()

  assert.deepEqual(calls, ['save:start'])
  assert.equal(secondSession.isHydrating(), true)

  saveGate.resolve()
  const restored = await secondHydration
  assert.ok(restored)
  assert.notEqual(restored.generation, savedGeneration)
  assert.equal(secondSession.getGeneration(), restored.generation)
  assert.equal(restored.fields.name, filled.name)
  assert.equal(restored.photos.length, 1)
  assert.equal(restored.photos[0].name, 'fresh.jpg')
  assert.equal(restored.hasPhotos, true)
  assert.equal(restored.photoLoadFailed, false)
  assert.deepEqual(calls, ['save:start', 'save:end', 'load'])
  assert.equal(secondSession.isHydrating(), false)
  assert.equal(hasStoredBookingDraft(storage, NOW), true)
  assert.equal(records.length, 1)
  const storedAfterHydration = parseBookingDraft(storage.getItem(STORAGE_KEY) ?? null, NOW)
  assert.equal(storedAfterHydration?.generation, restored.generation)
  assert.equal(storedAfterHydration?.fields.name, filled.name)
})

test('an older submission cleanup queued during hydration cannot clear the new session draft or photos', async () => {
  const { storage, values } = createStorage()
  let records: PersistedBookingPhoto[] = []
  const calls: string[] = []
  const loadStarted = createDeferred<void>()
  const loadGate = createDeferred<PersistedBookingPhoto[]>()
  let deferNextLoad = false

  const photoStore: BookingPhotoStore = {
    async load() {
      calls.push('load')
      if (deferNextLoad) {
        loadStarted.resolve()
        return loadGate.promise
      }
      return [...records]
    },
    async save(files) {
      calls.push('save')
      records = serializeBookingPhotos(files)
    },
    async clear() {
      calls.push('clear')
      records = []
    },
  }
  const persistence = new BookingDraftPersistence({
    storage,
    photoStore,
    now: () => NOW,
  })

  const oldSession = new BookingDraftSession({ persistence, baseline })
  await oldSession.hydrate()
  assert.equal(oldSession.savePhotos(filled, [jpeg('submitted.jpg')]), true)
  const submittedGeneration = oldSession.getGeneration()
  assert.ok(submittedGeneration)
  await oldSession.whenIdle()
  calls.length = 0

  deferNextLoad = true
  const newSession = new BookingDraftSession({ persistence, baseline })
  const newHydration = newSession.hydrate()
  await loadStarted.promise

  const olderCleanup = oldSession.clearAfterSubmission(submittedGeneration)
  loadGate.resolve([...records])
  const [restored, cleared] = await Promise.all([newHydration, olderCleanup])

  assert.equal(cleared, false)
  assert.ok(restored)
  assert.equal(restored.fields.name, filled.name)
  assert.equal(restored.photos.length, 1)
  assert.equal(restored.photos[0].name, 'submitted.jpg')
  assert.notEqual(restored.generation, submittedGeneration)
  assert.equal(newSession.getGeneration(), restored.generation)
  assert.equal(calls.includes('clear'), false)
  assert.equal(records.length, 1)
  const stored = parseBookingDraft(values.get(STORAGE_KEY) ?? null, NOW)
  assert.equal(stored?.generation, restored.generation)
  assert.equal(stored?.fields.name, filled.name)
  assert.equal(hasStoredBookingDraft(storage, NOW), true)
})

test('Book wires hydration locking, generation-scoped cleanup and GPS clearing', async () => {
  const source = await readFile(new URL('../src/screens/Book.tsx', import.meta.url), 'utf8')
  assert.match(source, /disabled=\{formLocked\}/)
  assert.match(source, /session\.hydrate\(\)/)
  assert.match(source, /session\.saveFields\(/)
  assert.match(source, /session\.savePhotos\(/)
  assert.match(source, /session\.beginGpsRequest\(/)
  assert.match(source, /const submittedGeneration = session\.getGeneration\(\)/)
  assert.match(source, /clearPersistedDraft\(submittedGeneration\)/)
  assert.match(source, /clearAfterSubmission\(generation\)/)
  assert.match(source, /hydratingRef\.current/)
})
