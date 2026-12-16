import type { Month } from '@finance/contracts';

async function request<T>(path: string): Promise<T> {
  const response = await fetch(path);
  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { message?: string } | null;
    throw new Error(body?.message ?? 'Não foi possível carregar os dados.');
  }
  return response.json() as Promise<T>;
}

export async function fetchMonths(): Promise<Month[]> {
  const response = await request<{ months: Month[] }>('/api/months');
  return response.months;
}
