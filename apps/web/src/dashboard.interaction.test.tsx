// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Month } from '@finance/contracts'
import App from './App'

vi.mock('@tanstack/react-router', () => ({ useLocation: () => ({ pathname: '/' }) }))
vi.mock('./components/ChartsView', () => ({ ChartsView: () => null }))

const month: Month = {
  id: '2026-09', label: 'Setembro', currency: 'BRL',
  summary: { incomeTotal: 100, expenseTotal: 30, savedApplied: 10, savedRedeemed: 0, savedNet: 10, statementIncomeTotal: 100, statementExpenseTotal: 40 },
  categories: [{ id: 'food', label: 'Alimentação', total: 30 }], incomeSources: [],
  transactions: [
    { date: '2026-09-01', description: 'Café', categoryId: 'food', type: 'expense', amount: -20, bankId: 'b', bankLabel: 'Banco B' },
    { date: '2026-09-02', description: 'Compra', categoryId: 'food', type: 'expense', amount: -10, bankId: 'a', bankLabel: 'Banco A' },
    { date: '2026-09-03', description: 'Legado', categoryId: 'food', type: 'expense', amount: -5 },
  ],
}
const other: Month = { ...month, id: '2026-10', label: 'Outubro', transactions: [{ ...month.transactions[0], bankId: 'c', bankLabel: 'Banco C' }] }
let container: HTMLDivElement
let root: Root
let client: QueryClient
const createObjectURL = vi.fn((_blob: Blob) => 'blob:month')
const revokeObjectURL = vi.fn()

beforeEach(async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  client.setQueryData(['months'], [month, other])
  client.setQueryData(['loans'], { people: [], loans: [] })
  vi.stubGlobal('URL', class extends URL { static createObjectURL = createObjectURL; static revokeObjectURL = revokeObjectURL })
  await act(async () => root.render(<QueryClientProvider client={client}><App /></QueryClientProvider>))
  await act(async () => button('Setembro').click())
})
afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  client.clear()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  createObjectURL.mockClear()
  revokeObjectURL.mockClear()
})
function button(label: string) { return [...container.querySelectorAll<HTMLButtonElement>('button')].find((item) => item.textContent?.trim() === label)! }
function select(label: string) {
  const field = [...container.querySelectorAll('label')].find((item) => item.textContent === label)!
  return container.querySelector<HTMLSelectElement>(`[id="${field.htmlFor}"]`)!
}
async function choose(label: string, value: string) {
  await act(async () => { const field = select(label); field.value = value; field.dispatchEvent(new Event('change', { bubbles: true })) })
}
async function blobText(blob: Blob) {
  return new Promise<string>((resolve) => { const reader = new FileReader(); reader.onload = () => resolve(String(reader.result)); reader.readAsText(blob) })
}

it('downloads original selected documents despite label filters, cleans up its link/URL, and exports all actual months', async () => {
  expect(button('Baixar JSON')).toBeDefined()
  expect(button('Baixar JSON').closest('header')).not.toBeNull()
  await choose('Banco', 'bank:a')
  await choose('Categoria', 'food')
  const links: { name: string; connected: boolean }[] = []
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) { links.push({ name: this.download, connected: this.isConnected }) })
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  await act(async () => button('Baixar JSON').click())
  expect(links).toEqual([{ name: 'financas-2026-09.json', connected: true }])
  expect(document.querySelector('a[download]')).toBeNull()
  expect(JSON.parse(await blobText(createObjectURL.mock.calls[0][0] as Blob))).toEqual(month)
  expect(revokeObjectURL).not.toHaveBeenCalled()
  await act(async () => vi.advanceTimersByTime(60_000))
  expect(revokeObjectURL).toHaveBeenCalledWith('blob:month')
  await act(async () => button('Todos os meses').click())
  await act(async () => button('Baixar JSON').click())
  expect(links[1].name).toBe('financas-todos-os-meses.json')
  expect(JSON.parse(await blobText(createObjectURL.mock.calls[1][0] as Blob))).toEqual({ months: [month, other] })
  expect([...container.querySelectorAll('details summary')].map((item) => item.textContent)).toEqual(expect.arrayContaining([expect.stringContaining('Setembro'), expect.stringContaining('Outubro')]))
  expect(container.querySelectorAll('details')).toHaveLength(2)
})

