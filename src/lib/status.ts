import { STATUS_STAGES, type StatusKey } from './services.ts'

export type NormalizedStatus = Exclude<StatusKey, 'new' | 'accepted' | 'converted' | 'rejected'>

export function normalizeStatus(status: unknown): NormalizedStatus | null {
  switch (status) {
    case 'new':
      return 'received'
    case 'accepted':
      return 'review'
    case 'converted':
      return 'assigned'
    case 'rejected':
      return 'cancelled'
    default:
      if (status === 'cancelled') return 'cancelled'
      return STATUS_STAGES.find((stage) => stage.key === status)?.key ?? null
  }
}

export function getStatusStageIndex(status: unknown): number {
  const normalized = normalizeStatus(status)
  return STATUS_STAGES.findIndex((stage) => stage.key === normalized)
}
