// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { LoansPage } from './LoansPage'
import { formatCurrency, formatDate } from './utils'

const loan = { id: 'loan-1', personId: 'person-1', principalCents: 10000, lentOn: '2026-01-10', dueOn: null, description: 'Ajuda', sourceKey: null, confirmedOn: null, repayments: [], repaidCents: 0, remainingCents: 10000 }
let container: HTMLDivElement
let root: Root
let client: QueryClient
let fetchMock: ReturnType<typeof vi.fn>

beforeEach(async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { retry: 3 } } })
  client.setQueryData(['loans'], { people: [{ id: 'person-1', name: 'Ana' }], loans: [loan] })
  fetchMock = vi.fn().mockResolvedValue(Response.json({ loan }))
  vi.stubGlobal('fetch', fetchMock)
  await act(async () => { root.render(<QueryClientProvider client={client}><LoansPage /></QueryClientProvider>) })
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  client.clear()
  vi.unstubAllGlobals()
})

function form(name: string) { return container.querySelector<HTMLFormElement>(`form[aria-label="${name}"]`)! }
async function fill(parent: HTMLElement, name: string, value: string) {
  const input = parent.querySelector<HTMLInputElement | HTMLSelectElement>(`[name="${name}"]`)!
  await act(async () => {
    const prototype = input.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype
    Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event(input.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true }))
  })
}
async function check(parent: HTMLElement, name: string) {
  await act(async () => parent.querySelector<HTMLInputElement>(`[name="${name}"]`)!.click())
}
async function submit(parent: HTMLFormElement) {
  await act(async () => { parent.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); await new Promise((resolve) => setTimeout(resolve, 5)) })
}

it('requires receipt confirmation, preserves the repayment and UUID after an uncertain error, and invalidates only the ledger', async () => {
  const invalidate = vi.spyOn(client, 'invalidateQueries').mockResolvedValue()
  fetchMock.mockRejectedValueOnce(new Error('Connexion interrompue')).mockResolvedValueOnce(Response.json({ loan }))
  const repayment = form(`Registrar devolução de ${formatCurrency(100)} emprestados em ${formatDate(loan.lentOn)}`)
  await fill(repayment, 'amount', '12,34')
  await fill(repayment, 'method', 'cash')
  await submit(repayment)
  expect(fetchMock).not.toHaveBeenCalled()
  await check(repayment, 'received')
  await submit(repayment)
  expect(fetchMock).toHaveBeenCalledTimes(1)
  expect(repayment.querySelector<HTMLInputElement>('[name="amount"]')!.value).toBe('12,34')
  expect(container.textContent).toContain('Connexion interrompue')
  const first = JSON.parse(fetchMock.mock.calls[0][1].body)
  expect(first).toMatchObject({ amountCents: 1234, method: 'cash', note: '', receivedConfirmed: true })
  await submit(repayment)
  expect(fetchMock).toHaveBeenCalledTimes(2)
  expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual(first)
  expect(invalidate).toHaveBeenCalledWith({ queryKey: ['loans'] })
})

it('preserves person and loan creation UUIDs on retries and requires loan-purpose confirmation', async () => {
  vi.spyOn(client, 'invalidateQueries').mockResolvedValue()
  const person = form('Cadastrar pessoa')
  await fill(person, 'name', 'Outra Ana')
  fetchMock.mockRejectedValueOnce(new Error('Sem resposta')).mockResolvedValueOnce(Response.json({ person: { id: 'person-1', name: 'Outra Ana' } }))
  await submit(person)
  await submit(person)
  expect(fetchMock.mock.calls[0][1].body).toBe(fetchMock.mock.calls[1][1].body)
  const create = form('Registrar empréstimo')
  await fill(create, 'principal', '29,99')
  await submit(create)
  expect(fetchMock).toHaveBeenCalledTimes(2)
  await check(create, 'purpose')
  fetchMock.mockRejectedValueOnce(new Error('Sem resposta')).mockResolvedValueOnce(Response.json({ loan }))
  await submit(create)
  await submit(create)
  expect(fetchMock.mock.calls[2][1].body).toBe(fetchMock.mock.calls[3][1].body)
  expect(JSON.parse(fetchMock.mock.calls[2][1].body)).toMatchObject({ purposeConfirmed: true, principalCents: 2999 })
})

it('blocks duplicate in-flight submissions and posts the explicit confirmation snapshot', async () => {
  vi.spyOn(client, 'invalidateQueries').mockResolvedValue()
  let resolve!: (value: Response) => void
  fetchMock.mockImplementation(() => new Promise<Response>((done) => { resolve = done }))
  const confirmation = form(`Confirmar saldo de ${formatCurrency(100)} emprestados em ${formatDate(loan.lentOn)}`)
  await submit(confirmation)
  expect(fetchMock).not.toHaveBeenCalled()
  await check(confirmation, 'reviewed')
  await submit(confirmation)
  await submit(confirmation)
  expect(fetchMock).toHaveBeenCalledTimes(1)
  expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ repaidCents: 0 })
  expect(fetchMock.mock.calls[0][0]).toBe('/api/loans/loan-1/confirmation')
  expect(confirmation.querySelector<HTMLButtonElement>('button[type="submit"]')!.disabled).toBe(true)
  await act(async () => { resolve(Response.json({ loan })); await new Promise((done) => setTimeout(done, 5)) })
})

