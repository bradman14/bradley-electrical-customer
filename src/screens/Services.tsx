import { useState } from 'react'
import { ActionButton } from '../components/ActionButton'
import { Screen } from '../components/layout'
import { PageHeading, SmartImage } from '../components/ui'
import { SERVICES, type Service } from '../lib/services'
import { storeSelectedService } from '../lib/session'

const SERVICE_ART: Record<string, { icon: string; label: string }> = {
  'electrical-installation': { icon: '⚡', label: 'Wiring & Installations' },
  'electrical-maintenance': { icon: '🧰', label: 'Inspection & Maintenance' },
  'electrical-fault-diagnosis': { icon: '🔎', label: 'Fault Finding' },
  'electrical-repairs': { icon: '🔧', label: 'Electrical Repairs' },
  'equipment-repair-refurbishment': { icon: '⚙️', label: 'Equipment Repair' },
  'solar-power-solutions': { icon: '☀️', label: 'Solar & Backup Power' },
  'cctv-installation': { icon: '📹', label: 'CCTV & Monitoring' },
  'electric-fence-systems': { icon: '🛡️', label: 'Electric Fencing' },
  'fire-alarm-systems': { icon: '🚨', label: 'Fire Alarms' },
  'access-control-systems': { icon: '🔐', label: 'Access Control' },
}

const SERVICE_GROUPS = [
  {
    title: 'Electrical Services',
    subtitle: 'Wiring • Repairs • Faults',
    icon: '⚡',
    ids: ['electrical-installation', 'electrical-maintenance', 'electrical-fault-diagnosis', 'electrical-repairs'],
  },
  {
    title: 'Equipment & Solar',
    subtitle: 'Equipment repair • Solar power',
    icon: '☀️',
    ids: ['equipment-repair-refurbishment', 'solar-power-solutions'],
  },
  {
    title: 'Security Systems',
    subtitle: 'CCTV • Fencing • Fire • Access',
    icon: '🛡️',
    ids: ['cctv-installation', 'electric-fence-systems', 'fire-alarm-systems', 'access-control-systems'],
  },
]

function ServiceArtwork({ service, compact = false }: { service: Service; compact?: boolean }) {
  const art = SERVICE_ART[service.id] ?? { icon: '⚡', label: service.name }
  return (
    <div style={{ position: 'relative', height: compact ? 116 : 190, overflow: 'hidden', background: 'var(--navy-900)' }}>
      <SmartImage src={service.image} alt={service.name} priority={!compact} style={{ position: 'absolute', inset: 0, height: '100%' }} />
      <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(180deg, rgba(4,16,31,.04) 10%, rgba(4,16,31,.88) 100%)' }} />
      <div style={{ position: 'absolute', left: 16, right: 16, bottom: 13, display: 'flex', alignItems: 'center', gap: 9, color: '#fff' }}>
        <span style={{ display: 'grid', placeItems: 'center', width: 36, height: 36, borderRadius: 11, background: 'rgba(255,255,255,.15)', border: '1px solid rgba(255,255,255,.22)', fontSize: 19 }}>{art.icon}</span>
        <span style={{ fontSize: 10, fontWeight: 800, letterSpacing: '.1em', textTransform: 'uppercase' }}>{art.label}</span>
      </div>
    </div>
  )
}

