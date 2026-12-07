const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string;
const apiUrl = `${supabaseUrl.endsWith("/") ? supabaseUrl.slice(0, -1) : supabaseUrl}/functions/v1/bo-api`;

async function apiRequest(path: string, init: RequestInit) {
  const headers = new Headers(init.headers);
  headers.set("apikey", anonKey);
  const response = await fetch(`${apiUrl}/${path}`, {
    ...init,
    headers,
    cache: "no-store",
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || "Could not contact B.O Electrical.");
  return payload;
}

export type CustomerMessage = {
  id: string;
  sender: "customer" | "business";
  body: string;
  created_at: string;
};

export async function fetchCustomerMessages(requestId: string, token: string): Promise<CustomerMessage[]> {
  const result = await apiRequest("customer-messages", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action: "list", request_id: requestId, access_token: token }),
  });
  return result.messages ?? [];
}

export async function sendCustomerMessage(requestId: string, token: string, body: string): Promise<CustomerMessage> {
  const result = await apiRequest("customer-messages", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ request_id: requestId, access_token: token, body }),
  });
  return result.message;
}

export async function uploadRequestPhoto(requestId: string, token: string, file: File): Promise<string> {
  const form = new FormData();
  form.set("request_id", requestId);
  form.set("access_token", token);
  form.set("photo", file);
  const result = await apiRequest("upload-request-photo", { method: "POST", body: form });
  return result.path;
}
