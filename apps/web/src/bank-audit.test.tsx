import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { monthSchema, type Month } from '@finance/contracts'
import { bankOptions, emptyFilters, filterTransactions, transactionRows } from './view-model'
import { createMonthExport } from './month-export'
import { MonthAudit } from './components/MonthAudit'
import { formatCurrency } from './utils'

const month = {
  id: '2026-09', label: 'Setembro de 2026', currency: 'BRL',
  summary: { incomeTotal: 100, expenseTotal: 30, savedApplied: 10, savedRedeemed: 0, savedNet: 10, statementIncomeTotal: 104, statementExpenseTotal: 46, loansLentTotal: 6, loanRepaymentsTotal: 4 },
  categories: [{ id: 'food', label: 'Alimentação', total: 30 }], incomeSources: [{ id: 'salary', label: 'Salário', total: 100 }],
  transactions: [
    { date: '2026-09-01', description: 'CAFÉ', categoryId: 'food', type: 'expense', amount: -20, bankId: 'all', bankLabel: 'Banco A', loanMovementId: '00000000-0000-4000-8000-000000000001' },
    { date: '2026-09-02', description: 'Compra', categoryId: 'food', type: 'expense', amount: -10, bankId: null, bankLabel: null },
    { date: '2026-09-10', description: 'Pagamento', categoryId: 'salary', type: 'income', amount: 100, bankId: 'missing', bankLabel: 'Banco B' },
  ],
  importMetadata: { detailCoverage: 'partial', sources: [{ fileName: 'extrato.csv', bankId: 'all', bankLabel: 'Banco A' }], ignoredTransfers: [{ date: '2026-09-02', description: 'Entre contas', amount: 12.34, fromBankId: 'all', toBankId: 'missing' }] },
  audit: { version: 1, status: 'divergences', checks: [{ id: 'expense', label: 'Gastos', expected: 31.23, actual: 30, difference: -1.23 }], uncategorized: { count: 2, total: 12.34, signedTotal: -12.34 }, duplicates: [{ indexes: [0, 2] }], transactionTotals: { income: 100, expense: 30, saving: 10, redemption: 5 }, warnings: ['Detalhamento parcial'] },
} satisfies Month

describe('bank scope and canonical month exports', () => {
  it('composes bank with category, search, type and inclusive dates in the current month scope', () => {
    const rows = transactionRows([month])
    const filters = { ...emptyFilters, bank: 'bank:all', search: 'cafe', category: 'food', type: 'expense', start: '2026-09-01', end: '2026-09-01' }
    expect(filterTransactions(rows, filters)).toEqual([rows[0]])
    expect(filterTransactions(rows, { ...filters, bank: 'bank:missing' })).toEqual([])
    expect(filterTransactions(rows, { ...emptyFilters, bank: 'missing' })).toEqual([rows[1]])
    expect(filterTransactions(rows, { ...emptyFilters, bank: 'bank:missing' })).toEqual([rows[2]])
    expect(bankOptions(rows)).toEqual([{ value: 'all', label: 'Todos os bancos' }, { value: 'bank:all', label: 'Banco A' }, { value: 'bank:missing', label: 'Banco B' }, { value: 'missing', label: 'Não informado' }])
    expect(bankOptions(transactionRows([{ ...month, transactions: [month.transactions[0]] }]))).toEqual([{ value: 'all', label: 'Todos os bancos' }, { value: 'bank:all', label: 'Banco A' }])
    expect(bankOptions([])).toEqual([{ value: 'all', label: 'Todos os bancos' }])
  })

  it('roundtrips full original monthly documents, preserves audit/metadata and strips runtime properties at every level', async () => {
    const polluted = { ...month, secret: 'private', summary: { ...month.summary, secret: 'private' }, categories: month.categories.map((item) => ({ ...item, secret: 'private' })), transactions: transactionRows([month]).map((row) => ({ ...row, secret: 'private' })), importMetadata: { ...month.importMetadata, secret: 'private', sources: month.importMetadata.sources.map((source) => ({ ...source, secret: 'private' })) }, audit: { ...month.audit, secret: 'private', checks: month.audit.checks.map((check) => ({ ...check, secret: 'private' })) } }
    const file = createMonthExport([polluted], false)
    expect(file.name).toBe('financas-2026-09.json')
    expect(file.blob.type).toBe('application/json;charset=utf-8')
    const text = await file.blob.text()
    expect(text).toBe(JSON.stringify(month, null, 2))
    expect(text).not.toMatch(/secret|rowId|categoryLabel/)
    expect(monthSchema.parse(JSON.parse(text))).toEqual(month)
    const other = { ...month, id: '2026-10', audit: undefined, importMetadata: null }
    const all = createMonthExport([polluted, other], true)
    expect(all.name).toBe('financas-todos-os-meses.json')
    expect(JSON.parse(await all.blob.text())).toEqual({ months: [month, { ...other }] })
    expect(polluted.transactions).toHaveLength(3)
  })

  it('renders read-only per-month audit, exact signed differences, separate savings/redemptions, sources and transfers', () => {
    const html = renderToStaticMarkup(<MonthAudit month={month} />)
    expect(html).toContain('<details')
    expect(html).toContain('<summary')
    for (const label of ['Setembro de 2026', 'Divergências', 'Esperado', 'Apurado', 'Diferença', formatCurrency(-1.23), 'Sem categoria', '12,34', '0, 2', 'Aplicações', 'Resgates', 'extrato.csv', 'Entre contas', 'Banco A', 'Detalhamento parcial']) expect(html).toContain(label)
    expect(html).not.toMatch(/<input|<select|<button|contenteditable/)
    expect(renderToStaticMarkup(<MonthAudit month={{ ...month, audit: undefined, importMetadata: undefined }} />)).toContain('Auditoria não disponível')
    expect(renderToStaticMarkup(<MonthAudit month={{ ...month, audit: { ...month.audit, status: 'ok' } }} />)).toContain('Sem divergências')
    expect(renderToStaticMarkup(<MonthAudit month={{ ...month, audit: { ...month.audit, status: 'warnings' } }} />)).toContain('Avisos')
  })
})
