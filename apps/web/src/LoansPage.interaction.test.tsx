// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { describe, expect, it, vi } from 'vitest'
import { LoansPage } from './LoansPage'
import { createPerson } from './loans-api'

const personId = '00000000-0000-4000-8000-000000000001'
vi.mock('./client-uuid', () => ({ clientUuid: () => '00000000-0000-4000-8000-000000000001' }))
vi.mock('./loans-api', async importOriginal => ({ ...await importOriginal<typeof import('./loans-api')>(), createPerson: vi.fn() }))
vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)

describe('person registration recovery', () => {
  it('can finish an uncertain request after the saved person appears in a refresh', async () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
    client.setQueryData(['loans'], { people: [], loans: [] })
    const container = document.createElement('div')
    document.body.append(container)
    const root = createRoot(container)
    vi.mocked(createPerson).mockRejectedValueOnce(new TypeError('Resposta perdida'))
    try {
      await act(async () => { root.render(<QueryClientProvider client={client}><LoansPage /></QueryClientProvider>) })
      const form = container.querySelector<HTMLFormElement>('form[aria-label="Cadastrar pessoa"]')!
      const name = form.querySelector<HTMLInputElement>('input[name="name"]')!
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(name, 'Ana')
        name.dispatchEvent(new Event('input', { bubbles: true }))
      })
      await act(async () => { form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) })
      await act(async () => {
        client.setQueryData(['loans'], { people: [{ id: personId, name: 'Ana' }], loans: [] })
        await new Promise(resolve => setTimeout(resolve, 0))
      })
      const retry = form.querySelector<HTMLButtonElement>('button[type="submit"]')!
      expect(retry.disabled).toBe(false)
      expect(retry.textContent).toBe('Tentar novamente')
      vi.mocked(createPerson).mockResolvedValueOnce({ person: { id: personId, name: 'Ana' } })
      await act(async () => { form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })) })
      expect(createPerson).toHaveBeenCalledTimes(2)
      expect(vi.mocked(createPerson).mock.calls[0]).toEqual(vi.mocked(createPerson).mock.calls[1])
      expect(name.value).toBe('')
    } finally {
      await act(async () => { root.unmount() })
      client.clear()
      container.remove()
      vi.clearAllMocks()
    }
  })
})
