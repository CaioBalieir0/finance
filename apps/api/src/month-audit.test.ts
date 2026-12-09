import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { monthAuditSchema, monthSchema } from '@finance/contracts'
import * as finance from './finance'

const sampleMonth = {
  id: '2026-01', label: 'Janeiro', currency: 'BRL',
  summary: { incomeTotal: 100, expenseTotal: 50, savedApplied: 20, savedRedeemed: 5, savedNet: 15, statementIncomeTotal: 105, statementExpenseTotal: 70 },
  categories: [{ id: 'compras', label: 'Compras', total: 50 }],
  incomeSources: [{ id: 'salario', label: 'Salario', total: 100 }],
  transactions: [
    { date: '2026-01-01', description: 'Salario', categoryId: 'salario', type: 'income', amount: 100, bankId: 'bank:one', bankLabel: 'Banco Um' },
    { date: '2026-01-02', description: 'Compra', categoryId: 'compras', type: 'expense', amount: -50, bankId: 'bank:one', bankLabel: 'Banco Um' },
    { date: '2026-01-03', description: 'Aplicacao', categoryId: 'compras', type: 'saving', amount: -20, bankId: 'bank:one', bankLabel: 'Banco Um' },
    { date: '2026-01-04', description: 'Resgate', categoryId: 'compras', type: 'redemption', amount: 5, bankId: 'bank:one', bankLabel: 'Banco Um' },
  ],
  importMetadata: { detailCoverage: 'complete', sources: [{ fileName: 'extrato.csv', bankId: 'bank:one', bankLabel: 'Banco Um' }] },
}

describe('contratos de origem e importacao', () => {
  it('preserva banco e metadados e aceita origem legada omitida', () => {
    expect(monthSchema.parse(sampleMonth)).toMatchObject(sampleMonth)
    const legacy = monthSchema.parse({ ...sampleMonth, transactions: [{ ...sampleMonth.transactions[0], bankId: undefined, bankLabel: undefined }] })
    expect(legacy.transactions[0].bankId).toBeUndefined()
  })

  it('rejeita pares incompletos, vazios e rotulos inconsistentes no mes', () => {
    for (const bank of [{ bankId: 'x' }, { bankLabel: 'Banco' }, { bankId: ' ', bankLabel: 'Banco' }, { bankId: null, bankLabel: 'Banco' }]) {
      expect(monthSchema.safeParse({ ...sampleMonth, transactions: [{ ...sampleMonth.transactions[0], bankId: undefined, bankLabel: undefined, ...bank }] }).success).toBe(false)
    }
    expect(monthSchema.safeParse({ ...sampleMonth, transactions: sampleMonth.transactions.map((t, i) => ({ ...t, bankLabel: i ? 'Outro' : t.bankLabel })) }).success).toBe(false)
    expect(monthSchema.safeParse({ ...sampleMonth, importMetadata: { sources: [{ bankId: 'bank:one', bankLabel: 'Outro' }] } }).success).toBe(false)
  })

  it('valida datas, valores e limites dos metadados sem exigir banco nas fontes', () => {
    expect(monthSchema.parse({ ...sampleMonth, importMetadata: null }).importMetadata).toBeNull()
    expect(monthSchema.safeParse({ ...sampleMonth, importMetadata: { sources: [{ fileName: 'legado.csv' }], ignoredTransfers: [{ date: '2026-01-02', amount: 10 }] } }).success).toBe(true)
    for (const importMetadata of [
      { detailCoverage: 'other' }, { sources: [{ fileName: 'x'.repeat(501) }] },
      { ignoredTransfers: [{ date: '2026-02-30', amount: 1 }] }, { ignoredTransfers: [{ amount: -1 }] },
    ]) expect(monthSchema.safeParse({ ...sampleMonth, importMetadata }).success).toBe(false)
  })

  it('exige ID e nome juntos quando a fonte declara banco', () => {
    for (const source of [{ bankId: 'one' }, { bankLabel: 'Banco Um' }]) {
      expect(monthSchema.safeParse({ ...sampleMonth, importMetadata: { sources: [source] } }).success).toBe(false)
    }
    expect(monthSchema.safeParse({ ...sampleMonth, importMetadata: { sources: [{ fileName: 'legado.csv' }] } }).success).toBe(true)
  })

  it('aceita nulls e IDs sem palavras reservadas, mas preserva pares conhecidos', () => {
    for (const bankId of ['all', 'unknown', 'bank:all', null, undefined]) {
      const transaction = { ...sampleMonth.transactions[0], bankId, bankLabel: bankId == null ? bankId : 'Banco' }
      expect(monthSchema.safeParse({ ...sampleMonth, importMetadata: undefined, transactions: [transaction] }).success).toBe(true)
    }
  })
})

