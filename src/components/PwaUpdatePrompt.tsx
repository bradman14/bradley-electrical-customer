import { useEffect, useRef, useState } from 'react'
import { registerSW } from 'virtual:pwa-register'

export function PwaUpdatePrompt() {
  const [updateAvailable, setUpdateAvailable] = useState(false)
  const updateServiceWorker = useRef<((reloadPage?: boolean) => Promise<void>) | null>(null)

  useEffect(() => {
    let cleanupRegistration: (() => void) | undefined
    updateServiceWorker.current = registerSW({
      immediate: true,
      onNeedRefresh() {
        setUpdateAvailable(true)
      },
      onRegisteredSW(_url, registration) {
        if (!registration) return

        if (registration.waiting && navigator.serviceWorker.controller) {
          setUpdateAvailable(true)
        }

        const checkForUpdate = () => {
          if (navigator.onLine) {
            void registration.update().catch((error) => {
              console.warn('B.O app update check failed:', error)
            })
          }
        }
        checkForUpdate()

        const interval = window.setInterval(checkForUpdate, 30 * 60 * 1000)
        document.addEventListener('visibilitychange', checkForUpdate)
        cleanupRegistration = () => {
          window.clearInterval(interval)
          document.removeEventListener('visibilitychange', checkForUpdate)
        }
      },
      onRegisterError(error) {
        console.warn('B.O app update registration failed:', error)
      },
    })
    return () => cleanupRegistration?.()
  }, [])

  if (!updateAvailable) return null

  return (
    <div
      role="status"
      aria-live="polite"
      style={{
        position: 'fixed',
        left: 12,
        right: 12,
        bottom: 'calc(82px + env(safe-area-inset-bottom))',
        zIndex: 1000,
        maxWidth: 536,
        margin: '0 auto',
        padding: '14px 16px',
        borderRadius: 16,
        background: '#081426',
        color: '#fff',
        border: '1px solid rgba(215,178,102,.65)',
        boxShadow: '0 12px 36px rgba(0,0,0,.28)',
      }}
    >
      <div style={{ fontWeight: 700, fontSize: 14 }}>A new B.O app update is ready</div>
      <div style={{ fontSize: 12, color: '#d5deeb', marginTop: 4 }}>
        Update now to get the latest improvements. Your account and saved service details will remain.
      </div>
      <div style={{ display: 'flex', gap: 10, marginTop: 12 }}>
        <button
          type="button"
          onClick={() => void updateServiceWorker.current?.(true)}
          style={{ border: 0, borderRadius: 10, padding: '10px 16px', background: '#d7b266', color: '#081426', fontWeight: 700, cursor: 'pointer' }}
        >
          Update now
        </button>
        <button
          type="button"
          onClick={() => setUpdateAvailable(false)}
          style={{ border: '1px solid rgba(255,255,255,.28)', borderRadius: 10, padding: '10px 14px', background: 'transparent', color: '#fff', cursor: 'pointer' }}
        >
          Later
        </button>
      </div>
    </div>
  )
}
