import { getStatusStageIndex } from './status.ts'
import { STATUS_STAGES } from './services.ts'

export type ContactProfile = { name: string; phone: string; location: string }

export function contactProfile(value: unknown): ContactProfile {
  const fields = value && typeof value === 'object' ? value as Record<string, unknown> : {}
  const text = (key: string) => typeof fields[key] === 'string' ? fields[key].trim() : ''
  return { name: text('name'), phone: text('phone'), location: text('location') }
}

export function bookingProgress(status: unknown): number | null {
  if (status === 'cancelled' || status === 'rejected') return 0
  const index = getStatusStageIndex(status)
  return index < 0 ? null : Math.round(((index + 1) / STATUS_STAGES.length) * 100)
}

export function orderBookings<T extends { id: string; created_at: string }>(requests: T[]): T[] {
  return [...requests].sort((a, b) => {
    const difference = Date.parse(b.created_at) - Date.parse(a.created_at)
    return (Number.isFinite(difference) ? difference : 0) || a.id.localeCompare(b.id)
  })
}

export function bookingHistoryState(loading: boolean, failed: boolean, count: number): 'loading' | 'error' | 'empty' | 'ready' {
  if (loading) return 'loading'
  if (failed) return 'error'
  return count > 0 ? 'ready' : 'empty'
}
