import { useEffect, useState } from 'react'
import { Home, Logo } from './screens/Home'
import { Services } from './screens/Services'
import { Book } from './screens/Book'
import { Track } from './screens/Track'
import { Messages } from './screens/Messages'
import { getStoredRequest } from './lib/session'

const TABS = [
  { id: 'home', label: 'Home', icon: '⌂' },
  { id: 'services', label: 'Services', icon: '⚙' },
  { id: 'book', label: 'Book', icon: '＋' },
  { id: 'track', label: 'Track', icon: '📍' },
  { id: 'messages', label: 'Messages', icon: '💬' },
]

export default function App() {
  const [tab, setTab] = useState('home')
  const [selectedService, setSelectedService] = useState<string | undefined>()
  const [unread, setUnread] = useState(false)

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

  // poll for new business messages to show an unread dot
  useEffect(() => {
    if (tab === 'messages') return
    const stored = getStoredRequest()
    if (!stored) return
    let active = true
    const timer = setInterval(async () => {
      try {
        const { supabase } = await import('./lib/supabase')
        const { count } = await supabase
          .from('request_messages')
          .select('id', { count: 'exact', head: true })
          .eq('request_id', stored.id)
          .eq('sender', 'business')
        if (active && count && count > 0) setUnread(true)
      } catch {
        /* ignore polling errors */
      }
    }, 30000)
    return () => {
      active = false
      clearInterval(timer)
    }
  }, [tab])

  return (
    <div style={{ maxWidth: 560, margin: '0 auto', minHeight: '100dvh', background: 'var(--bg-light)', position: 'relative' }}>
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
