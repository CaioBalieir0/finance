import type {
  ConfirmLoan,
  CreateLoan,
  CreatePerson,
  CreateRepayment,
  Loan,
  Person,
} from '@finance/contracts';

const apiUrl = import.meta.env.VITE_API_URL ?? '';

export class LoanHttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'LoanHttpError';
  }
}

async function request<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(
    `${apiUrl}${path}`,
    body === undefined
      ? undefined
      : {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        },
  );
  if (!response.ok) {
    const error = (await response.json().catch(() => null)) as {
      message?: string;
      issues?: { path?: (string | number)[]; message?: string }[];
      error?: { issues?: { path?: (string | number)[]; message?: string }[] } | string;
    } | null;
    const issues =
      error?.issues ?? (typeof error?.error === 'object' ? error.error?.issues : undefined);
    const details = issues
      ?.map((issue) => [issue.path?.join('.'), issue.message].filter(Boolean).join(': '))
      .join('; ');
    throw new LoanHttpError(
      response.status,
      [
        error?.message ??
          (typeof error?.error === 'string'
            ? error.error
            : `Não foi possível concluir a operação (${response.status}).`),
        details,
      ]
        .filter(Boolean)
        .join(' '),
    );
  }
  return response.json() as Promise<T>;
}

export function fetchLoans() {
  return request<{ people: Person[]; loans: Loan[] }>('/api/loans');
}

export function createPerson(input: CreatePerson) {
  return request<{ person: Person }>('/api/people', input);
}

export function createLoan(input: CreateLoan) {
  return request<{ loan: Loan }>('/api/loans', input);
}

export function createRepayment(loanId: string, input: CreateRepayment) {
  return request<{ loan: Loan }>(`/api/loans/${encodeURIComponent(loanId)}/repayments`, input);
}

export function confirmLoan(loanId: string, input: ConfirmLoan) {
  return request<{ loan: Loan }>(`/api/loans/${encodeURIComponent(loanId)}/confirmation`, input);
}
