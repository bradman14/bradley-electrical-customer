import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { SplashScreen } from './components/SplashScreen'
import { PwaUpdatePrompt } from './components/PwaUpdatePrompt'
import { Spinner } from './components/ui'
import { Home, Logo } from './screens/Home'
import { getStoredSession } from './lib/session'
import { hasStoredBookingDraft } from './lib/booking-draft'
import { fetchCustomerMessages } from './lib/customer-api'

const Services = lazy(() => import('./screens/Services').then((m) => ({ default: m.Services })))
const Book = lazy(() => import('./screens/Book').then((m) => ({ default: m.Book })))
const Track = lazy(() => import('./screens/Track').then((m) => ({ default: m.Track })))
const Messages = lazy(() => import('./screens/Messages').then((m) => ({ default: m.Messages })))
const CustomerAccount = lazy(() => import('./screens/CustomerAccount').then((m) => ({ default: m.CustomerAccount })))

const TABS = [
  { id: 'home', label: 'Home', icon: '⌂' },
  { id: 'services', label: 'Services', icon: '⚙' },
  { id: 'book', label: 'Book', icon: '＋' },
  { id: 'track', label: 'Track', icon: '◎' },
  { id: 'messages', label: 'Messages', icon: '▤' },
  { id: 'account', label: 'Account', icon: '◌' },
]

type InstallPromptEvent = Event & {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>
}

function isAppInstalled() {
  return window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
}

