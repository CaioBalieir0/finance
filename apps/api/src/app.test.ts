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

  it('documenta os endpoints exatos de meses e emprestimos', async () => {
    const response = await app.request('/api/openapi.json')
    expect(response.status).toBe(200)
    const document = await response.json()
    expect(document.openapi).toMatch(/^3\./)
    expect(Object.keys(document.paths).sort()).toEqual([
      '/api/health', '/api/loans', '/api/loans/{id}', '/api/loans/{id}/confirmation',
      '/api/loans/{id}/repayments', '/api/months', '/api/months/import', '/api/months/{id}', '/api/people',
    ])
    expect(document.paths['/api/health'].get.responses['200']).toBeDefined()
    expect(document.info.description).toContain('centavos')
    expect(document.paths['/api/loans'].get.responses['200']).toBeDefined()
    for (const path of ['/api/people', '/api/loans', '/api/loans/{id}/repayments']) {
      expect(Object.keys(document.paths[path].post.responses).sort()).toEqual(['200', '201', '400', '404', '409', '500'])
    }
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

  it('documenta unidades, campos coordenados, confirmacoes e limites monetarios', async () => {
    const document = await (await app.request('/api/openapi.json')).json()
    const create = document.paths['/api/loans'].post
    const input = create.requestBody.content['application/json'].schema
    expect(input.required).toEqual(expect.arrayContaining(['id', 'personId', 'principalCents', 'lentOn', 'purposeConfirmed']))
    expect(input.required).not.toContain('sourceKey')
    expect(input.properties.purposeConfirmed.const).toBe(true)
    expect(input.properties.principalCents).toMatchObject({ type: 'integer', maximum: 2147483647 })
    expect(input.properties.sourceKey.minLength).toBe(1)
    const output = create.responses['201'].content['application/json'].schema.properties.loan
    expect(Object.keys(output.properties).sort()).toEqual([
      'confirmedOn', 'description', 'dueOn', 'id', 'lentOn', 'personId', 'principalCents', 'remainingCents', 'repaidCents', 'repayments', 'sourceKey',
    ])
    expect(Object.keys(output.properties.repayments.items.properties).sort()).toEqual([
      'amountCents', 'id', 'loanId', 'method', 'note', 'paidOn', 'sourceKey',
    ])
    expect(document.paths['/api/loans/{id}/repayments'].post.requestBody.content['application/json'].schema.properties.receivedConfirmed.const).toBe(true)
    expect(document.paths['/api/loans/{id}/confirmation'].post.requestBody.content['application/json'].schema.required.sort()).toEqual(['confirmedOn', 'repaidCents'])
    const summary = document.paths['/api/months/import'].post.requestBody.content['application/json'].schema.properties.summary
    expect(summary.properties.loansLentTotal.minimum).toBe(0)
    expect(summary.properties.loanRepaymentsTotal.minimum).toBe(0)
    expect(summary.required).not.toContain('loansLentTotal')
    expect(summary.required).not.toContain('loanRepaymentsTotal')
  })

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
