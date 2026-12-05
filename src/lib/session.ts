import { useEffect, useState } from 'react'
import { supabase, SERVICE_PHOTOS_BUCKET } from './supabase'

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
  localStorage.removeItem(REQUEST_KEY)
  localStorage.removeItem(REFERENCE_KEY)
}

export async function uploadPhotos(token: string, requestId: string, files: File[]): Promise<string[]> {
  const paths: string[] = []
  for (const file of files) {
    const ext = file.name.split('.').pop()?.toLowerCase() || 'jpg'
    const path = `${requestId}/${Date.now()}-${randomToken(8)}.${ext}`
    const { error } = await supabase.storage
      .from(SERVICE_PHOTOS_BUCKET)
      .upload(path, file, { contentType: file.type || 'image/jpeg' })
    if (error) throw error
    paths.push(path)
  }
  void token
  return paths
}
