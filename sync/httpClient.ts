export class ApiRequestError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = status;
  }
}

export async function apiGetJson<T>(url: string, token: string): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      headers: { Authorization: `Bearer ${token}` },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`Сетевая ошибка при запросе ${url}: ${message}`);
  }

  if (!response.ok) {
    throw new ApiRequestError(
      response.status,
      `Запрос ${url} завершился с кодом ${response.status}`,
    );
  }

  return response.json() as Promise<T>;
}
