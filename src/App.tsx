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

const APK_DOWNLOAD_URL = (import.meta as ImportMeta & { env: Record<string, string | undefined> }).env.VITE_ANDROID_APK_URL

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
  const [showInstallInfo, setShowInstallInfo] = useState(false)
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

  function installApp() {
    if (APK_DOWNLOAD_URL) {
      window.location.assign(APK_DOWNLOAD_URL)
      return
    }
    setShowInstallInfo(true)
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
          background: 'rgba(8,20,38,0.97)',
          backdropFilter: 'blur(10px)',
          color: '#fff',
          padding: '10px 14px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          borderBottom: '1px solid rgba(255,255,255,0.08)',
        }}
      >
        <button onClick={() => go('home')} aria-label="B.O Electrical Solutions home" style={{ display: 'flex', alignItems: 'center', gap: 9, background: 'none', border: 'none', color: '#fff', cursor: 'pointer', padding: 0, minWidth: 0, textAlign: 'left' }}>
          <Logo size={32} />
          <div style={{ textAlign: 'left', minWidth: 0 }}>
            <div style={{ fontFamily: 'Space Grotesk', fontWeight: 700, fontSize: 12, letterSpacing: '0.03em', whiteSpace: 'nowrap' }}>B.O ELECTRICAL</div>
            <div style={{ fontSize: 8, letterSpacing: '0.12em', color: 'var(--blue-300)', whiteSpace: 'nowrap' }}>POWERING THE NEXT GENERATION</div>
          </div>
        </button>
        <button type="button" onClick={installApp} className="install-app-button" aria-label="Install the B.O Electrical Android app">
          <span aria-hidden="true">↓</span> Install App
        </button>
      </header>

      {showInstallInfo && (
        <div className="install-dialog-backdrop" role="presentation" onClick={() => setShowInstallInfo(false)}>
          <section className="install-dialog" role="dialog" aria-modal="true" aria-labelledby="install-dialog-title" onClick={(event) => event.stopPropagation()}>
            <div className="install-dialog-icon" aria-hidden="true">📲</div>
            <h2 id="install-dialog-title">B.O Android App</h2>
            <p>We're preparing the official signed Android installer and checking it before release. The APK download will appear here as soon as it is ready.</p>
            <p className="install-dialog-note">For now, you can continue using the secure web app. You don't need to install anything to book or track a service.</p>
            <button type="button" className="install-dialog-close" onClick={() => setShowInstallInfo(false)}>Continue to Web App</button>
          </section>
        </div>
      )}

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
