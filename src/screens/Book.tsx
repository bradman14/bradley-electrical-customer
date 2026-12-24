import { useEffect, useRef, useState } from 'react'
import { ActionButton } from '../components/ActionButton'
import { Card, Screen } from '../components/layout'
import { Spinner } from '../components/ui'
import { SERVICES, PROPERTY_TYPES } from '../lib/services'
import {
  consumeSelectedService,
  getSelectedService,
  storeRequest,
  uploadPhotos,
} from '../lib/session'
import { createCustomerServiceRequest } from '../lib/customer-api'
import { prepareBookingFields, submitBookingRequest } from '../lib/booking'
import {
  BookingDraftSession,
  bookingDraftPersistence,
  hasMeaningfulBookingDraftFields,
  selectBookingPhotos,
  type BookingDraftFields,
} from '../lib/booking-draft'
import { TurnstileWidget } from '../components/TurnstileWidget'

type Submitted = {
  reference: string
  photoError: string | null
  sessionSaved: boolean
}

export function Book({ go }: { go: (tab: string) => void }) {
  const [step, setStep] = useState<'form' | 'confirm'>('form')
  const [submitted, setSubmitted] = useState<Submitted | null>(null)

  const [selectedServiceOnMount] = useState(() => getSelectedService())
  const [initialForm] = useState(() => getInitialBookingForm(selectedServiceOnMount))
  const [form, setForm] = useState<BookingDraftFields>(initialForm)
  const formRef = useRef(form)
  const [session] = useState(() => new BookingDraftSession({
    persistence: bookingDraftPersistence,
    baseline: initialForm,
  }))
  const [hydrating, setHydrating] = useState(true)
  const hydratingRef = useRef(true)
  const mountedRef = useRef(true)
  const savingRef = useRef(false)
  const gpsPendingRef = useRef(false)
  const gpsRequestIdRef = useRef(0)
  const [photoUrls, setPhotoUrls] = useState<string[]>([])
  const [gpsStatus, setGpsStatus] = useState<'idle' | 'loading' | 'granted' | 'denied'>('idle')
  const [photos, setPhotos] = useState<File[]>([])
  const photosRef = useRef<File[]>([])
  const [draftPresent, setDraftPresent] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [bookingTurnstileToken, setBookingTurnstileToken] = useState<string | null>(null)
  const [photoTurnstileToken, setPhotoTurnstileToken] = useState<string | null>(null)
  const [challengeKey, setChallengeKey] = useState(0)
  const photoInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      gpsRequestIdRef.current += 1
      gpsPendingRef.current = false
    }
  }, [])

  useEffect(() => {
    let active = true
    consumeSelectedService()

    void session.hydrate()
      .then((restored) => {
        if (!active) return
        if (restored) {
          const restoredService = SERVICES.some((item) => item.name === restored.fields.service)
            ? restored.fields.service
            : SERVICES[0].name
          const service = selectedServiceOnMount && SERVICES.some((item) => item.name === selectedServiceOnMount)
            ? selectedServiceOnMount
            : restoredService
          const propertyType = PROPERTY_TYPES.includes(restored.fields.propertyType)
            ? restored.fields.propertyType
            : PROPERTY_TYPES[0]
          const nextForm: BookingDraftFields = {
            ...restored.fields,
            service,
            propertyType,
          }
          const normalizedChanged = service !== restored.fields.service || propertyType !== restored.fields.propertyType
          const hasVisibleDraft = hasMeaningfulBookingDraftFields(nextForm, initialForm) || restored.photos.length > 0
          const keepUnavailablePhotos = restored.hasPhotos && restored.photoLoadFailed

          if (!hasVisibleDraft && !keepUnavailablePhotos) {
            // A stored draft that merges to untouched defaults is empty and must not remain persisted.
            session.saveFields(nextForm, false)
            formRef.current = nextForm
            setForm(nextForm)
            photosRef.current = []
            setPhotos([])
            setGpsStatus('idle')
            setDraftPresent(false)
          } else {
            if (normalizedChanged) {
              session.saveFields(nextForm, restored.photos.length > 0 || keepUnavailablePhotos)
            }
            formRef.current = nextForm
            setForm(nextForm)
            photosRef.current = restored.photos
            setPhotos(restored.photos)
            setGpsStatus(nextForm.gps ? 'granted' : 'idle')
            setDraftPresent(hasVisibleDraft)
          }
        }
        hydratingRef.current = false
        setHydrating(false)
      })
      .catch((restoreError) => {
        if (!active) return
        console.warn('Saved booking draft could not be restored.', restoreError)
        hydratingRef.current = false
        setHydrating(false)
      })

    return () => {
      active = false
    }
  }, [initialForm, selectedServiceOnMount, session])

  useEffect(() => {
    const urls = photos.map((file) => URL.createObjectURL(file))
    setPhotoUrls(urls)
    return () => urls.forEach((url) => URL.revokeObjectURL(url))
  }, [photos])

  function refreshDraftPresent(nextForm: BookingDraftFields, nextPhotos: readonly File[]) {
    setDraftPresent(hasMeaningfulBookingDraftFields(nextForm, initialForm) || nextPhotos.length > 0)
  }

  function updateForm(patch: Partial<BookingDraftFields>) {
    if (hydratingRef.current || savingRef.current) return
    const nextForm = { ...formRef.current, ...patch }
    if (!session.saveFields(nextForm, photosRef.current.length > 0)) return
    formRef.current = nextForm
    setForm(nextForm)
    refreshDraftPresent(nextForm, photosRef.current)
  }

  function commitPhotos(nextPhotos: File[]) {
    if (hydratingRef.current || savingRef.current) return
    const limited = nextPhotos.slice(0, 5)
    if (!session.savePhotos(formRef.current, limited)) return
    photosRef.current = limited
    setPhotos(limited)
    refreshDraftPresent(formRef.current, limited)
  }

  function addPhotos(event: React.ChangeEvent<HTMLInputElement>) {
    const input = event.target
    if (hydratingRef.current || savingRef.current) {
      input.value = ''
      return
    }
    const selected = Array.from(input.files ?? [])
    const result = selectBookingPhotos(selected, photosRef.current.length)

    if (result.accepted.length) {
      commitPhotos([...photosRef.current, ...result.accepted])
    }
    setError(result.error)

    // Allow selecting the same photo again if the customer removes/retries.
    input.value = ''
  }

  function removePhoto(index: number) {
    if (hydratingRef.current || savingRef.current) return
    commitPhotos(photosRef.current.filter((_, photoIndex) => photoIndex !== index))
  }

  function discardDraft() {
    if (hydratingRef.current || savingRef.current) return
    gpsRequestIdRef.current += 1
    gpsPendingRef.current = false
    const initial = initialForm
    formRef.current = initial
    setForm(initial)
    photosRef.current = []
    setPhotos([])
    setGpsStatus('idle')
    setDraftPresent(false)
    setError(null)
    setBookingTurnstileToken(null)
    setPhotoTurnstileToken(null)
    setChallengeKey((key) => key + 1)

    session.discard().catch((discardError) => {
      console.warn('Booking draft could not be cleared from this device.', discardError)
    })
  }

  function clearPersistedDraft(generation: string | null) {
    void session.clearAfterSubmission(generation)
      .then((cleared) => {
        if (cleared && mountedRef.current) setDraftPresent(false)
      })
      .catch((clearError) => {
        console.warn('Completed booking draft could not be cleared from this device.', clearError)
      })
  }

  function requestGps() {
    if (hydratingRef.current || savingRef.current) return
    const nextForm = session.beginGpsRequest(formRef.current, photosRef.current.length > 0)
    if (!nextForm) return
    formRef.current = nextForm
    setForm(nextForm)
    refreshDraftPresent(nextForm, photosRef.current)

    const requestId = ++gpsRequestIdRef.current
    if (!('geolocation' in navigator)) {
      gpsPendingRef.current = false
      setGpsStatus('denied')
      return
    }
    gpsPendingRef.current = true
    setGpsStatus('loading')
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (!mountedRef.current || requestId !== gpsRequestIdRef.current) return
        gpsPendingRef.current = false
        const grantedForm: BookingDraftFields = {
          ...formRef.current,
          gps: { lat: pos.coords.latitude, lng: pos.coords.longitude },
        }
        if (!session.saveFields(grantedForm, photosRef.current.length > 0)) return
        formRef.current = grantedForm
        setForm(grantedForm)
        setGpsStatus('granted')
        refreshDraftPresent(grantedForm, photosRef.current)
      },
      () => {
        if (!mountedRef.current || requestId !== gpsRequestIdRef.current) return
        gpsPendingRef.current = false
        // Coordinates were removed when the new request started, so none are left stale.
        setGpsStatus('denied')
      },
      { enableHighAccuracy: true, timeout: 10000 }
    )
  }

  async function submit() {
    if (hydratingRef.current || savingRef.current || session.isHydrating()) return
    if (gpsPendingRef.current) {
      setError('Please wait for your location request to finish before submitting.')
      return
    }
    setError(null)
    const currentForm = formRef.current
    const currentPhotos = photosRef.current
    const prepared = prepareBookingFields({
      name: currentForm.name,
      phone: currentForm.phone,
      service: currentForm.service,
      propertyType: currentForm.propertyType,
      location: currentForm.location,
      landmark: currentForm.landmark,
      description: currentForm.description,
      appointmentDate: currentForm.appointmentDate,
      appointmentTime: currentForm.appointmentTime,
      gps: currentForm.gps,
    })
    if (!prepared.ok) {
      setError(prepared.error)
      return
    }
    const { fields } = prepared
    if (currentForm.appointmentDate && currentForm.appointmentDate < localDateString()) {
      setError('Please choose today or a future date for your preferred visit.')
      return
    }
    if (currentPhotos.length > 5) {
      setError('Please attach no more than 5 photos.')
      return
    }
    if (!bookingTurnstileToken) {
      setError('Complete the security check before submitting your request.')
      return
    }
    if (currentPhotos.length > 0 && !photoTurnstileToken) {
      setError('Complete the photo security check before submitting your request.')
      return
    }
    try {
      localStorage.setItem('bo_customer_profile_v1', JSON.stringify({ name: fields.customer_name, phone: fields.phone, location: currentForm.location.trim() }))
    } catch { /* Booking can continue if local profile storage is unavailable. */ }
    const submittedGeneration = session.getGeneration()
    savingRef.current = true
    setSaving(true)
    try {
      const created = await submitBookingRequest(
        {
          fields,
          photos: currentPhotos,
          bookingTurnstileToken,
          photoTurnstileToken,
        },
        {
          createRequest: createCustomerServiceRequest,
          storeRequest,
          uploadPhotos,
        },
      )
      clearPersistedDraft(submittedGeneration)
      if (mountedRef.current) {
        setSubmitted({
          reference: created.reference,
          photoError: created.photoError,
          sessionSaved: created.sessionSaved,
        })
        setStep('confirm')
      }
    } catch (submitError) {
      if (mountedRef.current) {
        setError(submitError instanceof Error ? submitError.message : 'We could not submit your request. Please check your connection and try again.')
        setBookingTurnstileToken(null)
        setPhotoTurnstileToken(null)
        setChallengeKey((key) => key + 1)
      }
    } finally {
      savingRef.current = false
      if (mountedRef.current) setSaving(false)
    }
  }

  if (step === 'confirm' && submitted) {
    return (
      <ConfirmScreen
        reference={submitted.reference}
        photoError={submitted.photoError}
        sessionSaved={submitted.sessionSaved}
        onTrack={() => go('track')}
        onHome={() => go('home')}
      />
    )
  }

  const formLocked = hydrating || saving

  return (
    <Screen>
      <div style={{ padding: '24px 20px 8px' }}>
        <h1 style={{ fontSize: 26 }}>Request a Service</h1>
        <p style={{ color: 'var(--text-body)', fontSize: 14, marginTop: 6 }}>
          Share a few details below. Our team will review your request and contact you to confirm availability.
        </p>
        {hydrating && (
          <p role="status" style={{ color: 'var(--text-body)', fontSize: 13, marginTop: 10 }}>Restoring your saved draft…</p>
        )}
        {draftPresent && (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: 12 }}>
            <span style={{ color: 'var(--text-body)', fontSize: 12 }}>Draft saved on this device.</span>
            <ActionButton variant="outline" size="sm" disabled={formLocked} onClick={discardDraft}>Discard Draft</ActionButton>
          </div>
        )}
      </div>
      <div style={{ padding: '16px 20px', display: 'grid', gap: 16 }}>
        <Card>
          <div style={{ display: 'grid', gap: 16 }}>
            <Field label="Your Name">
              <input style={inputStyle} disabled={formLocked} value={form.name} onChange={(e) => updateForm({ name: e.target.value })} maxLength={100} placeholder="e.g. Bradley Otieno" />
            </Field>
            <Field label="Phone Number">
              <input style={inputStyle} disabled={formLocked} type="tel" autoComplete="tel" value={form.phone} onChange={(e) => updateForm({ phone: e.target.value })} placeholder="e.g. 0713 616 932" inputMode="tel" />
              <span style={hintStyle}>Kenyan mobile number used to contact you about this request.</span>
            </Field>
            <Field label="Service Required">
              <select style={inputStyle} disabled={formLocked} value={form.service} onChange={(e) => updateForm({ service: e.target.value })}>
                {SERVICES.map((s) => (
                  <option key={s.id} value={s.name}>{s.name}</option>
                ))}
              </select>
            </Field>
            <Field label="Property Type">
              <select style={inputStyle} disabled={formLocked} value={form.propertyType} onChange={(e) => updateForm({ propertyType: e.target.value })}>
                {PROPERTY_TYPES.map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
            </Field>
            <Field label="Location / Address">
              <input style={inputStyle} disabled={formLocked} autoComplete="street-address" value={form.location} onChange={(e) => updateForm({ location: e.target.value })} maxLength={200} placeholder="Area, street or building name" />
            </Field>
            <Field label="Nearest Landmark (optional)">
              <input style={inputStyle} disabled={formLocked} value={form.landmark} onChange={(e) => updateForm({ landmark: e.target.value })} maxLength={200} placeholder="e.g. Near a school, shop or stage" />
            </Field>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <Field label="Preferred Date (optional)">
                <input style={inputStyle} disabled={formLocked} type="date" min={localDateString()} value={form.appointmentDate} onChange={(e) => updateForm({ appointmentDate: e.target.value })} />
              </Field>
              <Field label="Preferred Time (optional)">
                <select style={inputStyle} disabled={formLocked} value={form.appointmentTime} onChange={(e) => updateForm({ appointmentTime: e.target.value })}>
                  <option value="">Any time</option>
                  <option value="Morning (8 AM–12 PM)">Morning</option>
                  <option value="Afternoon (12 PM–4 PM)">Afternoon</option>
                  <option value="Evening (4 PM–6 PM)">Evening</option>
                </select>
              </Field>
            </div>
            <Field label="Describe the Problem (optional)">
              <textarea
                style={{ ...inputStyle, minHeight: 90, resize: 'vertical' }}
                disabled={formLocked}
                value={form.description}
                onChange={(e) => updateForm({ description: e.target.value })}
                maxLength={1200}
                placeholder="What is happening, when did it start, anything we should know?"
              />
            </Field>
          </div>
        </Card>

        <Card>
          <div style={{ fontWeight: 700, fontFamily: 'Space Grotesk', fontSize: 15, marginBottom: 6 }}>Photos (optional)</div>
          <p style={{ fontSize: 13, color: 'var(--text-body)', marginBottom: 12 }}>Take a photo or choose from your gallery. Up to 5 images, maximum 5 MB each.</p>
          <div aria-live="polite" style={{ fontSize: 12, color: 'var(--text-body)', marginBottom: 10 }}>{photos.length} of 5 photos selected</div>
          <input
            ref={photoInputRef}
            type="file"
            accept="image/*"
            multiple
            hidden
            disabled={formLocked}
            onChange={addPhotos}
          />
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <ActionButton variant="outline" size="sm" disabled={formLocked} onClick={() => photoInputRef.current?.click()}>
              Add Photos
            </ActionButton>
          </div>
          {photos.length > 0 && (
            <div style={{ marginTop: 14 }}>
              <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 8 }}>Photo security check</div>
              <TurnstileWidget key={`photos-${challengeKey}`} action="photo_upload" onToken={setPhotoTurnstileToken} />
            </div>
          )}
          {photos.length > 0 && (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(92px, 1fr))', gap: 10, marginTop: 14 }}>
              {photos.map((p, index) => (
                <div key={`${p.name}-${p.size}-${index}`} style={{ position: 'relative', minWidth: 0 }}>
                  <img src={photoUrls[index]} alt={`Selected attachment ${index + 1}`} style={{ width: '100%', height: 84, objectFit: 'cover', borderRadius: 10, background: 'var(--neutral-100)' }} />
                  <button type="button" disabled={formLocked} aria-label={`Remove ${p.name}`} onClick={() => removePhoto(index)} style={{ position: 'absolute', top: 4, right: 4, border: 0, borderRadius: 999, width: 24, height: 24, background: '#111827', color: '#fff', cursor: formLocked ? 'not-allowed' : 'pointer' }}>×</button>
                  <div style={{ fontSize: 11, color: 'var(--neutral-600)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', marginTop: 4 }}>{p.name}</div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card>
          <div style={{ fontWeight: 700, fontFamily: 'Space Grotesk', fontSize: 15, marginBottom: 6 }}>Share My GPS Location</div>
          <p style={{ fontSize: 13, color: 'var(--text-body)', marginBottom: 12 }}>
            Optional — helps your electrician find you faster. Only shared for this request.
          </p>
          {gpsStatus === 'granted' && form.gps ? (
            <div style={{ fontSize: 13, color: 'var(--success)', fontWeight: 600 }}>
              Location attached ({form.gps.lat.toFixed(4)}, {form.gps.lng.toFixed(4)})
            </div>
          ) : gpsStatus === 'loading' ? (
            <Spinner />
          ) : gpsStatus === 'denied' ? (
            <div style={{ fontSize: 13, color: 'var(--text-body)' }}>Location not available — we will use your address instead.</div>
          ) : (
            <ActionButton variant="outline" size="sm" disabled={formLocked} onClick={requestGps}>Attach My Location</ActionButton>
          )}
        </Card>

        <Card>
          <div style={{ fontWeight: 700, fontFamily: 'Space Grotesk', fontSize: 15, marginBottom: 6 }}>Security Check</div>
          <p style={{ fontSize: 13, color: 'var(--text-body)', marginBottom: 12 }}>
            Complete this check to submit your service request.
          </p>
          <TurnstileWidget key={`booking-${challengeKey}`} action="booking" onToken={setBookingTurnstileToken} />
        </Card>

        {error && (
          <div style={{ background: 'rgba(220,38,38,0.08)', color: 'var(--error)', padding: 14, borderRadius: 'var(--radius-md)', fontSize: 14, fontWeight: 500 }}>
            {error}
          </div>
        )}

        <ActionButton size="lg" full disabled={formLocked || gpsStatus === 'loading'} onClick={submit}>
          {saving ? <Spinner color="#fff" /> : 'Submit Request'}
        </ActionButton>
      </div>
    </Screen>
  )
}

function getInitialBookingForm(selectedService: string | null): BookingDraftFields {
  const profile = getSavedCustomerProfile()
  return {
    name: profile.name,
    phone: profile.phone,
    service: selectedService && SERVICES.some((item) => item.name === selectedService)
      ? selectedService
      : SERVICES[0].name,
    propertyType: PROPERTY_TYPES[0],
    location: profile.location,
    landmark: '',
    appointmentDate: '',
    appointmentTime: '',
    description: '',
    gps: null,
  }
}

function getSavedCustomerProfile(): { name: string; phone: string; location: string } {
  try {
    const saved = localStorage.getItem('bo_customer_profile_v1')
    return saved ? { name: '', phone: '', location: '', ...JSON.parse(saved) } : { name: '', phone: '', location: '' }
  } catch { return { name: '', phone: '', location: '' } }
}

function localDateString() {
  const now = new Date()
  const offset = now.getTimezoneOffset() * 60000
  return new Date(now.getTime() - offset).toISOString().slice(0, 10)
}

const hintStyle: React.CSSProperties = { fontSize: 11, color: 'var(--text-body)', lineHeight: 1.4 }

const inputStyle: React.CSSProperties = {
  width: '100%',
  padding: '12px 14px',
  borderRadius: 'var(--radius-md)',
  border: '1.5px solid var(--neutral-200)',
  fontSize: 15,
  fontFamily: 'inherit',
  background: 'var(--neutral-50)',
  color: 'var(--navy-900)',
  transition: 'border-color 0.15s ease',
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label style={{ display: 'grid', gap: 6 }}>
      <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--neutral-600)' }}>{label}</span>
      {children}
    </label>
  )
}

