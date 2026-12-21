import { useEffect, useRef, useState } from 'react'
import { ActionButton } from '../components/ActionButton'
import { Card, Screen } from '../components/layout'
import { Spinner, StatusPill } from '../components/ui'
import { STATUS_STAGES } from '../lib/services'
import { getStatusStageIndex, normalizeStatus } from '../lib/status'
import { getStoredToken, getStoredRequest, clearStoredRequest } from '../lib/session'
import { supabase } from '../lib/supabase'

type RequestRow = {
  id: string
  reference: string
  service: string
  status: string | null
  electrician_name: string | null
  created_at: string
  latitude: number | null
  longitude: number | null
}

export function Track({ go }: { go: (tab: string) => void }) {
  const stored = getStoredRequest()
  const token = getStoredToken()
  const requestId = stored?.id ?? null
  const [request, setRequest] = useState<RequestRow | null>(null)
  const [loading, setLoading] = useState(Boolean(requestId && token))
  const [notFound, setNotFound] = useState(!requestId || !token)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    if (!requestId || !token) {
      setLoading(false)
      setNotFound(true)
      setLoadError(null)
      return
    }
    let active = true
    setLoading(true)
    setLoadError(null)
    setNotFound(false)
    ;(async () => {
      const { data, error } = await supabase
        .from('service_requests')
                .select('id, reference, service, status, electrician_name, created_at, latitude, longitude')
        .eq('id', requestId)
        .maybeSingle()
      if (!active) return
      if (error) {
        setLoadError('We could not load this request right now. Check your connection and try again.')
      } else if (!data) {
        setRequest(null)
        setNotFound(true)
      } else {
        setRequest(data as RequestRow)
      }
      setLoading(false)
    })()
    return () => { active = false }
  }, [requestId, token, reloadKey])

  // Refresh request status and assignment periodically. Customer access is
  // token-scoped through PostgREST; polling avoids unauthorised Realtime feeds.
  const activeRequestId = request?.id
  useEffect(() => {
    if (!activeRequestId) return
    let active = true
    const refresh = async () => {
      if (document.visibilityState !== 'visible') return
      const { data, error } = await supabase
        .from('service_requests')
                .select('id, reference, service, status, electrician_name, created_at, latitude, longitude')
        .eq('id', activeRequestId)
        .maybeSingle()
      if (!active || error || !data) return
      setRequest(data as RequestRow)
    }
    const timer = window.setInterval(() => { void refresh() }, 20000)
    return () => { active = false; window.clearInterval(timer) }
  }, [activeRequestId])

  if (loading) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', paddingTop: 120 }}>
        <Spinner size={32} />
      </div>
    )
  }

  if (loadError) {
    return (
      <Screen>
        <div style={{ padding: '60px 24px', textAlign: 'center', animation: 'bo-fade-up 0.35s ease both' }}>
          <div style={{ fontSize: 48, marginBottom: 16 }}>⚡</div>
          <h2 style={{ fontSize: 22, marginBottom: 8 }}>Couldn’t Load Request</h2>
          <p style={{ color: 'var(--text-body)', fontSize: 14, marginBottom: 24 }}>{loadError}</p>
          <ActionButton onClick={() => setReloadKey((key) => key + 1)}>Try Again</ActionButton>
        </div>
      </Screen>
    )
  }

  if (notFound || !request) {
    return (
      <Screen>
        <EmptyTrack go={go} />
      </Screen>
    )
  }

  const normalizedRequestStatus = normalizeStatus(request.status)
  const isCompleted = normalizedRequestStatus === 'completed' || normalizedRequestStatus === 'cancelled'

  return (
    <Screen>
      <div style={{ padding: '24px 20px 8px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <div>
          <h1 style={{ fontSize: 26 }}>Track Request</h1>
          <p style={{ color: 'var(--text-body)', fontSize: 14, marginTop: 4 }}>
            Reference <strong style={{ fontFamily: 'Space Grotesk', letterSpacing: '0.04em' }}>{request.reference}</strong>
          </p>
        </div>
        {isCompleted && (
          <ActionButton variant="ghost" size="sm" onClick={() => { clearStoredRequest(); setRequest(null); setNotFound(true); setLoadError(null) }}>
            New Request
          </ActionButton>
        )}
      </div>

      <div style={{ padding: '16px 20px', display: 'grid', gap: 16 }}>
        <Card>
          <StatusTimeline status={request.status} />
        </Card>

        <Card>
          <div style={{ display: 'grid', gap: 12, fontSize: 14 }}>
            <Row label="Service Requested" value={request.service} />
            <Row label="Submitted" value={new Date(request.created_at).toLocaleString()} />
            {request.electrician_name && <Row label="Assigned Electrician" value={request.electrician_name} />}
          </div>
        </Card>

        <div style={{ padding: '0 2px' }}><p style={{ color: 'var(--text-body)', fontSize: 12, lineHeight: 1.5 }}>Your request status refreshes automatically. Electrician location appears here only when the assigned team member enables live sharing.</p></div>
        <LiveMapCard request={request} />

        <Card>
          <div style={{ fontWeight: 700, fontFamily: 'Space Grotesk', fontSize: 15, marginBottom: 10 }}>Need to talk to us?</div>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <ActionButton size="sm" onClick={() => go('messages')}>Open Messages</ActionButton>
            <ActionButton variant="outline" size="sm" onClick={() => { window.location.href = 'tel:+254713616932' }}>Call Office</ActionButton>
          </div>
        </Card>
      </div>
    </Screen>
  )
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 16 }}>
      <span style={{ color: 'var(--text-body)' }}>{label}</span>
      <span style={{ fontWeight: 600, textAlign: 'right' }}>{value}</span>
    </div>
  )
}

