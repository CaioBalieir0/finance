import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { describe, expect, it } from 'vitest'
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
