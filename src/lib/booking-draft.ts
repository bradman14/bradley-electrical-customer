const BOOKING_DRAFT_VERSION = 1
export const BOOKING_DRAFT_TTL_MS = 7 * 24 * 60 * 60 * 1000
const BOOKING_DRAFT_STORAGE_KEY = 'bo_booking_draft_v1'
const MAX_DRAFT_TEXT_LENGTH = 10_000
const MAX_DRAFT_GENERATION_LENGTH = 200

export const MAX_BOOKING_PHOTOS = 5
export const MAX_BOOKING_PHOTO_BYTES = 5 * 1024 * 1024
export const ALLOWED_BOOKING_PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const

const PHOTO_DB_NAME = 'bo_booking_draft_media_v1'
const PHOTO_DB_VERSION = 1
const PHOTO_STORE_NAME = 'photos'
const PHOTO_RECORD_KEY = 'booking-photos'

export type BookingGps = {
  lat: number
  lng: number
}

export type BookingDraftFields = {
  name: string
  phone: string
  service: string
  propertyType: string
  location: string
  landmark: string
  appointmentDate: string
  appointmentTime: string
  description: string
  gps: BookingGps | null
}

export type BookingDraft = {
  version: typeof BOOKING_DRAFT_VERSION
  generation: string
  updatedAt: number
  expiresAt: number
  fields: BookingDraftFields
  hasFieldContent: boolean
  hasPhotos: boolean
}

