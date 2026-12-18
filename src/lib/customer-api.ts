import { supabase } from "./supabase";

function getClientConfig() {
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
  if (!supabaseUrl || !anonKey) throw new Error("Supabase configuration missing");
  const apiUrl = import.meta.env.VITE_BO_API_URL as string | undefined;
  if (!apiUrl) throw new Error("Signed customer API proxy configuration missing");
  return { apiUrl: apiUrl.replace(/\/$/, ""), anonKey };
}

async function apiRequest(path: string, init: RequestInit) {
  const { apiUrl, anonKey } = getClientConfig();
  const headers = new Headers(init.headers);
  headers.set("apikey", anonKey);
  const { data } = await supabase.auth.getSession();
  if (data.session?.access_token) {
    headers.set("Authorization", `Bearer ${data.session.access_token}`);
  }
  const response = await fetch(`${apiUrl}/${path}`, {
    ...init,
    headers,
    cache: "no-store",
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message = typeof payload.error === "string" ? payload.error : "Could not contact B.O Electrical.";
    throw new Error(message);
  }
  return payload as Record<string, unknown>;
}

export type CustomerMessage = {
  id: string;
  sender: "customer" | "business";
  body: string;
  created_at: string;
};

export type SubmitServiceRequestPayload = {
  access_token: string;
  reference: string;
  customer_name: string;
  customer_phone: string;
  service: string;
  property_type: string;
  location: string;
  description: string | null;
  customer_lat: number | null;
  customer_lng: number | null;
};

export type SubmittedServiceRequest = {
  id: string;
  reference: string;
};

export async function submitServiceRequest(payload: SubmitServiceRequestPayload): Promise<SubmittedServiceRequest> {
  const result = await apiRequest("submit-service-request", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (typeof result.id !== "string" || typeof result.reference !== "string") {
    throw new Error("The service request was not confirmed by the server.");
  }
  return { id: result.id, reference: result.reference };
}

export async function claimCustomerRequest(requestId: string, token: string): Promise<void> {
  await apiRequest("claim-customer-request", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ request_id: requestId, access_token: token }),
  });
}

export async function fetchCustomerAccount(): Promise<{
  customers: Array<{ full_name: string; phone: string; email: string | null; location: string }>;
  requests: Array<Record<string, unknown>>;
}> {
  const result = await apiRequest("customer-account", { method: "POST" });
  return {
    customers: Array.isArray(result.customers)
      ? result.customers as Array<{ full_name: string; phone: string; email: string | null; location: string }>
      : [],
    requests: Array.isArray(result.requests) ? result.requests as Array<Record<string, unknown>> : [],
  };
}

export async function fetchCustomerMessages(requestId: string, token: string): Promise<CustomerMessage[]> {
  const result = await apiRequest("customer-messages", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "list", request_id: requestId, access_token: token }),
  });
  if (!Array.isArray(result.messages)) return [];
  return result.messages as CustomerMessage[];
}

export async function sendCustomerMessage(requestId: string, token: string, body: string): Promise<CustomerMessage> {
  const result = await apiRequest("customer-messages", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ request_id: requestId, access_token: token, body }),
  });
  if (!result.message || typeof result.message !== "object") throw new Error("The message was not confirmed by the server.");
  return result.message as CustomerMessage;
}

export type CreatedServiceRequest = {
  id: string;
  reference: string;
  access_token: string;
};

export async function createCustomerServiceRequest(input: {
  fields: Record<string, unknown>;
  turnstileToken: string;
  customerJwt?: string | null;
}): Promise<CreatedServiceRequest> {
  const result = await apiRequest("submit-service-request", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      fields: input.fields,
      turnstile_token: input.turnstileToken,
      customer_jwt: input.customerJwt ?? null,
    }),
  });
  if (
    typeof result.id !== "string"
    || typeof result.reference !== "string"
    || typeof result.access_token !== "string"
  ) {
    throw new Error("The request confirmation from the server was invalid.");
  }
  return { id: result.id, reference: result.reference, access_token: result.access_token };
}

export async function uploadRequestPhotos(
  requestId: string,
  token: string,
  files: File[],
  turnstileToken: string,
): Promise<string[]> {
  const form = new FormData();
  form.set("request_id", requestId);
  form.set("access_token", token);
  form.set("turnstile_token", turnstileToken);
  for (const file of files) form.append("photo", file, file.name);
  const result = await apiRequest("upload-request-photo", { method: "POST", body: form });
  if (
    !Array.isArray(result.paths)
    || result.paths.length !== files.length
    || result.paths.some((path) => typeof path !== "string" || !path.startsWith(`${requestId}/`))
  ) {
    throw new Error("The photo upload response was invalid.");
  }
  return result.paths as string[];
}