it('sorts by bank, shows bank status/subtotal without changing summaries and resets bank options with period', async () => {
  const summaries = [...container.querySelectorAll('.summary-card')].map((item) => item.textContent)
  const bankHeader = container.querySelector<HTMLButtonElement>('.transactions-table th:nth-child(4) button')!
  await act(async () => bankHeader.click())
  expect(bankHeader.closest('th')?.getAttribute('aria-sort')).toBe('ascending')
  expect([...container.querySelectorAll('.transactions-table tbody tr td:nth-child(4)')].map((item) => item.textContent)).toEqual(['Banco A', 'Banco B', 'Não informado'])
  await choose('Banco', 'bank:b')
  expect(container.querySelector('#lancamentos [role="status"]')?.textContent).toContain('Banco: Banco B')
  expect(container.querySelector('#lancamentos [role="status"]')?.textContent).toContain('20,00')
  expect(container.querySelectorAll('.transactions-table tbody tr')).toHaveLength(1)
  expect([...container.querySelectorAll('.summary-card')].map((item) => item.textContent)).toEqual(summaries)
  await choose('Banco', 'missing')
  expect(container.querySelector('.transactions-table tbody')?.textContent).toContain('Legado')
  await act(async () => button('Outubro').click())
  expect([...select('Banco').options].map((option) => option.value)).toEqual(['all', 'bank:c'])
  expect(select('Banco').value).toBe('all')
})

it('reports download failures without breaking the dashboard', async () => {
  expect(button('Baixar JSON')).toBeDefined()
  createObjectURL.mockImplementationOnce(() => { throw new Error('blocked') })
  await act(async () => button('Baixar JSON').click())
  expect(container.querySelector('[role="alert"]')?.textContent).toContain('Não foi possível gerar o arquivo')
  expect(container.querySelectorAll('.summary-card')).toHaveLength(4)
})

it('exports only original statements and audits while displaying ledger gains and unknown-bank movements', async () => {
  const original: Month = {
    ...month,
    transactions: [...month.transactions, { date: '2026-09-04', description: 'Principal vinculado', categoryId: 'food', type: 'expense', amount: -50, bankId: 'a', loanMovementId: 'loan-1' }],
    audit: { version: 1, status: 'ok', checks: [{ id: 'income', label: 'Ganhos originais', expected: 100, actual: 100, difference: 0 }], uncategorized: { count: 0, total: 0, signedTotal: 0 }, duplicates: [], transactionTotals: { income: 100, expense: 80, saving: 0, redemption: 0 }, warnings: [] },
  }
  await act(async () => {
    client.setQueryData(['months'], [original, other])
    client.setQueryData(['loans'], { people: [{ id: 'person-1', name: 'Ana' }], loans: [{
      id: 'loan-1', personId: 'person-1', principalCents: 5000, lentOn: '2026-09-04', description: '',
      repayments: [{ id: 'repayment-1', amountCents: 2500, paidOn: '2026-09-05', method: 'cash', note: '' }, { id: 'repayment-2', amountCents: 2500, paidOn: '2026-11-05', method: 'cash', note: '' }],
    }] })
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
  expect(container.querySelector('.summary-card')?.textContent).toContain('125,00')
  expect(container.querySelector('details')?.textContent).toContain('Ganhos originais')
  expect(container.querySelector('details')?.textContent).not.toContain('125,00')
  await choose('Banco', 'missing')
  expect(container.querySelector('.transactions-table tbody')?.textContent).toContain('Dinheiro')
  expect(container.querySelector('.transactions-table tbody')?.textContent).not.toContain('Principal vinculado')
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  await act(async () => button('Baixar JSON').click())
  expect(JSON.parse(await blobText(createObjectURL.mock.calls[0][0]))).toEqual(original)
  await act(async () => button('Todos os meses').click())
  expect(container.querySelectorAll('details')).toHaveLength(2)
  await act(async () => button('Baixar JSON').click())
  expect(JSON.parse(await blobText(createObjectURL.mock.calls[1][0]))).toEqual({ months: [original, other] })
  await act(async () => button('11 de 2026').click())
  expect(button('Baixar JSON').disabled).toBe(true)
  expect(container.querySelector('details')).toBeNull()
})
