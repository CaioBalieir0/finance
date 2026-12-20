import type { Transaction } from '@finance/contracts';
import {
  type ColumnDef,
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  type SortingState,
  useReactTable,
} from '@tanstack/react-table';
import { ArrowDownLeft, ArrowUpRight, PiggyBank } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { formatCurrency, formatDate, transactionTypeLabel } from '../utils';
import { bankLabel, paymentMethodLabel, type TransactionRow } from '../view-model';
import { TableExportActions } from './TableExportActions';

export function TransactionsTable({
  transactions,
  period = 'Todos os meses',
  filename = 'lancamentos',
  exportAction,
}: {
  transactions: TransactionRow[];
  period?: string;
  filename?: string;
  exportAction?: ReactNode;
}) {
  const [sorting, setSorting] = useState<SortingState>([{ id: 'date', desc: true }]);
  const columns: ColumnDef<TransactionRow>[] = [
    {
      accessorKey: 'date',
      header: 'Data',
      cell: ({ getValue }) => (
        <span className="whitespace-nowrap text-sm text-[#6d7c73]">
          {formatDate(getValue<string>())}
        </span>
      ),
    },
    {
      accessorKey: 'description',
      header: 'Descrição',
      enableSorting: false,
      cell: ({ row }) => (
        <div className="transaction-description">
          <span className="font-semibold text-[#33463c]">{row.original.description}</span>
          {row.original.note?.trim() && (
            <span className="mt-1 block whitespace-pre-line text-xs text-[#52635a]">
              {row.original.note}
            </span>
          )}
        </div>
      ),
    },
    {
      accessorKey: 'categoryLabel',
      header: 'Categoria',
      sortingFn: (a, b) =>
        a.original.categoryLabel.localeCompare(b.original.categoryLabel, 'pt-BR'),
      cell: ({ getValue }) => (
        <span className="category-badge rounded-full bg-[#f0f4ee] px-2.5 py-1 text-xs font-semibold text-[#5d7163]">
          {getValue<string>()}
        </span>
      ),
    },
    {
      id: 'bank',
      accessorFn: bankLabel,
      header: 'Origem',
      sortingFn: (a, b) => bankLabel(a.original).localeCompare(bankLabel(b.original), 'pt-BR'),
      cell: ({ getValue }) => <span className="text-sm text-[#52635a]">{getValue<string>()}</span>,
    },
    {
      id: 'paymentMethod',
      accessorFn: paymentMethodLabel,
      header: 'Forma de pagamento',
      cell: ({ getValue }) => <span className="text-sm text-[#52635a]">{getValue<string>()}</span>,
    },
    {
      accessorKey: 'type',
      header: 'Tipo',
      cell: ({ getValue }) => {
        const type = getValue<Transaction['type']>();
        const isPositive = type === 'income' || type === 'redemption';
        const Icon = type === 'saving' ? PiggyBank : isPositive ? ArrowDownLeft : ArrowUpRight;
        return (
          <span
            className={`inline-flex items-center gap-1.5 text-xs font-bold ${isPositive ? 'text-[#4d9566]' : type === 'saving' ? 'text-[#b17e3d]' : 'text-[#c46a5e]'}`}
          >
            <Icon size={14} /> {transactionTypeLabel(type)}
          </span>
        );
      },
    },
    {
      accessorKey: 'amount',
      header: 'Valor',
      cell: ({ getValue }) => {
        const amount = getValue<number>();
        return (
          <span
            className={`block text-right font-mono text-sm font-bold ${amount >= 0 ? 'text-[#4d9566]' : 'text-[#33463c]'}`}
          >
            {amount >= 0 ? '+' : ''}
            {formatCurrency(amount)}
          </span>
        );
      },
    },
  ];
  const table = useReactTable({
    data: transactions,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getRowId: (row) => row.rowId,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });
  return (
    <>
      <TableExportActions
        table={{
          title: `Lançamentos - ${period}`,
          filename,
          columns: [
            { label: 'Data' },
            { label: 'Descrição' },
            { label: 'Observação' },
            { label: 'Categoria' },
            { label: 'Origem' },
            { label: 'Forma de pagamento' },
            { label: 'Tipo' },
            { label: 'Valor', format: 'currency' },
          ],
          rows: table
            .getRowModel()
            .rows.map(({ original: row }) => [
              formatDate(row.date),
              row.description,
              row.note ?? '',
              row.categoryLabel,
              bankLabel(row),
              paymentMethodLabel(row),
              transactionTypeLabel(row.type),
              row.amount,
            ]),
          footer: [
            'Total filtrado (com sinal)',
            '',
            '',
            '',
            '',
            '',
            '',
            transactions.reduce((sum, row) => sum + row.amount, 0),
          ],
        }}
      >
        {exportAction}
      </TableExportActions>
      <div
        className="table-scroll"
        role="region"
        aria-label="Lançamentos, role horizontalmente para ver todas as colunas"
        tabIndex={0}
      >
        <table className="transactions-table w-full min-w-[940px] text-left">
          <caption className="sr-only">
            Lançamentos recebidos. Use os cabeçalhos para ordenar.
          </caption>
          <thead className="border-b border-[#e8eee7]">
            <tr>
              {table.getHeaderGroups()[0].headers.map((header) => (
                <th
                  key={header.id}
                  scope="col"
                  aria-sort={
                    header.column.getIsSorted() === 'asc'
                      ? 'ascending'
                      : header.column.getIsSorted() === 'desc'
                        ? 'descending'
                        : 'none'
                  }
                  className="pb-3 pr-4 text-xs uppercase tracking-wider text-[#5d7163] last:pr-0"
                >
                  {header.column.getCanSort() ? (
                    <button
                      type="button"
                      className="sort-button"
                      onClick={header.column.getToggleSortingHandler()}
                    >
                      {flexRender(header.column.columnDef.header, header.getContext())}
                      <span aria-hidden="true">
                        {' '}
                        {header.column.getIsSorted() === 'asc'
                          ? '↑'
                          : header.column.getIsSorted() === 'desc'
                            ? '↓'
                            : '↕'}
                      </span>
                    </button>
                  ) : (
                    flexRender(header.column.columnDef.header, header.getContext())
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {table.getRowModel().rows.length === 0 ? (
              <tr>
                <td colSpan={columns.length} className="py-10 text-center text-sm text-[#52635a]">
                  Nenhum lançamento corresponde aos filtros. Limpe ou ajuste os filtros para ver
                  mais resultados.
                </td>
              </tr>
            ) : (
              table.getRowModel().rows.map((row) => (
                <tr key={row.id} className="border-b border-[#eef2ed] last:border-0">
                  {row.getVisibleCells().map((cell) => (
                    <td key={cell.id} className="py-4 pr-4 last:pr-0">
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
