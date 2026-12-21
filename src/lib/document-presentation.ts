export function documentReference(kind: 'quotation' | 'invoice', document: { quote_number?: string; invoice_number?: string }): string {
  return (kind === 'quotation' ? document.quote_number : document.invoice_number)?.trim() || 'Reference unavailable'
}

export function documentBalance(total: number, paid: number | undefined): number | null {
  if (paid == null || !Number.isFinite(paid) || !Number.isFinite(total)) return null
  return Math.max(0, Math.round((total - paid) * 100) / 100)
}

export function documentHistoryState(loading: boolean, failed: boolean, count: number): 'loading' | 'error' | 'empty' | 'ready' {
  if (loading) return 'loading'
  if (failed) return 'error'
  return count > 0 ? 'ready' : 'empty'
}
