import { ActionButton } from '../components/ActionButton'
import { Card, Screen } from '../components/layout'
import { SmartImage } from '../components/ui'
import { SERVICES } from '../lib/services'

export function Home({ go }: { go: (tab: string) => void }) {
  return (
    <Screen>
      <Hero go={go} />
      <ServicePromise />
      <HowItWorks go={go} />
      <EmergencyBanner go={go} />
      <ContactSection />
    </Screen>
  )
}

function Hero({ go }: { go: (tab: string) => void }) {
  return (
    <section style={{ position: 'relative', overflow: 'hidden', minHeight: 440, display: 'flex', flexDirection: 'column', justifyContent: 'flex-end' }}>
      <SmartImage
        src={SERVICES[0].image}
        alt="Electrical installation work"
        priority
        style={{ position: 'absolute', inset: 0, height: '100%' }}
      />
      <div style={{ position: 'absolute', inset: 0, background: 'linear-gradient(180deg, rgba(8,20,38,0.55) 0%, rgba(8,20,38,0.75) 60%, rgba(8,20,38,0.95) 100%)' }} />
      <div style={{ position: 'relative', padding: '140px 20px 32px', color: '#fff' }}>
        <div style={{ fontSize: 12, fontWeight: 600, letterSpacing: '0.18em', color: 'var(--bo-gold-light, #f0d982)', marginBottom: 10 }}>POWERING THE NEXT GENERATION</div>
        <h1 style={{ fontSize: 32, marginBottom: 12, maxWidth: 320 }}>Electrical solutions. Done with care.</h1>
        <p style={{ color: 'rgba(255,255,255,0.8)', fontSize: 15, marginBottom: 24, maxWidth: 340 }}>
          Installations, repairs, maintenance, solar and security solutions for homes and businesses across Mombasa.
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
      aria-label="B.O Electrical Solutions"
      style={{
        width: size,
        height: size,
        position: 'relative',
        borderRadius: size / 3.2,
        background: 'linear-gradient(145deg, #193858 0%, #081426 78%)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontFamily: 'Space Grotesk',
        fontWeight: 700,
        fontSize: size / 2.65,
        letterSpacing: '-0.09em',
        color: '#f7f3e8',
        border: '1px solid rgba(223,189,104,.85)',
        boxShadow: '0 4px 14px rgba(8,20,38,.35), inset 0 0 0 2px rgba(255,255,255,.035)',
        flexShrink: 0,
      }}
    >
      B<span style={{ color: '#dfbd68' }}>.</span>O
      <span aria-hidden="true" style={{ position: 'absolute', right: size * .13, top: size * .1, width: size * .1, height: size * .25, background: 'linear-gradient(180deg,#fff0b5,#c99d3b)', clipPath: 'polygon(55% 0,100% 0,69% 43%,100% 43%,17% 100%,39% 56%,0 56%)' }} />
    </div>
  )
}

function ServicePromise() {
  const items = [
    { mark: '01', title: 'Mombasa-based', detail: 'Mobile service' },
    { mark: '02', title: 'Clear next steps', detail: 'We review before confirming' },
    { mark: '03', title: 'Stay informed', detail: 'Track your request' },
  ]
  return (
    <section className="service-promise" aria-label="What to expect from B.O Electrical">
      {items.map((item) => (
        <div className="service-promise-item" key={item.mark}>
          <span className="service-promise-mark">{item.mark}</span>
          <span className="service-promise-copy"><strong>{item.title}</strong><small>{item.detail}</small></span>
        </div>
      ))}
    </section>
  )
}

function HowItWorks({ go }: { go: (tab: string) => void }) {
  const steps = [
    { number: '01', title: 'Tell us what you need', body: 'Choose a service, describe the issue and share your location.' },
    { number: '02', title: 'We review your request', body: 'Our team checks the details and contacts you to discuss availability.' },
    { number: '03', title: 'Agree on the next step', body: 'We confirm the visit, explain the work and keep you updated.' },
  ]
  return (
    <section style={{ padding: '30px 20px 8px' }}>
      <div style={{ marginBottom: 16 }}>
        <div className="bo-section-kicker">THE PROCESS</div>
        <h2 style={{ fontSize: 20, marginBottom: 5 }}>Getting help is straightforward</h2>
        <p style={{ color: 'var(--text-body)', fontSize: 13 }}>From your first request to the agreed service visit.</p>
      </div>
      <div style={{ display: 'grid', gap: 10 }}>
        {steps.map((step) => (
          <div key={step.number} className="bo-process-step">
            <div className="bo-process-number">{step.number}</div>
            <div>
              <div className="bo-process-title">{step.title}</div>
              <p style={{ color: 'var(--text-body)', fontSize: 13, lineHeight: 1.5 }}>{step.body}</p>
            </div>
          </div>
        ))}
      </div>
      <div style={{ marginTop: 14 }}>
        <ActionButton full onClick={() => go('book')}>Start a Service Request <span aria-hidden="true">→</span></ActionButton>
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
