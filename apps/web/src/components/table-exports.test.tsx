import { beforeEach, describe, expect, it, vi } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import type { Month } from '@finance/contracts'
import type { ExportTable } from '../table-export'
import { TransactionsTable } from './TransactionsTable'
import { CategoryTable } from './CategoryTable'
import { ChartsView } from './ChartsView'
import { emptyFilters, filterTransactions, transactionRows } from '../view-model'
import { formatDate } from '../utils'
import { createExportFile } from '../table-export'
import ExcelJS from 'exceljs'

const exports = vi.hoisted(() => [] as ExportTable[])
vi.mock('./TableExportActions', () => ({ TableExportActions: ({ table }: { table: ExportTable }) => { exports.push(table); return null } }))
vi.mock('@mui/x-charts', () => ({ BarChart: () => null, LineChart: () => null }))

const month: Month = {
  id: '2026-09', label: 'Setembro de 2026', currency: 'BRL',
  summary: { incomeTotal: 100, expenseTotal: 30, savedApplied: 10, savedRedeemed: 0, savedNet: 10, statementIncomeTotal: 100, statementExpenseTotal: 40 },
  categories: [{ id: 'food', label: 'Alimentação', total: 20 }, { id: 'other', label: 'Outros', total: 10 }],
  incomeSources: [],
  transactions: [
    { date: '2026-09-01', description: 'Café', categoryId: 'food', type: 'expense', amount: -12, bankId: 'a', bankLabel: 'Banco A' },
    { date: '2026-09-30', description: 'Mercado', categoryId: 'food', type: 'expense', amount: -8 },
    { date: '2026-09-15', description: 'Compra', categoryId: 'other', type: 'expense', amount: -10 },
  ],
}

beforeEach(() => { exports.length = 0 })

describe('exports match visible tables', () => {
  it('exports filtered transactions in the displayed date order with their signed total', () => {
    const filtered = filterTransactions(transactionRows([month]), { ...emptyFilters, category: 'food', type: 'expense' })
    renderToStaticMarkup(<TransactionsTable transactions={filtered} />)
    expect(exports).toHaveLength(1)
    expect(exports[0].rows.map((row) => row[1])).toEqual(['Mercado', 'Café'])
    expect(exports[0].rows[0]).toEqual([formatDate('2026-09-30'), 'Mercado', 'Alimentação', 'Não informado', 'Gasto', -8])
    expect(exports[0].rows[1][3]).toBe('Banco A')
    expect(exports[0].columns[3].label).toBe('Banco')
    expect(exports[0].footer).toHaveLength(6)
    expect(exports[0].footer?.at(-1)).toBe(-20)
  })

  it('exports displayed category totals and percentages, not only the selected category', () => {
    renderToStaticMarkup(<CategoryTable month={month} selectedCategory="food" onSelectCategory={() => {}} />)
    expect(exports[0].rows).toEqual([['Alimentação', 20, 20 / 30 * 100], ['Outros', 10, 10 / 30 * 100]])
    expect(exports[0].footer).toEqual(['Total informado', 30, ''])
  })

  it('includes bank values and the six-column signed footer in real CSV, Excel and PDF files', async () => {
    renderToStaticMarkup(<TransactionsTable transactions={transactionRows([month])} />)
    const table = exports[0]
    const csv = await (await createExportFile(table, 'csv')).blob.text()
    expect(csv.split('\r\n')[0]).toContain('Categoria;Banco;Tipo;Valor')
    expect(csv).toContain(';Banco A;Gasto;-12,00')
    expect(csv).toContain(';Não informado;Gasto;-8,00')
    expect(csv).toContain('Total filtrado (com sinal);;;;;-30,00')
    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.load(await (await createExportFile(table, 'xlsx')).blob.arrayBuffer())
    const sheet = workbook.worksheets[0]
    expect(sheet.getCell('D1').value).toBe('Banco')
    expect(sheet.getCell('D4').value).toBe('Banco A')
    expect(sheet.getCell('F5').value).toBe(-30)
    expect(sheet.getCell('F5').numFmt).toContain('R$')
    const pdf = await (await createExportFile(table, 'pdf')).blob.text()
    expect(pdf).toContain('(Banco)')
    expect(pdf).toContain('(Banco A)')
    expect(pdf).toContain('(-R$ 30,00)')
  })

  it('exports every month in the chronological order of the comparison table', () => {
    renderToStaticMarkup(<ChartsView month={month} months={[{ ...month, id: '2026-10' }, month]} includeUncategorized />)
    expect(exports[0].rows).toEqual([['set/26', 100, 30, 10], ['out/26', 100, 30, 10]])
  })
})
