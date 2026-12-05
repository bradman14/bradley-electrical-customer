import { useState } from 'react'
import { ActionButton } from '../components/ActionButton'
import { Screen } from '../components/layout'
import { PageHeading } from '../components/ui'
import { SERVICES, type Service } from '../lib/services'

const SERVICE_ART: Record<string, { icon: string; accent: string; label: string }> = {
  'electrical-installation': { icon: '⚡', accent: '#dbeafe', label: 'Wiring & Installations' },
  'electrical-maintenance': { icon: '🧰', accent: '#e0f2fe', label: 'Inspection & Maintenance' },
  'electrical-fault-diagnosis': { icon: '🔎', accent: '#ede9fe', label: 'Testing & Fault Finding' },
  'electrical-repairs': { icon: '🔧', accent: '#ffedd5', label: 'Electrical Repairs' },
  'equipment-repair-refurbishment': { icon: '⚙️', accent: '#e2e8f0', label: 'Equipment Repair' },
  'solar-power-solutions': { icon: '☀️', accent: '#fef3c7', label: 'Solar & Backup Power' },
  'cctv-installation': { icon: '📹', accent: '#dbeafe', label: 'CCTV & Monitoring' },
  'electric-fence-systems': { icon: '🛡️', accent: '#dcfce7', label: 'Perimeter Security' },
  'fire-alarm-systems': { icon: '🚨', accent: '#fee2e2', label: 'Fire Detection & Alerts' },
  'access-control-systems': { icon: '🔐', accent: '#f3e8ff', label: 'Secure Entry Systems' },
}

function ServiceArtwork({ service, compact = false }: { service: Service; compact?: boolean }) {
  const art = SERVICE_ART[service.id] ?? { icon: '⚡', accent: '#dbeafe', label: service.name }
  return (
    <div
      role="img"
      aria-label={`${service.name} illustration`}
      style={{
        height: compact ? 170 : 230,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexDirection: 'column',
        gap: 12,
        overflow: 'hidden',
        background: `radial-gradient(circle at 50% 38%, #fff 0%, ${art.accent} 58%, #dbeafe 100%)`,
        position: 'relative',
      }}
    >
      <div style={{ position: 'absolute', width: 180, height: 180, borderRadius: '50%', border: '1px solid rgba(8,20,38,.08)', boxShadow: '0 0 0 22px rgba(255,255,255,.18), 0 0 0 44px rgba(255,255,255,.12)' }} />
      <div style={{ position: 'relative', display: 'grid', placeItems: 'center', width: compact ? 76 : 96, height: compact ? 76 : 96, borderRadius: 28, background: 'rgba(255,255,255,.78)', boxShadow: '0 14px 34px rgba(8,20,38,.12)', fontSize: compact ? 38 : 48 }}>
        {art.icon}
      </div>
      <div style={{ position: 'relative', color: 'var(--navy-800)', fontSize: 12, fontWeight: 700, letterSpacing: '.12em', textTransform: 'uppercase' }}>{art.label}</div>
    </div>
  )
}

export function Services({ go, initialService }: { go: (tab: string) => void; initialService?: string }) {
  const [detail, setDetail] = useState<Service | null>(
    initialService ? SERVICES.find((s) => s.id === initialService) ?? null : null
  )

  if (detail) {
    return <ServiceDetail service={detail} onBack={() => setDetail(null)} go={go} />
  }

  return (
    <Screen>
      <PageHeading>Our Services</PageHeading>
      <p style={{ padding: '0 20px 20px', color: 'var(--text-body)', fontSize: 14 }}>
        From wiring and maintenance to solar and security — choose a service to see how we can help.
      </p>
      <div style={{ padding: '0 20px', display: 'grid', gap: 18 }}>
        {SERVICES.map((service) => (
          <article key={service.id} style={{ background: '#fff', borderRadius: 'var(--radius-lg)', boxShadow: 'var(--shadow-card)', overflow: 'hidden' }}>
            <ServiceArtwork service={service} compact />
            <div style={{ padding: 18 }}>
              <h3 style={{ fontSize: 18, marginBottom: 6 }}>{service.name}</h3>
              <p style={{ fontSize: 14, color: 'var(--text-body)', lineHeight: 1.5, marginBottom: 16 }}>{service.short}</p>
              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <ActionButton variant="outline" size="sm" onClick={() => setDetail(service)}>Explore Service</ActionButton>
                <ActionButton size="sm" onClick={() => go('book')}>Request This Service</ActionButton>
              </div>
            </div>
          </article>
        ))}
      </div>
    </Screen>
  )
}

function ServiceDetail({ service, onBack, go }: { service: Service; onBack: () => void; go: (tab: string) => void }) {
  return (
    <Screen>
      <div style={{ position: 'relative' }}>
        <ServiceArtwork service={service} />
        <button
          onClick={onBack}
          style={{ position: 'absolute', top: 16, left: 16, width: 40, height: 40, borderRadius: 999, border: 'none', background: 'rgba(8,20,38,.78)', color: '#fff', fontSize: 20, cursor: 'pointer' }}
          aria-label="Back to services"
        >
          ←
        </button>
      </div>
      <div style={{ padding: '24px 20px', animation: 'bo-fade-up .28s ease both' }}>
        <h1 style={{ fontSize: 26, marginBottom: 12 }}>{service.name}</h1>
        <p style={{ fontSize: 15, color: 'var(--text-body)', lineHeight: 1.6, marginBottom: 24 }}>{service.description}</p>
        <ActionButton size="lg" full onClick={() => go('book')}>Request This Service</ActionButton>
      </div>
    </Screen>
  )
}
