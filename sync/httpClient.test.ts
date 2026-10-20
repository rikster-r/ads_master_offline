import { apiGetJson, apiSendJson, __resetRateLimitForTests } from './httpClient';

function rateLimitedResponse(retryAfter: string | null) {
  return {
    ok: false,
    status: 429,
    headers: { get: (name: string) => (name === 'Retry-After' ? retryAfter : null) },
  };
}

function okResponse(body: unknown) {
  return { ok: true, status: 200, json: async () => body };
}

beforeEach(() => {
  __resetRateLimitForTests();
});

describe('apiGetJson', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
    jest.useRealTimers();
  });

  it('returns parsed JSON on a 2xx response with the auth header set', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ id: 1 }),
    }) as unknown as typeof fetch;

    const result = await apiGetJson<{ id: number }>('https://api.test/houses', 'token123');

    expect(result).toEqual({ id: 1 });
    expect(global.fetch).toHaveBeenCalledWith('https://api.test/houses', {
      headers: { Authorization: 'Bearer token123' },
      signal: expect.any(AbortSignal),
    });
  });

  it('aborts a request that never settles and reports it as a network error', async () => {
    jest.useFakeTimers();
    global.fetch = jest.fn(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => reject(new Error('Aborted')));
        }),
    ) as unknown as typeof fetch;

    const pending = apiGetJson('https://api.test/houses', 'token123');
    const assertion = expect(pending).rejects.toThrow(/Сетевая ошибка.*timeout/);
    await jest.advanceTimersByTimeAsync(30_000);
    await assertion;
    jest.useRealTimers();
  });

  it('throws ApiRequestError carrying the status code on a non-2xx response', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 401,
      json: async () => ({}),
    }) as unknown as typeof fetch;

    await expect(apiGetJson('https://api.test/houses', 'bad-token')).rejects.toMatchObject({
      status: 401,
    });
  });

  it('wraps a network-level failure in a plain Error with a Russian message', async () => {
    global.fetch = jest.fn().mockRejectedValue(new Error('Network request failed'));

    await expect(apiGetJson('https://api.test/houses', 'token123')).rejects.toThrow(
      /Сетевая ошибка/,
    );
  });

  it('waits out Retry-After on a 429 and resends instead of failing', async () => {
    jest.useFakeTimers();
    global.fetch = jest
      .fn()
      .mockResolvedValueOnce(rateLimitedResponse('5'))
      .mockResolvedValue(okResponse({ id: 1 })) as unknown as typeof fetch;

    const pending = apiGetJson<{ id: number }>('https://api.test/houses/1', 'token');
    await jest.advanceTimersByTimeAsync(4_999);
    expect(global.fetch).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(1);

    await expect(pending).resolves.toEqual({ id: 1 });
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  it('holds back other requests during a cooldown instead of letting them hit the limit too', async () => {
    jest.useFakeTimers();
    global.fetch = jest
      .fn()
      .mockResolvedValueOnce(rateLimitedResponse('5'))
      .mockResolvedValue(okResponse({ id: 1 })) as unknown as typeof fetch;

    const first = apiGetJson('https://api.test/houses/1', 'token');
    await jest.advanceTimersByTimeAsync(0);
    const second = apiGetJson('https://api.test/houses/2', 'token');
    await jest.advanceTimersByTimeAsync(1_000);
    expect(global.fetch).toHaveBeenCalledTimes(1);

    // Both resume at the end of the cooldown, one pacing slot apart.
    await jest.advanceTimersByTimeAsync(4_500);
    await Promise.all([first, second]);
    expect(global.fetch).toHaveBeenCalledTimes(3);
  });

  it('spreads request starts evenly under the limit instead of bursting', async () => {
    jest.useFakeTimers();
    global.fetch = jest.fn().mockResolvedValue({
      ...okResponse({ id: 1 }),
      headers: { get: (name: string) => (name === 'X-RateLimit-Limit' ? '60' : null) },
    }) as unknown as typeof fetch;

    // Learn a limit of 60/min: ~1.1s apart at 90% of the limit.
    await apiGetJson('https://api.test/houses/0', 'token');
    await jest.advanceTimersByTimeAsync(2_000);

    const pending = [1, 2, 3].map((id) => apiGetJson(`https://api.test/houses/${id}`, 'token'));
    await jest.advanceTimersByTimeAsync(0);
    expect(global.fetch).toHaveBeenCalledTimes(2);
    await jest.advanceTimersByTimeAsync(1_111);
    expect(global.fetch).toHaveBeenCalledTimes(3);
    await jest.advanceTimersByTimeAsync(1_111);
    expect(global.fetch).toHaveBeenCalledTimes(4);
    await Promise.all(pending);
  });

  it('falls back to a 60s wait when a 429 carries no Retry-After', async () => {
    jest.useFakeTimers();
    global.fetch = jest
      .fn()
      .mockResolvedValueOnce(rateLimitedResponse(null))
      .mockResolvedValue(okResponse({ id: 1 })) as unknown as typeof fetch;

    const pending = apiGetJson('https://api.test/houses/1', 'token');
    await jest.advanceTimersByTimeAsync(59_999);
    expect(global.fetch).toHaveBeenCalledTimes(1);
    await jest.advanceTimersByTimeAsync(1);

    await expect(pending).resolves.toEqual({ id: 1 });
  });

  it('gives up with the 429 status after a bounded number of retries', async () => {
    jest.useFakeTimers();
    global.fetch = jest.fn().mockResolvedValue(rateLimitedResponse('1')) as unknown as typeof fetch;

    const pending = apiGetJson('https://api.test/houses/1', 'token');
    const assertion = expect(pending).rejects.toMatchObject({ status: 429 });
    await jest.advanceTimersByTimeAsync(60_000);
    await assertion;
    expect(global.fetch).toHaveBeenCalledTimes(6);
  });
});

