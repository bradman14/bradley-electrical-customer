export function mergeMessages<T extends { id: string; created_at: string }>(...groups: T[][]): T[] {
  const byId = new Map<string, T>()
  for (const group of groups) for (const message of group) byId.set(message.id, message)
  return [...byId.values()].sort((a, b) => {
    const timeDifference = Date.parse(a.created_at) - Date.parse(b.created_at)
    return (Number.isFinite(timeDifference) ? timeDifference : a.created_at.localeCompare(b.created_at))
      || a.id.localeCompare(b.id)
  })
}
