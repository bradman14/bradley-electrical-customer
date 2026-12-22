export type ProxyNonceConsumer = (nonceHash: string) => Promise<boolean>;
export type VerifiedProxyRequest = { request: Request; clientIp: string };

export const PROXY_HEADER_NAMES = [
  "X-BO-Proxy-Time",
  "X-BO-Proxy-Nonce",
  "X-BO-Client-IP",
  "X-BO-Proxy-Signature",
] as const;

export type ProxyHeaders = {
  timestamp: string;
  nonce: string;
  clientIp: string;
  signatureHex: string;
};

export type ProxyHeaderInspection =
  | { kind: "none" }
  | { kind: "invalid" }
  | { kind: "valid"; headers: ProxyHeaders };

const TIMESTAMP_PATTERN = /^\d{10}$/;
const NONCE_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SIGNATURE_PATTERN = /^[0-9a-f]{64}$/;
const PROXY_MAX_CLOCK_SKEW_SECONDS = 60;

function isValidIpv4(value: string): boolean {
  const parts = value.split(".");
  if (parts.length !== 4) return false;
  return parts.every((part) => /^(0|[1-9]\d{0,2})$/.test(part) && Number(part) <= 255);
}

function isValidIpv6(value: string): boolean {
  if (!value.includes(":") || !/^[0-9A-Fa-f:.]+$/.test(value) || value.includes(":::")) return false;

  let working = value;
  const lastColon = working.lastIndexOf(":");
  const tail = working.slice(lastColon + 1);
  if (tail.includes(".")) {
    if (!isValidIpv4(tail)) return false;
    working = working.slice(0, lastColon + 1) + "0:0";
  }

  const parts = working.split("::");
  if (parts.length > 2) return false;
  const left = parts[0] ? parts[0].split(":") : [];
  const right = parts.length === 2 && parts[1] ? parts[1].split(":") : [];
  if (![...left, ...right].every((group) => /^[0-9A-Fa-f]{1,4}$/.test(group))) return false;
  const totalGroups = left.length + right.length;
  return parts.length === 2 ? totalGroups <= 7 : totalGroups === 8;
}

function isValidClientIp(value: string): boolean {
  if (!value || value.length > 64 || value.includes(",") || /\s/.test(value)) return false;
  return isValidIpv4(value) || isValidIpv6(value);
}

export function inspectProxyHeaders(
  request: Request,
  nowSeconds = Math.floor(Date.now() / 1000),
): ProxyHeaderInspection {
  const presentCount = PROXY_HEADER_NAMES.filter((name) => request.headers.has(name)).length;
  if (presentCount === 0) return { kind: "none" };
  if (presentCount !== PROXY_HEADER_NAMES.length) return { kind: "invalid" };

  const timestamp = request.headers.get("X-BO-Proxy-Time") ?? "";
  const nonce = request.headers.get("X-BO-Proxy-Nonce") ?? "";
  const clientIp = request.headers.get("X-BO-Client-IP") ?? "";
  const signatureHex = request.headers.get("X-BO-Proxy-Signature") ?? "";
  if (
    !TIMESTAMP_PATTERN.test(timestamp)
    || !Number.isSafeInteger(nowSeconds)
    || Math.abs(nowSeconds - Number(timestamp)) > PROXY_MAX_CLOCK_SKEW_SECONDS
    || !NONCE_PATTERN.test(nonce)
    || !isValidClientIp(clientIp)
    || !SIGNATURE_PATTERN.test(signatureHex)
  ) {
    return { kind: "invalid" };
  }

  return { kind: "valid", headers: { timestamp, nonce, clientIp, signatureHex } };
}

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function importHmacKey(secret: string, usage: KeyUsage[]): Promise<CryptoKey> {
  if (secret.length < 32) throw new Error("Proxy signing is not configured");
  return crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, usage);
}

export async function sha256Hex(input: ArrayBuffer | Uint8Array): Promise<string> {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  const data = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(data).set(bytes);
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", data)));
}

export function proxyCanonicalMessage(method: string, action: string, timestamp: string, nonce: string, clientIp: string, bodyHash: string): string {
  return [method.toUpperCase(), action, timestamp, nonce, clientIp, bodyHash].join("\n");
}

export async function verifyProxyRequest(
  request: Request,
  action: string,
  secret: string | undefined,
  consumeNonce: ProxyNonceConsumer,
  nowSeconds = Math.floor(Date.now() / 1000),
  providedBodyBytes?: ArrayBuffer,
): Promise<VerifiedProxyRequest | null> {
  if (!secret || secret.length < 32) throw new Error("Proxy signing is not configured");

  const inspection = inspectProxyHeaders(request, nowSeconds);
  if (inspection.kind !== "valid") return null;
  const { timestamp, nonce, clientIp, signatureHex } = inspection.headers;

  const bodyHash = await sha256Hex(providedBodyBytes ?? await request.clone().arrayBuffer());
  const canonical = proxyCanonicalMessage(request.method, action, timestamp, nonce, clientIp, bodyHash);
  const key = await importHmacKey(secret, ["verify", "sign"]);
  const signature = new Uint8Array(signatureHex.match(/.{2}/g)!.map((part) => Number.parseInt(part, 16)));
  if (!await crypto.subtle.verify("HMAC", key, signature, new TextEncoder().encode(canonical))) return null;

  const nonceHash = hex(new Uint8Array(await crypto.subtle.sign(
    "HMAC",
    key,
    new TextEncoder().encode("proxy-nonce" + String.fromCharCode(0) + nonce),
  )));
  if (!await consumeNonce(nonceHash)) return null;

  const headers = new Headers(request.headers);
  for (const name of ["X-BO-Proxy-Time", "X-BO-Proxy-Nonce", "X-BO-Client-IP", "X-BO-Proxy-Signature", "X-Forwarded-For", "X-Real-IP", "Forwarded", "True-Client-IP"]) {
    headers.delete(name);
  }
  headers.set("X-BO-Verified-Client-IP", clientIp);
  headers.set("CF-Connecting-IP", clientIp);
  return { request: new Request(request, { headers }), clientIp };
}

export function sanitizeLegacyRequest(request: Request): Request {
  const headers = new Headers(request.headers);
  for (const name of [
    "X-BO-Proxy-Time",
    "X-BO-Proxy-Nonce",
    "X-BO-Client-IP",
    "X-BO-Proxy-Signature",
    "X-BO-Verified-Client-IP",
    "CF-Connecting-IP",
    "X-Forwarded-For",
    "X-Real-IP",
    "Forwarded",
    "True-Client-IP",
  ]) {
    headers.delete(name);
  }
  return new Request(request, { headers });
}