function EmptyTrack({ go }: { go: (tab: string) => void }) {
  return (
    <div style={{ padding: '60px 24px', textAlign: 'center', animation: 'bo-fade-up 0.35s ease both' }}>
      <div style={{ fontSize: 48, marginBottom: 16 }}>📋</div>
      <h2 style={{ fontSize: 22, marginBottom: 8 }}>No Request to Track Yet</h2>
      <p style={{ color: 'var(--text-body)', fontSize: 14, marginBottom: 24 }}>
        After you submit a service request, its latest status and any available live location will appear here.
      </p>
      <ActionButton onClick={() => go('book')}>Request a Service</ActionButton>
    </div>
  )
}

const STATUS_TONE: Record<string, 'success' | 'warning' | 'info' | 'error'> = {
  received: 'info',
  review: 'warning',
  assigned: 'info',
  on_the_way: 'info',
  in_progress: 'warning',
  completed: 'success',
  cancelled: 'error',
  rejected: 'error',
}

function StatusTimeline({ status }: { status: string | null }) {
  if (status === 'rejected') {
    return (
      <div style={{ textAlign: 'center', padding: '16px 0' }}>
        <StatusPill tone="error">Request Declined</StatusPill>
        <p style={{ fontSize: 13, color: 'var(--text-body)', marginTop: 10 }}>
          Our team could not accept this request. Please contact us if you would like help with another booking.
        </p>
      </div>
    )
  }
  if (status === 'cancelled') {
    return (
      <div style={{ textAlign: 'center', padding: '16px 0' }}>
        <StatusPill tone="error">Request Cancelled</StatusPill>
        <p style={{ fontSize: 13, color: 'var(--text-body)', marginTop: 10 }}>
          This request is marked as cancelled. Contact our team if you need help with a new booking.
        </p>
      </div>
    )
  }
  const normalizedStatus = normalizeStatus(status)
  const currentIndex = getStatusStageIndex(status)
  if (currentIndex < 0) {
    return (
      <div role="status" style={{ textAlign: 'center', padding: '16px 0' }}>
        <StatusPill tone="info">Status Unavailable</StatusPill>
        <p style={{ fontSize: 13, color: 'var(--text-body)', marginTop: 10 }}>
          We could not display the current stage. Please check again later or contact our team.
        </p>
      </div>
    )
  }
  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 18 }}>
        <StatusPill tone={normalizedStatus ? STATUS_TONE[normalizedStatus] ?? 'info' : 'info'}>{STATUS_STAGES[currentIndex]?.label}</StatusPill>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 0 }}>
        {STATUS_STAGES.map((stage, i) => {
          const done = i <= currentIndex
          const isCurrent = i === currentIndex
          return (
            <div key={stage.key} style={{ display: 'flex', gap: 14, position: 'relative', paddingBottom: i === STATUS_STAGES.length - 1 ? 0 : 24 }}>
              {i < STATUS_STAGES.length - 1 && (
                <div
                  style={{
                    position: 'absolute',
                    left: 11,
                    top: 24,
                    bottom: 0,
                    width: 2,
                    background: i < currentIndex ? 'var(--blue-500)' : 'var(--neutral-200)',
                  }}
                />
              )}
              <div
                style={{
                  width: 24,
                  height: 24,
                  borderRadius: 999,
                  flexShrink: 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 11,
                  fontWeight: 700,
                  color: '#fff',
                  background: done ? 'var(--blue-500)' : 'var(--neutral-200)',
                  animation: isCurrent ? 'bo-pulse-ring 1.5s ease infinite' : undefined,
                }}
              >
                {done ? '✓' : i + 1}
              </div>
              <div style={{ paddingTop: 2 }}>
                <div style={{ fontSize: 14, fontWeight: isCurrent ? 700 : 500, color: isCurrent ? 'var(--navy-900)' : done ? 'var(--neutral-600)' : 'var(--neutral-400)' }}>
                  {stage.label}
                </div>
              </div>
            </div>
          )
        })}
      </div>
    </div>
  )
}

type LatLng = { lat: number; lng: number }

