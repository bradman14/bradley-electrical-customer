import { useEffect, useRef, useState } from 'react'
import { ActionButton } from '../components/ActionButton'
import { Screen } from '../components/layout'
import { Spinner } from '../components/ui'
import { getStoredRequest, getStoredToken } from '../lib/session'
import { fetchCustomerMessages, sendCustomerMessage, type CustomerMessage } from '../lib/customer-api'
import { mergeMessages } from '../lib/message-order'

export function Messages({ go }: { go: (tab: string) => void }) {
  const stored = getStoredRequest()
  const requestId = stored?.id ?? null
  const token = getStoredToken()
  const [messages, setMessages] = useState<CustomerMessage[]>([])
  const [loading, setLoading] = useState(!!requestId && !!token)
  const [error, setError] = useState<string | null>(null)
  const [sendError, setSendError] = useState<string | null>(null)
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [refreshKey, setRefreshKey] = useState(0)
  const bottomRef = useRef<HTMLDivElement>(null)
  const revision = useRef(0)
  const sendingRef = useRef(false)

  useEffect(() => {
    if (!requestId || !token) return
    let active = true
    const load = async () => {
      if (document.visibilityState !== 'visible') return
      const startedAt = revision.current
      try {
        const rows = await fetchCustomerMessages(requestId, token)
        if (!active || startedAt !== revision.current) return
        setMessages(mergeMessages(rows))
        setError(null)
        const latest = rows[rows.length - 1]
        if (latest) localStorage.setItem('bo_last_seen_message', latest.created_at)
      } catch (err) {
        if (active && startedAt === revision.current) setError(err instanceof Error ? err.message : 'Could not load messages.')
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    const timer = window.setInterval(() => { void load() }, 10000)
    const onVisible = () => { if (document.visibilityState === 'visible') void load() }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      active = false
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [requestId, token, refreshKey])

  useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: 'smooth' }) }, [messages.length])

  async function send() {
    const body = draft.trim()
    if (!body || !requestId || !token || sendingRef.current) return
    sendingRef.current = true
    revision.current++
    setSending(true)
    setSendError(null)
    try {
      const message = await sendCustomerMessage(requestId, token, body)
      revision.current++
      setMessages((current) => mergeMessages(current, [message]))
      setDraft((current) => current.trim() === body ? '' : current)
      localStorage.setItem('bo_last_seen_message', message.created_at)
    } catch (err) {
      setSendError(err instanceof Error ? err.message : 'Message could not be sent. Check the conversation before retrying.')
    } finally {
      sendingRef.current = false
      setSending(false)
    }
  }

  if (!requestId || !token) {
    return <Screen><EmptyMessages go={go} /></Screen>
  }

  return (
    <Screen>
      <div style={{ padding: '24px 20px 8px' }}>
        <h1 style={{ fontSize: 26 }}>Messages</h1>
        <p style={{ color: 'var(--text-body)', fontSize: 14, marginTop: 4 }}>
          Chat with our team about request <strong style={{ fontFamily: 'Space Grotesk' }}>{stored?.reference}</strong>
        </p>
      </div>
      <div style={{ padding: '8px 20px 0', display: 'flex', flexDirection: 'column', gap: 12, minHeight: '40vh' }}>
        {loading ? (
          <div style={{ display: 'flex', justifyContent: 'center', paddingTop: 60 }}><Spinner size={28} /></div>
        ) : messages.length === 0 ? (
          <div style={{ textAlign: 'center', padding: 40, color: 'var(--text-body)', fontSize: 14 }}>
            <div style={{ fontSize: 36, marginBottom: 12 }}>💬</div>
            No messages yet. Send us a question and our team will respond here.
          </div>
        ) : messages.map((m) => {
          const mine = m.sender === 'customer'
          return (
            <div key={m.id} style={{ display: 'flex', justifyContent: mine ? 'flex-end' : 'flex-start' }}>
              <div style={{
                maxWidth: '78%', padding: '10px 14px',
                borderRadius: mine ? '18px 18px 4px 18px' : '18px 18px 18px 4px',
                background: mine ? 'linear-gradient(135deg, var(--blue-500), var(--blue-400))' : '#fff',
                color: mine ? '#fff' : 'var(--navy-900)', boxShadow: 'var(--shadow-card)',
                fontSize: 14, lineHeight: 1.45, animation: 'bo-fade-up 0.25s ease both',
              }}>
                {!mine && <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--blue-500)', marginBottom: 4 }}>B.O Team</div>}
                {m.body}
                <div style={{ fontSize: 10, opacity: 0.7, marginTop: 6, textAlign: 'right' }}>
                  {new Date(m.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}{mine && ' · Sent'}
                </div>
              </div>
            </div>
          )
        })}
        <div ref={bottomRef} />
      </div>

      {error && <div role="alert" style={{ margin: '12px 20px', padding: 12, borderRadius: 10, background: '#fee2e2', color: '#991b1b', fontSize: 13 }}>
        {error}
        <div style={{ marginTop: 10 }}><ActionButton variant="outline" size="sm" onClick={() => setRefreshKey((v) => v + 1)}>Try Again</ActionButton></div>
      </div>}
      {sendError && <div role="alert" style={{ margin: '12px 20px', color: '#991b1b', fontSize: 13 }}>
        {sendError} Your draft is available to retry.
      </div>}

      <div style={{ position: 'fixed', bottom: 72, left: 0, right: 0, maxWidth: 560, margin: '0 auto', padding: '12px 16px', background: 'rgba(248,250,252,0.9)', backdropFilter: 'blur(10px)', borderTop: '1px solid var(--neutral-200)', display: 'flex', gap: 10 }}>
        <input value={draft} onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') void send() }}
          aria-label="Write a message to B.O Electrical Solutions" placeholder="Write a message…" maxLength={2000}
          style={{ flex: 1, padding: '12px 16px', borderRadius: 999, border: '1.5px solid var(--neutral-200)', fontSize: 15, fontFamily: 'inherit', background: '#fff' }} />
        <ActionButton onClick={() => void send()} disabled={sending || !draft.trim()} style={{ borderRadius: 999, width: 48, height: 48, padding: 0 }}>
          {sending ? <Spinner color="#fff" size={16} /> : '➤'}
        </ActionButton>
      </div>
    </Screen>
  )
}

function EmptyMessages({ go }: { go: (tab: string) => void }) {
  return (
    <div style={{ padding: '60px 24px', textAlign: 'center', animation: 'bo-fade-up 0.35s ease both' }}>
      <div style={{ fontSize: 48, marginBottom: 16 }}>💬</div>
      <h2 style={{ fontSize: 22, marginBottom: 8 }}>No Conversation Yet</h2>
      <p style={{ color: 'var(--text-body)', fontSize: 14, marginBottom: 24 }}>
        Submit a service request to chat with the B.O team here.
      </p>
      <ActionButton onClick={() => go('book')}>Request a Service</ActionButton>
    </div>
  )
}
