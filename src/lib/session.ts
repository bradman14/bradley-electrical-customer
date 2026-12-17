import { uploadRequestPhoto } from './customer-api'

const TOKEN_KEY = 'bo_access_token'
const REQUEST_KEY = 'bo_request_id'
const REFERENCE_KEY = 'bo_reference'
const SELECTED_SERVICE_KEY = 'bo_selected_service'

export type StoredRequest = {
  id: string
  reference: string
}

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY)
}

export function getStoredRequest(): StoredRequest | null {
  const id = localStorage.getItem(REQUEST_KEY)
  const reference = localStorage.getItem(REFERENCE_KEY)
  return id && reference ? { id, reference } : null
}

// Read the request and its token together so callers cannot accidentally pair
// a newly saved token with an older request ID.
export function getStoredSession(): { request: StoredRequest; token: string } | null {
  const request = getStoredRequest()
  const token = getStoredToken()
  return request && token ? { request, token } : null
}

export function storeRequest(token: string, request: StoredRequest) {
  localStorage.setItem(TOKEN_KEY, token)
  localStorage.setItem(REQUEST_KEY, request.id)
  localStorage.setItem(REFERENCE_KEY, request.reference)
}

export function clearStoredRequest() {
  localStorage.removeItem(TOKEN_KEY)
  localStorage.removeItem(REQUEST_KEY)
  localStorage.removeItem(REFERENCE_KEY)
}

export function storeSelectedService(serviceName: string) {
  localStorage.setItem(SELECTED_SERVICE_KEY, serviceName)
}

export function getSelectedService(): string | null {
  return localStorage.getItem(SELECTED_SERVICE_KEY)
}

export function consumeSelectedService(): string | null {
  const serviceName = localStorage.getItem(SELECTED_SERVICE_KEY)
  if (serviceName) localStorage.removeItem(SELECTED_SERVICE_KEY)
  return serviceName
}

export async function uploadPhotos(requestId: string, token: string, files: File[]): Promise<string[]> {
  if (!token) throw new Error('Your request session has expired. Please submit the request again.')
  const paths: string[] = []
  const failures: string[] = []
  for (const [index, file] of files.entries()) {
    try {
      paths.push(await uploadRequestPhoto(requestId, token, file))
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'Upload failed.'
      failures.push(`Photo ${index + 1}: ${reason}`)
    }
  }
  if (failures.length) {
    const uploaded = paths.length
    throw new Error(`${uploaded} of ${files.length} photo${files.length === 1 ? '' : 's'} uploaded. ${failures.join(' ')}`)
  }
  return paths
}
