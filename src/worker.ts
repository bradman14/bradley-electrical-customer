import {
  ACTION_CONFIG,
  isCustomerAction,
  readLimitedBody,
  RequestBodyError,
  type CustomerAction,
} from "../supabase/functions/bo-api/_shared/request-limits.ts";

interface Env {
  ASSETS: { fetch(request: Request): Promise<Response> };
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
  EDGE_PROXY_SIGNING_SECRET: string;
  ALLOWED_ORIGINS: string;
}

function allowedOrigins(env: Env): Set<string> {
  return new Set((env.ALLOWED_ORIGINS ?? "").split(",").map((value) => value.trim()).filter(Boolean));
}

function corsHeaders(request: Request, env: Env): Headers {
  const origin = request.headers.get("Origin") ?? "";
  const headers = new Headers({
    "Vary": "Origin",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "authorization, content-type, x-client-info",
    "Access-Control-Max-Age": "86400",
    "Cache-Control": "no-store",
  });
  if (origin && allowedOrigins(env).has(origin)) headers.set("Access-Control-Allow-Origin", origin);
  return headers;
}

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function hmacHex(secret: string, message: string): Promise<string> {
  if (secret.length < 32) throw new Error("Proxy signing secret is not configured");
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return hex(new Uint8Array(signature));
}

async function sha256Hex(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return hex(new Uint8Array(digest));
}

function json(body: Record<string, unknown>, status: number, headers: Headers): Response {
  headers.set("Content-Type", "application/json; charset=utf-8");
  headers.set("Cache-Control", "no-store");
  return new Response(JSON.stringify(body), { status, headers });
}

function bodyErrorResponse(error: unknown, action: CustomerAction, headers: Headers): Response {
  if (error instanceof RequestBodyError && error.code === "too_large") {
    return json(
      {
        error:
          action === "upload-request-photo"
            ? "Photo uploads are too large. Each image must be 5 MB or less."
            : "The request body is too large.",
      },
      413,
      headers,
    );
  }
  return json({ error: "The request body could not be read." }, 400, headers);
}

async function proxyApi(request: Request, env: Env): Promise<Response> {
  const headers = corsHeaders(request, env);
  const origin = request.headers.get("Origin");
  if (origin && !allowedOrigins(env).has(origin)) return json({ error: "Origin is not allowed." }, 403, headers);
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });

  const url = new URL(request.url);
  const action = url.pathname.slice("/api/".length);
  if (request.method !== "POST" || !isCustomerAction(action)) {
    return json({ error: "Not found" }, 404, headers);
  }
  const config = ACTION_CONFIG[action];
  if (
    !env.SUPABASE_URL ||
    !env.SUPABASE_ANON_KEY ||
    !env.EDGE_PROXY_SIGNING_SECRET ||
    env.EDGE_PROXY_SIGNING_SECRET.length < 32
  ) {
    return json({ error: "The customer API is not configured." }, 503, headers);
  }

  const clientIp = (request.headers.get("CF-Connecting-IP") ?? "").trim();
  if (!clientIp || clientIp.length > 64 || clientIp.includes(",")) {
    return json({ error: "Request could not be verified." }, 400, headers);
  }

  let body: ArrayBuffer;
  try {
    body = await readLimitedBody(request, config.maxBodyBytes);
  } catch (error) {
    return bodyErrorResponse(error, action, headers);
  }

  const timestamp = String(Math.floor(Date.now() / 1000));
  const nonce = crypto.randomUUID();
  const bodyHash = await sha256Hex(body);
  const canonical = [request.method.toUpperCase(), action, timestamp, nonce, clientIp, bodyHash].join("\n");
  const signature = await hmacHex(env.EDGE_PROXY_SIGNING_SECRET, canonical);

  const forwardHeaders = new Headers();
  const contentType = request.headers.get("Content-Type");
  if (contentType) forwardHeaders.set("Content-Type", contentType);
  forwardHeaders.set("apikey", env.SUPABASE_ANON_KEY);
  const authorization = request.headers.get("Authorization");
  if (authorization && /^Bearer /i.test(authorization)) forwardHeaders.set("Authorization", authorization);
  forwardHeaders.set("X-BO-Proxy-Time", timestamp);
  forwardHeaders.set("X-BO-Proxy-Nonce", nonce);
  forwardHeaders.set("X-BO-Client-IP", clientIp);
  forwardHeaders.set("X-BO-Proxy-Signature", signature);

  const endpoint = `${env.SUPABASE_URL.replace(/\/+$/, "")}/functions/v1/bo-api/${action}`;
  let upstream: Response;
  try {
    upstream = await fetch(endpoint, { method: "POST", headers: forwardHeaders, body, redirect: "manual" });
  } catch {
    return json({ error: "The customer API is temporarily unreachable." }, 503, headers);
  }

  const responseHeaders = new Headers(upstream.headers);
  responseHeaders.delete("Access-Control-Allow-Origin");
  responseHeaders.delete("Access-Control-Allow-Credentials");
  corsHeaders(request, env).forEach((value, key) => responseHeaders.set(key, value));
  responseHeaders.set("Cache-Control", "no-store");
  return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith("/api/")) return proxyApi(request, env);
    return env.ASSETS.fetch(request);
  },
};
