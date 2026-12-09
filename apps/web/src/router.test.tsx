import { renderToStaticMarkup } from 'react-dom/server'
import { createMemoryHistory, createRouter, RouterProvider } from '@tanstack/react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { expect, it } from 'vitest'
import type { Month } from '@finance/contracts'
import { routeTree } from './router'

it.each([undefined, []])('keeps loan navigation available before or without monthly data: %j', async (months) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  if (months) client.setQueryData(['months'], months)
  const router = createRouter({ routeTree, history: createMemoryHistory({ initialEntries: ['/'] }) })
  await router.load()
  const html = renderToStaticMarkup(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>)
  expect(html).toContain('href="/emprestimos"')
  expect(html).toContain('Empréstimos')
})

it('routes directly to loans without requiring month data', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  client.setQueryData(['loans'], { people: [], loans: [] })
  const router = createRouter({ routeTree, history: createMemoryHistory({ initialEntries: ['/emprestimos'] }) })
  await router.load()
  const html = renderToStaticMarkup(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>)
  expect(html).toContain('Cadastrar pessoa')
  expect(html).not.toContain('Carregando seus meses')
})

it('keeps loan navigation visible when monthly loading fails', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { enabled: false } } })
  client.setQueryData(['loans'], { people: [], loans: [] })
  client.getQueryCache().build(client, { queryKey: ['months'] }).setState({ status: 'error', error: new Error('Meses indisponíveis') })
  const router = createRouter({ routeTree, history: createMemoryHistory({ initialEntries: ['/'] }) })
  await router.load()
  const html = renderToStaticMarkup(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>)
  expect(html).toContain('Meses indisponíveis')
  expect(html).toContain('href="/emprestimos"')
})

it.each([false, true])('only displays monthly loan principal cards when explicitly supplied: %s', async (included) => {
  const client = new QueryClient()
  const month: Month = {
    id: '2026-12', label: 'Dezembro', currency: 'BRL', categories: [], incomeSources: [], transactions: [],
    summary: { incomeTotal: 0, expenseTotal: 0, savedApplied: 0, savedRedeemed: 0, savedNet: 0, statementIncomeTotal: 20, statementExpenseTotal: 100, ...(included ? { loansLentTotal: 100, loanRepaymentsTotal: 20 } : {}) },
  }
  client.setQueryData(['months'], [month])
  client.setQueryData(['loans'], { people: [], loans: [] })
  const router = createRouter({ routeTree, history: createMemoryHistory({ initialEntries: ['/'] }) })
  await router.load()
  const html = renderToStaticMarkup(<QueryClientProvider client={client}><RouterProvider router={router} /></QueryClientProvider>)
  expect(html.includes('Principal emprestado (extrato)')).toBe(included)
  expect(html.includes('Principal devolvido (extrato)')).toBe(included)
})
