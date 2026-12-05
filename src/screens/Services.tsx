import { useEffect, useState } from 'react'
import { ActionButton } from '../components/ActionButton'
import { Screen } from '../components/layout'
import { SmartImage, PageHeading } from '../components/ui'
import { SERVICES, type Service } from '../lib/services'

export function Services({ go, initialService }: { go: (tab: string) => void; initialService?: string }) {
  const [detail, setDetail] = useState<Service | null>(
    initialService ? SERVICES.find((s) => s.id === initialService) ?? null : null
  )

  useEffect(() => {
    if (initialService) {
      setDetail(SERVICES.find((s) => s.id === initialService) ?? null)
    }
  }, [initialService])

  if (detail) {
    return <ServiceDetail service={detail} onBack={() => setDetail(null)} go={go} />
  }

  return (
    <Screen>
      <PageHeading>Our Services</PageHeading>
      <p style={{ padding: '0 20px 20px', color: 'var(--text-body)', fontSize: 14 }}>
        From wiring and maintenance to solar and security — pick a service to see how we help.
      </p>
      <div style={{ padding: '0 20px', display: 'grid', gap: 20 }}>
        {SERVICES.map((s) => (
          <div
            key={s.id}
            style={{
              background: '#fff',
              borderRadius: 'var(--radius-lg)',
              boxShadow: 'var(--shadow-card)',
              overflow: 'hidden',
            }}
          >
            <SmartImage src={s.image} alt={s.name} style={{ height: 180 }} />
            <div style={{ padding: 18 }}>
              <h3 style={{ fontSize: 18, marginBottom: 6 }}>{s.name}</h3>
              <p style={{ fontSize: 14, color: 'var(--text-body)', lineHeight: 1.5, marginBottom: 16 }}>{s.short}</p>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <ActionButton variant="outline" size="sm" onClick={() => setDetail(s)}>Explore Service</ActionButton>
                <ActionButton size="sm" onClick={() => go('book')}>Request This Service</ActionButton>
              </div>
            </div>
          </div>
        ))}
      </div>
    </Screen>
  )
}

function ServiceDetail({ service, onBack, go }: { service: Service; onBack: () => void; go: (tab: string) => void }) {
  return (
    <Screen>
      <div style={{ position: 'relative' }}>
        <SmartImage src={service.image} alt={service.name} style={{ height: 260 }} />
        <button
          onClick={onBack}
          style={{
            position: 'absolute',
            top: 16,
            left: 16,
            width: 40,
            height: 40,
            borderRadius: 999,
            border: 'none',
            background: 'rgba(8,20,38,0.6)',
            color: '#fff',
            fontSize: 20,
            cursor: 'pointer',
            backdropFilter: 'blur(8px)',
          }}
          aria-label="Back to services"
        >
          ←
        </button>
      </div>
      <div style={{ padding: '24px 20px', animation: 'bo-fade-up 0.35s ease both' }}>
        <h1 style={{ fontSize: 26, marginBottom: 12 }}>{service.name}</h1>
        <p style={{ fontSize: 15, color: 'var(--text-body)', lineHeight: 1.6, marginBottom: 24 }}>{service.description}</p>
        <ActionButton size="lg" full onClick={() => go('book')}>Request This Service</ActionButton>
      </div>
    </Screen>
  )
}
