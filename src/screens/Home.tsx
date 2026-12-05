import { ActionButton } from '../components/ActionButton'
import { Card, Screen } from '../components/layout'
import { SmartImage } from '../components/ui'
import { SERVICES } from '../lib/services'

export function Home({ go, openService }: { go: (tab: string) => void; openService: (id: string) => void }) {
  return (
    <Screen>
      <Hero go={go} />
      <QuickCategories openService={openService} />
      <WhyChoose />
      <EmergencyBanner go={go} />
      <ContactSection />
    </Screen>
  )
}

function Hero({ go }: { go: (tab: string) => void }) {
  return (
    <section style={{ position: 'relative', overflow: 'hidden', minHeight: 480, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end' }}>
      <SmartImage
        src={SERVICES[0].image}
        alt="Electrical installation work"
        priority
        style={{ position: 'absolute', inset: 0, height: '100%' }}
      />
      <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(180deg, rgba(8,20,38,0.55) 0%, rgba(8,20,38,0.75) 60%, rgba(8,20,38,0.95) 100%)' }} />
      <div style={{ position: 'relative', padding: '140px 20px 32px', color: '#fff' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
          <Logo size={40} />
          <div>
            <div style={{ fontFamily: 'Space Grotesk', fontWeight: 700, fontSize: 15, letterSpacing: '0.04em' }}>B.O ELECTRICAL</div>
            <div style={{ fontSize: 10, letterSpacing: '0.22em', color: 'var(--blue-300)' }}>SOLUTIONS</div>
          </div>
        </div>
        <div style={{ fontSize: 12, fontWeight: 600, letterSpacing: '0.18em', color: 'var(--cyan-accent)', marginBottom: 10 }}>POWERING THE NEXT GENERATION</div>
        <h1 style={{ fontSize: 32, marginBottom: 12, maxWidth: 320 }}>Reliable Electrical Solutions for Homes & Businesses.</h1>
        <p style={{ color: 'rgba(255,255,255,0.8)', fontSize: 15, marginBottom: 24, maxWidth: 340 }}>
          From a single electrical fault to a complete installation, get clear communication and practical support from a local Mombasa service team.
        </p>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 340 }}>
          <ActionButton size="lg" full onClick={() => go('book')}>Request a Service</ActionButton>
          <ActionButton variant="ghost" size="lg" full onClick={() => go('services')}>Explore Our Services</ActionButton>
        </div>
      </div>
    </section>
  )
}

export function Logo({ size = 36 }: { size?: number }) {
  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: size / 3,
        background: 'linear-gradient(135deg, var(--blue-500), var(--cyan-accent))',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontFamily: 'Space Grotesk',
        fontWeight: 700,
        fontSize: size / 2.4,
        color: '#fff',
        boxShadow: '0 4px 16px rgba(47,125,246,0.4)',
        flexShrink: 0,
      }}
    >
      BO
    </div>
  )
}

const SERVICE_ICONS: Record<string, string> = {
  'electrical-installation': '⚡',
  'electrical-maintenance': '🧰',
  'electrical-fault-diagnosis': '🔎',
  'electrical-repairs': '🔧',
  'equipment-repair-refurbishment': '⚙️',
  'solar-power-solutions': '☀️',
  'cctv-installation': '📹',
  'electric-fence-systems': '🛡️',
  'fire-alarm-systems': '🚨',
  'access-control-systems': '🔐',
}

function QuickCategories({ openService }: { openService: (id: string) => void }) {
  return (
    <section style={{ padding: '30px 20px 8px' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'end', gap: 12, marginBottom: 16 }}>
        <div>
          <h2 style={{ fontSize: 20, marginBottom: 4 }}>Electrical Services</h2>
          <p style={{ color: 'var(--text-body)', fontSize: 13 }}>Explore our services and find the right support for your property.</p>
        </div>
      </div>
      <div className="quick-service-grid">
        {SERVICES.map((service) => (
          <button
            key={service.id}
            type="button"
            className="quick-service-card"
            onClick={() => openService(service.id)}
            aria-label={`Explore ${service.name}`}
          >
            <span className="quick-service-icon" aria-hidden="true">{SERVICE_ICONS[service.id]}</span>
            <span className="quick-service-name">{service.name}</span>
            <span className="quick-service-description">{service.short}</span>
            <span className="quick-service-arrow" aria-hidden="true">↗</span>
          </button>
        ))}
      </div>
    </section>
  )
}

