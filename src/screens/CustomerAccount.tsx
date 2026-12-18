import { useCallback, useEffect, useState } from 'react'
import type { User } from '@supabase/supabase-js'
import { ActionButton } from '../components/ActionButton'
import { Screen } from '../components/layout'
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
type DocumentItem = { description: string; quantity: number; unit_price: number; line_total: number; item_type: string }
type CustomerDocument = {
  id: string
  quote_number?: string
  invoice_number?: string
  status: string
  subtotal: number
  tax_rate: number
  tax_amount: number
  total: number
  amount_paid?: number
  valid_until?: string | null
  due_date?: string | null
  created_at: string
  items: DocumentItem[]
}
type PortalData = {
  customers: { full_name: string; phone: string; location: string }[]
  quotations: CustomerDocument[]
  invoices: CustomerDocument[]
  payments: { amount: number; payment_date: string; reference: string | null }[]
}

const PROFILE_KEY = 'bo_customer_profile_v1'
const emptyProfile: Profile = { name: '', phone: '', location: '' }
const emptyPortal: PortalData = { customers: [], quotations: [], invoices: [], payments: [] }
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

function formatMoney(value: number) {
  return new Intl.NumberFormat('en-KE', { style: 'currency', currency: 'KES', maximumFractionDigits: 0 }).format(Number(value) || 0)
}

function formatDate(value?: string | null) {
  if (!value) return 'Not specified'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? 'Not specified' : date.toLocaleDateString('en-KE', { day: 'numeric', month: 'short', year: 'numeric' })
}

function progressFor(status: string) {
  if (status === 'completed') return 100
  if (status === 'cancelled') return 0
  const index = STATUS_STAGES.findIndex((stage) => stage.key === status)
  return index < 0 ? 8 : Math.round(((index + 1) / STATUS_STAGES.length) * 100)
}