function LiveMapCard({ request }: { request: RequestRow }) {
  const [electricianPos, setElectricianPos] = useState<LatLng | null>(null)
  const [sharing, setSharing] = useState(true)
  const [lastUpdate, setLastUpdate] = useState<string | null>(null)
  const [mapError, setMapError] = useState(false)

  useEffect(() => {
    let timer: ReturnType<typeof setInterval> | null = null

    async function fetchLocation() {
      const { data, error } = await supabase
        .from('electrician_locations')
        .select('lat, lng, sharing_enabled, updated_at')
        .eq('request_id', request.id)
        .eq('sharing_enabled', true)
        .maybeSingle()
      if (error) {
        setMapError(true)
        return
      }
      if (data) {
        setElectricianPos({ lat: data.lat, lng: data.lng })
        setSharing(data.sharing_enabled)
        setLastUpdate(new Date(data.updated_at).toLocaleTimeString())
      } else {
        setElectricianPos(null)
        setSharing(true)
      }
      setMapError(false)
    }

    void fetchLocation()
    timer = window.setInterval(() => { if (document.visibilityState === 'visible') void fetchLocation() }, 20000)

    return () => {
      if (timer) clearInterval(timer)
    }
  }, [request.id])

  const hasFix = sharing && electricianPos !== null

  return (
    <Card style={{ padding: 0, overflow: 'hidden' }}>
      <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--neutral-200)', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ fontWeight: 700, fontFamily: 'Space Grotesk', fontSize: 15 }}>Electrician Location</div>
        {hasFix && <StatusPill tone="success">Live</StatusPill>}
      </div>
      <div style={{ position: 'relative', height: 260 }}>
        {hasFix && electricianPos ? (
          <MiniMap
            electrician={electricianPos}
            customer={request.latitude != null && request.longitude != null ? { lat: request.latitude, lng: request.longitude } : null}
          />
        ) : (
          <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: 10, padding: 24, textAlign: 'center', background: 'var(--neutral-100)' }}>
            <div style={{ fontSize: 32 }}>📍</div>
            <p style={{ fontSize: 14, color: 'var(--text-body)', lineHeight: 1.5 }}>
              {mapError
                ? 'We could not load location sharing right now. Please try again shortly.'
                : sharing
                  ? 'Live location will appear here after an electrician is assigned and starts sharing their location.'
                  : 'Location sharing is currently paused. You can still contact our team through Messages.'}
            </p>
          </div>
        )}
      </div>
      {hasFix && lastUpdate && (
        <div style={{ padding: '10px 20px 14px', fontSize: 12, color: 'var(--text-body)' }}>
          Last location update: {lastUpdate}
          {request.latitude != null && electricianPos && (
            <> · Distance: ~{haversineKm(request.latitude, request.longitude!, electricianPos.lat, electricianPos.lng).toFixed(1)} km away</>
          )}
        </div>
      )}
    </Card>
  )
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371
  const dLat = ((lat2 - lat1) * Math.PI) / 180
  const dLng = ((lng2 - lng1) * Math.PI) / 180
  const a =
    Math.sin(dLat / 2) ** 2 + Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(a))
}

function MiniMap({ electrician, customer }: { electrician: LatLng; customer: LatLng | null }) {
  const [mapReady, setMapReady] = useState(false)
  const mapRef = useRef<import('leaflet').Map | null>(null)
  const layerRef = useRef<import('leaflet').CircleMarker[]>([])
  const customerRef = useRef<LatLng | null>(customer)
  customerRef.current = customer

  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const L = await import('leaflet')
      const el = document.getElementById('bo-map')
      if (!el || cancelled) return
      const bounds: [number, number][] = [[electrician.lat, electrician.lng]]
      if (customer) bounds.push([customer.lat, customer.lng])
      const map = L.map(el, { zoomControl: false })
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19,
        attribution: '&copy; OpenStreetMap contributors',
      }).addTo(map)
      if (customer) {
        map.fitBounds(L.latLngBounds(bounds).pad(0.35))
      } else {
        map.setView([electrician.lat, electrician.lng], 15)
      }
      mapRef.current = map
      setMapReady(true)
    })()
    return () => {
      cancelled = true
      mapRef.current?.remove()
      mapRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!mapReady) return
    ;(async () => {
      const L = await import('leaflet')
      const map = mapRef.current
      if (!map) return
      layerRef.current.forEach((l) => l.remove())
      layerRef.current = []
      const eMarker = L.circleMarker([electrician.lat, electrician.lng], { radius: 9, color: '#2f7df6', fillColor: '#4a94ff', fillOpacity: 1, weight: 3 }).addTo(map)
      layerRef.current.push(eMarker)
      const cust = customerRef.current
      if (cust) {
        const cMarker = L.circleMarker([cust.lat, cust.lng], { radius: 8, color: '#081426', fillColor: '#22d3ee', fillOpacity: 1, weight: 3 }).addTo(map)
        layerRef.current.push(cMarker)
        map.fitBounds(L.latLngBounds([[electrician.lat, electrician.lng], [cust.lat, cust.lng]]).pad(0.35))
      }
    })()
  }, [mapReady, electrician])

  return (
    <div
      id="bo-map"
      style={{ position: 'absolute', inset: 0, opacity: mapReady ? 1 : 0, transition: 'opacity 0.4s ease' }}
    />
  )
}
