import { supabase } from "./supabase";
import { mapCustomerMessage, type CustomerMessage } from './message-contract'

function getClientConfig() {
  const apiUrl = import.meta.env.VITE_BO_API_URL as string | undefined;
  if (!apiUrl) throw new Error("Customer API configuration missing");
  return { apiUrl: apiUrl.replace(/\/+$/, "") };
}

async function apiRequest(path: string, init: RequestInit) {
  const { apiUrl } = getClientConfig();
  const headers = new Headers(init.headers);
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

export type { CustomerMessage } from './message-contract'

export async function claimCustomerRequest(requestId: string, token: string): Promise<void> {
  await apiRequest("claim-customer-request", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ request_id: requestId, access_token: token }),
  });
}

export type CustomerPortalDocumentItem = {
  description: string;
  quantity: number;
  unit_price: number;
  line_total: number;
  item_type: string;
};

export type CustomerPortalDocument = {
  id: string;
  quote_number?: string;
  invoice_number?: string;
  status: string;
  subtotal: number;
  tax_rate: number;
  tax_amount: number;
  total: number;
  amount_paid?: number;
  valid_until?: string | null;
  due_date?: string | null;
  created_at: string;
  items: CustomerPortalDocumentItem[];
};

export type CustomerPortalPayment = {
  amount: number;
  payment_date: string;
  reference: string | null;
};

export type CustomerPortalData = {
  customers: Array<{ full_name: string; phone: string; location: string }>;
  quotations: CustomerPortalDocument[];
  invoices: CustomerPortalDocument[];
  payments: CustomerPortalPayment[];
};

export async function claimCustomerRecords(): Promise<number> {
  const { data, error } = await supabase.rpc("bo_claim_customer_records");
  if (error) {
    throw new Error(error.message || "Could not link customer records.");
  }
  return typeof data === "number" ? data : 0;
}

export async function fetchCustomerPortalData(): Promise<CustomerPortalData> {
  const { data, error } = await supabase.rpc("bo_customer_portal_data");
  if (error) {
    throw new Error(error.message || "Could not load customer portal data.");
  }
  const payload = (data ?? {}) as Partial<CustomerPortalData>;
  return {
    customers: Array.isArray(payload.customers) ? payload.customers : [],
    quotations: Array.isArray(payload.quotations) ? payload.quotations : [],
    invoices: Array.isArray(payload.invoices) ? payload.invoices : [],
    payments: Array.isArray(payload.payments) ? payload.payments : [],
  };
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
  return result.messages
    .map(mapCustomerMessage)
    .filter((message): message is CustomerMessage => message !== null);
}

export async function sendCustomerMessage(requestId: string, token: string, body: string): Promise<CustomerMessage> {
  const result = await apiRequest("customer-messages", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ request_id: requestId, access_token: token, body }),
  });
  const message = mapCustomerMessage(result.message)
  if (!message) throw new Error("The message was not confirmed by the server.");
  return message;
}

export type CreatedServiceRequest = {
  id: string;
  reference: string;
  access_token: string;
};

export type CreateServiceRequestFields = {
  customer_name: string;
  phone: string;
  service: string;
  property_type: string;
  location: string;
  problem: string | null;
  latitude: number | null;
  longitude: number | null;
};

export async function createCustomerServiceRequest(input: {
  fields: CreateServiceRequestFields;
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
