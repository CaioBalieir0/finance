import { describe, expect, it } from 'vitest'
import app from './app'

describe('documentacao da API', () => {
  it('serve o Scalar conectado ao documento OpenAPI', async () => {
    const response = await app.request('/api/docs')
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('text/html')
    const html = await response.text()
    expect(html).toContain('/api/openapi.json')
    expect(html).toContain('@scalar/api-reference')
    expect(html).not.toContain('proxy.scalar.com')
  })

  it('documenta apenas os quatro endpoints existentes', async () => {
    const response = await app.request('/api/openapi.json')
    expect(response.status).toBe(200)
    const document = await response.json()
    expect(document.openapi).toMatch(/^3\./)
    expect(Object.keys(document.paths).sort()).toEqual([
      '/api/health', '/api/months', '/api/months/import', '/api/months/{id}',
    ])
    expect(document.paths['/api/health'].get.responses['200']).toBeDefined()
    expect(Object.keys(document.paths['/api/months'].get.responses).sort()).toEqual(['200', '500'])
    expect(Object.keys(document.paths['/api/months/{id}'].get.responses).sort()).toEqual(['200', '404', '500'])
    expect(Object.keys(document.paths['/api/months/import'].post.responses).sort()).toEqual(['201', '400', '500'])
    expect(document.paths['/api/months/{id}'].get.parameters).toContainEqual(
      expect.objectContaining({ name: 'id', in: 'path', required: true }),
    )
  })

  it('gera o corpo de importacao e as respostas a partir dos contratos', async () => {
    const response = await app.request('/api/openapi.json')
    expect(response.status).toBe(200)
    const document = await response.json()
    const operation = document.paths['/api/months/import'].post
    const media = operation.requestBody.content['application/json']
    expect(operation.requestBody.required).toBe(true)
    expect(media.schema.required).toEqual(expect.arrayContaining([
      'id', 'label', 'currency', 'summary', 'categories', 'incomeSources', 'transactions',
    ]))
    expect(media.schema.properties.id.pattern).toContain('0[1-9]')
    expect(media.schema.properties.currency.const).toBe('BRL')
    expect(media.schema.properties.summary.properties.expenseTotal.minimum).toBe(0)
    expect(media.schema.properties.transactions.items.properties.type.enum).toEqual([
      'income', 'expense', 'saving', 'redemption',
    ])
    const { monthSchema } = await import('@finance/contracts')
    expect(monthSchema.safeParse(media.example).success).toBe(true)
    const result = operation.responses['201'].content['application/json'].schema
    expect(result.required).toEqual(expect.arrayContaining(['month', 'imported']))
    expect(result.properties.month.properties.id).toEqual(media.schema.properties.id)
  })

  it('preserva o health check', async () => {
    const response = await app.request('/api/health')
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ status: 'ok' })
  })

  it('preserva o formato de erro de validacao da importacao', async () => {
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
