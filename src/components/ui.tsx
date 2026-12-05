import type { CSSProperties, ReactNode } from 'react'
import { useEffect, useRef, useState } from 'react'

type SmartImageProps = {
  src: string
  alt: string
  style?: CSSProperties
  className?: string
  priority?: boolean
}

export function SmartImage({ src, alt, style, className, priority = false }: SmartImageProps) {
  const [loaded, setLoaded] = useState(false)
  const ref = useRef<HTMLImageElement>(null)

  useEffect(() => {
    if (ref.current?.complete && ref.current.naturalWidth > 0) setLoaded(true)
  }, [])

  return (
    <div
      style={{
        position: 'relative',
        overflow: 'hidden',
        background: 'linear-gradient(110deg, var(--navy-800) 30%, var(--navy-700) 50%, var(--navy-800) 70%)',
        backgroundSize: '200% 100%',
        animation: loaded ? 'none' : 'bo-shimmer 1.4s linear infinite',
        ...style,
      }}
      className={className}
    >
      <img
        ref={ref}
        src={src}
        alt={alt}
        loading={priority ? 'eager' : 'lazy'}
        decoding="async"
        fetchPriority={priority ? 'high' : 'auto'}
        onLoad={() => setLoaded(true)}
        onError={() => setLoaded(true)}
        style={{
          width: '100%',
          height: '100%',
          objectFit: 'cover',
          opacity: loaded ? 1 : 0,
          transition: 'opacity 0.28s ease',
        }}
      />
    </div>
  )
}

export function Spinner({ size = 20, color = 'var(--blue-500)' }: { size?: number; color?: string }) {
  return (
    <span
      style={{
        width: size,
        height: size,
        border: `${Math.max(2, size / 10)}px solid transparent`,
        borderTopColor: color,
        borderRightColor: color,
        borderRadius: '50%',
        display: 'inline-block',
        animation: 'bo-spin 0.8s linear infinite',
      }}
    />
  )
}

export function PageHeading({ children }: { children: ReactNode }) {
  return (
    <div style={{ padding: '24px 20px 8px' }}>
      <h1 style={{ fontSize: 26, color: 'var(--navy-900)' }}>{children}</h1>
    </div>
  )
}

export function StatusPill({ tone, children }: { tone: 'success' | 'warning' | 'info' | 'error'; children: ReactNode }) {
  const colors = {
    success: { bg: 'rgba(22,163,74,0.12)', fg: 'var(--success)' },
    warning: { bg: 'rgba(217,119,6,0.12)', fg: 'var(--warning)' },
    info: { bg: 'rgba(47,125,246,0.10)', fg: 'var(--blue-500)' },
    error: { bg: 'rgba(220,38,38,0.10)', fg: 'var(--error)' },
  }[tone]
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, padding: '4px 12px', borderRadius: 999, background: colors.bg, color: colors.fg, fontSize: 12, fontWeight: 600 }}>
      {children}
    </span>
  )
}
