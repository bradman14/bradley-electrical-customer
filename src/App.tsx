import { useEffect, useRef, useState } from 'react'
import { SplashScreen } from './components/SplashScreen'
import { Home, Logo } from './screens/Home'
import { Services } from './screens/Services'
import { Book } from './screens/Book'
import { Track } from './screens/Track'
import { Messages } from './screens/Messages'
import { getStoredRequest, getStoredToken } from './lib/session'
import { supabase } from './lib/supabase'

const TABS = [
  { id: 'home', label: 'Home', icon: '⌂' },
  { id: 'services', label: 'Services', icon: '⚙' },
  { id: 'book', label: 'Book', icon: '＋' },
  { id: 'track', label: 'Track', icon: '📍' },
  { id: 'messages', label: 'Messages', icon: '💬' },
]

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return
  navigator.serviceWorker.register('/sw.js').catch(() => {
    /* offline support unavailable — app still works online */
  })
}

export default function App() {
  const [showSplash, setShowSplash] = useState(() => {
    try { return !sessionStorage.getItem('bo_splash_seen') } catch { return false }
  })
  const [tab, setTab] = useState('home')
  const [selectedService, setSelectedService] = useState<string | undefined>()
  const [unread, setUnread] = useState(false)
  const seenMessages = useRef(0)

  useEffect(() => {
    if (!showSplash) return
    try { sessionStorage.setItem('bo_splash_seen', '1') } catch { /* storage unavailable */ }
    const timer = window.setTimeout(() => setShowSplash(false), 4000)
    return () => window.clearTimeout(timer)
  }, [showSplash])

  function go(next: string) {
    setTab(next)
    if (next === 'messages') setUnread(false)
    window.scrollTo({ top: 0 })
  }

  function openService(id: string) {
    setSelectedService(id)
    setTab('services')
    window.scrollTo({ top: 0 })
  }

  // Poll the token-scoped conversation for new business replies.
  useEffect(() => {
    registerServiceWorker()
    const stored = getStoredRequest()
    if (!stored || !getStoredToken()) return

    let active = true
    const checkUnread = async () => {
      const { data } = await supabase
        .from('request_messages')
        .select('sender, created_at')
        .eq('request_id', stored.id)
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle()
      if (!active || !data || data.sender !== 'business') return
      const lastSeen = localStorage.getItem('bo_last_seen_message')
      if (!lastSeen || data.created_at > lastSeen) setUnread(true)
    }

    void checkUnread()
    const timer = window.setInterval(() => { void checkUnread() }, 10000)
    return () => { active = false; window.clearInterval(timer) }
  }, [])

  // reset the dot once the customer has read the conversation
  useEffect(() => {
    if (tab === 'messages') {
      seenMessages.current = 0
    }
  }, [tab, unread])

  return (
    <div style={{ maxWidth: 560, margin: '0 auto', minHeight: '100dvh', background: 'var(--bg-light)', position: 'relative' }}>
      {showSplash && <SplashScreen onComplete={() => setShowSplash(false)} />}
      <header
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 40,
          background: 'rgba(8,20,38,0.92)',
          backdropFilter: 'blur(12px)',
          color: '#fff',
          padding: '12px 20px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          borderBottom: '1px solid rgba(255,255,255,0.08)',
        }}
      >
        <button onClick={() => go('home')} style={{ display: 'flex', alignItems: 'center', gap: 10, background: 'none', border: 'none', color: '#fff', cursor: 'pointer', padding: 0 }}>
          <Logo size={32} />
          <div style={{ textAlign: 'left' }}>
            <div style={{ fontFamily: 'Space Grotesk', fontWeight: 700, fontSize: 13, letterSpacing: '0.04em' }}>B.O ELECTRICAL</div>
            <div style={{ fontSize: 9, letterSpacing: '0.2em', color: 'var(--blue-300)' }}>POWERING THE NEXT GENERATION</div>
          </div>
        </button>
      </header>

      <main key={tab}>
        {tab === 'home' && <Home go={go} openService={openService} />}
        {tab === 'services' && <Services go={go} initialService={selectedService} />}
        {tab === 'book' && <Book go={go} />}
        {tab === 'track' && <Track go={go} />}
        {tab === 'messages' && <Messages go={go} />}
      </main>

      <nav
        style={{
          position: 'fixed',
          bottom: 0,
          left: '50%',
          transform: 'translateX(-50%)',
          width: '100%',
          maxWidth: 560,
          background: 'rgba(8,20,38,0.97)',
          backdropFilter: 'blur(12px)',
          borderTop: '1px solid rgba(255,255,255,0.08)',
          display: 'flex',
          justifyContent: 'space-around',
          padding: '10px 0 max(10px, env(safe-area-inset-bottom))',
          zIndex: 50,
        }}
      >
        {TABS.map((t) => {
          const active = tab === t.id
          return (
            <button
              key={t.id}
              onClick={() => go(t.id)}
              style={{
                background: 'none',
                border: 'none',
                cursor: 'pointer',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 2,
                color: active ? 'var(--blue-400)' : 'rgba(255,255,255,0.55)',
                fontSize: 11,
                fontWeight: active ? 700 : 500,
                padding: '4px 12px',
                borderRadius: 12,
                transition: 'color 0.2s ease',
                position: 'relative',
              }}
            >
              <span style={{ fontSize: 18 }}>{t.icon}</span>
              {t.label}
              {t.id === 'messages' && unread && (
                <span style={{ position: 'absolute', top: 2, right: 6, width: 8, height: 8, borderRadius: 999, background: 'var(--cyan-accent)' }} />
              )}
            </button>
          )
        })}
      </nav>
    </div>
  )
}
