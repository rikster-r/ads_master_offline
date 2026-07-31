import { apiGetJson } from './httpClient';

describe('apiGetJson', () => {
  const originalFetch = global.fetch;

  afterEach(() => {
    global.fetch = originalFetch;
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
    });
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
});