export default function App() {
  const [showSplash, setShowSplash] = useState(true)
  const [tab, setTab] = useState(() => hasStoredBookingDraft() ? 'book' : 'home')
  const [unread, setUnread] = useState(false)
  const [showInstallInfo, setShowInstallInfo] = useState(false)
  const [showInstallChoice, setShowInstallChoice] = useState(false)
  const [installPrompt, setInstallPrompt] = useState<InstallPromptEvent | null>(null)
  const [appInstalled, setAppInstalled] = useState(false)
  const [networkStatus, setNetworkStatus] = useState<'online' | 'offline' | 'restored'>(() => navigator.onLine ? 'online' : 'offline')
  const [installTitle, setInstallTitle] = useState('Install B.O Electrical')
  const [installHelp, setInstallHelp] = useState('')
  const seenMessages = useRef(0)

  useEffect(() => {
    const timer = window.setTimeout(() => setShowSplash(false), 1100)
    return () => window.clearTimeout(timer)
  }, [])

  useEffect(() => {
    let restoredTimer: number | undefined
    const onOffline = () => {
      if (restoredTimer !== undefined) window.clearTimeout(restoredTimer)
      setNetworkStatus('offline')
    }
    const onOnline = () => {
      setNetworkStatus('restored')
      if (restoredTimer !== undefined) window.clearTimeout(restoredTimer)
      restoredTimer = window.setTimeout(() => setNetworkStatus('online'), 3500)
    }
    window.addEventListener('offline', onOffline)
    window.addEventListener('online', onOnline)
    return () => {
      window.removeEventListener('offline', onOffline)
      window.removeEventListener('online', onOnline)
      if (restoredTimer !== undefined) window.clearTimeout(restoredTimer)
    }
  }, [])

  function go(next: string) {
    setTab(next)
    if (next === 'messages') setUnread(false)
    window.scrollTo({ top: 0, behavior: 'instant' })
  }


  async function installApp() {
    if (appInstalled || isAppInstalled()) {
      setInstallTitle('B.O Electrical is installed')
      setInstallHelp('You are already using the installed app. Find the B.O Electrical icon on your home screen to open it again.')
      setShowInstallInfo(true)
      return
    }

    if (installPrompt) {
      try {
        await installPrompt.prompt()
        const choice = await installPrompt.userChoice
        setInstallPrompt(null)
        if (choice.outcome === 'accepted') {
          setShowInstallInfo(false)
          setShowInstallChoice(true)
          return
        }
        return
      } catch {
        setInstallPrompt(null)
        // If the browser cannot show its install prompt, display manual steps.
      }
    }

    const userAgent = navigator.userAgent
    const isIOS = /iPad|iPhone|iPod/.test(userAgent)
    const isAndroid = /Android/.test(userAgent)
    setInstallTitle('Install B.O Electrical')
    if (isIOS) {
      setInstallHelp('On your iPhone or iPad, open this page in Safari, tap the Share button, choose “Add to Home Screen”, then tap Add.')
    } else if (isAndroid) {
      setInstallHelp('In Chrome, tap the three-dot menu (⋮), choose “Install app” or “Add to Home screen”, then confirm. If you do not see the option, reload this page and try again.')
    } else {
      setInstallHelp('Open this website in Chrome, Edge, or Safari. Use the browser menu and choose “Install app” or “Add to Home Screen” when available.')
    }
    setShowInstallInfo(true)
  }

  useEffect(() => {
    setAppInstalled(isAppInstalled())

    const onBeforeInstallPrompt = (event: Event) => {
      event.preventDefault()
      setInstallPrompt(event as InstallPromptEvent)
    }
    const onAppInstalled = () => {
      setAppInstalled(true)
      setInstallPrompt(null)
      setShowInstallInfo(false)
      setShowInstallChoice(true)
    }

    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt)
    window.addEventListener('appinstalled', onAppInstalled)

    let active = true
    let timer: number | undefined
    const checkUnread = async () => {
      if (document.visibilityState !== 'visible') return
      // Read both values together on every poll. A customer may submit another
      // request without reloading the app, replacing the saved request session.
      const session = getStoredSession()
      if (!session) {
        setUnread(false)
        return
      }
      try {
        const messages = await fetchCustomerMessages(session.request.id, session.token)
        if (!active) return
        const latest = messages[messages.length - 1]
        if (!latest || latest.sender !== 'business') return
        const lastSeen = localStorage.getItem('bo_last_seen_message')
        if (!lastSeen || latest.created_at > lastSeen) setUnread(true)
      } catch {
        // The Messages screen displays a useful error if the request session is invalid.
      }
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
      window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt)
      window.removeEventListener('appinstalled', onAppInstalled)
    }
  }, [])

  useEffect(() => {
    if (tab === 'messages') seenMessages.current = 0
  }, [tab, unread])

  return (
    <div style={{ maxWidth: 560, margin: '0 auto', minHeight: '100dvh', background: 'var(--bg-light)', position: 'relative' }}>
      {showSplash && <SplashScreen />}
      <PwaUpdatePrompt />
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
        <button type="button" onClick={installApp} className="install-app-button" aria-label="Install B.O Electrical Solutions on this device">
          <span aria-hidden="true">{appInstalled ? '✓' : '↓'}</span> {appInstalled ? 'Installed ✓' : 'Install Web App'}
        </button>
      </header>

      {networkStatus !== 'online' && (
        <div role="status" aria-live="polite" style={{
          padding: '9px 16px',
          textAlign: 'center',
          fontSize: 12,
          fontWeight: 600,
          color: networkStatus === 'offline' ? '#ffe4a3' : '#b9f5d4',
          background: networkStatus === 'offline' ? '#513b12' : '#123d2c',
          borderBottom: '1px solid rgba(255,255,255,.12)',
        }}>
          {networkStatus === 'offline'
            ? 'You are offline. Booking, messages and live tracking need an internet connection.'
            : 'Connection restored. You are back online.'}
        </div>
      )}

      {showInstallChoice && (
        <div className="install-dialog-backdrop" role="presentation">
          <section className="install-dialog install-success-dialog" role="dialog" aria-modal="true" aria-labelledby="install-success-title">
            <div className="install-success-mark" aria-hidden="true">✓</div>
            <p className="install-success-eyebrow">READY WHEN YOU ARE</p>
            <h2 id="install-success-title">You're all set!</h2>
            <p>B.O Electrical Solutions has been added to your device. How would you like to continue?</p>
            <button
              type="button"
              className="install-dialog-close"
              onClick={() => {
                setShowInstallChoice(false)
                window.location.assign('/')
              }}
            >
              Continue to App <span aria-hidden="true">→</span>
            </button>
            <button type="button" className="install-dialog-secondary" onClick={() => setShowInstallChoice(false)}>
              Continue Here
            </button>
            <p className="install-success-hint">You can also open B.O Electrical later from its new home-screen icon.</p>
          </section>
        </div>
      )}

      {showInstallInfo && (
        <div className="install-dialog-backdrop" role="presentation" onClick={() => setShowInstallInfo(false)}>
          <section className="install-dialog" role="dialog" aria-modal="true" aria-labelledby="install-dialog-title" onClick={(event) => event.stopPropagation()}>
            <div className="install-dialog-icon" aria-hidden="true">📲</div>
            <h2 id="install-dialog-title">{installTitle}</h2>
            <p>{installHelp}</p>
            <p className="install-dialog-note">Once installed, B.O Electrical opens from your home screen in its own app window. Your account and service information remain connected to the same secure online service.</p>
            <button type="button" className="install-dialog-close" onClick={() => setShowInstallInfo(false)}>Got it</button>
          </section>
        </div>
      )}

      <main>
        <Suspense fallback={<div className="screen-loading"><Spinner size={28} /><span>Loading…</span></div>}>
          {tab === 'home' && <Home go={go} />}
          {tab === 'services' && <Services go={go} />}
          {tab === 'book' && <Book go={go} />}
          {tab === 'track' && <Track go={go} />}
          {tab === 'messages' && <Messages go={go} />}
          {tab === 'account' && <CustomerAccount go={go} />}
        </Suspense>
      </main>

      <nav className="customer-bottom-nav" aria-label="Main navigation">
        {TABS.map((t) => {
          const active = tab === t.id
          return (
            <button
              key={t.id}
              className={`customer-nav-item${active ? ' is-active' : ''}`}
              onClick={() => go(t.id)}
              aria-current={active ? 'page' : undefined}
              aria-label={t.label}
              type="button"
            >
              <span className="customer-nav-icon" aria-hidden="true">{t.icon}</span>
              <span className="customer-nav-label">{t.label}</span>
              {t.id === 'messages' && unread && <span className="customer-nav-unread" aria-label="Unread message" />}
            </button>
          )
        })}
      </nav>
    </div>
  )
}
