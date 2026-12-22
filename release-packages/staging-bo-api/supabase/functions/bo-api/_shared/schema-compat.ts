type JsonObject = Record<string, unknown>

export const CUSTOMER_ACCOUNT_REQUEST_SELECT =
  'id, reference, service, status, created_at, location, customer_name, phone'

function firstDefined(
  fields: JsonObject,
  canonical: string,
  legacy: string,
): unknown {
  return fields[canonical] !== undefined
    ? fields[canonical]
    : fields[legacy]
}

export type NormalizedBookingFields = {
  phone: string
  problem: string | null
  latitude: unknown
  longitude: unknown
}

export function parseBookingFields(
  fields: JsonObject,
): NormalizedBookingFields {
  const phoneValue = firstDefined(
    fields,
    'phone',
    'customer_phone',
  )
  const problemValue = firstDefined(
    fields,
    'problem',
    'description',
  )

  return {
    phone:
      typeof phoneValue === 'string'
        ? phoneValue.trim()
        : '',
    problem:
      typeof problemValue === 'string'
        ? problemValue.trim()
        : null,
    latitude: firstDefined(
      fields,
      'latitude',
      'customer_lat',
    ),
    longitude: firstDefined(
      fields,
      'longitude',
      'customer_lng',
    ),
  }
}

export function mapCustomerAccountRequest(
  row: JsonObject,
): JsonObject {
  const phoneValue =
    row.phone !== undefined
      ? row.phone
      : row.customer_phone

  const phone =
    typeof phoneValue === 'string'
      ? phoneValue
      : null

  return {
    ...row,
    phone,
    // Older cached customer-app builds still read this alias.
    customer_phone: phone,
  }
}
