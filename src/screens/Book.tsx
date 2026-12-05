import { useRef, useState } from 'react'
import { ActionButton } from '../components/ActionButton'
import { Card, Screen } from '../components/layout'
import { Spinner } from '../components/ui'
import { SERVICES, PROPERTY_TYPES } from '../lib/services'
import { storeRequest, uploadPhotos } from '../lib/session'
import { supabase } from '../lib/supabase'

type Submitted = {
  reference: string
}

export function Book({ go }: { go: (tab: string) => void }) {
  const [step, setStep] = useState<'form' | 'confirm'>('form')
  const [submitted, setSubmitted] = useState<Submitted | null>(null)

  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [service, setService] = useState(SERVICES[0].name)
  const [propertyType, setPropertyType] = useState(PROPERTY_TYPES[0])
  const [location, setLocation] = useState('')
  const [description, setDescription] = useState('')
  const [gps, setGps] = useState<{ lat: number; lng: number } | null>(null)
  const [gpsStatus, setGpsStatus] = useState<'idle' | 'loading' | 'granted' | 'denied'>('idle')
  const [photos, setPhotos] = useState<File[]>([])
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const cameraRef = useRef<HTMLInputElement>(null)
  const galleryRef = useRef<HTMLInputElement>(null)

  function addPhotos(event: React.ChangeEvent<HTMLInputElement>) {
    const selected = Array.from(event.target.files ?? [])
    if (selected.length) setPhotos((current) => [...current, ...selected])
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
      setError('Please fill in your name, phone number and location.')
      return
    }
    setSaving(true)
    try {
      const created = await ensureRequestRow({
        fields: {
          customer_name: name.trim(),
          phone: phone.trim(),
          service,
          property_type: propertyType,
          location: location.trim(),
          problem: description.trim() || null,
          latitude: gps?.lat ?? null,
          longitude: gps?.lng ?? null,
        },
        photos,
      })
      setSubmitted({ reference: created.reference })
      setStep('confirm')
    } catch {
      setError('We could not submit your request. Please check your connection and try again.')
    } finally {
      setSaving(false)
    }
  }

  if (step === 'confirm' && submitted) {
    return (
      <ConfirmScreen
        reference={submitted.reference}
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
          Tell us what you need — we will confirm and assign an electrician.
        </p>
      </div>
      <div style={{ padding: '16px 20px', display: 'grid', gap: 16 }}>
        <Card>
          <div style={{ display: 'grid', gap: 16 }}>
            <Field label="Your Name">
              <input style={inputStyle} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Bradley Otieno" />
            </Field>
            <Field label="Phone Number">
              <input style={inputStyle} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="e.g. 0713 616 932" inputMode="tel" />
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
              <input style={inputStyle} value={location} onChange={(e) => setLocation(e.target.value)} placeholder="Suburb, street or complex name" />
            </Field>
            <Field label="Describe the Problem (optional)">
              <textarea
                style={{ ...inputStyle, minHeight: 90, resize: 'vertical' }}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="What is happening, when did it start, anything we should know?"
              />
            </Field>
          </div>
        </Card>

        <Card>
          <div style={{ fontWeight: 700, fontFamily: 'Space Grotesk', fontSize: 15, marginBottom: 6 }}>Photos (optional)</div>
          <p style={{ fontSize: 13, color: 'var(--text-body)', marginBottom: 12 }}>A photo of the problem helps us prepare before we arrive.</p>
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
            <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
              {photos.map((p) => (
                <span key={p.name} style={{ fontSize: 12, background: 'var(--neutral-100)', padding: '4px 10px', borderRadius: 999, color: 'var(--neutral-600)' }}>
                  {p.name.length > 24 ? p.name.slice(0, 22) + '…' : p.name}
                </span>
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
}): Promise<{ id: string; reference: string }> {
  const { fields, photos } = args
  const newToken = randomToken(48)
  const reference = `BO-${randomToken(8).toUpperCase()}`
  const previousToken = localStorage.getItem('bo_access_token')

  // INSERT ... RETURNING is also checked by the request SELECT policy, so
  // attach the new token for this request and restore the previous one on error.
  localStorage.setItem('bo_access_token', newToken)
  const { data: created, error: insErr } = await supabase
    .from('service_requests')
    .insert({
      access_token: newToken,
      reference,
      ...fields,
    })
    .select('id, reference')
    .single()

  if (insErr || !created) {
    if (previousToken) localStorage.setItem('bo_access_token', previousToken)
    else localStorage.removeItem('bo_access_token')
    throw insErr ?? new Error('insert failed')
  }

  storeRequest(newToken, { id: created.id, reference: created.reference })

  if (photos.length > 0) {
    try {
      const paths = await uploadPhotos(created.id, photos)
      const { error: photoError } = await supabase
        .from('service_requests')
        .update({ photo_paths: paths })
        .eq('id', created.id)
      if (photoError) console.warn('Customer request was saved, but photos could not be attached.', photoError)
    } catch (photoError) {
      console.warn('Customer request was saved, but photos could not be uploaded.', photoError)
    }
  }

  return { id: created.id, reference: created.reference }
}

function randomToken(length: number): string {
  const bytes = new Uint8Array(length)
  crypto.getRandomValues(bytes)
  let out = ''
  for (let i = 0; i < length; i++) {
    out += 'abcdefghijklmnopqrstuvwxyz0123456789'[bytes[i] % 36]
  }
  return out
}

function ConfirmScreen({ reference, onTrack, onHome }: { reference: string; onTrack: () => void; onHome: () => void }) {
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
        <p style={{ color: 'var(--text-body)', fontSize: 14, marginBottom: 28 }}>
          Keep this reference to track your request. We will confirm and assign an electrician soon.
        </p>
        <div style={{ display: 'grid', gap: 12, maxWidth: 340, margin: '0 auto' }}>
          <ActionButton size="lg" full onClick={onTrack}>Track My Request</ActionButton>
          <ActionButton variant="outline" size="lg" full onClick={onHome}>Back to Home</ActionButton>
        </div>
      </div>
    </Screen>
  )
}
