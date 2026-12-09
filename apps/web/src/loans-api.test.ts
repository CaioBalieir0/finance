import { afterEach, describe, expect, it, vi } from 'vitest'
import { confirmLoan, createLoan, createPerson, createRepayment, fetchLoans, LoanHttpError } from './loans-api'

afterEach(() => vi.unstubAllGlobals())

describe('loan API', () => {
  it('retains the HTTP status on typed errors for definitive and uncertain failures', async () => {
    for (const status of [400, 404, 409, 503]) {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ message: 'Falha' }, { status })))
      const error = await createPerson({ id: 'p', name: 'Ana' }).catch((error: unknown) => error)
      expect(error).toBeInstanceOf(LoanHttpError)
      expect(error).toMatchObject({ status, message: 'Falha' })
    }
  })
  it('loads the full ledger, not a selected month', async () => {
    const ledger = { people: [], loans: [] }
    const fetch = vi.fn().mockResolvedValue(Response.json(ledger))
    vi.stubGlobal('fetch', fetch)
    expect(await fetchLoans()).toEqual(ledger)
    expect(fetch).toHaveBeenCalledWith('/api/loans', undefined)
  })
  it('sends client IDs, confirmations and exact cents without automatically retrying', async () => {
    const fetch = vi.fn().mockImplementation(() => Promise.resolve(Response.json({ person: { id: 'p', name: 'Ana' }, loan: { id: 'l' } })))
    vi.stubGlobal('fetch', fetch)
    await createPerson({ id: 'p', name: 'Ana' })
    await createLoan({ id: 'l', personId: 'p', principalCents: 101, lentOn: '2026-12-08', purposeConfirmed: true })
    await createRepayment('l', { id: 'r', amountCents: 1, paidOn: '2026-12-08', method: 'cash', note: '', receivedConfirmed: true })
    await confirmLoan('l', { confirmedOn: '2026-12-08', repaidCents: 1 })
    expect(fetch.mock.calls.map(([path]) => path)).toEqual(['/api/people', '/api/loans', '/api/loans/l/repayments', '/api/loans/l/confirmation'])
    expect(JSON.parse(fetch.mock.calls[2][1].body)).toMatchObject({ id: 'r', method: 'cash', receivedConfirmed: true, amountCents: 1 })
  })
  it.each([
    [{ message: 'Dados inválidos', issues: [{ path: ['principalCents'], message: 'Valor positivo obrigatório' }] }, /Dados inválidos.*principalCents.*Valor positivo obrigatório/],
    [{ error: { issues: [{ path: ['paidOn'], message: 'Data inválida' }] } }, /paidOn.*Data inválida/],
    [{ message: 'Saldo alterado' }, /Saldo alterado/],
  ])('explains validation errors: %j', async (body, expected) => {
    const fetch = vi.fn().mockResolvedValue(Response.json(body, { status: 400 }))
    vi.stubGlobal('fetch', fetch)
    await expect(createPerson({ id: 'p', name: 'Ana' })).rejects.toThrow(expected)
    expect(fetch).toHaveBeenCalledTimes(1)
  })
  it('handles non-JSON errors without losing a useful message', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('bad gateway', { status: 502 })))
    await expect(fetchLoans()).rejects.toThrow(/502/)
  })
})