describe('auditoria mensal', () => {
  it('mantem o exemplo documentado importavel e totalmente conciliado', () => {
    const example = JSON.parse(readFileSync(new URL('../../../docs/month-import.example.json', import.meta.url), 'utf8'))
    expect(finance.auditedMonth(example).audit?.status).toBe('ok')
  })
  it('concilia resumo, detalhes, extrato e aplicacoes sem contar aplicacoes como gastos', () => {
    const audit = finance.computeMonthAudit(monthSchema.parse(sampleMonth))
    expect(audit.status).toBe('ok')
    expect(audit.version).toBe(1)
    expect(audit.transactionTotals).toEqual({ income: 100, expense: 50, saving: 20, redemption: 5 })
    expect(audit.checks.length).toBeGreaterThanOrEqual(11)
    expect(audit.checks.every((check) => check.difference === 0)).toBe(true)
    expect(audit.warnings).toEqual([])
    expect(monthAuditSchema.parse(audit)).toEqual(audit)
    expect(Object.keys(audit).sort()).toEqual(['checks', 'duplicates', 'status', 'transactionTotals', 'uncategorized', 'version', 'warnings'])
  })

  it('aceita detalhes parciais mas aponta divergencia com diferenca real menos esperado', () => {
    const month = monthSchema.parse({ ...sampleMonth, transactions: [], importMetadata: { detailCoverage: 'partial' } })
    const audit = finance.computeMonthAudit(month)
    expect(audit.status).toBe('divergences')
    expect(audit.checks).toContainEqual(expect.objectContaining({ id: 'transactions.expense', expected: 50, actual: 0, difference: -50 }))
    expect(audit.warnings.join(' ')).toMatch(/parcial/i)
  })

  it('calcula em centavos e arredonda cada movimento antes de somar', () => {
    const month = monthSchema.parse(sampleMonth)
    month.summary.expenseTotal = 0.3
    month.categories[0].total = 0.3
    month.transactions = [0.1, 0.2].map((amount) => ({ ...month.transactions[1], amount: -amount }))
    const audit = finance.computeMonthAudit(month)
    expect(audit.checks.find((check) => check.id === 'transactions.expense')).toMatchObject({ actual: 0.3, expected: 0.3, difference: 0 })
    month.transactions[0].amount = -0.105
    expect(finance.computeMonthAudit(month).transactionTotals.expense).toBe(0.31)
  })

  it('arredonda meias casas decimais sem erro binario em magnitudes maiores', () => {
    const month = monthSchema.parse(sampleMonth)
    month.transactions = [{ ...month.transactions[1], amount: -10.075 }]
    expect(finance.computeMonthAudit(month).transactionTotals.expense).toBe(10.08)
  })

  it('mantem equacoes com emprestimos e detecta divergencias nos resumos de dados antigos', () => {
    const month = monthSchema.parse(sampleMonth)
    month.summary.loansLentTotal = 3
    month.summary.loanRepaymentsTotal = 2
    month.summary.statementExpenseTotal += 3
    month.summary.statementIncomeTotal += 2
    expect(finance.computeMonthAudit(month).status).toBe('ok')
    month.summary.savedNet += 0.01
    month.categories[0].total += 0.02
    month.incomeSources[0].total += 0.03
    const audit = finance.computeMonthAudit(month)
    expect(audit.status).toBe('divergences')
    expect(audit.checks.find((check) => check.id === 'summary.savedNet')?.difference).toBe(-0.01)
    expect(audit.checks.find((check) => check.id === 'summary.categories')?.difference).toBe(0.02)
    expect(audit.checks.find((check) => check.id === 'summary.sources')?.difference).toBe(0.03)
  })

  it('soma todos os sem-categoria, preserva indices de duplicatas e separa bancos', () => {
    const month = monthSchema.parse(sampleMonth)
    const tx = { ...month.transactions[1], categoryId: 'sem-categoria', amount: -10 }
    month.transactions = [tx, { ...tx, description: '  COMPRA  ' }, { ...tx, bankId: 'two' }, { ...tx, type: 'income', amount: 4 }]
    const audit = finance.computeMonthAudit(month)
    expect(audit.uncategorized).toEqual({ count: 4, total: 34, signedTotal: -26 })
    expect(audit.duplicates).toEqual([{ indexes: [0, 1] }])
    expect(month.transactions).toHaveLength(4)
    expect(audit.warnings.join(' ')).toMatch(/duplicad/i)
    expect(audit.warnings.join(' ')).toMatch(/categoria/i)
  })

  it('avisa cobertura ausente, banco desconhecido e datas fora do mes', () => {
    const month = monthSchema.parse(sampleMonth)
    delete month.importMetadata
    month.transactions[0] = { ...month.transactions[0], date: '2025-12-31', bankId: null, bankLabel: null }
    const audit = finance.computeMonthAudit(month)
    expect(audit.status).toBe('warnings')
    expect(audit.warnings.join(' ')).toMatch(/cobertura/i)
    expect(audit.warnings.join(' ')).toMatch(/banco/i)
    expect(audit.warnings.join(' ')).toMatch(/fora do mes/i)
  })
})