export type DraftStorage = {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

export type PersistedBookingPhoto = {
  name: string
  type: string
  lastModified: number
  blob: Blob
}

export type BookingPhotoStore = {
  load(): Promise<PersistedBookingPhoto[]>
  save(files: readonly File[]): Promise<void>
  clear(): Promise<void>
}

export type RestoredBookingDraft = {
  fields: BookingDraftFields
  photos: File[]
  generation: string
  hasFieldContent: boolean
  hasPhotos: boolean
  photoLoadFailed: boolean
}

export type SelectedBookingPhotos = {
  accepted: File[]
  error: string | null
}

export type BookingDraftSaveOptions = {
  baseline?: BookingDraftFields
  hasPhotos?: boolean
  generation?: string
}

export type BookingDraftPersistenceOptions = {
  storage?: DraftStorage | null
  photoStore?: BookingPhotoStore
  now?: () => number
  createGeneration?: () => string
}

export type PersistBookingDraftInput = {
  fields: BookingDraftFields
  photos?: readonly File[]
  hasPhotos?: boolean
  baseline?: BookingDraftFields
  generation?: string
}

export type PersistBookingDraftResult = {
  persisted: boolean
  generation: string | null
}

export type BookingDraftSessionOptions = {
  persistence: BookingDraftPersistence
  baseline: BookingDraftFields
  createGeneration?: () => string
}

export type BookingDraftInteraction = 'none' | 'edit' | 'photo' | 'gps' | 'discard'

let fallbackGenerationCounter = 0

export function createBookingDraftGeneration(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID()
    }
  } catch {
    // Fall back to a local identifier when crypto is restricted.
  }
  fallbackGenerationCounter += 1
  return `${Date.now().toString(36)}-${fallbackGenerationCounter.toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function getDefaultDraftStorage(): DraftStorage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

export function isAllowedBookingPhoto(file: Pick<File, 'type' | 'size'>): boolean {
  const type = typeof file.type === 'string' ? file.type.toLowerCase() : ''
  return (
    (ALLOWED_BOOKING_PHOTO_TYPES as readonly string[]).includes(type) &&
    Number.isFinite(file.size) &&
    file.size > 0 &&
    file.size <= MAX_BOOKING_PHOTO_BYTES
  )
}

// Keep the original booking photo validation and user-facing messages intact.
export function selectBookingPhotos(selectedFiles: readonly File[], existingCount: number): SelectedBookingPhotos {
  const selected = Array.from(selectedFiles)
  const allowed = selected.filter(isAllowedBookingPhoto)
  const currentCount = Math.max(0, Math.trunc(existingCount))
  const remaining = Math.max(0, MAX_BOOKING_PHOTOS - currentCount)
  const accepted = allowed.slice(0, remaining)
  const messages: string[] = []

  if (selected.length !== allowed.length) {
    messages.push('Only JPEG, PNG or WebP photos up to 5 MB each can be attached.')
  }
  if (allowed.length > remaining) {
    messages.push('You can attach up to 5 photos. Remove a photo to add another.')
  }
  if (remaining === 0 && selected.length > 0) {
    messages.push('You have reached the 5-photo limit.')
  }

  return {
    accepted,
    error: messages.length ? messages.join(' ') : null,
  }
}

export function serializeBookingPhotos(files: readonly File[]): PersistedBookingPhoto[] {
  return files
    .filter(isAllowedBookingPhoto)
    .slice(0, MAX_BOOKING_PHOTOS)
    .map((file) => {
      const type = file.type.toLowerCase()
      return {
        name: file.name || 'photo',
        type,
        lastModified: Number.isFinite(file.lastModified) ? file.lastModified : Date.now(),
        blob: file.slice(0, file.size, type),
      }
    })
}

// Restored blobs are untrusted local data: re-check type, size and the five-photo limit.
export function restoreBookingPhotos(records: unknown): File[] {
  if (!Array.isArray(records)) return []

  const restored: File[] = []
  for (const record of records) {
    if (restored.length >= MAX_BOOKING_PHOTOS) break
    if (!isRecord(record)) continue

    const blob = record.blob
    const name = typeof record.name === 'string' ? record.name.trim() : ''
    const type = typeof record.type === 'string' ? record.type.toLowerCase() : ''
    if (!name || !type || !(blob instanceof Blob)) continue
    if (!isAllowedBookingPhoto({ type, size: blob.size })) continue

    const lastModified = typeof record.lastModified === 'number' && Number.isFinite(record.lastModified)
      ? record.lastModified
      : Date.now()

    try {
      const file = new File([blob], name.slice(0, 255), { type, lastModified })
      if (isAllowedBookingPhoto(file)) restored.push(file)
    } catch {
      // Skip malformed persisted records without breaking the whole restore.
    }
  }
  return restored
}

function readDraftText(record: Record<string, unknown>, key: string): string | null {
  const value = record[key]
  return typeof value === 'string' && value.length <= MAX_DRAFT_TEXT_LENGTH ? value : null
}

function normalizeDraftFields(input: unknown): BookingDraftFields | null {
  if (!isRecord(input)) return null

  const name = readDraftText(input, 'name')
  const phone = readDraftText(input, 'phone')
  const service = readDraftText(input, 'service')
  const propertyType = readDraftText(input, 'propertyType')
  const location = readDraftText(input, 'location')
  const landmark = readDraftText(input, 'landmark')
  const appointmentDate = readDraftText(input, 'appointmentDate')
  const appointmentTime = readDraftText(input, 'appointmentTime')
  const description = readDraftText(input, 'description')
  if (
    name === null ||
    phone === null ||
    service === null ||
    propertyType === null ||
    location === null ||
    landmark === null ||
    appointmentDate === null ||
    appointmentTime === null ||
    description === null
  ) {
    return null
  }

  let gps: BookingGps | null = null
  if (input.gps !== null) {
    if (!isRecord(input.gps)) return null
    const lat = input.gps.lat
    const lng = input.gps.lng
    if (
      typeof lat !== 'number' ||
      typeof lng !== 'number' ||
      !Number.isFinite(lat) ||
      !Number.isFinite(lng) ||
      lat < -90 ||
      lat > 90 ||
      lng < -180 ||
      lng > 180
    ) {
      return null
    }
    gps = { lat, lng }
  }

  return {
    name,
    phone,
    service,
    propertyType,
    location,
    landmark,
    appointmentDate,
    appointmentTime,
    description,
    gps,
  }
}

function textEqualityIsMeaningful(left: string, right: string): boolean {
  return left.trim() !== right.trim()
}

function gpsIsMeaningful(left: BookingGps | null, right: BookingGps | null): boolean {
  if (left === null || right === null) return left !== right
  return left.lat !== right.lat || left.lng !== right.lng
}

// A form equal to the untouched initial values with no photos is not a draft.
export function hasMeaningfulBookingDraftFields(
  fields: BookingDraftFields,
  baseline?: BookingDraftFields,
): boolean {
  if (baseline) {
    return (
      textEqualityIsMeaningful(fields.name, baseline.name) ||
      textEqualityIsMeaningful(fields.phone, baseline.phone) ||
      textEqualityIsMeaningful(fields.service, baseline.service) ||
      textEqualityIsMeaningful(fields.propertyType, baseline.propertyType) ||
      textEqualityIsMeaningful(fields.location, baseline.location) ||
      textEqualityIsMeaningful(fields.landmark, baseline.landmark) ||
      textEqualityIsMeaningful(fields.appointmentDate, baseline.appointmentDate) ||
      textEqualityIsMeaningful(fields.appointmentTime, baseline.appointmentTime) ||
      textEqualityIsMeaningful(fields.description, baseline.description) ||
      gpsIsMeaningful(fields.gps, baseline.gps)
    )
  }

  return (
    fields.name.trim() !== '' ||
    fields.phone.trim() !== '' ||
    fields.location.trim() !== '' ||
    fields.landmark.trim() !== '' ||
    fields.appointmentDate.trim() !== '' ||
    fields.appointmentTime.trim() !== '' ||
    fields.description.trim() !== '' ||
    fields.gps !== null
  )
}

function normalizeGeneration(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 && value.length <= MAX_DRAFT_GENERATION_LENGTH
    ? value
    : null
}

function createBookingDraftRecord(
  fields: BookingDraftFields,
  now: number,
  options: BookingDraftSaveOptions = {},
): BookingDraft | null {
  const safeFields = normalizeDraftFields(fields)
  if (!safeFields) return null

  const hasFieldContent = hasMeaningfulBookingDraftFields(safeFields, options.baseline)
  const hasPhotos = options.hasPhotos === true
  if (!hasFieldContent && !hasPhotos) return null

  const generation = normalizeGeneration(options.generation) ?? createBookingDraftGeneration()
  return {
    version: BOOKING_DRAFT_VERSION,
    generation,
    updatedAt: now,
    expiresAt: now + BOOKING_DRAFT_TTL_MS,
    fields: safeFields,
    hasFieldContent,
    hasPhotos,
  }
}

function writeBookingDraftRecord(record: BookingDraft, storage: DraftStorage): boolean {
  try {
    storage.setItem(BOOKING_DRAFT_STORAGE_KEY, JSON.stringify(record))
    return true
  } catch {
    return false
  }
}

export function parseBookingDraft(raw: string | null, now = Date.now()): BookingDraft | null {
  if (typeof raw !== 'string' || raw.length === 0) return null

  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return null
  }
  if (!isRecord(parsed)) return null
  if (parsed.version !== BOOKING_DRAFT_VERSION) return null

  const generation = normalizeGeneration(parsed.generation)
  if (!generation) return null

  if (
    typeof parsed.updatedAt !== 'number' ||
    !Number.isFinite(parsed.updatedAt) ||
    parsed.updatedAt <= 0 ||
    typeof parsed.expiresAt !== 'number' ||
    !Number.isFinite(parsed.expiresAt) ||
    parsed.expiresAt <= parsed.updatedAt ||
    now >= parsed.expiresAt
  ) {
    return null
  }

  if (typeof parsed.hasFieldContent !== 'boolean' || typeof parsed.hasPhotos !== 'boolean') {
    return null
  }
  if (!parsed.hasFieldContent && !parsed.hasPhotos) return null

  const fields = normalizeDraftFields(parsed.fields)
  if (!fields) return null

  return {
    version: BOOKING_DRAFT_VERSION,
    generation,
    updatedAt: parsed.updatedAt,
    expiresAt: parsed.expiresAt,
    fields,
    hasFieldContent: parsed.hasFieldContent,
    hasPhotos: parsed.hasPhotos,
  }
}

function getPersistedDraftGeneration(raw: string | null): string | null {
  if (typeof raw !== 'string' || raw.length === 0) return null
  try {
    const parsed: unknown = JSON.parse(raw)
    if (!isRecord(parsed)) return null
    return normalizeGeneration(parsed.generation)
  } catch {
    return null
  }
}

export function hasStoredBookingDraft(
  storage: DraftStorage | null = getDefaultDraftStorage(),
  now = Date.now(),
): boolean {
  if (!storage) return false
  try {
    return parseBookingDraft(storage.getItem(BOOKING_DRAFT_STORAGE_KEY), now) !== null
  } catch {
    return false
  }
}

export function saveBookingDraftFields(
  fields: BookingDraftFields,
  storage: DraftStorage | null = getDefaultDraftStorage(),
  now = Date.now(),
  options: BookingDraftSaveOptions = {},
): boolean {
  if (!storage) return false
  const record = createBookingDraftRecord(fields, now, options)
  if (!record) {
    clearStoredBookingDraft(storage)
    return false
  }
  return writeBookingDraftRecord(record, storage)
}

export function clearStoredBookingDraft(storage: DraftStorage | null = getDefaultDraftStorage()): void {
  if (!storage) return
  try {
    storage.removeItem(BOOKING_DRAFT_STORAGE_KEY)
  } catch {
    // Storage may be unavailable in private browsing or restricted WebViews.
  }
}

function openPhotoDatabase(factory: IDBFactory | null): Promise<IDBDatabase> {
  if (!factory) return Promise.reject(new Error('IndexedDB is unavailable.'))

  return new Promise((resolve, reject) => {
    let request: IDBOpenDBRequest
    try {
      request = factory.open(PHOTO_DB_NAME, PHOTO_DB_VERSION)
    } catch (error) {
      reject(error)
      return
    }

    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(PHOTO_STORE_NAME)) {
        db.createObjectStore(PHOTO_STORE_NAME)
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('Could not open booking photo storage.'))
    request.onblocked = () => reject(new Error('Booking photo storage is blocked.'))
  })
}

function runPhotoRead<T>(
  db: IDBDatabase,
  operation: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return new Promise((resolve, reject) => {
    try {
      const transaction = db.transaction(PHOTO_STORE_NAME, 'readonly')
      const request = operation(transaction.objectStore(PHOTO_STORE_NAME))
      let result: T | undefined
      request.onsuccess = () => {
        result = request.result
      }
      transaction.oncomplete = () => resolve(result as T)
      transaction.onerror = () => reject(transaction.error ?? request.error ?? new Error('Booking photo read failed.'))
      transaction.onabort = () => reject(transaction.error ?? new Error('Booking photo read was aborted.'))
    } catch (error) {
      reject(error)
    }
  })
}

function runPhotoWrite(
  db: IDBDatabase,
  operation: (store: IDBObjectStore) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    try {
      const transaction = db.transaction(PHOTO_STORE_NAME, 'readwrite')
      operation(transaction.objectStore(PHOTO_STORE_NAME))
      transaction.oncomplete = () => resolve()
      transaction.onerror = () => reject(transaction.error ?? new Error('Booking photo write failed.'))
      transaction.onabort = () => reject(transaction.error ?? new Error('Booking photo write was aborted.'))
    } catch (error) {
      reject(error)
    }
  })
}

export function createIndexedDbBookingPhotoStore(factory?: IDBFactory): BookingPhotoStore {
  let dbPromise: Promise<IDBDatabase> | null = null

  function getDatabase(): Promise<IDBDatabase> {
    if (dbPromise) return dbPromise
    let resolvedFactory: IDBFactory | null = factory ?? null
    if (!resolvedFactory) {
      try {
        resolvedFactory = typeof indexedDB === 'undefined' ? null : indexedDB
      } catch {
        resolvedFactory = null
      }
    }
    dbPromise = openPhotoDatabase(resolvedFactory)
      .then((db) => {
        db.onversionchange = () => {
          db.close()
          dbPromise = null
        }
        return db
      })
      .catch((error) => {
        dbPromise = null
        throw error
      })
    return dbPromise
  }

  return {
    async load() {
      const db = await getDatabase()
      const result = await runPhotoRead<unknown>(db, (store) => store.get(PHOTO_RECORD_KEY))
      return Array.isArray(result) ? result as PersistedBookingPhoto[] : []
    },
    async save(files) {
      const db = await getDatabase()
      const records = serializeBookingPhotos(files)
      await runPhotoWrite(db, (store) => {
        if (records.length > 0) {
          store.put(records, PHOTO_RECORD_KEY)
        } else {
          store.delete(PHOTO_RECORD_KEY)
        }
      })
    },
    async clear() {
      const db = await getDatabase()
      await runPhotoWrite(db, (store) => {
        store.delete(PHOTO_RECORD_KEY)
      })
    },
  }
}

export const indexedDbBookingPhotoStore = createIndexedDbBookingPhotoStore()

async function loadDraftFromStores(
  photoStore: BookingPhotoStore,
  storage: DraftStorage | null,
  now: number,
): Promise<RestoredBookingDraft | null> {
  if (!storage) return null

  let raw: string | null
  try {
    raw = storage.getItem(BOOKING_DRAFT_STORAGE_KEY)
  } catch {
    return null
  }
  if (raw === null) {
    try {
      await photoStore.clear()
    } catch {
      // No saved field draft can restore photos; an unavailable store is safe to ignore.
    }
    return null
  }

  const draft = parseBookingDraft(raw, now)
  if (!draft) {
    clearStoredBookingDraft(storage)
    try {
      await photoStore.clear()
    } catch {
      // An unavailable IndexedDB must not prevent the booking screen from loading.
    }
    return null
  }

  let records: unknown = []
  let photoLoadFailed = false
  try {
    records = await photoStore.load()
  } catch {
    photoLoadFailed = true
    records = []
  }
  const photos = restoreBookingPhotos(records)

  if (Array.isArray(records) && photos.length !== records.length) {
    try {
      await photoStore.save(photos)
    } catch {
      // Keep the valid restored photos in memory even if cleanup cannot persist.
    }
  }

  if (!draft.hasFieldContent && photos.length === 0 && !photoLoadFailed) {
    clearStoredBookingDraft(storage)
    try {
      await photoStore.clear()
    } catch {
      // The draft is already invalid; an unavailable photo store is safe to ignore.
    }
    return null
  }

  return {
    fields: draft.fields,
    photos,
    generation: draft.generation,
    hasFieldContent: draft.hasFieldContent,
    hasPhotos: draft.hasPhotos,
    photoLoadFailed,
  }
}

export async function loadBookingDraftData(
  photoStore: BookingPhotoStore = indexedDbBookingPhotoStore,
  storage: DraftStorage | null = getDefaultDraftStorage(),
  now = Date.now(),
): Promise<RestoredBookingDraft | null> {
  return loadDraftFromStores(photoStore, storage, now)
}

export async function clearBookingDraftData(
  photoStore: BookingPhotoStore = indexedDbBookingPhotoStore,
  storage: DraftStorage | null = getDefaultDraftStorage(),
): Promise<void> {
  clearStoredBookingDraft(storage)
  await photoStore.clear()
}

// All draft hydration, saves and cleanups share one queue per persistence instance
// so mount-time cleanup cannot overwrite a newer save, and an unmounted screen cannot
// clear a newer draft or overwrite a freshly mounted screen's loaded photos.
export class BookingDraftPersistence {
  storage: DraftStorage | null
  photoStore: BookingPhotoStore
  now: () => number
  createGeneration: () => string
  queue: Promise<void>

  constructor(options: BookingDraftPersistenceOptions = {}) {
    this.storage = options.storage === undefined ? getDefaultDraftStorage() : options.storage
    this.photoStore = options.photoStore ?? indexedDbBookingPhotoStore
    this.now = options.now ?? Date.now
    this.createGeneration = options.createGeneration ?? createBookingDraftGeneration
    this.queue = Promise.resolve()
  }

  enqueue<T>(task: () => Promise<T>): Promise<T> {
    const run = this.queue.catch(() => {}).then(task)
    this.queue = run.then(() => undefined, () => undefined)
    return run
  }

  whenIdle(): Promise<void> {
    return this.queue
  }

  load(): Promise<RestoredBookingDraft | null> {
    return this.enqueue(() => loadDraftFromStores(this.photoStore, this.storage, this.now()))
  }

  // Hydration for a live screen claims a fresh generation inside the same queued
  // task that loaded the draft. A cleanup from an older submission that was
  // queued during hydration then sees a different generation and cannot clear it.
  loadForSession(): Promise<RestoredBookingDraft | null> {
    return this.enqueue(async () => {
      const restored = await loadDraftFromStores(this.photoStore, this.storage, this.now())
      if (!restored || !this.storage) return restored

      const now = this.now()
      const record: BookingDraft = {
        version: BOOKING_DRAFT_VERSION,
        generation: this.createGeneration(),
        updatedAt: now,
        expiresAt: now + BOOKING_DRAFT_TTL_MS,
        fields: restored.fields,
        hasFieldContent: restored.hasFieldContent,
        hasPhotos: restored.hasPhotos || restored.photos.length > 0,
      }
      if (!writeBookingDraftRecord(record, this.storage)) {
        return restored
      }
      return {
        ...restored,
        generation: record.generation,
        hasPhotos: record.hasPhotos,
      }
    })
  }

  persist(input: PersistBookingDraftInput): Promise<PersistBookingDraftResult> {
    return this.enqueue(async () => {
      if (!this.storage) return { persisted: false, generation: null }
      const safeFields = normalizeDraftFields(input.fields)
      if (!safeFields) return { persisted: false, generation: null }

      const hasPhotos = input.photos !== undefined ? input.photos.length > 0 : input.hasPhotos === true
      const record = createBookingDraftRecord(safeFields, this.now(), {
        baseline: input.baseline,
        hasPhotos,
        generation: input.generation ?? this.createGeneration(),
      })
      if (!record) {
        clearStoredBookingDraft(this.storage)
        try {
          await this.photoStore.clear()
        } catch {
          // Clearing a draft is best-effort if storage is restricted.
        }
        return { persisted: false, generation: null }
      }

      if (!writeBookingDraftRecord(record, this.storage)) {
        return { persisted: false, generation: null }
      }

      if (input.photos !== undefined) {
        try {
          await this.photoStore.save(input.photos)
        } catch {
          // The field draft remains recoverable even if photo persistence fails.
        }
      }

      return { persisted: true, generation: record.generation }
    })
  }

  clearIfGeneration(generation: string): Promise<boolean> {
    return this.enqueue(async () => {
      if (!this.storage || typeof generation !== 'string' || generation.length === 0) return false

      let raw: string | null
      try {
        raw = this.storage.getItem(BOOKING_DRAFT_STORAGE_KEY)
      } catch {
        return false
      }
      if (getPersistedDraftGeneration(raw) !== generation) return false

      clearStoredBookingDraft(this.storage)
      try {
        await this.photoStore.clear()
      } catch {
        // The exact field draft was cleared; photo cleanup is best-effort.
      }
      return true
    })
  }

  discard(): Promise<void> {
    return this.enqueue(async () => {
      clearStoredBookingDraft(this.storage)
      try {
        await this.photoStore.clear()
      } catch {
        // Discarding is best-effort if storage is restricted.
      }
    })
  }
}

export const bookingDraftPersistence = new BookingDraftPersistence()

export class BookingDraftSession {
  persistence: BookingDraftPersistence
  baseline: BookingDraftFields
  createGeneration: () => string
  hydrated: boolean
  hydratePromise: Promise<RestoredBookingDraft | null> | null
  generation: string | null
  lastInteraction: BookingDraftInteraction

  constructor(options: BookingDraftSessionOptions) {
    this.persistence = options.persistence
    this.baseline = options.baseline
    this.createGeneration = options.createGeneration ?? createBookingDraftGeneration
    this.hydrated = false
    this.hydratePromise = null
    this.generation = null
    this.lastInteraction = 'none'
  }

  isHydrating(): boolean {
    return !this.hydrated
  }

  getGeneration(): string | null {
    return this.generation
  }

  hydrate(): Promise<RestoredBookingDraft | null> {
    if (!this.hydratePromise) {
      this.hydratePromise = this.persistence.loadForSession()
        .then((restored) => {
          this.generation = restored?.generation ?? null
          return restored
        })
        .catch((error) => {
          this.generation = null
          throw error
        })
        .finally(() => {
          this.hydrated = true
        })
    }
    return this.hydratePromise
  }

  persistSnapshot(
    fields: BookingDraftFields,
    hasPhotos: boolean,
    photos?: readonly File[],
  ): void {
    const meaningful = hasMeaningfulBookingDraftFields(fields, this.baseline) || hasPhotos
    const generation = meaningful ? this.createGeneration() : null
    this.generation = generation
    void this.persistence.persist({
      fields,
      hasPhotos,
      photos,
      baseline: this.baseline,
      generation: generation ?? undefined,
    }).catch(() => {})
  }

  saveFields(fields: BookingDraftFields, hasPhotos: boolean): boolean {
    if (!this.hydrated) return false
    this.lastInteraction = 'edit'
    this.persistSnapshot(fields, hasPhotos)
    return true
  }

  savePhotos(fields: BookingDraftFields, photos: readonly File[]): boolean {
    if (!this.hydrated) return false
    this.lastInteraction = 'photo'
    this.persistSnapshot(fields, photos.length > 0, photos)
    return true
  }

  // Starting a GPS request is user interaction: drop any old coordinates first so
  // a failed request can never leave stale coordinates in the draft or submission.
  beginGpsRequest(fields: BookingDraftFields, hasPhotos: boolean): BookingDraftFields | null {
    if (!this.hydrated) return null
    this.lastInteraction = 'gps'
    const nextFields = { ...fields, gps: null }
    this.persistSnapshot(nextFields, hasPhotos)
    return nextFields
  }

  discard(): Promise<void> {
    if (!this.hydrated) return Promise.resolve()
    this.lastInteraction = 'discard'
    this.generation = null
    return this.persistence.discard()
  }

  clearAfterSubmission(generation: string | null): Promise<boolean> {
    if (typeof generation !== 'string' || generation.length === 0) return Promise.resolve(false)
    return this.persistence.clearIfGeneration(generation).then((cleared) => {
      if (cleared && this.generation === generation) this.generation = null
      return cleared
    })
  }

  whenIdle(): Promise<void> {
    return this.persistence.whenIdle()
  }
}
