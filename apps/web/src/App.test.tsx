import { renderToStaticMarkup } from 'react-dom/server'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vitest'
import App from './App'

vi.mock('@tanstack/react-router', () => ({ useLocation: () => ({ pathname: '/' }) }))
vi.mock('./components/ChartsView', () => ({ ChartsView: () => null }))
vi.mock('./components/TransactionsSection', () => ({ TransactionsSection: () => null }))

describe('monthly dashboard', () => {
  it('shows a loan-only month with gains and expenses even without an imported statement', () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
    client.setQueryData(['months'], [])
    client.setQueryData(['loans'], { people: [{ id: 'p', name: 'Ana' }], loans: [{
      id: 'l', personId: 'p', principalCents: 50000, lentOn: '2026-01-01', description: '',
      repayments: [{ id: 'r', amountCents: 15000, paidOn: '2026-01-10', method: 'cash', note: '' }],
    }] })
    const html = renderToStaticMarkup(<QueryClientProvider client={client}><App /></QueryClientProvider>)
    expect(html).not.toContain('Nenhum mês disponível')
    expect(html).toContain('Ganhos')
    expect(html).toContain('Gastos')
    expect(html).toContain('500,00')
    expect(html).toContain('150,00')
    client.clear()
  })
})
