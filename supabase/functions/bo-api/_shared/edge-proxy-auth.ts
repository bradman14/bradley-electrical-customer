export type ProxyNonceConsumer = (nonceHash: string) => Promise<boolean>;
export type VerifiedProxyRequest = { request: Request; clientIp: string };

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
): Promise<VerifiedProxyRequest | null> {
  if (!secret || secret.length < 32) throw new Error("Proxy signing is not configured");

  const timestamp = request.headers.get("X-BO-Proxy-Time") ?? "";
  const nonce = request.headers.get("X-BO-Proxy-Nonce") ?? "";
  const clientIp = request.headers.get("X-BO-Client-IP") ?? "";
  const signatureHex = request.headers.get("X-BO-Proxy-Signature") ?? "";
  if (!/^\d{10}$/.test(timestamp)
      || Math.abs(nowSeconds - Number(timestamp)) > 60
      || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(nonce)
      || !clientIp || clientIp.length > 64 || clientIp.includes(",")
      || !/^[0-9a-f]{64}$/.test(signatureHex)) return null;

  const bodyHash = await sha256Hex(await request.clone().arrayBuffer());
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
  for (const name of ["X-BO-Proxy-Time", "X-BO-Proxy-Nonce", "X-BO-Client-IP", "X-BO-Proxy-Signature", "X-Forwarded-For", "X-Real-IP"]) {
    headers.delete(name);
  }
  headers.set("X-BO-Verified-Client-IP", clientIp);
  headers.set("CF-Connecting-IP", clientIp);
  return { request: new Request(request, { headers }), clientIp };
}
