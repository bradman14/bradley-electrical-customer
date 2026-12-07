import { uploadRequestPhotos } from './customer-api'

const TOKEN_KEY = 'bo_access_token'
const REQUEST_KEY = 'bo_request_id'
const REFERENCE_KEY = 'bo_reference'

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

export async function uploadPhotos(
  requestId: string,
  token: string,
  files: File[],
  turnstileToken: string,
): Promise<string[]> {
  if (!token) throw new Error('Your request session has expired. Please submit the request again.')
  if (!turnstileToken) throw new Error('Complete the photo security check before uploading.')
  return uploadRequestPhotos(requestId, token, files, turnstileToken)
}