function WhyChoose() {
  const reasons = [
    { icon: '🛡️', title: 'Safety First', body: 'We take care with every installation, repair and maintenance task.' },
    { icon: '⏱️', title: 'On Time', body: 'We discuss availability and agree on a suitable visit time before work begins.' },
    { icon: '🔍', title: 'Honest Diagnosis', body: 'We find the real cause of the problem and explain your options before any work begins.' },
    { icon: '🤝', title: 'One Point of Contact', body: 'Track your request and chat with us directly in the app — no call-centre runaround.' },
  ]
  return (
    <section style={{ padding: '32px 20px 8px' }}>
      <h2 style={{ fontSize: 20, marginBottom: 4 }}>Why Choose B.O Electrical Solutions?</h2>
      <p style={{ color: 'var(--text-body)', fontSize: 14, marginBottom: 18 }}>Thoughtful service, clear communication and safety-conscious work at every stage.</p>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 12 }}>
        {reasons.map((r) => (
          <Card key={r.title} style={{ padding: 18 }}>
            <div style={{ fontSize: 26, marginBottom: 10 }}>{r.icon}</div>
            <div style={{ fontWeight: 700, fontSize: 14, marginBottom: 6, fontFamily: 'Space Grotesk' }}>{r.title}</div>
            <p style={{ fontSize: 13, color: 'var(--text-body)', lineHeight: 1.45 }}>{r.body}</p>
          </Card>
        ))}
      </div>
    </section>
  )
}

function EmergencyBanner({ go }: { go: (tab: string) => void }) {
  return (
    <section style={{ padding: '32px 20px 8px' }}>
      <div style={{ background: 'linear-gradient(135deg, var(--navy-900), var(--navy-700))', borderRadius: 'var(--radius-lg)', padding: 24, color: '#fff', display: 'flex', flexDirection: 'column', gap: 14, boxShadow: 'var(--shadow-raised)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div style={{ width: 44, height: 44, borderRadius: 12, background: 'rgba(220,38,38,0.2)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 22 }}>🚨</div>
          <div>
            <div style={{ fontFamily: 'Space Grotesk', fontWeight: 700, fontSize: 17 }}>Electrical issue that needs urgent attention?</div>
            <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.7)' }}>Speak to our team about the next available support.</div>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 12 }}>
          <ActionButton variant="danger" full onClick={() => { window.location.href = 'tel:+254713616932' }}>Call B.O Electrical</ActionButton>
          <ActionButton variant="ghost" onClick={() => go('track')}>Track a Request</ActionButton>
        </div>
      </div>
    </section>
  )
}

function ContactSection() {
  return (
    <section style={{ padding: '32px 20px 8px' }}>
      <h2 style={{ fontSize: 20, marginBottom: 6 }}>Talk to Our Team</h2>
      <p style={{ color: "var(--text-body)", fontSize: 13, marginBottom: 16 }}>Have a question before booking? We are happy to hear from you.</p>
      <Card>
        <div style={{ display: 'grid', gap: 14, fontSize: 14 }}>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
            <span>📞</span>
            <a href="tel:+254713616932" style={{ fontWeight: 600 }}>+254 713 616 932</a>
          </div>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
            <span>💬</span>
            <a href="https://wa.me/254713616932" target="_blank" rel="noreferrer" style={{ fontWeight: 600 }}>WhatsApp Us</a>
          </div>
          <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
            <span>📍</span>
            <span style={{ color: 'var(--text-body)' }}>Mobile service across Mombasa and nearby areas. Contact us to confirm coverage.</span>
          </div>
          <div style={{ display: 'flex', gap: 12, paddingTop: 6, borderTop: '1px solid var(--neutral-200)' }}>
            <a href="https://www.instagram.com/b.o_electrical_solutions/" target="_blank" rel="noreferrer" style={{ fontSize: 13, fontWeight: 600 }}>Instagram</a>
            <a href="https://www.tiktok.com/@b.o_electrical_solutions" target="_blank" rel="noreferrer" style={{ fontSize: 13, fontWeight: 600 }}>TikTok</a>
          </div>
        </div>
      </Card>
    </section>
  )
}
