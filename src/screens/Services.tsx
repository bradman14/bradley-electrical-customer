import { useState } from 'react'
import { ActionButton } from '../components/ActionButton'
import { Screen } from '../components/layout'
import { PageHeading, SmartImage } from '../components/ui'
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


const SERVICE_GROUPS = [
  {
    title: 'Electrical Services',
    subtitle: 'Installations, maintenance, fault finding and repairs.',
    ids: ['electrical-installation', 'electrical-maintenance', 'electrical-fault-diagnosis', 'electrical-repairs'],
  },
  {
    title: 'Equipment & Solar Solutions',
    subtitle: 'Repair, refurbishment and dependable backup power.',
    ids: ['equipment-repair-refurbishment', 'solar-power-solutions'],
  },
  {
    title: 'Security Systems',
    subtitle: 'Integrated protection for homes, shops and business premises.',
    ids: ['cctv-installation', 'electric-fence-systems', 'fire-alarm-systems', 'access-control-systems'],
  },
]

function ServiceArtwork({ service, compact = false }: { service: Service; compact?: boolean }) {
  const art = SERVICE_ART[service.id] ?? { icon: '⚡', accent: '#dbeafe', label: service.name }
  return (
    <div style={{ position: 'relative', height: compact ? 176 : 240, overflow: 'hidden', background: 'var(--navy-900)' }}>
      <SmartImage src={service.image} alt={service.name} priority={!compact} style={{ position: 'absolute', inset: 0, height: '100%' }} />
      <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(180deg, rgba(4,16,31,.04) 15%, rgba(4,16,31,.82) 100%)' }} />
      <div style={{ position: 'absolute', left: 18, right: 18, bottom: 16, display: 'flex', alignItems: 'center', gap: 10, color: '#fff' }}>
        <span style={{ display: 'grid', placeItems: 'center', width: 42, height: 42, borderRadius: 13, background: 'rgba(255,255,255,.16)', border: '1px solid rgba(255,255,255,.22)', backdropFilter: 'blur(8px)', fontSize: 22 }}>{art.icon}</span>
        <span style={{ fontSize: 11, fontWeight: 800, letterSpacing: '.12em', textTransform: 'uppercase', textShadow: '0 1px 8px rgba(0,0,0,.3)' }}>{art.label}</span>
      </div>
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
      <p style={{ padding: '0 20px 24px', color: 'var(--text-body)', fontSize: 14 }}>
        Explore our specialist services for homes, shops and businesses across Mombasa. Choose a category to see how we can help.
      </p>
      <div style={{ padding: '0 20px 28px', display: 'grid', gap: 30 }}>
        {SERVICE_GROUPS.map((group) => {
          const groupServices = group.ids
            .map((id) => SERVICES.find((service) => service.id === id))
            .filter((service): service is Service => Boolean(service))
          return (
            <section key={group.title} aria-labelledby={`group-${group.title.replace(/\\W+/g, '-').toLowerCase()}`}>
              <div style={{ marginBottom: 14 }}>
                <div style={{ color: 'var(--bo-gold-light, #e6c65c)', fontSize: 10, fontWeight: 800, letterSpacing: '.16em', textTransform: 'uppercase', marginBottom: 6 }}>B.O ELECTRICAL SOLUTIONS</div>
                <h2 id={`group-${group.title.replace(/\\W+/g, '-').toLowerCase()}`} style={{ fontSize: 21, marginBottom: 5 }}>{group.title}</h2>
                <p style={{ color: 'var(--text-body)', fontSize: 13, lineHeight: 1.5 }}>{group.subtitle}</p>
              </div>
              <div style={{ display: 'grid', gap: 14 }}>
                {groupServices.map((service) => (
                  <article key={service.id} style={{ background: 'linear-gradient(145deg, var(--navy-800), var(--navy-900))', border: '1px solid rgba(212,175,55,.22)', borderRadius: 'var(--radius-lg)', boxShadow: 'var(--shadow-card)', overflow: 'hidden' }}>
                    <ServiceArtwork service={service} compact />
                    <div style={{ padding: 18 }}>
                      <h3 style={{ color: '#fff', fontSize: 18, marginBottom: 6 }}>{service.name}</h3>
                      <p style={{ color: 'var(--neutral-300)', fontSize: 14, lineHeight: 1.5, marginBottom: 16 }}>{service.short}</p>
                      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                        <ActionButton variant="outline" size="sm" onClick={() => setDetail(service)}>Explore Service</ActionButton>
                        <ActionButton size="sm" onClick={() => go('book')}>Request This Service</ActionButton>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            </section>
          )
        })}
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
