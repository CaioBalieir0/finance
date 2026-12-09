import { describe, expect, it } from 'vitest'
import app from './app'

describe('API basica', () => {
  it('preserva o health check', async () => {
    const response = await app.request('/api/health')
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ status: 'ok' })
  })

  it('rejeita uma importacao invalida', async () => {
    const response = await app.request('/api/months/import', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: 'invalido' }),
    })
    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({
      success: false,
      error: { name: 'ZodError', issues: expect.any(Array) },
    })
  })
})
