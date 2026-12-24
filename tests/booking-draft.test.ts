import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import {
  BOOKING_DRAFT_TTL_MS,
  clearBookingDraftData,
  hasStoredBookingDraft,
  loadBookingDraftData,
  parseBookingDraft,
  restoreBookingPhotos,
  saveBookingDraftFields,
  selectBookingPhotos,
  serializeBookingPhotos,
  type BookingDraftFields,
  type BookingPhotoStore,
  type DraftStorage,
  type PersistedBookingPhoto,
} from '../src/lib/booking-draft.ts'

const NOW = Date.UTC(2026, 11, 24, 12, 0, 0)

const fields: BookingDraftFields = {
  name: 'Test Customer',
  phone: '0713 616 932',
  service: 'Electrical Repairs',
  propertyType: 'House',
  location: 'Kilimani, Nairobi',
  landmark: 'Near Yaya Centre',
  appointmentDate: '2026-12-26',
  appointmentTime: 'Morning (8 AM–12 PM)',
  description: 'A socket is sparking.',
  gps: { lat: -1.2921, lng: 36.8219 },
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
    set records(next: PersistedBookingPhoto[]) { records = next },
    get counts() { return { loads, saves, clears } },
  }
}

function jpeg(name = 'fault.jpg', bytes = 4): File {
  return new File([new Uint8Array(bytes).fill(0xff)], name, {
    type: 'image/jpeg',
    lastModified: NOW,
  })
}

test('saves a versioned draft in local storage and restores only safe booking fields', () => {
  const { storage, values } = createStorage()
  const unsafeFields = {
    ...fields,
    bookingTurnstileToken: 'turnstile-secret',
    access_token: 'access-secret',
    photoTurnstileToken: 'photo-secret',
  } as BookingDraftFields

  assert.equal(saveBookingDraftFields(unsafeFields, storage, NOW), true)
  assert.equal(hasStoredBookingDraft(storage, NOW + 1000), true)

  const raw = values.get('bo_booking_draft_v1')
  assert.ok(raw)
  const parsed = JSON.parse(raw) as {
    version: number
    updatedAt: number
    expiresAt: number
    fields: Record<string, unknown>
  }
  assert.equal(parsed.version, 1)
  assert.equal(parsed.updatedAt, NOW)
  assert.equal(parsed.expiresAt, NOW + BOOKING_DRAFT_TTL_MS)
  assert.deepEqual(parsed.fields, fields)
  assert.doesNotMatch(raw, /turnstile-secret|access-secret|bookingTurnstileToken|access_token/)
})

test('marks expired or malformed drafts invalid and rejects wrong versions without throwing', () => {
  const { storage, values } = createStorage()
  saveBookingDraftFields(fields, storage, NOW)
  const validRaw = values.get('bo_booking_draft_v1') ?? ''

  assert.ok(parseBookingDraft(validRaw, NOW))
  assert.equal(parseBookingDraft(validRaw, NOW + BOOKING_DRAFT_TTL_MS - 1)?.fields.name, fields.name)
  assert.equal(parseBookingDraft(validRaw, NOW + BOOKING_DRAFT_TTL_MS), null)
  assert.equal(parseBookingDraft('{not-json', NOW), null)
  assert.equal(parseBookingDraft(JSON.stringify({ ...JSON.parse(validRaw), version: 2 }), NOW), null)
  assert.equal(parseBookingDraft(JSON.stringify({ ...JSON.parse(validRaw), fields: { name: 42 } }), NOW), null)
  assert.equal(parseBookingDraft(JSON.stringify({ ...JSON.parse(validRaw), fields: { ...fields, gps: { lat: 'bad', lng: 36 } } }), NOW), null)
  assert.equal(parseBookingDraft('', NOW), null)
  assert.equal(parseBookingDraft(null, NOW), null)
})