export function Services({ go, initialService }: { go: (tab: string) => void; initialService?: string }) {
  const [selectedGroup, setSelectedGroup] = useState<(typeof SERVICE_GROUPS)[number] | null>(null)
  const [detail, setDetail] = useState<Service | null>(
    initialService ? SERVICES.find((s) => s.id === initialService) ?? null : null
  )

  if (detail) {
    return <ServiceDetail service={detail} onBack={() => setDetail(null)} go={go} />
  }

  const groupServices = selectedGroup
    ? selectedGroup.ids.map((id) => SERVICES.find((service) => service.id === id)).filter((service): service is Service => Boolean(service))
    : []

  return (
    <Screen>
      <PageHeading>{selectedGroup ? selectedGroup.title : 'Our Services'}</PageHeading>
      {!selectedGroup ? (
        <>
          <p style={{ padding: '0 20px 18px', color: 'var(--text-body)', fontSize: 13 }}>
            What do you need help with?
          </p>
          <div style={{ padding: '0 20px 28px', display: 'grid', gap: 14 }}>
            {SERVICE_GROUPS.map((group) => {
              const firstService = SERVICES.find((service) => service.id === group.ids[0])
              if (!firstService) return null
              return (
                <button
                  key={group.title}
                  onClick={() => setSelectedGroup(group)}
                  style={{ textAlign: 'left', padding: 0, border: '1px solid rgba(212,175,55,.28)', borderRadius: 'var(--radius-lg)', overflow: 'hidden', background: 'linear-gradient(145deg, var(--navy-800), var(--navy-900))', color: '#fff', cursor: 'pointer', boxShadow: 'var(--shadow-card)' }}
                  aria-label={`Open ${group.title}`}
                >
                  <div style={{ position: 'relative', height: 142, overflow: 'hidden' }}>
                    <SmartImage src={firstService.image} alt="" priority style={{ position: 'absolute', inset: 0, height: '100%' }} />
                    <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(90deg, rgba(4,16,31,.9), rgba(4,16,31,.2)), linear-gradient(0deg, rgba(4,16,31,.65), transparent)' }} />
                    <div style={{ position: 'absolute', inset: 0, padding: 18, display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'flex-start' }}>
                      <span style={{ fontSize: 27, marginBottom: 8 }}>{group.icon}</span>
                      <strong style={{ fontSize: 19 }}>{group.title}</strong>
                      <span style={{ color: 'var(--neutral-300)', fontSize: 12, marginTop: 5 }}>{group.subtitle}</span>
                    </div>
                    <span style={{ position: 'absolute', right: 17, bottom: 17, color: 'var(--bo-gold-light, #e6c65c)', fontSize: 22 }}>→</span>
                  </div>
                </button>
              )
            })}
          </div>
        </>
      ) : (
        <div style={{ padding: '0 20px 28px' }}>
          <button onClick={() => setSelectedGroup(null)} style={{ border: 0, background: 'none', color: 'var(--bo-gold-light, #e6c65c)', padding: '0 0 16px', fontSize: 13, cursor: 'pointer' }}>
            ← All services
          </button>
          <div style={{ display: 'grid', gap: 10 }}>
            {groupServices.map((service) => (
              <button
                key={service.id}
                onClick={() => setDetail(service)}
                style={{ display: 'flex', alignItems: 'center', gap: 13, width: '100%', padding: 12, textAlign: 'left', borderRadius: 14, border: '1px solid rgba(212,175,55,.2)', background: 'linear-gradient(145deg, var(--navy-800), var(--navy-900))', color: '#fff', cursor: 'pointer' }}
              >
                <span style={{ display: 'grid', placeItems: 'center', width: 42, height: 42, flexShrink: 0, borderRadius: 12, background: 'rgba(212,175,55,.1)', fontSize: 21 }}>{SERVICE_ART[service.id]?.icon ?? '⚡'}</span>
                <strong style={{ flex: 1, fontSize: 14 }}>{service.name}</strong>
                <span style={{ color: 'var(--bo-gold-light, #e6c65c)', fontSize: 20 }}>›</span>
              </button>
            ))}
          </div>
        </div>
      )}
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
      <div style={{ padding: '22px 20px', animation: 'bo-fade-up .28s ease both' }}>
        <h1 style={{ fontSize: 23, marginBottom: 9 }}>{service.name}</h1>
        <p style={{ fontSize: 14, color: 'var(--text-body)', lineHeight: 1.5, marginBottom: 20 }}>{service.short}</p>
        <ActionButton size="lg" full onClick={() => {
          storeSelectedService(service.name)
          go('book')
        }}>Book This Service</ActionButton>
      </div>
    </Screen>
  )
}