describe('apiSendJson', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
  });

  it('returns ok:true with parsed body on 2xx', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ id: 1 }),
    }) as unknown as typeof fetch;

    const result = await apiSendJson('POST', 'https://x/houses', 'token', { a: 1 });

    expect(result).toEqual({ ok: true, data: { id: 1 } });
  });

  it('calls fetch with the correct method, headers, and JSON body', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ id: 1 }),
    }) as unknown as typeof fetch;

    await apiSendJson('POST', 'https://x/houses', 'token123', { a: 1 });

    expect(global.fetch).toHaveBeenCalledWith('https://x/houses', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer token123' },
      body: JSON.stringify({ a: 1 }),
      signal: expect.any(AbortSignal),
    });
  });

  it('returns kind "network" when a send never settles within the timeout', async () => {
    jest.useFakeTimers();
    global.fetch = jest.fn(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          init.signal?.addEventListener('abort', () => reject(new Error('Aborted')));
        }),
    ) as unknown as typeof fetch;

    const pending = apiSendJson('PUT', 'https://x/houses/1', 'token', { a: 1 });
    await jest.advanceTimersByTimeAsync(60_000);
    const result = await pending;
    jest.useRealTimers();

    expect(result).toMatchObject({ ok: false, kind: 'network' });
  });

  it('treats a malformed 2xx body as ok:true with undefined data', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.reject(new SyntaxError('Unexpected token')),
    }) as unknown as typeof fetch;

    const result = await apiSendJson('POST', 'https://x/houses', 'token', { a: 1 });

    expect(result).toEqual({ ok: true, data: undefined });
  });

  it('classifies 401 without throwing', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 401,
    }) as unknown as typeof fetch;

    const result = await apiSendJson('PUT', 'https://x/houses/1', 'token', {});

    expect(result.ok).toBe(false);
    expect((result as any).kind).toBe('401');
  });

  it('classifies 422 and captures the error body', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 422,
      json: () => Promise.resolve({ errors: { name: ['required'] } }),
    }) as unknown as typeof fetch;

    const result = await apiSendJson('POST', 'https://x/houses', 'token', {});

    expect(result.ok).toBe(false);
    expect((result as any).kind).toBe('422');
    expect((result as any).error).toContain('required');
  });

  it('treats a malformed 422 body the same as a literal JSON null', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 422,
      json: () => Promise.reject(new SyntaxError('Unexpected token')),
    }) as unknown as typeof fetch;

    const result = await apiSendJson('POST', 'https://x/houses', 'token', {});

    expect(result.ok).toBe(false);
    expect((result as any).kind).toBe('422');
    expect((result as any).error).toBe('null');
  });

  it('classifies a thrown network error as kind: network', async () => {
    global.fetch = jest.fn().mockRejectedValue(new TypeError('Network request failed'));

    const result = await apiSendJson('DELETE', 'https://x/houses/1', 'token', undefined);

    expect(result.ok).toBe(false);
    expect((result as any).kind).toBe('network');
  });

  it('classifies other non-ok statuses (e.g. 500) as kind: network (treated as retryable)', async () => {
    global.fetch = jest.fn().mockResolvedValue({
      ok: false,
      status: 500,
    }) as unknown as typeof fetch;

    const result = await apiSendJson('DELETE', 'https://x/houses/1', 'token', undefined);

    expect((result as any).kind).toBe('network');
  });

  it('resends after a 429 cooldown, since the throttle rejected it before it was processed', async () => {
    jest.useFakeTimers();
    global.fetch = jest
      .fn()
      .mockResolvedValueOnce(rateLimitedResponse('2'))
      .mockResolvedValue(okResponse({ id: 1 })) as unknown as typeof fetch;

    const pending = apiSendJson('PUT', 'https://x/houses/1', 'token', { a: 1 });
    await jest.advanceTimersByTimeAsync(2_000);
    const result = await pending;
    jest.useRealTimers();

    expect(result).toEqual({ ok: true, data: { id: 1 } });
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });
});