test('clears malformed and expired drafts along with their saved photos', async () => {
  const { storage, values } = createStorage({ bo_booking_draft_v1: '{broken' })
  const photos = createPhotoStore([serializeBookingPhotos([jpeg()])[0]])
  assert.equal(await loadBookingDraftData(photos.store, storage, NOW), null)
  assert.equal(values.has('bo_booking_draft_v1'), false)
  assert.equal(photos.counts.clears, 1)
  assert.equal(photos.records.length, 0)

  const expiredStorage = createStorage()
  saveBookingDraftFields(fields, expiredStorage.storage, NOW)
  const expiredPhotos = createPhotoStore([serializeBookingPhotos([jpeg()])[0]])
  assert.equal(
    await loadBookingDraftData(expiredPhotos.store, expiredStorage.storage, NOW + BOOKING_DRAFT_TTL_MS),
    null,
  )
  assert.equal(expiredStorage.values.has('bo_booking_draft_v1'), false)
  assert.equal(expiredPhotos.counts.clears, 1)

  const orphanPhotos = createPhotoStore(serializeBookingPhotos([jpeg()]))
  assert.equal(await loadBookingDraftData(orphanPhotos.store, createStorage().storage, NOW), null)
  assert.equal(orphanPhotos.counts.clears, 1)
  assert.equal(orphanPhotos.records.length, 0)
})

test('restores saved fields and valid photo blobs, filtering invalid persisted photos', async () => {
  const { storage } = createStorage()
  saveBookingDraftFields(fields, storage, NOW)
  const validPhoto = serializeBookingPhotos([jpeg('camera-photo.jpg')])[0]
  const photos = createPhotoStore([
    validPhoto,
    { ...validPhoto, name: '', blob: new Blob([new Uint8Array([1])], { type: 'image/jpeg' }) },
    { ...validPhoto, name: 'bad.gif', type: 'image/gif', blob: new Blob([new Uint8Array([1])], { type: 'image/gif' }) },
    { ...validPhoto, name: 'empty.jpg', blob: new Blob([], { type: 'image/jpeg' }) },
    { ...validPhoto, name: 'too-big.jpg', blob: new Blob([new Uint8Array(5 * 1024 * 1024 + 1)], { type: 'image/jpeg' }) },
    { nope: true },
  ] as unknown as PersistedBookingPhoto[])

  const restored = await loadBookingDraftData(photos.store, storage, NOW + 1000)
  assert.ok(restored)
  assert.deepEqual(restored.fields, fields)
  assert.equal(restored.photos.length, 1)
  assert.equal(restored.photos[0].name, 'camera-photo.jpg')
  assert.equal(restored.photos[0].type, 'image/jpeg')
  assert.equal(restored.photos[0].size, 4)
  assert.equal(await restored.photos[0].text(), await validPhoto.blob.text())
  assert.equal(photos.counts.saves, 1)
  assert.equal(photos.records.length, 1)

  const missingPhotos = createPhotoStore()
  missingPhotos.store.load = async () => { throw new Error('IndexedDB unavailable') }
  const restoredWithoutPhotos = await loadBookingDraftData(missingPhotos.store, storage, NOW + 1000)
  assert.ok(restoredWithoutPhotos)
  assert.deepEqual(restoredWithoutPhotos.fields, fields)
  assert.deepEqual(restoredWithoutPhotos.photos, [])
})

test('serializes photo blobs and revalidates restored MIME types, sizes and five-photo limit', () => {
  const valid = [1, 2, 3, 4, 5, 6].map((index) => jpeg(`photo-${index}.jpg`))
  const records = serializeBookingPhotos(valid)
  assert.equal(records.length, 5)
  for (const record of records) assert.ok(record.blob instanceof Blob)

  const restored = restoreBookingPhotos(records)
  assert.equal(restored.length, 5)
  assert.deepEqual(restored.map((file) => file.name), ['photo-1.jpg', 'photo-2.jpg', 'photo-3.jpg', 'photo-4.jpg', 'photo-5.jpg'])
  for (const file of restored) assert.ok(file instanceof File)

  const oversized = new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'big.jpg', { type: 'image/jpeg' })
  const empty = new File([], 'empty.jpg', { type: 'image/jpeg' })
  const gif = new File([new Uint8Array([1])], 'bad.gif', { type: 'image/gif' })
  assert.deepEqual(restoreBookingPhotos([
    { name: 'big.jpg', type: 'image/jpeg', lastModified: NOW, blob: oversized },
    { name: 'empty.jpg', type: 'image/jpeg', lastModified: NOW, blob: empty },
    { name: 'bad.gif', type: 'image/gif', lastModified: NOW, blob: gif },
    { name: 'ok.png', type: 'image/png', lastModified: NOW, blob: new Blob([new Uint8Array([1, 2])], { type: 'image/png' }) },
  ]).map((file) => file.name), ['ok.png'])
  assert.deepEqual(restoreBookingPhotos('not-an-array'), [])
})

