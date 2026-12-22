export type CustomerMessage = {
  id: string
  sender: 'customer' | 'business'
  body: string
  created_at: string
}

export function mapCustomerMessage(value: unknown): CustomerMessage | null {
  if (!value || typeof value !== 'object') return null
  const row = value as Record<string, unknown>
  if (
    typeof row.id !== 'string'
    || typeof row.body !== 'string'
    || typeof row.created_at !== 'string'
    || (row.sender !== 'customer' && row.sender !== 'admin' && row.sender !== 'business')
  ) return null

  return {
    id: row.id,
    sender: row.sender === 'customer' ? 'customer' : 'business',
    body: row.body,
    created_at: row.created_at,
  }
}
