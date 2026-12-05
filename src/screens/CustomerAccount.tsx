import { useEffect, useState } from 'react'
import { ActionButton } from '../components/ActionButton'
import { Card, Screen } from '../components/layout'
import { Spinner, StatusPill } from '../components/ui'
import { getStoredRequest, getStoredToken } from '../lib/session'
import { supabase } from '../lib/supabase'

type Profile = { name: string; phone: string; location: string }
type RequestSummary = {
  id: string
  reference: string
  service: string
  status: string
  created_at: string
  location: string
}

const PROFILE_KEY = 'bo_customer_profile_v1'
const emptyProfile: Profile = { name: '', phone: '', location: '' }

const statusLabels: Record<string, string> = {
  received: 'Request received',
  review: 'Under review',
  assigned: 'Electrician assigned',
  on_the_way: 'On the way',
  in_progress: 'Work in progress',
  completed: 'Completed',
  cancelled: 'Cancelled',
}
const statusTones: Record<string, 'success' | 'warning' | 'info' | 'error'> = {
  received: 'info', review: 'warning', assigned: 'info', on_the_way: 'info',
  in_progress: 'warning', completed: 'success', cancelled: 'error',
}

export function CustomerAccount({ go }: { go: (tab: string) => void }) {
  const [profile, setProfile] = useState<Profile>(() => {
    try {
      const saved = localStorage.getItem(PROFILE_KEY)
      return saved ? { ...emptyProfile, ...JSON.parse(saved) } : emptyProfile
    } catch { return emptyProfile }
  })
  const [request, setRequest] = useState<RequestSummary | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [editing, setEditing] = useState(false)
  const [notice, setNotice] = useState('')
  const [loadError, setLoadError] = useState(false)

  useEffect(() => {
    const stored = getStoredRequest()
    const token = getStoredToken()
    if (!stored || !token) { setLoading(false); return }
    let active = true
    async function loadRequest() {
      const { data, error } = await supabase
        .from('service_requests')
        .select('id, reference, service, status, created_at, location, customer_name, phone')
        .eq('id', stored!.id)
        .maybeSingle()
      if (!active) return
      if (error) {
        setLoadError(true)
      } else if (data) {
        setRequest(data as RequestSummary)
        setProfile((current) => {
          const saved = localStorage.getItem(PROFILE_KEY)
          if (saved) return current
          return {
            name: String(data.customer_name ?? ''),
            phone: String(data.phone ?? ''),
            location: String(data.location ?? ''),
          }
        })
      }
      setLoading(false)
    }
    void loadRequest()
    return () => { active = false }
  }, [])

  function update<K extends keyof Profile>(key: K, value: Profile[K]) {
    setProfile((current) => ({ ...current, [key]: value }))
  }

  function saveProfile() {
    setSaving(true)
    try {
      localStorage.setItem(PROFILE_KEY, JSON.stringify(profile))
      setNotice('Your details have been saved on this device.')
      setEditing(false)
    } catch {
      setNotice('We could not save your details. Please check your device storage.')
    } finally {
      setSaving(false)
      window.setTimeout(() => setNotice(''), 4000)
    }
  }

  const inputStyle: React.CSSProperties = {
    width: '100%', minHeight: 46, padding: '11px 13px', borderRadius: 12,
    border: '1px solid var(--neutral-200)', background: '#fff', color: 'var(--navy-900)',
    font: 'inherit', fontSize: 14,
  }

  return (
    <Screen>
      <div style={{ padding: '25px 20px 14px' }}>
        <div style={{ color: 'var(--blue-500)', fontSize: 11, fontWeight: 800, letterSpacing: '.14em', marginBottom: 7 }}>YOUR B.O PROFILE</div>
        <h1 style={{ fontSize: 27 }}>My Account</h1>
        <p style={{ color: 'var(--text-body)', fontSize: 14, marginTop: 6 }}>Manage your contact details and keep up with your service request.</p>
      </div>

      <div style={{ padding: '8px 20px 24px', display: 'grid', gap: 15 }}>
        <Card style={{ background: 'linear-gradient(135deg, #081426, #12345b)', color: '#fff', overflow: 'hidden', position: 'relative' }}>
          <div style={{ position: 'absolute', width: 150, height: 150, borderRadius: 999, border: '1px solid rgba(122,180,255,.2)', right: -55, top: -65 }} />
          <div style={{ color: 'var(--blue-300)', fontSize: 10, fontWeight: 800, letterSpacing: '.15em', marginBottom: 8 }}>WELCOME TO B.O ELECTRICAL</div>
          <div style={{ fontFamily: 'Space Grotesk', fontWeight: 700, fontSize: 22, marginBottom: 5 }}>{profile.name.trim() || 'Welcome'}</div>
          <p style={{ color: 'rgba(255,255,255,.72)', fontSize: 13, lineHeight: 1.5 }}>Your service details, all in one place.</p>
          <div style={{ marginTop: 17, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <span style={{ background: 'rgba(255,255,255,.1)', border: '1px solid rgba(255,255,255,.12)', padding: '6px 10px', borderRadius: 999, fontSize: 11 }}>Customer profile</span>
            <span style={{ background: 'rgba(255,255,255,.1)', border: '1px solid rgba(255,255,255,.12)', padding: '6px 10px', borderRadius: 999, fontSize: 11 }}>Mombasa service team</span>
          </div>
        </Card>

        <Card>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 15 }}>
            <div>
              <h2 style={{ fontSize: 17 }}>Personal details</h2>
              <p style={{ color: 'var(--text-body)', fontSize: 12, marginTop: 4 }}>Keep your contact information up to date.</p>
            </div>
            {!editing && <button type="button" onClick={() => { setNotice(''); setEditing(true) }} style={{ border: 0, background: 'var(--blue-100)', color: 'var(--blue-500)', borderRadius: 10, padding: '8px 11px', fontWeight: 700, fontSize: 12, cursor: 'pointer' }}>Edit</button>}
          </div>
          {editing ? (
            <div style={{ display: 'grid', gap: 12 }}>
              <label style={{ display: 'grid', gap: 6, fontSize: 12, fontWeight: 650 }}>Full name
                <input style={inputStyle} autoComplete="name" value={profile.name} onChange={(e) => update('name', e.target.value)} placeholder="Your full name" />
              </label>
              <label style={{ display: 'grid', gap: 6, fontSize: 12, fontWeight: 650 }}>Phone number
                <input style={inputStyle} type="tel" autoComplete="tel" value={profile.phone} onChange={(e) => update('phone', e.target.value)} placeholder="0713 616 932" />
              </label>
              <label style={{ display: 'grid', gap: 6, fontSize: 12, fontWeight: 650 }}>Usual service location
                <input style={inputStyle} autoComplete="street-address" value={profile.location} onChange={(e) => update('location', e.target.value)} placeholder="Area, street or building" />
              </label>
              <div style={{ display: 'flex', gap: 9 }}>
                <ActionButton full disabled={saving} onClick={saveProfile}>{saving ? <Spinner size={16} color="#fff" /> : 'Save details'}</ActionButton>
                <ActionButton variant="outline" onClick={() => setEditing(false)}>Cancel</ActionButton>
              </div>
            </div>
          ) : (
            <div style={{ display: 'grid', gap: 13 }}>
              <Detail label="Full name" value={profile.name || 'Not added yet'} />
              <Detail label="Phone number" value={profile.phone || 'Not added yet'} />
              <Detail label="Usual location" value={profile.location || 'Not added yet'} />
              <p style={{ color: 'var(--neutral-500)', fontSize: 11, lineHeight: 1.5 }}>These profile details are saved only on this device. Updating them here does not change details on an existing service request.</p>
            </div>
          )}
          {notice && <p role="status" style={{ marginTop: 12, color: 'var(--success)', fontSize: 12 }}>{notice}</p>}
        </Card>

        <Card>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, marginBottom: 13 }}>
            <div>
              <h2 style={{ fontSize: 17 }}>My latest request</h2>
              <p style={{ color: 'var(--text-body)', fontSize: 12, marginTop: 4 }}>Your request linked to this device.</p>
            </div>
            <span aria-hidden="true" style={{ fontSize: 22 }}>▣</span>
          </div>
          {loading ? (
            <div style={{ display: 'flex', justifyContent: 'center', padding: 20 }}><Spinner /></div>
          ) : loadError ? (
            <p style={{ color: 'var(--text-body)', fontSize: 13 }}>We could not load your request right now. Please try the Track tab again.</p>
          ) : request ? (
            <div style={{ display: 'grid', gap: 11 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <strong style={{ fontFamily: 'Space Grotesk', fontSize: 15 }}>{request.reference}</strong>
                <StatusPill tone={statusTones[request.status] ?? 'info'}>{statusLabels[request.status] ?? request.status.replaceAll('_', ' ')}</StatusPill>
              </div>
              <Detail label="Service" value={request.service} />
              <Detail label="Submitted" value={new Date(request.created_at).toLocaleDateString()} />
              <ActionButton full onClick={() => go('track')}>View request tracking <span aria-hidden="true">→</span></ActionButton>
            </div>
          ) : (
            <div style={{ textAlign: 'center', padding: '12px 5px 4px' }}>
              <div style={{ fontSize: 30, marginBottom: 8 }}>⚡</div>
              <strong style={{ fontSize: 14 }}>No request linked yet</strong>
              <p style={{ color: 'var(--text-body)', fontSize: 12, lineHeight: 1.5, margin: '6px 0 14px' }}>When you submit a service request on this device, its details will appear here.</p>
              <ActionButton full onClick={() => go('book')}>Book a service</ActionButton>
            </div>
          )}
        </Card>

        <Card>
          <h2 style={{ fontSize: 17, marginBottom: 6 }}>Need a hand?</h2>
          <p style={{ color: 'var(--text-body)', fontSize: 13, marginBottom: 13 }}>Our team is ready to help with a booking or service question.</p>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 9 }}>
            <ActionButton size="sm" onClick={() => go('messages')}>Message us</ActionButton>
            <ActionButton size="sm" variant="outline" onClick={() => { window.location.href = 'https://wa.me/254713616932' }}>WhatsApp</ActionButton>
          </div>
        </Card>

        <p style={{ textAlign: 'center', color: 'var(--neutral-500)', fontSize: 11, lineHeight: 1.5, padding: '0 8px' }}>Your request is protected by a private access token stored on this device. Profile details are stored locally and are not a sign-in account.</p>
      </div>
    </Screen>
  )
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 14, borderBottom: '1px solid var(--neutral-100)', paddingBottom: 9 }}>
      <span style={{ color: 'var(--text-body)', fontSize: 12 }}>{label}</span>
      <span style={{ color: 'var(--navy-900)', fontSize: 13, fontWeight: 650, textAlign: 'right', overflowWrap: 'anywhere', maxWidth: '62%' }}>{value}</span>
    </div>
  )
}
