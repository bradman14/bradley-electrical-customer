import type { CSSProperties, ReactNode } from 'react'

type Props = {
  children: ReactNode
  variant?: 'primary' | 'outline' | 'ghost' | 'danger' | 'white'
  size?: 'sm' | 'md' | 'lg'
  full?: boolean
  icon?: ReactNode
  style?: CSSProperties
} & React.ButtonHTMLAttributes<HTMLButtonElement>

export function ActionButton({ children, variant = 'primary', size = 'md', full, icon, style, ...rest }: Props) {
  const base: CSSProperties = {
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    border: 'none',
    borderRadius: 999,
    fontWeight: 600,
    cursor: rest.disabled ? 'not-allowed' : 'pointer',
    transition: 'transform 0.15s ease, box-shadow 0.15s ease, opacity 0.15s ease, background 0.15s ease',
    fontFamily: 'inherit',
  }

  const sizes: Record<string, CSSProperties> = {
    sm: { padding: '8px 16px', fontSize: 13 },
    md: { padding: '12px 22px', fontSize: 15 },
    lg: { padding: '16px 28px', fontSize: 16 },
  }

  const variants: Record<string, CSSProperties> = {
    primary: {
      background: 'linear-gradient(135deg, #f2d77c, #c49a2e)',
      color: '#102039',
      border: '1px solid rgba(255,239,180,.85)',
      boxShadow: '0 5px 18px rgba(174,132,27,.26)',
    },
    outline: {
      background: 'transparent',
      color: '#8d6811',
      border: '1.5px solid #c7a13d',
    },
    ghost: {
      background: 'rgba(255,255,255,0.10)',
      color: '#fff',
      border: '1px solid rgba(255,255,255,0.2)',
      backdropFilter: 'blur(8px)',
    },
    danger: {
      background: 'linear-gradient(135deg, var(--error), #ef4444)',
      color: '#fff',
      boxShadow: '0 4px 16px rgba(220, 38, 38, 0.35)',
    },
    white: {
      background: '#fff',
      color: 'var(--navy-900)',
    },
  }

  return (
    <button
      {...rest}
      style={{
        ...base,
        ...sizes[size],
        ...variants[variant],
        width: full ? '100%' : undefined,
        opacity: rest.disabled ? 0.55 : 1,
        ...style,
      }}
      onMouseDown={(e) => {
        if (!rest.disabled) e.currentTarget.style.transform = 'scale(0.97)'
        rest.onMouseDown?.(e)
      }}
      onMouseUp={(e) => {
        e.currentTarget.style.transform = ''
        rest.onMouseUp?.(e)
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.transform = ''
        rest.onMouseLeave?.(e)
      }}
    >
      {icon}
      {children}
    </button>
  )
}
