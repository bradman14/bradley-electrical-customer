import { useCallback, useEffect, useState } from 'react'
import { ActionButton } from '../components/ActionButton'
import { Card, Screen } from '../components/layout'
import { Spinner, StatusPill } from '../components/ui'
import { STATUS_STAGES } from '../lib/services'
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
  customer_name: string
  phone: string
}

const PROFILE_KEY = 'bo_customer_profile_v1'
const emptyProfile: Profile = { name: '', phone: '', location: '' }
const statusLabels: Record<string, string> = {
  received: 'Request received', review: 'Under review', assigned: 'Electrician assigned',
  on_the_way: 'Electrician on the way', in_progress: 'Work in progress',
  completed: 'Service completed', cancelled: 'Request cancelled',
}
const statusTones: Record<string, 'success' | 'warning' | 'info' | 'error'> = {
  received: 'info', review: 'warning', assigned: 'info', on_the_way: 'info',
  in_progress: 'warning', completed: 'success', cancelled: 'error',
}

function readProfile(): Profile {
  try {
    const saved = localStorage.getItem(PROFILE_KEY)
    return saved ? { ...emptyProfile, ...JSON.parse(saved) } : emptyProfile
  } catch { return emptyProfile }
}

export function CustomerAccount({ go }: { go: (tab: string) => void }) {
  const [profile, setProfile] = useState<Profile>(readProfile)
  const [request, setRequest] = useState<RequestSummary | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState('')

  const loadRequest = useCallback(async () => {
    const stored = getStoredRequest()
    const token = getStoredToken()
    if (!stored || !token) {
      setRequest(null)
      setLoading(false)
      setLoadError(false)
      return
    }
    setLoading(true)
    setLoadError(false)
    const { data, error } = await supabase
      .from('service_requests')
      .select('id, reference, service, status, created_at, location, customer_name, phone')
      .eq('id', stored.id)
      .maybeSingle()
    if (error) {
      setLoadError(true)
    } else if (data) {
      setRequest(data as RequestSummary)
      if (!localStorage.getItem(PROFILE_KEY)) {
        setProfile({
          name: String(data.customer_name ?? ''),
          phone: String(data.phone ?? ''),
          location: String(data.location ?? ''),
        })
      }
    } else {
      setRequest(null)
    }
    setLoading(false)
  }, [])

  useEffect(() => { void loadRequest() }, [loadRequest])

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
      window.setTimeout(() => setNotice(''), 3500)
    }
  }

  const firstName = (profile.name || request?.customer_name || '').trim().split(/\\s+/)[0]
  const status = request?.status ?? ''
  const stageIndex = STATUS_STAGES.findIndex((stage) => stage.key === status)
  const completed = status === 'completed'
  const cancelled = status === 'cancelled'
  const progress = completed ? 100 : cancelled ? 0 : stageIndex < 0 ? 8 : Math.round(((stageIndex + 1) / STATUS_STAGES.length) * 100)
  const inputStyle: React.CSSProperties = {
    width: '100%', minHeight: 46, padding: '11px 13px', borderRadius: 12,
    border: '1px solid var(--neutral-200)', background: '#fff', color: 'var(--navy-900)',
    font: 'inherit', fontSize: 14,
  }

  return (
    <Screen>
      <section className="account-hero">
        <div className="account-hero-orb account-hero-orb-one" />
        <div className="account-hero-orb account-hero-orb-two" />
        <div className="account-eyebrow"><span className="account-live-dot" /> CUSTOMER SPACE</div>
        <div className="account-hero-title">Good to see you{firstName ? ',' : ''}<br /><span>{firstName || 'again'}.</span></div>
        <p className="account-hero-copy">Your B.O service updates, request details and support — together in one place.</p>
        <div className="account-hero-footer">
          <span> B.O ELECTRICAL SOLUTIONS</span>
          <span>POWERING THE NEXT GENERATION</span>
        </div>
      </section>

      <div className="account-content">
        <div className="account-section-heading">
          <div><span className="account-kicker">OVERVIEW</span><h1>Your service space</h1></div>
          <button type="button" className="account-refresh" onClick={() => void loadRequest()} disabled={loading} aria-label="Refresh request">
            {loading ? '…' : '↻'}
          </button>
        </div>

        <div className="account-quick-grid">
          <button type="button" className="account-quick-tile" onClick={() => go('book')}>
            <span className="account-quick-icon">＋</span><strong>Book a service</strong><small>Tell us what you need</small>
          </button>
          <button type="button" className="account-quick-tile" onClick={() => go('track')}>
            <span className="account-quick-icon">⌖</span><strong>Track request</strong><small>Follow your service</small>
          </button>
          <button type="button" className="account-quick-tile" onClick={() => go('messages')}>
            <span className="account-quick-icon">↗</span><strong>Messages</strong><small>Talk to our team</small>
          </button>
        </div>

        <section className="account-panel">
          <div className="account-panel-heading">
            <div><span className="account-kicker">SERVICE ACTIVITY</span><h2>Your latest request</h2></div>
            {request && <span className="account-reference">{request.reference}</span>}
          </div>
          {loading ? (
            <div className="account-loading"><Spinner size={25} /><span>Loading your request…</span></div>
          ) : loadError ? (
            <div className="account-empty">
              <div className="account-empty-icon">!</div><strong>We couldn’t load your request</strong>
              <p>Check your connection and try again. Your request is not affected.</p>
              <ActionButton size="sm" variant="outline" onClick={() => void loadRequest()}>Try again</ActionButton>
            </div>
          ) : request ? (
            <div className="account-request">
              <div className="account-request-top">
                <div><span className="account-muted-label">CURRENT STATUS</span><div className="account-status-title">{statusLabels[status] ?? status.replaceAll('_', ' ')}</div></div>
                <StatusPill tone={statusTones[status] ?? 'info'}>{statusLabels[status] ?? status.replaceAll('_', ' ')}</StatusPill>
              </div>
              <div className="account-progress-track"><span style={{ width: `${progress}%` }} /></div>
              <div className="account-progress-caption"><span>{cancelled ? 'Request closed' : completed ? 'All stages complete' : 'Progress update'}</span><strong>{progress}%</strong></div>
              <div className="account-request-details">
                <div><span>Service</span><strong>{request.service}</strong></div>
                <div><span>Submitted</span><strong>{new Date(request.created_at).toLocaleDateString('en-KE', { day: 'numeric', month: 'short', year: 'numeric' })}</strong></div>
                <div><span>Service location</span><strong>{request.location}</strong></div>
              </div>
              <ActionButton full onClick={() => go('track')}>Open live request tracking <span aria-hidden="true">→</span></ActionButton>
              <p className="account-footnote">Updates refresh from your secure request record on this device.</p>
            </div>
          ) : (
            <div className="account-empty">
              <div className="account-empty-icon">⚡</div><strong>Your next service starts here</strong>
              <p>When you submit a request, its reference and progress will appear in this space.</p>
              <ActionButton full onClick={() => go('book')}>Request a service <span aria-hidden="true">→</span></ActionButton>
            </div>
          )}
        </section>

        <section className="account-panel">
          <div className="account-panel-heading">
            <div><span className="account-kicker">YOUR DETAILS</span><h2>Contact profile</h2></div>
            {!editing && <button type="button" className="account-edit" onClick={() => { setNotice(''); setEditing(true) }}>Edit details</button>}
          </div>
          {editing ? (
            <div className="account-form">
              <label>Full name<input style={inputStyle} autoComplete="name" value={profile.name} onChange={(e) => update('name', e.target.value)} placeholder="Your full name" /></label>
              <label>Phone number<input style={inputStyle} type="tel" autoComplete="tel" inputMode="tel" value={profile.phone} onChange={(e) => update('phone', e.target.value)} placeholder="0713 616 932" /></label>
              <label>Usual service location<input style={inputStyle} autoComplete="street-address" value={profile.location} onChange={(e) => update('location', e.target.value)} placeholder="Area, street or building" /></label>
              <div className="account-form-actions">
                <ActionButton full disabled={saving} onClick={saveProfile}>{saving ? <Spinner size={16} color="#fff" /> : 'Save details'}</ActionButton>
                <ActionButton variant="outline" onClick={() => { setProfile(readProfile()); setEditing(false) }}>Cancel</ActionButton>
              </div>
            </div>
          ) : (
            <>
              <div className="account-profile-list">
                <div><span>Full name</span><strong>{profile.name || 'Not added yet'}</strong></div>
                <div><span>Phone number</span><strong>{profile.phone || 'Not added yet'}</strong></div>
                <div><span>Usual location</span><strong>{profile.location || 'Not added yet'}</strong></div>
              </div>
              <p className="account-footnote">These details are saved on this device only. Editing them here does not change an existing service request.</p>
            </>
          )}
          {notice && <p role="status" className="account-notice">{notice}</p>}
        </section>

        <section className="account-support">
          <div className="account-support-icon">✦</div>
          <div className="account-support-copy"><span>WE’RE HERE TO HELP</span><h2>Need a little assistance?</h2><p>Talk to our team about a booking, an update or your next project.</p></div>
          <div className="account-support-actions">
            <ActionButton full onClick={() => go('messages')}>Message B.O team</ActionButton>
            <a href="https://wa.me/254713616932" target="_blank" rel="noreferrer" className="account-whatsapp">Continue on WhatsApp ↗</a>
          </div>
        </section>

        <div className="account-security-note"><span aria-hidden="true">◇</span><p>Your request is protected by a private access token stored on this device. This profile is not a sign-in account, and your details are not shared publicly.</p></div>
      </div>
    </Screen>
  )
}
