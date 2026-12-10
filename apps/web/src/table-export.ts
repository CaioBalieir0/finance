export type ExportFormat = 'xlsx' | 'pdf' | 'csv';
export type ExportCell = string | number;
export type ExportTable = {
  title: string;
  filename: string;
  columns: { label: string; format?: 'currency' | 'percent' }[];
  rows: ExportCell[][];
  footer?: ExportCell[];
};

export async function createExportFile(
  table: ExportTable,
  format: ExportFormat,
): Promise<{ name: string; blob: Blob }> {
  const name = `${table.filename}.${format}`;
  const rows = table.footer ? [...table.rows, table.footer] : table.rows;
  if (format === 'csv') {
    const escapeCell = (cell: ExportCell, index: number) => {
      // Neutralize spreadsheet formulas in text, but preserve signed numbers.
      const format = table.columns[index].format;
      const value =
        typeof cell === 'number'
          ? (format ? cell.toFixed(format === 'currency' ? 2 : 1) : String(cell)).replace(
              '.',
              ',',
            ) + (format === 'percent' ? '%' : '')
          : /^[\s]*[=+\-@\t\r]/.test(cell)
            ? `'${cell}`
            : cell;
      return /[;"\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;
    };
    const csv = [table.columns.map((column) => column.label), ...rows]
      .map((row) => row.map(escapeCell).join(';'))
      .join('\r\n');
    return { name, blob: new Blob(['\uFEFF', csv], { type: 'text/csv;charset=utf-8' }) };
  }

  if (format === 'xlsx') {
    const { default: ExcelJS } = await import('exceljs');
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Dados');
    sheet.columns = table.columns.map((column) => ({
      header: column.label,
      width: column.format ? 24 : 36,
      style: {
        numFmt:
          column.format === 'currency'
            ? '"R$" #,##0.00;"R$" -#,##0.00'
            : column.format === 'percent'
              ? '0.0"%"'
              : 'General',
      },
    }));
    sheet.addRows(rows);
    sheet.getRow(1).font = { bold: true };
    sheet.views = [{ state: 'frozen', ySplit: 1 }];
    sheet.autoFilter = {
      from: { row: 1, column: 1 },
      to: { row: table.rows.length + 1, column: table.columns.length },
    };
    if (table.footer) sheet.lastRow!.font = { bold: true };
    const buffer = await workbook.xlsx.writeBuffer();
    return {
      name,
      blob: new Blob([new Uint8Array(buffer)], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      }),
    };
  }

  const [{ jsPDF }, { autoTable }] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
  ]);
  const document = new jsPDF({ orientation: 'landscape' });
  document.setFontSize(14);
  document.text(table.title.normalize('NFC'), 14, 16);
  const formatRow = (row: ExportCell[]) =>
    row.map((cell, index) => {
      if (typeof cell !== 'number') return cell.normalize('NFC');
      const format = table.columns[index].format;
      return (
        new Intl.NumberFormat(
          'pt-BR',
          format === 'currency'
            ? { style: 'currency', currency: 'BRL' }
            : {
                minimumFractionDigits: format === 'percent' ? 1 : 0,
                maximumFractionDigits: format === 'percent' ? 1 : 2,
              },
        )
          .format(cell)
          .replace(/\u00a0/g, ' ') + (format === 'percent' ? '%' : '')
      );
    });
  autoTable(document, {
    startY: 24,
    head: [table.columns.map((column) => column.label.normalize('NFC'))],
    body: table.rows.map(formatRow),
    foot: table.footer ? [formatRow(table.footer)] : undefined,
    showFoot: 'lastPage',
    showHead: 'everyPage',
    styles: { fontSize: 9, overflow: 'linebreak', cellPadding: 3 },
    headStyles: { fillColor: [23, 61, 54] },
    footStyles: { fillColor: [237, 244, 233], textColor: [23, 61, 54] },
    columnStyles: Object.fromEntries(
      table.columns.flatMap((column, index) =>
        column.format ? [[index, { halign: 'right' }]] : [],
      ),
    ),
    margin: { top: 14, bottom: 14 },
  });
  return { name, blob: document.output('blob') };
}
