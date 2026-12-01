export interface ApiResponse<T = any> {
  success?: boolean;
  error?: string;
  message?: string;
  data?: T;
  [key: string]: any;
}

export async function apiFetch<T = any>(url: string, options?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: "include",
    headers: {
      "Content-Type": "application/json",
      ...(options?.headers || {}),
    },
    ...options,
  });

  const contentType = res.headers.get("content-type") || "";
  let body: any = {};
  if (contentType.includes("application/json")) {
    body = await res.json().catch(() => ({}));
  } else {
    body = { error: await res.text().catch(() => res.statusText) };
  }

  if (!res.ok) {
    if (res.status === 401 && !window.location.pathname.startsWith("/login") && !window.location.pathname.startsWith("/alumni") && !window.location.pathname.startsWith("/ppid") && !window.location.pathname.startsWith("/jurnal/cetak")) {
      window.location.href = "/login";
    }
    throw new Error(body?.error || body?.message || `HTTP ${res.status}`);
  }
  return body as T;
}
