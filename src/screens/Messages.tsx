import { useEffect, useRef, useState } from 'react'
import { ActionButton } from '../components/ActionButton'
import { Screen } from '../components/layout'
import { Spinner } from '../components/ui'
import { getStoredRequest, getStoredToken } from '../lib/session'
import { customerAccess } from '../lib/supabase'

type Message = {
  id: string
  sender: 'customer' | 'business'
  body: string
  created_at: string
}

export function Messages({ go }: { go: (tab: string) => void }) {
  const stored = getStoredRequest()
  const requestId = stored?.id ?? null
  const [messages, setMessages] = useState<Message[]>([])
  const [loading, setLoading] = useState(!!requestId && !!getStoredToken())
  const [error, setError] = useState(false)
  const [draft, setDraft] = useState('')
  const [sending, setSending] = useState(false)
  const [refreshKey, setRefreshKey] = useState(0)
  const [hasRequest] = useState(!!requestId && !!getStoredToken())
  const bottomRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!requestId || !getStoredToken()) {
      return
    }
    let active = true

    async function load() {
      if (document.visibilityState !== 'visible') return
      setError(false)
      const { data, error: err } = await customerAccess
        .from('request_messages')
        .select('id, sender, body, created_at')
        .eq('request_id', requestId!)
        .order('created_at', { ascending: true })
      if (!active) return
      if (err) {
        setError(true)
      } else {
        const rows = data as Message[]
        setMessages(rows)
        const latest = rows[rows.length - 1]
        if (latest) localStorage.setItem('bo_last_seen_message', latest.created_at)
      }
      setLoading(false)
    }

    void load()
    const timer = window.setInterval(() => { void load() }, 15000)
    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [requestId, refreshKey])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages.length])

  async function send() {
    const body = draft.trim()
    if (!body || !requestId || sending) return
    setSending(true)
    try {
      const { error: err } = await customerAccess
        .from('request_messages')
        .insert({ request_id: requestId, sender: 'customer', body })
      if (err) throw err
      setDraft('')
    } catch {
      setError(true)
    } finally {
      setSending(false)
    }
  }

  if (!hasRequest) {
    return (
      <Screen>
        <EmptyMessages go={go} />
      </Screen>
    )
  }

  return (
    <Screen>
      <div style={{ padding: '24px 20px 8px' }}>
        <h1 style={{ fontSize: 26 }}>Messages</h1>
        <p style={{ color: 'var(--text-body)', fontSize: 14, marginTop: 4 }}>
          Send a message to our team about request <strong style={{ fontFamily: 'Space Grotesk' }}>{stored?.reference}</strong>
        </p>
      </div>

      <div style={{ padding: '8px 20px 0', display: 'flex', flexDirection: 'column', gap: 12, minHeight: '40vh' }}>
        {loading ? (
          <div style={{ display: 'flex', justifyContent: 'center', paddingTop: 60 }}><Spinner size={28} /></div>
        ) : error ? (
          <div style={{ textAlign: 'center', padding: 32, color: 'var(--text-body)', fontSize: 14 }}>
            We couldn't load this conversation. Check your connection and try again.
            <div style={{ marginTop: 14 }}><ActionButton variant="outline" size="sm" onClick={() => setRefreshKey((v) => v + 1)}>Try Again</ActionButton></div>
          </div>
        ) : messages.length === 0 ? (
          <div style={{ textAlign: 'center', padding: 40, color: 'var(--text-body)', fontSize: 14 }}>
            <div style={{ fontSize: 36, marginBottom: 12 }}>💬</div>
            No messages yet. Send us a question and our team will respond here.
          </div>
        ) : (
          messages.map((m) => {
            const mine = m.sender === 'customer'
            return (
              <div key={m.id} style={{ display: 'flex', justifyContent: mine ? 'flex-end' : 'flex-start' }}>
                <div
                  style={{
                    maxWidth: '78%',
                    padding: '10px 14px',
                    borderRadius: mine ? '18px 18px 4px 18px' : '18px 18px 18px 4px',
                    background: mine ? 'linear-gradient(135deg, var(--blue-500), var(--blue-400))' : '#fff',
                    color: mine ? '#fff' : 'var(--navy-900)',
                    boxShadow: 'var(--shadow-card)',
                    fontSize: 14,
                    lineHeight: 1.45,
                    animation: 'bo-fade-up 0.25s ease both',
                  }}
                >
                  {!mine && (
                    <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--blue-500)', marginBottom: 4 }}>B.O Team</div>
                  )}
                  {m.body}
                  <div style={{ fontSize: 10, opacity: 0.7, marginTop: 6, textAlign: 'right' }}>
                    {new Date(m.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                    {mine && ' · Sent'}
                  </div>
                </div>
              </div>
            )
          })
        )}
        <div ref={bottomRef} />
      </div>

      {error && !loading && <div style={{ margin: '8px 20px', padding: 10, borderRadius: 10, background: '#fee2e2', color: '#991b1b', fontSize: 13 }}>We couldn’t send or refresh your messages. Check your connection and try again.</div>}

      <div
        style={{
          position: 'fixed',
          bottom: 72,
          left: 0,
          right: 0,
          padding: '12px 16px',
          background: 'rgba(248,250,252,0.9)',
          backdropFilter: 'blur(10px)',
          borderTop: '1px solid var(--neutral-200)',
          display: 'flex',
          gap: 10,
        }}
      >
        <input
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') void send() }}
          aria-label="Write a message to B.O Electrical Solutions"
          placeholder="Write a message…"
          maxLength={2000}
          style={{
            flex: 1,
            padding: '12px 16px',
            borderRadius: 999,
            border: '1.5px solid var(--neutral-200)',
            fontSize: 15,
            fontFamily: 'inherit',
            background: '#fff',
          }}
        />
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
        Once you submit a service request, you can chat with the B.O team right here.
      </p>
      <ActionButton onClick={() => go('book')}>Request a Service</ActionButton>
    </div>
  )
}
