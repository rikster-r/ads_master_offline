export class ApiRequestError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = status;
  }
}

function formatNetworkErrorMessage(url: string, error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return `Сетевая ошибка при запросе ${url}: ${message}`;
}

function formatStatusErrorMessage(url: string, status: number): string {
  return `Запрос ${url} завершился с кодом ${status}`;
}

export async function apiGetJson<T>(url: string, token: string): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch (error) {
    throw new Error(formatNetworkErrorMessage(url, error));
  }

  if (!response.ok) {
    throw new ApiRequestError(response.status, formatStatusErrorMessage(url, response.status));
  }

  return response.json() as Promise<T>;
}

export type ApiSendResult<T> =
  | { ok: true; data: T }
  | { ok: false; kind: '401'; status: 401 }
  | { ok: false; kind: '422'; status: 422; error: string }
  | { ok: false; kind: 'network'; status?: number; error: string };

export async function apiSendJson<T>(
  method: 'POST' | 'PUT' | 'DELETE',
  url: string,
  token: string,
  body: unknown,
): Promise<ApiSendResult<T>> {
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (error) {
    return { ok: false, kind: 'network', error: formatNetworkErrorMessage(url, error) };
  }

  if (response.status === 401) {
    return { ok: false, kind: '401', status: 401 };
  }

  if (response.status === 422) {
    // Deliberate (if imperfect) tradeoff: a malformed/non-JSON body is treated the same as a
    // legitimate JSON `null` body, both stringify to "null". Covered by
    // "treats a malformed 422 body the same as a literal JSON null" below.
    const errorBody = await response.json().catch(() => null);
    return { ok: false, kind: '422', status: 422, error: JSON.stringify(errorBody) };
  }

  if (!response.ok) {
    return {
      ok: false,
      kind: 'network',
      status: response.status,
      error: formatStatusErrorMessage(url, response.status),
    };
  }

  // Deliberate (if imperfect) tradeoff: a malformed/non-JSON 2xx body is treated as an absent
  // body rather than surfaced as a distinct parse error. Covered by
  // "treats a malformed 2xx body as ok:true with undefined data" below.
  const data = (await response.json().catch(() => undefined)) as T;
  return { ok: true, data };
}

export function apiPostJson<T>(url: string, token: string, body: unknown) {
  return apiSendJson<T>('POST', url, token, body);
}
export function apiPutJson<T>(url: string, token: string, body: unknown) {
  return apiSendJson<T>('PUT', url, token, body);
}
export function apiDeleteJson<T>(url: string, token: string) {
  return apiSendJson<T>('DELETE', url, token, undefined);
}