it.each([400, 404, 422])('allows correcting definitive HTTP %s without changing the creation UUID', async (status) => {
  vi.spyOn(client, 'invalidateQueries').mockResolvedValue()
  fetchMock.mockResolvedValueOnce(Response.json({ message: 'Data inválida' }, { status })).mockResolvedValueOnce(Response.json({ loan }))
  const create = form('Registrar empréstimo')
  await fill(create, 'principal', '20,00')
  await check(create, 'purpose')
  await submit(create)
  expect(create.querySelector('fieldset')!.disabled).toBe(false)
  expect(create.textContent).not.toContain('Tente novamente para reenviar')
  await fill(create, 'lentOn', '2026-12-01')
  await fill(create, 'principal', '25,00')
  await submit(create)
  const first = JSON.parse(fetchMock.mock.calls[0][1].body)
  const corrected = JSON.parse(fetchMock.mock.calls[1][1].body)
  expect(corrected).toMatchObject({ id: first.id, principalCents: 2500, lentOn: '2026-12-01' })
})

it('refreshes a conflicting confirmation snapshot and requires a fresh explicit review', async () => {
  const updated = { ...loan, repaidCents: 2000, remainingCents: 8000 }
  fetchMock.mockResolvedValueOnce(Response.json({ message: 'Saldo alterado' }, { status: 409 }))
    .mockResolvedValueOnce(Response.json({ people: [{ id: 'person-1', name: 'Ana' }], loans: [updated] }))
    .mockResolvedValueOnce(Response.json({ loan: updated }))
    .mockResolvedValueOnce(Response.json({ people: [{ id: 'person-1', name: 'Ana' }], loans: [updated] }))
  const confirmation = form(`Confirmar saldo de ${formatCurrency(100)} emprestados em ${formatDate(loan.lentOn)}`)
  await check(confirmation, 'reviewed')
  await submit(confirmation)
  expect(fetchMock.mock.calls[1][0]).toBe('/api/loans')
  expect(confirmation.querySelector('fieldset')!.disabled).toBe(false)
  expect(confirmation.querySelector<HTMLInputElement>('[name="reviewed"]')!.checked).toBe(false)
  expect(confirmation.textContent).toContain('Recarregue')
  await submit(confirmation)
  expect(fetchMock).toHaveBeenCalledTimes(2)
  await check(confirmation, 'reviewed')
  await submit(confirmation)
  expect(JSON.parse(fetchMock.mock.calls[2][1].body)).toMatchObject({ repaidCents: 2000 })
})

it('does not silently replace a conflicting creation UUID or blindly replay the rejected payload', async () => {
  vi.spyOn(client, 'invalidateQueries').mockResolvedValue()
  fetchMock.mockResolvedValueOnce(Response.json({ message: 'ID já utilizado com dados diferentes' }, { status: 409 }))
  const person = form('Cadastrar pessoa')
  await fill(person, 'name', 'Bia')
  await submit(person)
  expect(person.querySelector('fieldset')!.disabled).toBe(false)
  expect(person.textContent).toContain('Recarregue')
  await submit(person)
  expect(fetchMock).toHaveBeenCalledTimes(1)
  const first = JSON.parse(fetchMock.mock.calls[0][1].body)
  fetchMock.mockResolvedValueOnce(Response.json({ message: 'Confira o cadastro existente' }, { status: 409 }))
  await fill(person, 'name', 'Ana corrigida')
  await submit(person)
  expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({ ...first, name: 'Ana corrigida' })
})

it('keeps the exact payload frozen after a server failure until user-triggered replay', async () => {
  vi.spyOn(client, 'invalidateQueries').mockResolvedValue()
  fetchMock.mockResolvedValueOnce(Response.json({ message: 'Resposta incerta' }, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ person: { id: 'person-1', name: 'Ana' } }))
  const person = form('Cadastrar pessoa')
  await fill(person, 'name', 'Bia')
  await submit(person)
  expect(person.querySelector('fieldset')!.disabled).toBe(true)
  expect(person.textContent).toContain('idempotente')
  await submit(person)
  expect(fetchMock.mock.calls[0][1].body).toBe(fetchMock.mock.calls[1][1].body)
})

it('renders and renews all creation IDs on HTTP without crypto.randomUUID', async () => {
  vi.spyOn(client, 'invalidateQueries').mockResolvedValue()
  const getRandomValues = vi.fn(crypto.getRandomValues.bind(crypto))
  vi.stubGlobal('crypto', { getRandomValues })
  await act(async () => {
    root.unmount()
    root = createRoot(container)
    root.render(<QueryClientProvider client={client}><LoansPage /></QueryClientProvider>)
  })
  fetchMock.mockResolvedValueOnce(Response.json({ person: { id: 'person-1', name: 'Bia' } }))
    .mockResolvedValueOnce(Response.json({ loan }))
    .mockResolvedValueOnce(Response.json({ loan }))
  const person = form('Cadastrar pessoa')
  await fill(person, 'name', 'Bia')
  await submit(person)
  const create = form('Registrar empréstimo')
  await fill(create, 'principal', '20,00')
  await check(create, 'purpose')
  await submit(create)
  const repayment = form(`Registrar devolução de ${formatCurrency(100)} emprestados em ${formatDate(loan.lentOn)}`)
  await fill(repayment, 'amount', '1,00')
  await check(repayment, 'received')
  await submit(repayment)
  expect(fetchMock).toHaveBeenCalledTimes(3)
  for (const [, options] of fetchMock.mock.calls) {
    expect(JSON.parse(options.body).id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/)
  }
  expect(getRandomValues).toHaveBeenCalledTimes(6)
})
