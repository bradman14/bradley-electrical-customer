import { useCallback, useEffect, useState } from 'react'
import { documentBalance, documentHistoryState, documentReference } from '../lib/document-presentation'
import type { User } from '@supabase/supabase-js'
import { ActionButton } from '../components/ActionButton'
import { Screen } from '../components/layout'
import { Spinner, StatusPill } from '../components/ui'
import { normalizeStatus } from '../lib/status'
import { bookingHistoryState, bookingProgress, contactProfile, orderBookings } from '../lib/account-presentation'
import { getStoredRequest, getStoredToken } from '../lib/session'
import { supabase } from '../lib/supabase'
import { claimCustomerRecords, claimCustomerRequest, fetchCustomerAccount, fetchCustomerPortalData, type CustomerPortalData, type CustomerPortalDocument } from '../lib/customer-api'
import { authRequestError } from '../lib/authRequest'

type Profile = { name: string; phone: string; location: string }
type RequestSummary = {
  id: string
  reference: string
  service: string
  status: string | null
  created_at: string
  location: string
  customer_name: string
  phone: string
}
type PortalData = CustomerPortalData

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
    return saved ? contactProfile(JSON.parse(saved)) : emptyProfile
  } catch { return emptyProfile }
}

function formatMoney(value: number) {
  return new Intl.NumberFormat('en-KE', { style: 'currency', currency: 'KES', maximumFractionDigits: 2 }).format(Number(value) || 0)
}