test('keeps existing photo selection validation and limit messages unchanged', () => {
  const jpg = jpeg()
  const png = new File([new Uint8Array([1, 2])], 'board.png', { type: 'image/png' })
  const webp = new File([new Uint8Array([1, 2])], 'panel.webp', { type: 'image/webp' })
  const gif = new File([new Uint8Array([1, 2])], 'bad.gif', { type: 'image/gif' })

  const accepted = selectBookingPhotos([jpg, png, webp], 0)
  assert.deepEqual(accepted.accepted.map((file) => file.name), ['fault.jpg', 'board.png', 'panel.webp'])
  assert.equal(accepted.error, null)

  assert.deepEqual(selectBookingPhotos([jpg, gif], 0), {
    accepted: [jpg],
    error: 'Only JPEG, PNG or WebP photos up to 5 MB each can be attached.',
  })
  assert.deepEqual(selectBookingPhotos([jpg, png], 4), {
    accepted: [jpg],
    error: 'You can attach up to 5 photos. Remove a photo to add another.',
  })
  assert.deepEqual(selectBookingPhotos([jpg], 5), {
    accepted: [],
    error: 'You can attach up to 5 photos. Remove a photo to add another. You have reached the 5-photo limit.',
  })
})

test('clears draft fields and photos only when asked to clean up', async () => {
  const { storage, values } = createStorage()
  saveBookingDraftFields(fields, storage, NOW)
  const photos = createPhotoStore(serializeBookingPhotos([jpeg()]))
  assert.equal(hasStoredBookingDraft(storage, NOW), true)

  await clearBookingDraftData(photos.store, storage)
  assert.equal(values.has('bo_booking_draft_v1'), false)
  assert.equal(hasStoredBookingDraft(storage, NOW), false)
  assert.equal(photos.counts.clears, 1)
  assert.equal(photos.records.length, 0)
})

test('handles unavailable local storage and IndexedDB safely', async () => {
  const unavailableStorage: DraftStorage = {
    getItem: () => { throw new Error('storage blocked') },
    setItem: () => { throw new Error('quota exceeded') },
    removeItem: () => { throw new Error('storage blocked') },
  }
  assert.equal(hasStoredBookingDraft(unavailableStorage, NOW), false)
  assert.equal(saveBookingDraftFields(fields, unavailableStorage, NOW), false)
  assert.equal(await loadBookingDraftData(createPhotoStore().store, unavailableStorage, NOW), null)
  await assert.doesNotReject(clearBookingDraftData(createPhotoStore().store, unavailableStorage))
  assert.equal(hasStoredBookingDraft(null, NOW), false)
})

test('Book uses one standard multi-image picker with no forced camera capture', async () => {
  const source = await readFile(new URL('../src/screens/Book.tsx', import.meta.url), 'utf8')
  assert.doesNotMatch(source, /\bcapture\s*=/)
  assert.doesNotMatch(source, /cameraRef|galleryRef/)
  assert.match(source, /type="file"[\s\S]*accept="image\/\*"[\s\S]*multiple[\s\S]*disabled=\{formLocked\}[\s\S]*onChange=\{addPhotos\}/)
  assert.match(source, /Add Photos/)
  assert.match(source, /Discard Draft/)
  assert.match(source, /BookingDraftSession/)
  assert.match(source, /bookingDraftPersistence/)
  assert.match(source, /clearPersistedDraft/)
  assert.match(source, /session\.savePhotos\(/)
  assert.match(source, /session\.beginGpsRequest\(/)
  assert.doesNotMatch(source, /localStorage\.setItem\([^)]*(?:turnstile|access_token|token)/i)
})

test('App restores the Book tab when a stored booking draft exists', async () => {
  const source = await readFile(new URL('../src/App.tsx', import.meta.url), 'utf8')
  assert.match(source, /hasStoredBookingDraft\(\) \? 'book' : 'home'/)
})
