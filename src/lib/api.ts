export class ApiError extends Error {
  status: number;
  code?: string;
  fieldErrors?: Record<string, string>;
  data?: Record<string, any>;

  constructor(status: number, message: string, data?: Record<string, any>) {
    super(message);
    this.status = status;
    this.code = data?.code;
    this.fieldErrors = data?.fieldErrors;
    this.data = data;
  }
}

let sessionExpiredHandler: (() => void) | null = null;
const apiBaseUrl = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/$/, '');

export function registerSessionExpiredHandler(fn: () => void): void {
  sessionExpiredHandler = fn;
}

export async function apiRequest<T>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    token?: string | null;
  } = {},
): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }

  const res = await fetch(`${apiBaseUrl}${path}`, {
    method: options.method || 'GET',
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });

  const text = await res.text();
  let parsed: Record<string, any> = {};
  try {
    parsed = text ? JSON.parse(text) : {};
  } catch {
    parsed = { error: 'Unexpected server response.' };
  }

  if (res.status === 401 && options.token && sessionExpiredHandler) {
    sessionExpiredHandler();
  }

  if (!res.ok) {
    throw new ApiError(res.status, parsed.error || `Request failed (${res.status})`, parsed);
  }

  return parsed as T;
}
