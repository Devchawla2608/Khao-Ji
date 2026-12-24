// Keep auth JWT strictly in JS/React memory (never stored in localStorage/sessionStorage)
let authTokenInMemory: string | null = null;

// Non-sensitive anonymous cart session ID (persisted as UI preference only)
function getGuestId(): string {
  const key = 'katora_guest_cart_id';
  try {
    let id = localStorage.getItem(key);
    if (!id) {
      id = `g_${Math.random().toString(36).slice(2, 12)}${Date.now().toString(36)}`;
      localStorage.setItem(key, id);
    }
    return id;
  } catch {
    return 'g_ephemeral';
  }
}

export function setAuthToken(token: string | null) {
  authTokenInMemory = token;
}

export function getAuthToken() {
  return authTokenInMemory;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'x-guest-id': getGuestId(),
    ...(options.headers as Record<string, string> | undefined),
  };

  if (authTokenInMemory) {
    headers.Authorization = `Bearer ${authTokenInMemory}`;
  }

  const res = await fetch(path, {
    ...options,
    headers,
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiError(
      data?.error || `Request failed (${res.status})`,
      res.status,
      data?.code
    );
  }
  return data as T;
}

export function formatINR(amount: number): string {
  return `₹${Math.round(amount).toLocaleString('en-IN')}`;
}

export function formatDateIST(iso: string): string {
  try {
    return new Date(iso).toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}
