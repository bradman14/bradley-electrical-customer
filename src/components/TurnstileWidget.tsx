import { useEffect, useRef, useState } from 'react'

type TurnstileApi = {
  ready: (callback: () => void) => void
  render: (container: HTMLElement, options: {
    sitekey: string
    action: string
    callback: (token: string) => void
    'error-callback': () => void
    'expired-callback': () => void
  }) => string
  remove: (widgetId: string) => void
}

declare global {
  interface Window {
    turnstile?: TurnstileApi
  }
}

export function TurnstileWidget({
  action,
  onToken,
}: {
  action: 'booking' | 'photo_upload'
  onToken: (token: string | null) => void
}) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [loadError, setLoadError] = useState(false)
  const sitekey = import.meta.env.VITE_TURNSTILE_SITEKEY ?? ''

  useEffect(() => {
    let cancelled = false
    let scheduled = false
    let widgetId: string | null = null
    let timeoutId: number | undefined
    const startedAt = Date.now()

    const mount = () => {
      if (cancelled || widgetId || scheduled) return
      const turnstile = window.turnstile
      const container = containerRef.current
      if (!turnstile || !container) {
        if (Date.now() - startedAt > 12_000) {
          setLoadError(true)
          onToken(null)
          return
        }
        timeoutId = window.setTimeout(mount, 100)
        return
      }
      scheduled = true
      try {
        turnstile.ready(() => {
          if (cancelled || !containerRef.current || widgetId) return
          try {
            widgetId = turnstile.render(containerRef.current, {
              sitekey,
              action,
              callback: (token) => {
                setLoadError(false)
                onToken(token)
              },
              'error-callback': () => {
                onToken(null)
                setLoadError(true)
              },
              'expired-callback': () => onToken(null),
            })
          } catch {
            onToken(null)
            setLoadError(true)
          }
        })
      } catch {
        // Keep a third-party initialization failure inside the widget instead
        // of letting it crash the Booking screen.
        onToken(null)
        setLoadError(true)
      }
    }

    if (!sitekey) {
      setLoadError(true)
      onToken(null)
      return
    }

    mount()
    return () => {
      cancelled = true
      if (timeoutId !== undefined) window.clearTimeout(timeoutId)
      if (widgetId && window.turnstile) window.turnstile.remove(widgetId)
    }
  }, [action, onToken, sitekey])

  return (
    <div>
      <div ref={containerRef} />
      {loadError && (
        <p role="status" style={{ color: 'var(--error)', fontSize: 12, marginTop: 8 }}>
          Security verification could not load. Check your connection and try again.
        </p>
      )}
    </div>
  )
}
