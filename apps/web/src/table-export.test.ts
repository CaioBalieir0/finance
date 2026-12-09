import { describe, expect, it } from 'vitest'
import ExcelJS from 'exceljs'
import { createExportFile, type ExportTable } from './table-export'

const table: ExportTable = {
  title: 'Lançamentos do mês',
  filename: 'lancamentos-2026-09',
  columns: [{ label: 'Descrição' }, { label: 'Valor', format: 'currency' }],
  rows: [['Café; "especial"\nManhã', -20.5], ['=HYPERLINK("ruim")', 100]],
  footer: ['Total filtrado', 79.5],
}

describe('table exports', () => {
  it('exports UTF-8 CSV with Brazilian numbers, escaped cells and formula protection', async () => {
    const file = await createExportFile(table, 'csv')
    expect(file.name).toBe('lancamentos-2026-09.csv')
    expect(file.blob.type).toBe('text/csv;charset=utf-8')
    expect(new Uint8Array(await file.blob.arrayBuffer()).slice(0, 3)).toEqual(new Uint8Array([239, 187, 191]))
    expect(await file.blob.text()).toBe('Descrição;Valor\r\n"Café; ""especial""\nManhã";-20,50\r\n"\'=HYPERLINK(""ruim"")";100,00\r\nTotal filtrado;79,50')
  })

  it('creates a real Excel workbook preserving row order, accents and numeric amounts', async () => {
    const file = await createExportFile(table, 'xlsx')
    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.load(await file.blob.arrayBuffer())
    const sheet = workbook.worksheets[0]
    expect(file.name).toBe('lancamentos-2026-09.xlsx')
    expect(sheet.getRow(1).values).toEqual([undefined, 'Descrição', 'Valor'])
    expect(sheet.getCell('A2').value).toBe(table.rows[0][0])
    expect(sheet.getCell('B2').value).toBe(-20.5)
    expect(sheet.getCell('B2').numFmt).toContain('R$')
    expect(sheet.getCell('A3').value).toBe('=HYPERLINK("ruim")')
    expect(sheet.getCell('B4').value).toBe(79.5)
    expect(sheet.rowCount).toBe(4)
  })

  it('creates a multi-page PDF with repeated headers and all rows', async () => {
    const file = await createExportFile({ ...table, title: 'Comparativo mensal', rows: Array.from({ length: 150 }, (_, index) => [`Linha ${index + 1}`, index]) }, 'pdf')
    const content = await file.blob.text()
    expect(file.name).toBe('lancamentos-2026-09.pdf')
    expect(file.blob.type).toBe('application/pdf')
    expect(content.startsWith('%PDF-')).toBe(true)
    expect(content).toContain('Comparativo mensal')
    expect(content).toContain('Linha 150')
    expect(content.match(/\(Valor\)/g)!.length).toBeGreaterThan(1)
    expect(content).toContain('R$')
  })

  it('exports only the provided rows without including other data', async () => {
    const file = await createExportFile({ ...table, rows: [table.rows[1]], footer: undefined }, 'csv')
    expect(await file.blob.text()).not.toContain('especial')
    expect(await file.blob.text()).not.toContain('Total filtrado')
    expect((await file.blob.text()).split('\r\n')).toHaveLength(2)
  })

  it('uses displayed numeric precision without floating-point artifacts in CSV and PDF', async () => {
    const data: ExportTable = { title: 'Dados', filename: 'dados', columns: [{ label: 'Total', format: 'currency' }, { label: 'Participação', format: 'percent' }], rows: [[0.1 + 0.2, 200 / 3]] }
    expect(await (await createExportFile(data, 'csv')).blob.text()).toContain('0,30;66,7%')
    expect(await (await createExportFile(data, 'pdf')).blob.text()).toContain('(66,7%)')
  })

  it('normalizes decomposed Portuguese accents for the PDF font', async () => {
    const file = await createExportFile({ ...table, rows: [['Cafe\u0301', 1]], footer: undefined }, 'pdf')
    const bytes = new Uint8Array(await file.blob.arrayBuffer())
    expect(new TextDecoder('windows-1252').decode(bytes)).toContain('(Café)')
  })
})
