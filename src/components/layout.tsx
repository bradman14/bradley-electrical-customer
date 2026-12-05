import type { CSSProperties, ReactNode } from 'react'

export function Screen({ children }: { children: ReactNode }) {
  return (
    <div
      style={{
        animation: 'bo-fade-up 0.35s ease both',
        minHeight: 'calc(100dvh - 64px)',
        paddingBottom: 96,
      }}
    >
      {children}
    </div>
  )
}

export function Card({ children, style, onClick }: { children: ReactNode; style?: CSSProperties; onClick?: () => void }) {
  return (
    <div
      onClick={onClick}
      style={{
        background: '#fff',
        borderRadius: 'var(--radius-lg)',
        boxShadow: 'var(--shadow-card)',
        padding: 20,
        ...style,
      }}
    >
      {children}
    </div>
  )
}
