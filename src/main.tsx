import { Component, StrictMode, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import './styles/global.css'
import 'leaflet/dist/leaflet.css'

class AppErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error: Error) {
    console.error('B.O Electrical app failed to render:', error)
  }

  render() {
    if (this.state.failed) {
      return (
        <main style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24, background: '#081426', color: '#fff', textAlign: 'center', fontFamily: 'system-ui, sans-serif' }}>
          <section style={{ maxWidth: 360 }}>
            <div style={{ fontSize: 42, fontWeight: 800, color: '#dfbd68' }}>B.O</div>
            <h1 style={{ fontSize: 22, margin: '16px 0 8px' }}>The app could not finish loading</h1>
            <p style={{ color: '#cbd5e1', fontSize: 14, lineHeight: 1.6 }}>Your saved service details have not been deleted. Reload the app to try again.</p>
            <button type="button" onClick={() => window.location.reload()} style={{ marginTop: 20, border: 0, borderRadius: 10, padding: '12px 22px', background: '#dfbd68', color: '#081426', fontWeight: 700 }}>Reload app</button>
          </section>
        </main>
      )
    }
    return this.props.children
  }
}

const rootElement = document.getElementById('root')
if (!rootElement) throw new Error('App root element is missing')
const root = createRoot(rootElement)

async function startApp() {
  try {
    // Load App dynamically so module-initialization failures (including missing
    // public build configuration) can be shown as a recoverable screen.
    const { default: App } = await import('./App')
    root.render(
      <StrictMode>
        <AppErrorBoundary>
          <App />
        </AppErrorBoundary>
      </StrictMode>,
    )
  } catch (error) {
    console.error('B.O Electrical app startup failed:', error)
    root.render(
      <StrictMode>
        <AppErrorBoundary>
          <StartupFailure />
        </AppErrorBoundary>
      </StrictMode>,
    )
  }
}

function StartupFailure() {
  return (
    <main style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', padding: 24, background: '#081426', color: '#fff', textAlign: 'center', fontFamily: 'system-ui, sans-serif' }}>
      <section style={{ maxWidth: 360 }}>
        <div style={{ fontSize: 42, fontWeight: 800, color: '#dfbd68' }}>B.O</div>
        <h1 style={{ fontSize: 22, margin: '16px 0 8px' }}>B.O Electrical could not start</h1>
        <p style={{ color: '#cbd5e1', fontSize: 14, lineHeight: 1.6 }}>Check your internet connection and try again. Your saved service details remain on this device.</p>
        <button type="button" onClick={() => window.location.reload()} style={{ marginTop: 20, border: 0, borderRadius: 10, padding: '12px 22px', background: '#dfbd68', color: '#081426', fontWeight: 700 }}>Try again</button>
      </section>
    </main>
  )
}

void startApp()
