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
      <Testimonials />
      <EmergencyBanner go={go} />
      <ContactSection />
    </Screen>
  )
}

function Hero({ go }: { go: (tab: string) => void }) {
  return (
    <section style={{ position: 'relative', overflow: 'hidden', minHeight: 480, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end' }}>
      <SmartImage
        src="https://images.pexels.com/photos/18332045/pexels-photo-18332045.jpeg?auto=compress&cs=tinysrgb&h=650&w=940"
        alt="Power lines at sunset"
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
        <h1 style={{ fontSize: 32, marginBottom: 12, maxWidth: 320 }}>Welcome — Professional Electrical Solutions You Can Trust.</h1>
        <p style={{ color: 'rgba(255,255,255,0.8)', fontSize: 15, marginBottom: 24, maxWidth: 340 }}>
          Installations, maintenance, solar and security — handled by qualified professionals.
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

function QuickCategories({ openService }: { openService: (id: string) => void }) {
  const icons = ['⚡', '🔌', '☀️', '📷', '🛡️', '🚨']
  const quick = SERVICES.slice(0, 6)
  return (
    <section style={{ padding: '28px 20px 8px' }}>
      <h2 style={{ fontSize: 20, marginBottom: 16 }}>Quick Service Categories</h2>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(140px, 1fr))', gap: 12 }}>
        {quick.map((s, i) => (
          <Card
            key={s.id}
            onClick={() => openService(s.id)}
            style={{ cursor: 'pointer', textAlign: 'center', padding: 16, transition: 'transform 0.15s ease' }}
          >
            <div style={{ fontSize: 28, marginBottom: 8 }}>{icons[i]}</div>
            <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--navy-800)' }}>{s.name}</div>
          </Card>
        ))}
      </div>
    </section>
  )
}

function WhyChoose() {
  const reasons = [
    { icon: '🛡️', title: 'Safety First', body: 'Every job is done to code, tested and certified — never rushed, never compromised.' },
    { icon: '⏱️', title: 'On Time', body: 'We respect your schedule and arrive when we say we will, with the right tools on hand.' },
    { icon: '🔍', title: 'Honest Diagnosis', body: 'We find the real cause of the problem and explain your options before any work begins.' },
    { icon: '🤝', title: 'One Point of Contact', body: 'Track your request and chat with us directly in the app — no call-centre runaround.' },
  ]
  return (
    <section style={{ padding: '32px 20px 8px' }}>
      <h2 style={{ fontSize: 20, marginBottom: 4 }}>Why Choose B.O Electrical Solutions?</h2>
      <p style={{ color: 'var(--text-body)', fontSize: 14, marginBottom: 18 }}>Because your power and safety deserve more than a quick fix.</p>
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

function Testimonials() {
  const testimonials = [
    { quote: 'Fast, professional and tidy. The fault was found and fixed the same afternoon.', name: 'Thabo M.' },
    { quote: 'Our solar backup was installed neatly and everything was explained clearly.', name: 'Lerato K.' },
    { quote: 'Reliable service from the first call — we use B.O for all our maintenance now.', name: 'Daniel V.' },
  ]
  return (
    <section style={{ padding: '32px 20px 8px' }}>
      <h2 style={{ fontSize: 20, marginBottom: 18 }}>What Our Customers Say</h2>
      <div style={{ display: 'grid', gap: 12 }}>
        {testimonials.map((t) => (
          <Card key={t.name} style={{ borderLeft: '3px solid var(--blue-500)' }}>
            <p style={{ fontSize: 14, lineHeight: 1.55, marginBottom: 10 }}>"{t.quote}"</p>
            <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--blue-500)' }}>— {t.name}</div>
          </Card>
        ))}
      </div>
    </section>
  )
}

function EmergencyBanner({ go }: { go: (tab: string) => void }) {
  return (
    <section style={{ padding: '32px 20px 8px' }}>
      <div
        style={{
          background: 'linear-gradient(135deg, var(--navy-900), var(--navy-700))',
          borderRadius: 'var(--radius-lg)',
          padding: 24,
          color: '#fff',
          display: 'flex',
          flexDirection: 'column',
          gap: 14,
          boxShadow: 'var(--shadow-raised)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div style={{ width: 44, height: 44, borderRadius: 12, background: 'rgba(220,38,38,0.2)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 22 }}>
            🚨
          </div>
          <div>
            <div style={{ fontFamily: 'Space Grotesk', fontWeight: 700, fontSize: 17 }}>Emergency? We are ready.</div>
            <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.7)' }}>Call us now for urgent electrical faults.</div>
          </div>
        </div>
        <div style={{ display: 'flex', gap: 12 }}>
          <ActionButton variant="danger" full onClick={() => { window.location.href = 'tel:+27110000000' }}>
            Call Emergency Line
          </ActionButton>
          <ActionButton variant="ghost" onClick={() => go('track')}>Track a Request</ActionButton>
        </div>
      </div>
    </section>
  )
}

function ContactSection() {
  return (
    <section style={{ padding: '32px 20px 8px' }}>
      <h2 style={{ fontSize: 20, marginBottom: 18 }}>Get In Touch</h2>
      <Card>
        <div style={{ display: 'grid', gap: 14, fontSize: 14 }}>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
            <span>📞</span>
            <a href="tel:+27110000000" style={{ fontWeight: 600 }}>+27 11 000 0000</a>
          </div>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
            <span>💬</span>
            <a href="https://wa.me/27110000000" target="_blank" rel="noreferrer" style={{ fontWeight: 600 }}>WhatsApp Us</a>
          </div>
          <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
            <span>✉️</span>
            <a href="mailto:info@boelectrical.co.za" style={{ fontWeight: 600 }}>info@boelectrical.co.za</a>
          </div>
          <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}>
            <span>📍</span>
            <span style={{ color: 'var(--text-body)' }}>Serving greater Gauteng and surrounding areas.</span>
          </div>
          <div style={{ display: 'flex', gap: 12, paddingTop: 6, borderTop: '1px solid var(--neutral-200)' }}>
            {['Facebook', 'Instagram', 'LinkedIn'].map((s) => (
              <a key={s} href="#" style={{ fontSize: 13, fontWeight: 600 }}>{s}</a>
            ))}
          </div>
        </div>
      </Card>
    </section>
  )
}