export function CustomerAccount({ go }: { go: (tab: string) => void }) {
  const [profile, setProfile] = useState<Profile>(readProfile)
  const [user, setUser] = useState<User | null>(null)
  const [authReady, setAuthReady] = useState(false)
  const [requests, setRequests] = useState<RequestSummary[]>([])
  const [portal, setPortal] = useState<PortalData>(emptyPortal)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)
  const [linkWarning, setLinkWarning] = useState<string | null>(null)
  const [portalError, setPortalError] = useState(false)
  const [editing, setEditing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState('')
  const [email, setEmail] = useState('')
  const [sendingLink, setSendingLink] = useState(false)
  const [codeSent, setCodeSent] = useState(false)
  const [code, setCode] = useState('')
  const [authError, setAuthError] = useState('')

  useEffect(() => {
    let active = true
    void supabase.auth.getSession().then(({ data }) => {
      if (active) {
        setUser(data.session?.user ?? null)
        setAuthReady(true)
      }
    })
    const { data: listener } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null)
      setAuthReady(true)
      setCodeSent(false)
      setCode('')
      setAuthError('')
    })
    return () => {
      active = false
      listener.subscription.unsubscribe()
    }
  }, [])

  const loadAccount = useCallback(async () => {
    if (!authReady) return
    setLoading(true)
    setLoadError(false)
    setLinkWarning(null)
    setPortalError(false)
    const stored = getStoredRequest()
    const token = getStoredToken()

    if (user) {
      const linkIssues: string[] = []

      // Existing admin customer records are linked only by the verified email in this session.
      const claimedCustomers = await supabase.rpc('bo_claim_customer_records')
      if (claimedCustomers.error) linkIssues.push('saved customer records could not be linked')

      // Link only the request whose private token is already stored on this device.
      if (stored && token) {
        const claimedRequest = await supabase.rpc('bo_claim_request', { p_request_id: stored.id })
        if (claimedRequest.error) linkIssues.push('the request saved on this device could not be linked')
      }
      if (linkIssues.length) {
        setLinkWarning(`Some account history could not be linked: ${linkIssues.join('; ')}. Refresh to try again.`)
      }

      const [requestResult, portalResult] = await Promise.all([
        supabase.from('service_requests')
          .select('id, reference, service, status, created_at, location, customer_name, phone')
          .eq('customer_user_id', user.id)
          .order('created_at', { ascending: false })
          .limit(30),
        supabase.rpc('bo_customer_portal_data'),
      ])

      const rows = requestResult.error ? [] : (requestResult.data ?? []) as RequestSummary[]
      const data = portalResult.error ? emptyPortal : (portalResult.data ?? emptyPortal) as PortalData
      if (requestResult.error) setLoadError(true)
      else setRequests(rows)
      if (portalResult.error) {
        setPortal(emptyPortal)
        setPortalError(true)
      } else {
        setPortal(data)
      }

      const firstCustomer = data.customers?.[0]
      const latestRequest = rows[0]
      const current = readProfile()
      if (firstCustomer || latestRequest) {
        const nextProfile = {
          name: firstCustomer?.full_name || latestRequest?.customer_name || current.name || '',
          phone: firstCustomer?.phone || latestRequest?.phone || current.phone || '',
          location: firstCustomer?.location || latestRequest?.location || current.location || '',
        }
        setProfile(nextProfile)
        try { localStorage.setItem(PROFILE_KEY, JSON.stringify(nextProfile)) } catch { /* local profile is optional */ }
      }
    } else if (stored && token) {
      const { data, error } = await supabase
        .from('service_requests')
        .select('id, reference, service, status, created_at, location, customer_name, phone')
        .eq('id', stored.id)
        .maybeSingle()
      if (error) setLoadError(true)
      else if (data) {
        setRequests([data as RequestSummary])
        if (!localStorage.getItem(PROFILE_KEY)) {
          const next = { name: data.customer_name ?? '', phone: data.phone ?? '', location: data.location ?? '' }
          setProfile(next)
          try { localStorage.setItem(PROFILE_KEY, JSON.stringify(next)) } catch { /* optional */ }
        }
      } else setRequests([])
      setPortal(emptyPortal)
    } else {
      setRequests([])
      setPortal(emptyPortal)
    }
    setLoading(false)
  }, [authReady, user])

  useEffect(() => {
    if (authReady) void loadAccount()
  }, [authReady, loadAccount])

  async function sendSignInCode() {
    setAuthError('')
    setCodeSent(false)
    setCode('')
    const normalized = email.trim().toLowerCase()
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
      setAuthError('Enter a valid email address.')
      return
    }
    setSendingLink(true)
    const { error } = await supabase.auth.signInWithOtp({
      email: normalized,
      options: {
        shouldCreateUser: true,
        // Keep Supabase email confirmation links on the live customer app, not localhost.
        emailRedirectTo: window.location.origin,
      },
    })
    setSendingLink(false)
    if (error) setAuthError(error.message)
    else setCodeSent(true)
  }

  async function verifySignInCode() {
    setAuthError('')
    const token = code.replace(/\s/g, '')
    if (!/^\d{6,8}$/.test(token)) {
      setAuthError('Enter the 6- to 8-digit code from your email.')
      return
    }
    setSendingLink(true)
    const { error } = await supabase.auth.verifyOtp({ email: email.trim().toLowerCase(), token, type: 'email' })
    setSendingLink(false)
    if (error) setAuthError(error.message)
  }

  async function signOut() {
    const { error } = await supabase.auth.signOut()
    if (error) setAuthError('We could not sign you out. Please try again.')
    else {
      setRequests([])
      setPortal(emptyPortal)
      setNotice('')
    }
  }

  function update<K extends keyof Profile>(key: K, value: Profile[K]) {
    setProfile((current) => ({ ...current, [key]: value }))
  }

  function saveProfile() {
    setSaving(true)
    try {
      localStorage.setItem(PROFILE_KEY, JSON.stringify(profile))
      setNotice('Your details have been saved on this device. To change the details on a service record, contact our team.')
      setEditing(false)
    } catch {
      setNotice('We could not save your details. Please check your device storage.')
    } finally {
      setSaving(false)
      window.setTimeout(() => setNotice(''), 4500)
    }
  }

  const firstName = (profile.name || requests[0]?.customer_name || '').trim().split(/\s+/)[0]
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
        <div className="account-eyebrow"><span className="account-live-dot" /> CUSTOMER PORTAL</div>
        <div className="account-hero-title">Good to see you{firstName ? ',' : ''}<br /><span>{firstName || 'again'}.</span></div>
        <p className="account-hero-copy">Your bookings, service updates, quotations and invoices — together in one secure place.</p>
        <div className="account-hero-footer"><span>B.O ELECTRICAL SOLUTIONS</span><span>POWERING THE NEXT GENERATION</span></div>
      </section>

      <div className="account-content">
        <div className="account-section-heading">
          <div><span className="account-kicker">YOUR ACCOUNT</span><h1>Customer portal</h1></div>
          <button type="button" className="account-refresh" onClick={() => void loadAccount()} disabled={loading} aria-label="Refresh account">{loading ? '…' : '↻'}</button>
        </div>

        <section className="account-panel account-auth-panel">
          {user ? (
            <div className="account-signed-in">
              <div className="account-auth-avatar">{(user.email?.[0] ?? 'C').toUpperCase()}</div>
              <div className="account-auth-copy"><span className="account-kicker">SECURE ACCOUNT</span><strong>{user.email}</strong><small>Your account is connected across devices.</small></div>
              <button type="button" className="account-edit" onClick={() => void signOut()}>Sign out</button>
            </div>
          ) : (
            <>
              <div className="account-panel-heading"><div><span className="account-kicker">ACCESS YOUR HISTORY</span><h2>Sign in to your customer account</h2></div><span className="account-lock">◇</span></div>
              <p className="account-auth-description">Use your email to receive a secure sign-in code. No password is needed, and you can enter the code right here.</p>
              <label className="account-email-field">Email address<input style={inputStyle} type="email" autoComplete="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" /></label>
              <ActionButton full disabled={sendingLink} onClick={() => void sendSignInCode()}>{sendingLink ? <Spinner size={16} color="#fff" /> : 'Send me a sign-in code'}</ActionButton>
              {codeSent && <div className="account-code-entry"><p role="status" className="account-auth-success">We sent a verification code to {email.trim().toLowerCase()}. Enter all the digits below to sign in.</p><label className="account-email-field">Verification code<input style={{ ...inputStyle, letterSpacing: '.3em', textAlign: 'center', fontWeight: 800, fontSize: 20 }} type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={8} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 8))} placeholder="000000" /></label><ActionButton full disabled={sendingLink} onClick={() => void verifySignInCode()}>{sendingLink ? <Spinner size={16} color="#fff" /> : 'Verify code & sign in'}</ActionButton><button type="button" className="account-resend" disabled={sendingLink} onClick={() => void sendSignInCode()}>Send a new code</button></div>}
              {authError && <p role="alert" className="account-auth-error">{authError}</p>}
              <p className="account-footnote">No password needed. Your email must be verified before account records can be connected.</p>
            </>
          )}
        </section>

        <div className="account-section-heading">
          <div><span className="account-kicker">OVERVIEW</span><h2>Service activity</h2></div>
          <span className="account-count">{requests.length} {requests.length === 1 ? 'request' : 'requests'}</span>
        </div>

        <div className="account-quick-grid">
          <button type="button" className="account-quick-tile" onClick={() => go('book')}><span className="account-quick-icon">＋</span><strong>Book a service</strong><small>Tell us what you need</small></button>
          <button type="button" className="account-quick-tile" onClick={() => go('track')}><span className="account-quick-icon">⌖</span><strong>Track request</strong><small>Follow your service</small></button>
          <button type="button" className="account-quick-tile" onClick={() => go('messages')}><span className="account-quick-icon">↗</span><strong>Messages</strong><small>Talk to our team</small></button>
        </div>

        <section className="account-panel">
          <div className="account-panel-heading"><div><span className="account-kicker">BOOKING HISTORY</span><h2>Your service requests</h2></div></div>
          {linkWarning && !loading && <p role="status" className="account-notice">{linkWarning}</p>}
          {loading ? <div className="account-loading"><Spinner size={25} /><span>Loading your account…</span></div> : loadError ? (
            <div className="account-empty"><div className="account-empty-icon">!</div><strong>We couldn’t load your account</strong><p>Check your connection and try again. Your service records have not been changed.</p><ActionButton size="sm" variant="outline" onClick={() => void loadAccount()}>Try again</ActionButton></div>
          ) : requests.length ? (
            <div className="account-history-list">
              {requests.map((request) => {
                const status = request.status
                const completed = status === 'completed'
                const cancelled = status === 'cancelled'
                const progress = progressFor(status)
                return (
                  <article className="account-history-card" key={request.id}>
                    <div className="account-history-head"><span className="account-reference">{request.reference}</span><StatusPill tone={statusTones[status] ?? 'info'}>{statusLabels[status] ?? status.replaceAll('_', ' ')}</StatusPill></div>
                    <strong className="account-history-service">{request.service}</strong>
                    <div className="account-progress-track"><span style={{ width: `${progress}%` }} /></div>
                    <div className="account-progress-caption"><span>{cancelled ? 'Request closed' : completed ? 'Service completed' : 'Service progress'}</span><strong>{progress}%</strong></div>
                    <div className="account-history-meta"><span>{formatDate(request.created_at)}</span><span>{request.location}</span></div>
                    <button type="button" className="account-history-link" onClick={() => go('track')}>View tracking <span aria-hidden="true">→</span></button>
                  </article>
                )
              })}
            </div>
          ) : (
            <div className="account-empty"><div className="account-empty-icon">⚡</div><strong>Your next service starts here</strong><p>Submit a service request and its progress will appear here. Sign in on every device to keep your future bookings together.</p><ActionButton full onClick={() => go('book')}>Request a service <span aria-hidden="true">→</span></ActionButton></div>
          )}
          {!user && requests.length > 0 && <p className="account-footnote">This request is available through the private access token on this device. Sign in to connect it to your account.</p>}
        </section>

        {user && (
          <>
            {portalError ? (
              <section className="account-panel">
                <div className="account-panel-heading"><div><span className="account-kicker">YOUR DOCUMENTS</span><h2>Quotations & invoices</h2></div></div>
                <div className="account-empty"><div className="account-empty-icon">!</div><strong>We couldn’t load your documents</strong><p>Your booking history is still available. Check your connection and try again.</p><ActionButton size="sm" variant="outline" onClick={() => void loadAccount()}>Try again</ActionButton></div>
              </section>
            ) : (
              <>
                <section className="account-panel">
                  <div className="account-panel-heading"><div><span className="account-kicker">YOUR DOCUMENTS</span><h2>Quotations</h2></div><span className="account-count">{portal.quotations.length}</span></div>
                  {portal.quotations.length ? portal.quotations.map((doc) => <DocumentCard key={doc.id} doc={doc} kind="quotation" />) : <div className="account-document-empty">No quotations have been shared with this account yet.</div>}
                </section>
                <section className="account-panel">
                  <div className="account-panel-heading"><div><span className="account-kicker">PAYMENT & BILLING</span><h2>Invoices</h2></div><span className="account-count">{portal.invoices.length}</span></div>
                  {portal.invoices.length ? portal.invoices.map((doc) => <DocumentCard key={doc.id} doc={doc} kind="invoice" />) : <div className="account-document-empty">Invoices will appear here when B.O Electrical issues them to your linked customer record.</div>}
                  {portal.payments.length > 0 && <div className="account-payments"><strong>Recent payments</strong>{portal.payments.map((payment, index) => <div className="account-payment-row" key={`${payment.reference ?? 'payment'}-${payment.payment_date}-${index}`}><span>{payment.reference ? `${payment.reference} · ` : ''}{formatDate(payment.payment_date)}</span><strong>{formatMoney(payment.amount)}</strong></div>)}</div>}
                </section>
              </>
            )}
          </>
        )}

        <section className="account-panel">
          <div className="account-panel-heading"><div><span className="account-kicker">YOUR DETAILS</span><h2>Contact profile</h2></div>{!editing && <button type="button" className="account-edit" onClick={() => { setNotice(''); setEditing(true) }}>Edit details</button>}</div>
          {editing ? (
            <div className="account-form">
              <label>Full name<input style={inputStyle} autoComplete="name" value={profile.name} onChange={(e) => update('name', e.target.value)} placeholder="Your full name" /></label>
              <label>Phone number<input style={inputStyle} type="tel" autoComplete="tel" inputMode="tel" value={profile.phone} onChange={(e) => update('phone', e.target.value)} placeholder="0713 616 932" /></label>
              <label>Usual service location<input style={inputStyle} autoComplete="street-address" value={profile.location} onChange={(e) => update('location', e.target.value)} placeholder="Area, street or building" /></label>
              <div className="account-form-actions"><ActionButton full disabled={saving} onClick={saveProfile}>{saving ? <Spinner size={16} color="#fff" /> : 'Save details'}</ActionButton><ActionButton variant="outline" onClick={() => { setProfile(readProfile()); setEditing(false) }}>Cancel</ActionButton></div>
            </div>
          ) : (
            <>
              <div className="account-profile-list"><div><span>Full name</span><strong>{profile.name || 'Not added yet'}</strong></div><div><span>Phone number</span><strong>{profile.phone || 'Not added yet'}</strong></div><div><span>Usual location</span><strong>{profile.location || 'Not added yet'}</strong></div>{user?.email && <div><span>Verified email</span><strong>{user.email}</strong></div>}</div>
              <p className="account-footnote">Your profile edits are saved on this device. Ask our team to update details already attached to a submitted request.</p>
            </>
          )}
          {notice && <p role="status" className="account-notice">{notice}</p>}
        </section>

        <section className="account-support">
          <div className="account-support-icon">✦</div>
          <div className="account-support-copy"><span>WE’RE HERE TO HELP</span><h2>Need a little assistance?</h2><p>Talk to our team about a booking, an update or your next project.</p></div>
          <div className="account-support-actions"><ActionButton full onClick={() => go('messages')}>Message B.O team</ActionButton><a href="https://wa.me/254713616932" target="_blank" rel="noreferrer" className="account-whatsapp">Continue on WhatsApp ↗</a></div>
        </section>

        <div className="account-security-note"><span aria-hidden="true">◇</span><p>Only requests linked to your signed-in account and documents matched to your verified email are shown. Draft quotations and internal business notes are never displayed here.</p></div>
      </div>
    </Screen>
  )
}

