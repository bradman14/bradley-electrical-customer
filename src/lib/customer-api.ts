function getClientConfig() {
  const supabaseUrl = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
  if (!supabaseUrl || !anonKey) throw new Error("Supabase configuration missing");
  return {
    apiUrl: `${supabaseUrl.replace(/\\/$/, "")}/functions/v1/bo-api`,
    anonKey,
  };
}

async function apiRequest(path: string, init: RequestInit) {
  const { apiUrl, anonKey } = getClientConfig();
  const headers = new Headers(init.headers);
  headers.set("apikey", anonKey);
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

export async function uploadRequestPhoto(requestId: string, token: string, file: File): Promise<string> {
  const form = new FormData();
  form.set("request_id", requestId);
  form.set("access_token", token);
  form.set("photo", file);
  const result = await apiRequest("upload-request-photo", { method: "POST", body: form });
  if (typeof result.path !== "string" || !result.path.startsWith(`${requestId}/`)) {
    throw new Error("The photo upload response was invalid.");
  }
  return result.path;
}
