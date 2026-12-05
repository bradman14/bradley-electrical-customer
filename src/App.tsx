import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { SplashScreen } from './components/SplashScreen'
import { Spinner } from './components/ui'
import { Home, Logo } from './screens/Home'
import { getStoredRequest, getStoredToken } from './lib/session'
import { supabase } from './lib/supabase'

const Services = lazy(() => import('./screens/Services').then((m) => ({ default: m.Services })))
const Book = lazy(() => import('./screens/Book').then((m) => ({ default: m.Book })))
const Track = lazy(() => import('./screens/Track').then((m) => ({ default: m.Track })))
const Messages = lazy(() => import('./screens/Messages').then((m) => ({ default: m.Messages })))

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
  const [showSplash, setShowSplash] = useState(true)
  const [tab, setTab] = useState('home')
  const [selectedService, setSelectedService] = useState<string | undefined>()
  const [unread, setUnread] = useState(false)
  const seenMessages = useRef(0)

  useEffect(() => {
    const timer = window.setTimeout(() => setShowSplash(false), 1600)
    return () => window.clearTimeout(timer)
  }, [])

  function go(next: string) {
    setTab(next)
    if (next === 'messages') setUnread(false)
    window.scrollTo({ top: 0, behavior: 'instant' })
  }

  function openService(id: string) {
    setSelectedService(id)
    setTab('services')
    window.scrollTo({ top: 0, behavior: 'instant' })
  }

  useEffect(() => {
    registerServiceWorker()
    const stored = getStoredRequest()
    if (!stored || !getStoredToken()) return

    let active = true
    let timer: number | undefined
    const checkUnread = async () => {
      if (document.visibilityState !== 'visible') return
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
    const start = () => {
      if (timer === undefined && document.visibilityState === 'visible') {
        void checkUnread()
        timer = window.setInterval(() => { void checkUnread() }, 20000)
      }
    }
    const stop = () => {
      if (timer !== undefined) window.clearInterval(timer)
      timer = undefined
    }
    const onVisibility = () => document.visibilityState === 'visible' ? start() : stop()
    start()
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      active = false
      stop()
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])

  useEffect(() => {
    if (tab === 'messages') seenMessages.current = 0
  }, [tab, unread])

  return (
    <div style={{ maxWidth: 560, margin: '0 auto', minHeight: '100dvh', background: 'var(--bg-light)', position: 'relative' }}>
      {showSplash && <SplashScreen />}
      <header
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 40,
          background: 'rgba(8,20,38,0.94)',
          backdropFilter: 'blur(10px)',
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

      <main>
        <Suspense fallback={<div className="screen-loading"><Spinner size={28} /><span>Loading…</span></div>}>
          {tab === 'home' && <Home go={go} openService={openService} />}
          {tab === 'services' && <Services go={go} initialService={selectedService} />}
          {tab === 'book' && <Book go={go} />}
          {tab === 'track' && <Track go={go} />}
          {tab === 'messages' && <Messages go={go} />}
        </Suspense>
      </main>

      <nav
        aria-label="Main navigation"
        style={{
          position: 'fixed',
          bottom: 0,
          left: '50%',
          transform: 'translateX(-50%)',
          width: '100%',
          maxWidth: 560,
          background: 'rgba(8,20,38,0.97)',
          backdropFilter: 'blur(10px)',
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
              aria-current={active ? 'page' : undefined}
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
                transition: 'color 0.18s ease',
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