function ConfirmScreen({ reference, photoError, sessionSaved, onTrack, onHome }: { reference: string; photoError: string | null; sessionSaved: boolean; onTrack: () => void; onHome: () => void }) {
  return (
    <Screen>
      <div style={{ padding: '60px 20px', textAlign: 'center', animation: 'bo-fade-up 0.4s ease both' }}>
        <div
          style={{
            width: 80,
            height: 80,
            borderRadius: 999,
            background: 'rgba(22,163,74,0.12)',
            color: 'var(--success)',
            fontSize: 40,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            margin: '0 auto 20px',
            animation: 'bo-pulse-ring 1.5s ease infinite',
          }}
        >
          ✓
        </div>
        <h1 style={{ fontSize: 26, marginBottom: 8 }}>Request Received</h1>
        <p style={{ color: 'var(--text-body)', fontSize: 15, marginBottom: 20 }}>
          Your reference number is
          <br />
          <span style={{ fontFamily: 'Space Grotesk', fontWeight: 700, fontSize: 22, color: 'var(--navy-900)', letterSpacing: '0.04em' }}>{reference}</span>
        </p>
        <p style={{ color: 'var(--text-body)', fontSize: 14, marginBottom: 14 }}>
          Keep this reference to track your request. Our team will contact you to confirm availability and next steps.
        </p>
        {(!sessionSaved || photoError) && (
          <div role="status" style={{ color: 'var(--navy-900)', background: 'rgba(212,175,55,0.12)', border: '1px solid rgba(212,175,55,0.35)', padding: 14, borderRadius: 10, fontSize: 13, marginBottom: 18 }}>
            <strong>Your request is confirmed.</strong>
            {!sessionSaved && <p style={{ marginTop: 6 }}>This device could not save your tracking session. Keep your reference number above and contact us if you need to follow up.</p>}
            {photoError && <p style={{ marginTop: 6 }}>{photoError}</p>}
            <a href="https://wa.me/254713616932" target="_blank" rel="noreferrer" style={{ display: 'inline-block', marginTop: 10, color: 'var(--navy-900)', fontWeight: 700, textDecoration: 'underline' }}>{photoError ? 'Send photos on WhatsApp' : 'Contact us on WhatsApp'}</a>
          </div>
        )}
        <p style={{ color: 'var(--text-body)', fontSize: 12, marginBottom: 24 }}>Preferred dates and times are requests only and are subject to confirmation.</p>
        <div style={{ display: 'grid', gap: 12, maxWidth: 340, margin: '0 auto' }}>
          <ActionButton size="lg" full onClick={onTrack}>Track My Request</ActionButton>
          <ActionButton variant="outline" size="lg" full onClick={onHome}>Back to Home</ActionButton>
        </div>
      </div>
    </Screen>
  )
}
