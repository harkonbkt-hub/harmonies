// In-memory session token store (never written to localStorage or sessionStorage)
let inMemorySessionToken: string | null = null;
let sessionExpiredHandler: ((message: string) => void) | null = null;

export function setSessionToken(token: string | null): void {
  inMemorySessionToken = token;
}

export function getSessionToken(): string | null {
  return inMemorySessionToken;
}

export function registerSessionExpiredHandler(
  handler: ((message: string) => void) | null
): void {
  sessionExpiredHandler = handler;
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
  url: string,
  options: RequestInit = {}
): Promise<T> {
  const hadToken = Boolean(inMemorySessionToken);
  const headers = new Headers(options.headers);
  if (inMemorySessionToken) {
    headers.set('Authorization', `Bearer ${inMemorySessionToken}`);
  }
  const isFormData = options.body instanceof FormData;
  if (!isFormData && options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, {
    ...options,
    headers,
  });

  const text = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    data = { error: text || 'Respons server tidak valid.' };
  }

  if (!res.ok) {
    const errMsg = String(data.error || `Permintaan gagal (${res.status})`);
    if (res.status === 401 && hadToken && !url.startsWith('/api/auth/login')) {
      inMemorySessionToken = null;
      sessionExpiredHandler?.(errMsg);
    }
    throw new ApiError(
      errMsg,
      res.status,
      typeof data.code === 'string' ? data.code : undefined
    );
  }

  return data as T;
}