function formatDate(value?: string | null) {
  if (!value) return 'Not specified'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? 'Not specified' : date.toLocaleDateString('en-KE', { day: 'numeric', month: 'short', year: 'numeric' })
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
    }).catch(() => {
      if (active) {
        setUser(null)
        setAuthError('We could not check your sign-in status. Please try again.')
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

  try {
    if (user) {
      // Link the previously saved booking to the signed-in account.
      if (stored && token) {
        try {
          await claimCustomerRequest(stored.id, token)
        } catch {
          setLinkWarning(
            'Your previous booking could not be linked automatically. Your other account records are still available.',
          )
        }
      }

      // Link any customer directory records that exactly match the verified
      // email before loading the account and portal read models.
      try {
        await claimCustomerRecords()
      } catch (claimError) {
        console.warn('Customer records could not be linked automatically.', claimError)
      }

      // Load requests and customer records through the secure API, and load
      // quotations/invoices/payments through the authenticated portal RPC.
      const [account, portalResult] = await Promise.all([
        fetchCustomerAccount(),
        fetchCustomerPortalData()
          .then((data) => ({ data, failed: false }))
          .catch((portalLoadError) => {
            console.error('Customer portal documents could not be loaded.', portalLoadError)
            return { data: emptyPortal, failed: true }
          }),
      ])
      const rows = account.requests as unknown as RequestSummary[]

      setRequests(rows)
      setPortal(portalResult.data)
      setPortalError(portalResult.failed)

      const customers = portalResult.data.customers.length
        ? portalResult.data.customers
        : account.customers
      const firstCustomer = customers[0]
      const latestRequest = rows[0]
      const current = readProfile()

      if (firstCustomer || latestRequest) {
        const nextProfile = {
          name:
            firstCustomer?.full_name ||
            latestRequest?.customer_name ||
            current.name ||
            '',
          phone:
            firstCustomer?.phone ||
            latestRequest?.phone ||
            current.phone ||
            '',
          location:
            firstCustomer?.location ||
            latestRequest?.location ||
            current.location ||
            '',
        }

        setProfile(nextProfile)

        try {
          localStorage.setItem(PROFILE_KEY, JSON.stringify(nextProfile))
        } catch {
          // Local profile storage is optional.
        }
      }
    } else if (stored && token) {
      // Guest users can view a booking using its private access token.
      const { data, error } = await supabase
        .from('service_requests')
        .select(
          'id, reference, service, status, created_at, location, customer_name, phone',
        )
        .eq('id', stored.id)
        .maybeSingle()

      if (error) {
        setLoadError(true)
      } else if (data) {
        setRequests([data as RequestSummary])

        if (!localStorage.getItem(PROFILE_KEY)) {
          const next = {
            name: data.customer_name ?? '',
            phone: data.phone ?? '',
            location: data.location ?? '',
          }

          setProfile(next)

          try {
            localStorage.setItem(PROFILE_KEY, JSON.stringify(next))
          } catch {
            // Local profile storage is optional.
          }
        }
      } else {
        setRequests([])
      }

      setPortal(emptyPortal)
    } else {
      setRequests([])
      setPortal(emptyPortal)
    }
  } catch (error) {
    console.error('Customer account could not be loaded.', error)
    setLoadError(true)
  } finally {
    setLoading(false)
  }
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
    try {
      const error = await authRequestError(
        () => supabase.auth.signInWithOtp({
          email: normalized,
          options: {
            shouldCreateUser: true,
            // Keep Supabase email confirmation links on the live customer app, not localhost.
            emailRedirectTo: window.location.origin,
          },
        }),
        'We could not send a sign-in code. Check your connection and try again.',
      )
      if (error) setAuthError(error)
      else setCodeSent(true)
    } finally {
      setSendingLink(false)
    }
  }

  async function verifySignInCode() {
    setAuthError('')
    const token = code.replace(/\s/g, '')
    if (!/^\d{6,8}$/.test(token)) {
      setAuthError('Enter the 6- to 8-digit code from your email.')
      return
    }
    setSendingLink(true)
    try {
      const error = await authRequestError(
        () => supabase.auth.verifyOtp({ email: email.trim().toLowerCase(), token, type: 'email' }),
        'We could not verify that code. Check your connection and try again.',
      )
      if (error) setAuthError(error)
    } finally {
      setSendingLink(false)
    }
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
  const documentsState = documentHistoryState(loading, portalError, portal.quotations.length + portal.invoices.length)
  const historyState = bookingHistoryState(loading, loadError, requests.length)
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
          {historyState === 'loading' ? <div className="account-loading"><Spinner size={25} /><span>Loading your account…</span></div> : historyState === 'error' ? (
            <div className="account-empty"><div className="account-empty-icon">!</div><strong>We couldn’t load your account</strong><p>Check your connection and try again. Your service records have not been changed.</p><ActionButton size="sm" variant="outline" onClick={() => void loadAccount()}>Try again</ActionButton></div>
          ) : historyState === 'ready' ? (
            <div className="account-history-list">
              {orderBookings(requests).map((request) => {
                const status = normalizeStatus(request.status)
                const completed = status === 'completed'
                const cancelled = status === 'cancelled'
                const progress = bookingProgress(status)
                return (
                  <article className="account-history-card" key={request.id}>
                    <div className="account-history-head"><span className="account-reference">{request.reference}</span><StatusPill tone={status ? statusTones[status] ?? 'info' : 'info'}>{status ? statusLabels[status] ?? 'Status unavailable' : 'Status unavailable'}</StatusPill></div>
                    <strong className="account-history-service">{request.service}</strong>
                    {progress !== null && <><div className="account-progress-track"><span style={{ width: `${progress}%` }} /></div>
                    <div className="account-progress-caption"><span>{cancelled ? 'Request closed' : completed ? 'Service completed' : 'Service progress'}</span><strong>{progress}%</strong></div></>}
                    <div className="account-history-meta"><span>{formatDate(request.created_at)}</span><span>{request.location}</span></div>
                    <details className="account-booking-details">
                      <summary className="account-history-link">Booking details <span aria-hidden="true">⌄</span></summary>
                      <div className="account-request-details">
                        <div><span>Reference</span><strong>{request.reference || 'Not specified'}</strong></div>
                        <div><span>Service</span><strong>{request.service || 'Not specified'}</strong></div>
                        <div><span>Location</span><strong>{request.location || 'Not specified'}</strong></div>
                        <div><span>Updated stage</span><strong>{status ? statusLabels[status] ?? 'Status unavailable' : 'Status unavailable'}</strong></div>
                      </div>
                    </details>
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
            {documentsState === 'loading' ? (
              <section className="account-panel account-loading"><Spinner size={25} /><span>Loading your documents…</span></section>
            ) : documentsState === 'error' ? (
              <section className="account-panel">
                <div className="account-panel-heading"><div><span className="account-kicker">YOUR DOCUMENTS</span><h2>Quotations & invoices</h2></div></div>
                <div className="account-empty"><div className="account-empty-icon">!</div><strong>We couldn’t load your documents</strong><p>Your booking history is still available. Check your connection and try again.</p><ActionButton size="sm" variant="outline" onClick={() => void loadAccount()}>Try again</ActionButton></div>
              </section>
            ) : (
              <>
                <section className="account-panel">
                  <div className="account-panel-heading"><div><span className="account-kicker">YOUR DOCUMENTS</span><h2>Quotations</h2></div><span className="account-count">{portal.quotations.length}</span><button type="button" className="account-edit" disabled={loading} onClick={() => void loadAccount()}>Refresh</button></div>
                  {portal.quotations.length ? portal.quotations.map((doc) => <DocumentCard key={doc.id} doc={doc} kind="quotation" />) : <div className="account-document-empty">No quotations have been shared with this account yet.</div>}
                </section>
                <section className="account-panel">
                  <div className="account-panel-heading"><div><span className="account-kicker">PAYMENT & BILLING</span><h2>Invoices</h2></div><span className="account-count">{portal.invoices.length}</span><button type="button" className="account-edit" disabled={loading} onClick={() => void loadAccount()}>Refresh</button></div>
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

function DocumentCard({ doc, kind }: { doc: CustomerPortalDocument; kind: 'quotation' | 'invoice' }) {
  const number = documentReference(kind, doc)
  const paid = doc.amount_paid == null ? null : Number(doc.amount_paid)
  const remaining = documentBalance(Number(doc.total), paid ?? undefined)
  return (
    <article className="account-document-card">
      <div className="account-history-head"><span className="account-reference">{number}</span><StatusPill tone={doc.status === 'paid' || doc.status === 'approved' ? 'success' : doc.status === 'rejected' || doc.status === 'cancelled' ? 'error' : 'warning'}>{doc.status.replaceAll('_', ' ')}</StatusPill></div>
      <div className="account-document-total">{formatMoney(doc.total)}</div>
      <div className="account-document-subtitle">Issued {formatDate(doc.created_at)}</div>
      <div className="account-document-subtitle">Subtotal {formatMoney(doc.subtotal)} · Tax {doc.tax_rate}% · {formatMoney(doc.tax_amount)}</div>
      <div className="account-document-subtitle">{kind === 'quotation' ? `Valid until ${formatDate(doc.valid_until)}` : `Due ${formatDate(doc.due_date)}`}</div>
      {kind === 'invoice' && <div className="account-document-balance"><span>Paid {paid == null ? 'Unavailable' : formatMoney(paid)}</span><strong>Balance {remaining == null ? 'Unavailable' : formatMoney(remaining)}</strong></div>}
      {!doc.items?.length && <div className="account-document-subtitle">No line items available.</div>}
      {doc.items?.length > 0 && <details className="account-document-items"><summary>View {doc.items.length} line items</summary>{doc.items.map((item, index) => <div className="account-document-item" key={index}><span>{item.description} × {item.quantity} @ {formatMoney(item.unit_price)}</span><strong>{formatMoney(item.line_total)}</strong></div>)}</details>}
    </article>
  )
}
