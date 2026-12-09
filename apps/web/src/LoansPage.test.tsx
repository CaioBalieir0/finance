import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vitest'
import type { Loan } from '@finance/contracts'
import { LoansPage } from './LoansPage'

describe('loan interface', () => {
  it('shows names without exposing UUIDs in visible text or accessible labels', () => {
    const personId = '00000000-0000-4000-8000-000000000001'
    const loanId = '00000000-0000-4000-8000-000000000002'
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
    client.setQueryData(['loans'], {
      people: [{ id: personId, name: 'Ana' }],
      loans: [{ id: loanId, personId, principalCents: 50000, lentOn: '2026-01-01', dueOn: null, description: '', sourceKey: null, confirmedOn: null, repayments: [], repaidCents: 0, remainingCents: 50000 }],
    })
    const html = renderToStaticMarkup(<QueryClientProvider client={client}><LoansPage /></QueryClientProvider>)
    expect(html).toContain('>Ana</option>')
    expect(html.replace(/<[^>]*>/g, '')).not.toMatch(/[0-9a-f]{8}-[0-9a-f-]{27}/i)
    expect(html.match(/aria-label="[^"]*"/g)?.join(' ')).not.toContain(loanId)
    client.clear()
  })
})

export const exampleLoan: Loan = { id: 'loan-1', personId: 'person-1', principalCents: 10000, lentOn: '2026-01-10', dueOn: '2026-02-10', description: 'Principal confirmado', sourceKey: null, confirmedOn: '2026-03-01', repayments: [{ id: 'repayment-1', loanId: 'loan-1', amountCents: 2500, paidOn: '2026-03-01', method: 'cash', note: 'Em mãos', sourceKey: null }], repaidCents: 2500, remainingCents: 7500 }

function render(loans: Loan[] = []) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(['loans'], { people: [{ id: 'person-1', name: 'Ana' }], loans })
  return renderToStaticMarkup(<QueryClientProvider client={client}><LoansPage /></QueryClientProvider>)
}

describe('independent loan ledger', () => {
  it('offers person and loan forms even with no monthly data', () => {
    const fetch = vi.spyOn(globalThis, 'fetch')
    const html = render()
    expect(html).toContain('Empréstimos')
    expect(html).toContain('Cadastrar pessoa')
    expect(html).toContain('Confirmo que este valor foi emprestado')
    expect(html).toContain('Nenhum empréstimo registrado')
    expect(fetch).not.toHaveBeenCalled()
    fetch.mockRestore()
  })
  it('shows cross-month history and stale confirmation without claiming delinquency', () => {
    const html = render([exampleLoan])
    expect(html).toContain('Principal confirmado')
    expect(html).toContain('Em mãos')
    expect(html).toContain('Dinheiro')
    expect(html).toContain('2026-03-01')
    expect(html).toContain('dinheiro ou em outra conta')
    expect(html).toContain('Não presume ausência de pagamentos após essa data')
    expect(html).not.toContain('Atrasado')
    expect(html).not.toContain('Quitado')
  })
  it('only labels a zero remaining balance as settled', () => {
    expect(render([{ ...exampleLoan, remainingCents: 0, repaidCents: 10000 }])).toContain('Quitado')
  })
})
