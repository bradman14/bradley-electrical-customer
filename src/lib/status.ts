import type { StatusKey } from './services'

export function normalizeStatus(status: StatusKey | string): StatusKey {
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
      return status as StatusKey
  }
}
