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
import { TurnstileWidget } from '../components/TurnstileWidget'
import { supabase } from '../lib/supabase'

type Submitted = {
  reference: string
  photoError: string | null
}

export function Book({ go }: { go: (tab: string) => void }) {
  const [step, setStep] = useState<'form' | 'confirm'>('form')
  const [submitted, setSubmitted] = useState<Submitted | null>(null)

  const [name, setName] = useState(() => getSavedCustomerProfile().name)
  const [phone, setPhone] = useState(() => getSavedCustomerProfile().phone)
  const [service, setService] = useState(() => {
    const selected = getSelectedService()
    return selected && SERVICES.some((item) => item.name === selected)
      ? selected
      : SERVICES[0].name
  })
  const [propertyType, setPropertyType] = useState(PROPERTY_TYPES[0])
  const [location, setLocation] = useState(() => getSavedCustomerProfile().location)
  const [landmark, setLandmark] = useState('')
  const [appointmentDate, setAppointmentDate] = useState('')
  const [appointmentTime, setAppointmentTime] = useState('')
  const [description, setDescription] = useState('')
  const [photoUrls, setPhotoUrls] = useState<string[]>([])
  const [gps, setGps] = useState<{ lat: number; lng: number } | null>(null)
  const [gpsStatus, setGpsStatus] = useState<'idle' | 'loading' | 'granted' | 'denied'>('idle')
  const [photos, setPhotos] = useState<File[]>([])
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [bookingTurnstileToken, setBookingTurnstileToken] = useState<string | null>(null)
  const [photoTurnstileToken, setPhotoTurnstileToken] = useState<string | null>(null)
  const [challengeKey, setChallengeKey] = useState(0)
  const cameraRef = useRef<HTMLInputElement>(null)
  const galleryRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    consumeSelectedService()
  }, [])

  useEffect(() => {
    const urls = photos.map((file) => URL.createObjectURL(file))
    setPhotoUrls(urls)
    return () => urls.forEach((url) => URL.revokeObjectURL(url))
  }, [photos])

  function addPhotos(event: React.ChangeEvent<HTMLInputElement>) {
    const selected = Array.from(event.target.files ?? [])
    const allowed = selected.filter((file) => ['image/jpeg', 'image/png', 'image/webp'].includes(file.type.toLowerCase()) && file.size > 0 && file.size <= 5 * 1024 * 1024)
    const remaining = Math.max(0, 5 - photos.length)
    const accepted = allowed.slice(0, remaining)
    const messages: string[] = []

    if (selected.length !== allowed.length) messages.push('Only JPEG, PNG or WebP photos up to 5 MB each can be attached.')
    if (allowed.length > remaining) messages.push('You can attach up to 5 photos. Remove a photo to add another.')
    if (remaining === 0 && selected.length > 0) messages.push('You have reached the 5-photo limit.')

    if (accepted.length) setPhotos((current) => [...current, ...accepted].slice(0, 5))
    setError(messages.length ? messages.join(' ') : null)

    // Allow selecting the same photo again if the customer removes/retries.
    event.target.value = ''
  }

  function requestGps() {
    if (!('geolocation' in navigator)) {
      setGpsStatus('denied')
      return
    }
    setGpsStatus('loading')
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGps({ lat: pos.coords.latitude, lng: pos.coords.longitude })
        setGpsStatus('granted')
      },
      () => setGpsStatus('denied'),
      { enableHighAccuracy: true, timeout: 10000 }
    )
  }

  async function submit() {
    setError(null)
    if (!name.trim() || !phone.trim() || !location.trim()) {
      setError('Please add your name, a valid phone number and your service location.')
      return
    }
    const digits = phone.replace(/\D/g, '')
    const normalizedPhone = digits.startsWith('254') ? digits : digits.startsWith('0') ? `254${digits.slice(1)}` : digits
    if (!/^(254)(7|1)\d{8}$/.test(normalizedPhone)) {
      setError('Enter a valid Kenyan mobile number, e.g. 0713 616 932 or +254 713 616 932.')
      return
    }
    if (appointmentDate && appointmentDate < localDateString()) {
      setError('Please choose today or a future date for your preferred visit.')
      return
    }
    if (photos.length > 5) {
      setError('Please attach no more than 5 photos.')
      return
    }
    if (!bookingTurnstileToken) {
      setError('Complete the security check before submitting your request.')
      return
    }
    if (photos.length > 0 && !photoTurnstileToken) {
      setError('Complete the photo security check before submitting your request.')
      return
    }
    try {
      localStorage.setItem('bo_customer_profile_v1', JSON.stringify({ name: name.trim(), phone: normalizedPhone, location: location.trim() }))
    } catch { /* Booking can continue if local profile storage is unavailable. */ }
    setSaving(true)
    try {
      const created = await ensureRequestRow({
        fields: {
          customer_name: name.trim(),
          customer_phone: normalizedPhone,
          service,
          property_type: propertyType,
          location: landmark.trim() ? `${location.trim()} (Near: ${landmark.trim()})` : location.trim(),
          description: [description.trim(), appointmentDate ? `Preferred date: ${appointmentDate}` : '', appointmentTime ? `Preferred time: ${appointmentTime}` : ''].filter(Boolean).join('\n') || null,
          customer_lat: gps?.lat ?? null,
          customer_lng: gps?.lng ?? null,
        },
        photos,
        bookingTurnstileToken,
        photoTurnstileToken,
      })
      setSubmitted({ reference: created.reference, photoError: created.photoError })
      setStep('confirm')
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'We could not submit your request. Please check your connection and try again.')
      setBookingTurnstileToken(null)
      setPhotoTurnstileToken(null)
      setChallengeKey((key) => key + 1)
    } finally {
      setSaving(false)
    }
  }

  if (step === 'confirm' && submitted) {
    return (
      <ConfirmScreen
        reference={submitted.reference}
        photoError={submitted.photoError}
        onTrack={() => go('track')}
        onHome={() => go('home')}
      />
    )
  }

  return (
    <Screen>
      <div style={{ padding: '24px 20px 8px' }}>
        <h1 style={{ fontSize: 26 }}>Request a Service</h1>
        <p style={{ color: 'var(--text-body)', fontSize: 14, marginTop: 6 }}>
          Share a few details below. Our team will review your request and contact you to confirm availability.
        </p>
      </div>
      <div style={{ padding: '16px 20px', display: 'grid', gap: 16 }}>
        <Card>
          <div style={{ display: 'grid', gap: 16 }}>
            <Field label="Your Name">
              <input style={inputStyle} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Bradley Otieno" />
            </Field>
            <Field label="Phone Number">
              <input style={inputStyle} type="tel" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="e.g. 0713 616 932" inputMode="tel" />
              <span style={hintStyle}>Kenyan mobile number used to contact you about this request.</span>
            </Field>
            <Field label="Service Required">
              <select style={inputStyle} value={service} onChange={(e) => setService(e.target.value)}>
                {SERVICES.map((s) => (
                  <option key={s.id} value={s.name}>{s.name}</option>
                ))}
              </select>
            </Field>
            <Field label="Property Type">
              <select style={inputStyle} value={propertyType} onChange={(e) => setPropertyType(e.target.value)}>
                {PROPERTY_TYPES.map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
            </Field>
            <Field label="Location / Address">
              <input style={inputStyle} autoComplete="street-address" value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Area, street or building name" />
            </Field>
            <Field label="Nearest Landmark (optional)">
              <input style={inputStyle} value={landmark} onChange={(e) => setLandmark(e.target.value)} placeholder="e.g. Near a school, shop or stage" />
            </Field>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <Field label="Preferred Date (optional)">
                <input style={inputStyle} type="date" min={localDateString()} value={appointmentDate} onChange={(e) => setAppointmentDate(e.target.value)} />
              </Field>
              <Field label="Preferred Time (optional)">
                <select style={inputStyle} value={appointmentTime} onChange={(e) => setAppointmentTime(e.target.value)}>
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
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                maxLength={1200}
                placeholder="What is happening, when did it start, anything we should know?"
              />
            </Field>
          </div>
        </Card>

        <Card>
          <div style={{ fontWeight: 700, fontFamily: 'Space Grotesk', fontSize: 15, marginBottom: 6 }}>Photos (optional)</div>
          <p style={{ fontSize: 13, color: 'var(--text-body)', marginBottom: 12 }}>A photo helps us prepare. Up to 5 images, maximum 5 MB each.</p>
          <div aria-live="polite" style={{ fontSize: 12, color: 'var(--text-body)', marginBottom: 10 }}>{photos.length} of 5 photos selected</div>
          <input
            ref={cameraRef}
            type="file"
            accept="image/*"
            capture="environment"
            hidden
            onChange={addPhotos}
          />
          <input
            ref={galleryRef}
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={addPhotos}
          />
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <ActionButton variant="outline" size="sm" onClick={() => cameraRef.current?.click()}>
              Take Photo
            </ActionButton>
            <ActionButton variant="outline" size="sm" onClick={() => galleryRef.current?.click()}>
              Choose from Gallery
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
                  <button type="button" aria-label={`Remove ${p.name}`} onClick={() => setPhotos((current) => current.filter((_, i) => i !== index))} style={{ position: 'absolute', top: 4, right: 4, border: 0, borderRadius: 999, width: 24, height: 24, background: '#111827', color: '#fff', cursor: 'pointer' }}>×</button>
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
          {gpsStatus === 'granted' && gps ? (
            <div style={{ fontSize: 13, color: 'var(--success)', fontWeight: 600 }}>
              Location attached ({gps.lat.toFixed(4)}, {gps.lng.toFixed(4)})
            </div>
          ) : gpsStatus === 'loading' ? (
            <Spinner />
          ) : gpsStatus === 'denied' ? (
            <div style={{ fontSize: 13, color: 'var(--text-body)' }}>Location not available — we will use your address instead.</div>
          ) : (
            <ActionButton variant="outline" size="sm" onClick={requestGps}>Attach My Location</ActionButton>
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

        <ActionButton size="lg" full disabled={saving} onClick={submit}>
          {saving ? <Spinner color="#fff" /> : 'Submit Request'}
        </ActionButton>
      </div>
    </Screen>
  )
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

async function ensureRequestRow(args: {
  fields: Record<string, unknown>
  photos: File[]
  bookingTurnstileToken: string
  photoTurnstileToken: string | null
}): Promise<{ id: string; reference: string; photoError: string | null }> {
  const { fields, photos, bookingTurnstileToken, photoTurnstileToken } = args

  const { data: sessionData } = await supabase.auth.getSession()

  const created = await createCustomerServiceRequest({
    fields,
    turnstileToken: bookingTurnstileToken,
    customerJwt: sessionData.session?.access_token,
  })

  storeRequest(created.access_token, {
    id: created.id,
    reference: created.reference,
  })

  let photoError: string | null = null
  if (photos.length > 0 && photoTurnstileToken) {
    try {
      await uploadPhotos(created.id, created.access_token, photos, photoTurnstileToken)
    } catch (uploadError) {
      photoError = 'Photos could not be attached just now. Your service request is safely received. Please send the photos to our team on WhatsApp so we can review them.'
      console.warn('Customer request was saved, but photos could not be uploaded.', uploadError)
    }
  }

  return { id: created.id, reference: created.reference, photoError }
}


function ConfirmScreen({ reference, photoError, onTrack, onHome }: { reference: string; photoError: string | null; onTrack: () => void; onHome: () => void }) {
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
        {photoError && <div role="status" style={{ color: 'var(--navy-900)', background: 'rgba(212,175,55,0.12)', border: '1px solid rgba(212,175,55,0.35)', padding: 14, borderRadius: 10, fontSize: 13, marginBottom: 18 }}><strong>Your request is confirmed.</strong><p style={{ marginTop: 6 }}>{photoError}</p><a href="https://wa.me/254713616932" target="_blank" rel="noreferrer" style={{ display: 'inline-block', marginTop: 10, color: 'var(--navy-900)', fontWeight: 700, textDecoration: 'underline' }}>Send photos on WhatsApp</a></div>}
        <p style={{ color: 'var(--text-body)', fontSize: 12, marginBottom: 24 }}>Preferred dates and times are requests only and are subject to confirmation.</p>
        <div style={{ display: 'grid', gap: 12, maxWidth: 340, margin: '0 auto' }}>
          <ActionButton size="lg" full onClick={onTrack}>Track My Request</ActionButton>
          <ActionButton variant="outline" size="lg" full onClick={onHome}>Back to Home</ActionButton>
        </div>
      </div>
    </Screen>
  )
}
