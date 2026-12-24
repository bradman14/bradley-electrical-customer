import type { CreateServiceRequestFields } from './customer-api'
import type { StoredRequest } from './session'

export type BookingFormInput = {
  name: string
  phone: string
  service: string
  propertyType: string
  location: string
  landmark: string
  description: string
  appointmentDate: string
  appointmentTime: string
  gps: { lat: number; lng: number } | null
}

export type PreparedBookingFields =
  | { ok: true; fields: CreateServiceRequestFields }
  | { ok: false; error: string }

export function normalizeKenyanPhone(value: string): string {
  const digits = value.replace(/\D/g, '')
  return digits.startsWith('254')
    ? digits
    : digits.startsWith('0')
      ? `254${digits.slice(1)}`
      : digits
}

export function composeBookingLocation(location: string, landmark: string): string {
  const trimmedLocation = location.trim()
  const trimmedLandmark = landmark.trim()
  return trimmedLandmark
    ? `${trimmedLocation} (Near: ${trimmedLandmark})`
    : trimmedLocation
}

// Keeps client-side booking validation aligned with bo-api's submit-service-request
// contract so values that the server rejects are caught before consuming Turnstile.
export function prepareBookingFields(input: BookingFormInput): PreparedBookingFields {
  const customerName = input.name.trim()
  const phone = normalizeKenyanPhone(input.phone)
  const location = composeBookingLocation(input.location, input.landmark)
  const problem = [
    input.description.trim(),
    input.appointmentDate ? `Preferred date: ${input.appointmentDate}` : '',
    input.appointmentTime ? `Preferred time: ${input.appointmentTime}` : '',
  ].filter(Boolean).join('\n') || null

  const fields: CreateServiceRequestFields = {
    customer_name: customerName,
    phone,
    service: input.service,
    property_type: input.propertyType,
    location,
    problem,
    latitude: input.gps?.lat ?? null,
    longitude: input.gps?.lng ?? null,
  }

  if (!customerName || !input.phone.trim() || !input.location.trim()) {
    return {
      ok: false,
      error: 'Please add your name, a valid phone number and your service location.',
    }
  }
  if (!/^(254)(7|1)\d{8}$/.test(phone)) {
    return {
      ok: false,
      error: 'Enter a valid Kenyan mobile number, e.g. 0713 616 932 or +254 713 616 932.',
    }
  }
  if (customerName.length < 2 || customerName.length > 100) {
    return { ok: false, error: 'Your name must contain 2 to 100 characters.' }
  }
  if (location.length < 2 || location.length > 200) {
    return { ok: false, error: 'Your location must contain 2 to 200 characters.' }
  }
  if (problem !== null && problem.length > 2000) {
    return {
      ok: false,
      error: 'The problem description must be 2,000 characters or fewer.',
    }
  }

  return { ok: true, fields }
}

export type CreatedBooking = {
  id: string
  reference: string
  access_token: string
}

export type SubmitBookingArgs = {
  fields: CreateServiceRequestFields
  photos: File[]
  bookingTurnstileToken: string
  photoTurnstileToken: string | null
}

export type SubmitBookingDependencies = {
  createRequest: (input: {
    fields: CreateServiceRequestFields
    turnstileToken: string
  }) => Promise<CreatedBooking>
  storeRequest: (token: string, request: StoredRequest) => void
  uploadPhotos: (
    requestId: string,
    token: string,
    files: File[],
    turnstileToken: string,
  ) => Promise<unknown>
}

export type SubmittedBooking = {
  id: string
  reference: string
  photoError: string | null
  sessionSaved: boolean
}

export async function submitBookingRequest(
  args: SubmitBookingArgs,
  deps: SubmitBookingDependencies,
): Promise<SubmittedBooking> {
  const created = await deps.createRequest({
    fields: args.fields,
    turnstileToken: args.bookingTurnstileToken,
  })

  let sessionSaved = true
  try {
    deps.storeRequest(created.access_token, {
      id: created.id,
      reference: created.reference,
    })
  } catch (storageError) {
    sessionSaved = false
    console.warn(
      'Customer request was saved, but the tracking session could not be stored on this device.',
      storageError,
    )
  }

  let photoError: string | null = null
  if (args.photos.length > 0 && args.photoTurnstileToken) {
    try {
      await deps.uploadPhotos(
        created.id,
        created.access_token,
        args.photos,
        args.photoTurnstileToken,
      )
    } catch (uploadError) {
      photoError = 'Photos could not be attached just now. Your service request is safely received. Please send the photos to our team on WhatsApp so we can review them.'
      console.warn('Customer request was saved, but photos could not be uploaded.', uploadError)
    }
  }

  return {
    id: created.id,
    reference: created.reference,
    photoError,
    sessionSaved,
  }
}