function DocumentCard({ doc, kind }: { doc: CustomerDocument; kind: 'quotation' | 'invoice' }) {
  const number = kind === 'quotation' ? doc.quote_number : doc.invoice_number
  const paid = Number(doc.amount_paid ?? 0)
  const remaining = Math.max(0, Number(doc.total) - paid)
  return (
    <article className="account-document-card">
      <div className="account-history-head"><span className="account-reference">{number}</span><StatusPill tone={doc.status === 'paid' || doc.status === 'approved' ? 'success' : doc.status === 'rejected' || doc.status === 'cancelled' ? 'error' : 'warning'}>{doc.status.replaceAll('_', ' ')}</StatusPill></div>
      <div className="account-document-total">{formatMoney(doc.total)}</div>
      <div className="account-document-subtitle">{kind === 'quotation' ? `Valid until ${formatDate(doc.valid_until)}` : `Due ${formatDate(doc.due_date)}`}</div>
      {kind === 'invoice' && <div className="account-document-balance"><span>Paid {formatMoney(paid)}</span><strong>Balance {formatMoney(remaining)}</strong></div>}
      {doc.items?.length > 0 && <details className="account-document-items"><summary>View ${doc.items.length} line items</summary>{doc.items.map((item, index) => <div className="account-document-item" key={index}><span>{item.description} × {item.quantity}</span><strong>{formatMoney(item.line_total)}</strong></div>)}</details>}
    </article>
  )
}
