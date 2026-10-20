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

// React Native's fetch has no timeout of its own (on Android OkHttp's are
// disabled), so a request stalled by a network switch or a captive portal
// would never settle — and the sync cycle awaiting it would hold the shared
// sync lock forever, silently disabling every later sync for the session.
// A timed-out request surfaces as an ordinary network error.
const GET_TIMEOUT_MS = 30_000;
const SEND_TIMEOUT_MS = 60_000;

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (error) {
    if (controller.signal.aborted) {
      throw new Error(`timeout after ${timeoutMs / 1000}s`);
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

// The API sits behind Laravel's throttle middleware (300 requests per window,
// see its X-RateLimit-* headers), and the initial download alone is ~10k
// detail requests with several in flight at once — the limit is hit within
// seconds. The throttle rejects a request before its route runs, so a 429
// means nothing was processed and waiting it out and resending is safe for
// any method. The cooldown is shared module-wide: once one request sees a
// 429, every other request waits too instead of each spending a round-trip
// on a guaranteed 429. Retries are capped so the shared sync lock held by a
// cycle awaiting this can't be held indefinitely (same concern as the
// timeouts above).
const MAX_RATE_LIMIT_RETRIES = 5;
const DEFAULT_RETRY_AFTER_MS = 60_000;
const MIN_RETRY_AFTER_MS = 1_000;
const MAX_RETRY_AFTER_MS = 120_000;

let rateLimitedUntil = 0;

// The cooldown above only reacts once the limit is hit, and left alone a
// download spends the whole minute's budget in its first ~30 seconds, then
// sits out 429s for the rest — the server takes a burst of 300 requests every
// minute. Instead, request starts are spread evenly across the window,
// slightly under the limit, so the 429 path is only a fallback (e.g. another
// client spending the same budget). Throughput is the same either way; the
// limit caps it. Laravel reports the limit (X-RateLimit-Limit) but not the
// window, which is its throttle middleware's usual one minute.
const RATE_LIMIT_WINDOW_MS = 60_000;
const DEFAULT_RATE_LIMIT = 300;
const RATE_LIMIT_HEADROOM = 0.9;

let requestIntervalMs = paceFor(DEFAULT_RATE_LIMIT);
let nextRequestSlotAt = 0;

function paceFor(limit: number): number {
  return RATE_LIMIT_WINDOW_MS / (limit * RATE_LIMIT_HEADROOM);
}

export function __resetRateLimitForTests(): void {
  rateLimitedUntil = 0;
  requestIntervalMs = paceFor(DEFAULT_RATE_LIMIT);
  nextRequestSlotAt = 0;
}

// Slots are claimed synchronously, so concurrent callers each get their own.
async function waitForRequestSlot(): Promise<void> {
  const now = Date.now();
  const slot = Math.max(now, nextRequestSlotAt);
  nextRequestSlotAt = slot + requestIntervalMs;
  if (slot > now) await new Promise((resolve) => setTimeout(resolve, slot - now));
}

function learnRateLimit(response: Response): void {
  const limit = Number(response.headers?.get('X-RateLimit-Limit'));
  if (Number.isFinite(limit) && limit > 0) requestIntervalMs = paceFor(limit);
}

// Retry-After is either delay-seconds or an HTTP date (RFC 9110 §10.2.3).
function parseRetryAfterMs(header: string | null): number {
  let ms = DEFAULT_RETRY_AFTER_MS;
  if (header) {
    const seconds = Number(header);
    const date = Date.parse(header);
    if (Number.isFinite(seconds)) ms = seconds * 1000;
    else if (!Number.isNaN(date)) ms = date - Date.now();
  }
  return Math.min(Math.max(ms, MIN_RETRY_AFTER_MS), MAX_RETRY_AFTER_MS);
}

async function waitForRateLimitCooldown(): Promise<void> {
  while (rateLimitedUntil > Date.now()) {
    await new Promise((resolve) => setTimeout(resolve, rateLimitedUntil - Date.now()));
  }
}

async function fetchRespectingRateLimit(
  url: string,
  init: RequestInit,
  timeoutMs: number,
): Promise<Response> {
  for (let attempt = 0; ; attempt++) {
    await waitForRateLimitCooldown();
    await waitForRequestSlot();
    const response = await fetchWithTimeout(url, init, timeoutMs);
    learnRateLimit(response);
    if (response.status !== 429 || attempt >= MAX_RATE_LIMIT_RETRIES) return response;
    rateLimitedUntil = Math.max(
      rateLimitedUntil,
      Date.now() + parseRetryAfterMs(response.headers.get('Retry-After')),
    );
  }
}

export async function apiGetJson<T>(url: string, token: string): Promise<T> {
  let response: Response;
  try {
    response = await fetchRespectingRateLimit(
      url,
      { headers: { Authorization: `Bearer ${token}` } },
      GET_TIMEOUT_MS,
    );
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
    response = await fetchRespectingRateLimit(
      url,
      {
        method,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      },
      SEND_TIMEOUT_MS,
    );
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
