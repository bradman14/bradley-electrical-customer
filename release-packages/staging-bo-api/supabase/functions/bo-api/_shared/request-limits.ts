export const MAX_JSON_BODY_BYTES = 64 * 1024;
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
export const MAX_PHOTO_FILES = 5;
export const MAX_PHOTO_BODY_BYTES = MAX_PHOTO_BYTES * MAX_PHOTO_FILES + 64 * 1024;

export const RATE_LIMIT_SCOPES = [
  "booking_ip",
  "photo_ip",
  "access_token_ip",
  "message_ip",
  "customer_claim_ip",
  "customer_account_ip",
] as const;

export type RateLimitScope = (typeof RATE_LIMIT_SCOPES)[number];

export const ACTION_CONFIG = {
  "submit-service-request": {
    scope: "booking_ip",
    limit: 20,
    maxBodyBytes: MAX_JSON_BODY_BYTES,
  },
  "customer-messages": {
    scope: "message_ip",
    limit: 60,
    maxBodyBytes: MAX_JSON_BODY_BYTES,
  },
  "upload-request-photo": {
    scope: "photo_ip",
    limit: 10,
    maxBodyBytes: MAX_PHOTO_BODY_BYTES,
  },
  "issue-access-token": {
    scope: "access_token_ip",
    limit: 10,
    maxBodyBytes: MAX_JSON_BODY_BYTES,
  },
  "claim-customer-request": {
    scope: "customer_claim_ip",
    limit: 20,
    maxBodyBytes: MAX_JSON_BODY_BYTES,
  },
  "customer-account": {
    scope: "customer_account_ip",
    limit: 60,
    maxBodyBytes: MAX_JSON_BODY_BYTES,
  },
} as const satisfies Record<
  string,
  {
    scope: RateLimitScope;
    limit: number;
    maxBodyBytes: number;
  }
>;

export type CustomerAction = keyof typeof ACTION_CONFIG;

export function isCustomerAction(value: string): value is CustomerAction {
  return Object.prototype.hasOwnProperty.call(ACTION_CONFIG, value);
}

export function getActionConfig(action: string) {
  return isCustomerAction(action) ? ACTION_CONFIG[action] : null;
}

export type RequestBodyErrorCode =
  | "too_large"
  | "invalid_content_length"
  | "read_failed";

export class RequestBodyError extends Error {
  readonly code: RequestBodyErrorCode;

  constructor(code: RequestBodyErrorCode) {
    super(code);
    this.name = "RequestBodyError";
    this.code = code;
  }
}

function parseDeclaredContentLength(request: Request): number | null {
  const raw = request.headers.get("Content-Length");
  if (raw === null) return null;

  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    throw new RequestBodyError("invalid_content_length");
  }

  const value = Number(trimmed);
  if (!Number.isSafeInteger(value)) {
    throw new RequestBodyError("invalid_content_length");
  }

  return value;
}

export async function readLimitedBody(
  request: Request,
  maxBytes: number,
): Promise<ArrayBuffer> {
  if (!Number.isSafeInteger(maxBytes) || maxBytes < 0) {
    throw new TypeError("Invalid request body limit");
  }

  const declaredLength = parseDeclaredContentLength(request);
  if (declaredLength !== null && declaredLength > maxBytes) {
    await request.body?.cancel().catch(() => undefined);
    throw new RequestBodyError("too_large");
  }

  if (!request.body) {
    if (declaredLength !== null && declaredLength > 0) {
      throw new RequestBodyError("read_failed");
    }
    return new ArrayBuffer(0);
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;

      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new RequestBodyError("too_large");
      }

      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof RequestBodyError) throw error;
    throw new RequestBodyError("read_failed");
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // The stream may already be released after cancellation.
    }
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes.buffer;
}
