import type { Month, Transaction } from '@finance/contracts'
import { flexRender, getCoreRowModel, useReactTable, type ColumnDef } from '@tanstack/react-table'
import { ArrowDownLeft, ArrowUpRight, PiggyBank } from 'lucide-react'
import { categoryLabel, formatCurrency, formatDate, transactionTypeLabel } from '../utils'

export function TransactionsTable({ month, transactions }: { month: Month; transactions: Transaction[] }) {
  const columns: ColumnDef<Transaction>[] = [
    { accessorKey: 'date', header: 'Data', cell: ({ getValue }) => <span className="whitespace-nowrap text-sm text-[#6d7c73]">{formatDate(getValue<string>())}</span> },
    { accessorKey: 'description', header: 'Descrição', cell: ({ getValue }) => <span className="font-semibold text-[#33463c]">{getValue<string>()}</span> },
    { id: 'category', header: 'Categoria', cell: ({ row }) => <span className="rounded-full bg-[#f0f4ee] px-2.5 py-1 text-xs font-semibold text-[#5d7163]">{categoryLabel(month, row.original.categoryId)}</span> },
    { accessorKey: 'type', header: 'Tipo', cell: ({ getValue }) => { const type = getValue<Transaction['type']>(); const isPositive = type === 'income' || type === 'redemption'; const Icon = type === 'saving' ? PiggyBank : isPositive ? ArrowDownLeft : ArrowUpRight; return <span className={`inline-flex items-center gap-1.5 text-xs font-bold ${isPositive ? 'text-[#4d9566]' : type === 'saving' ? 'text-[#b17e3d]' : 'text-[#c46a5e]'}`}><Icon size={14} /> {transactionTypeLabel(type)}</span> } },
    { accessorKey: 'amount', header: 'Valor', cell: ({ getValue }) => { const amount = getValue<number>(); return <span className={`block text-right font-mono text-sm font-bold ${amount >= 0 ? 'text-[#4d9566]' : 'text-[#33463c]'}`}>{amount >= 0 ? '+' : ''}{formatCurrency(amount)}</span> } },
  ]
  const table = useReactTable({ data: transactions, columns, getCoreRowModel: getCoreRowModel() })
  return <div className="overflow-x-auto"><table className="w-full min-w-[720px] text-left"><thead className="border-b border-[#e8eee7]"><tr>{table.getHeaderGroups()[0].headers.map((header) => <th key={header.id} className="pb-3 pr-4 text-xs uppercase tracking-wider text-[#99a59d] last:pr-0">{flexRender(header.column.columnDef.header, header.getContext())}</th>)}</tr></thead><tbody>{table.getRowModel().rows.length === 0 ? <tr><td colSpan={columns.length} className="py-10 text-center text-sm text-[#829087]">Nenhum lançamento corresponde aos filtros.</td></tr> : table.getRowModel().rows.map((row) => <tr key={row.id} className="border-b border-[#eef2ed] last:border-0">{row.getVisibleCells().map((cell) => <td key={cell.id} className="py-4 pr-4 last:pr-0">{flexRender(cell.column.columnDef.cell, cell.getContext())}</td>)}</tr>)}</tbody></table></div>
}
