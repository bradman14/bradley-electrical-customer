import { uploadRequestPhoto } from './customer-api'

const TOKEN_KEY = 'bo_access_token'
const REQUEST_KEY = 'bo_request_id'
const REFERENCE_KEY = 'bo_reference'

function randomToken(length: number): string {
  const bytes = new Uint8Array(length)
  crypto.getRandomValues(bytes)
  let out = ''
  for (let i = 0; i < length; i++) {
    out += 'abcdefghijklmnopqrstuvwxyz0123456789'[bytes[i] % 36]
  }
  return out
}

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

export async function uploadPhotos(requestId: string, files: File[]): Promise<string[]> {
  const token = getStoredToken()
  if (!token) throw new Error('Your request session has expired. Please submit the request again.')
  const paths: string[] = []
  for (const file of files) {
    paths.push(await uploadRequestPhoto(requestId, token, file))
  }
  return paths
}
