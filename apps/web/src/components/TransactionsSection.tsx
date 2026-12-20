import type { Month, Transaction } from '@finance/contracts';
import { Button, TextField } from '@mui/material';
import { type ReactNode, useState } from 'react';
import { formatCurrency, transactionTypeLabel } from '../utils';
import { bankOptions, emptyFilters, filterTransactions, transactionRows } from '../view-model';
import { TransactionsTable } from './TransactionsTable';

export function TransactionsSection({
  months,
  category,
  onCategoryChange,
  exportAction,
}: {
  months: Month[];
  category: string;
  onCategoryChange: (category: string) => void;
  exportAction?: ReactNode;
}) {
  const [filters, setFilters] = useState(emptyFilters);
  const rows = transactionRows(months);
  const banks = bankOptions(rows);
  const filtered = filterTransactions(rows, { ...filters, category });
  const categories = new Map(
    months
      .flatMap((month) => [...month.categories, ...month.incomeSources])
      .map((item) => [item.id, item.label]),
  );
  categories.set('sem-categoria', 'Sem categoria');
  const total = filtered.reduce((sum, row) => sum + row.amount, 0);
  const invalidPeriod = Boolean(filters.start && filters.end && filters.start > filters.end);
  const clear = () => {
    setFilters(emptyFilters);
    onCategoryChange('all');
  };
  return (
    <section id="lancamentos" className="panel mt-8" aria-labelledby="transactions-title">
      <p className="eyebrow">Detalhamento somente leitura</p>
      <h2 id="transactions-title" className="font-display text-2xl font-bold text-[#173d36]">
        Lançamentos {months.length === 1 ? 'do mês' : 'do período'}
      </h2>
      <div className="filters-grid my-5">
        <TextField
          label="Buscar descrição, categoria ou observação"
          size="small"
          value={filters.search}
          onChange={(event) => setFilters({ ...filters, search: event.target.value })}
        />
        <TextField
          select
          label="Categoria"
          size="small"
          value={category}
          onChange={(event) => onCategoryChange(event.target.value)}
          SelectProps={{ native: true }}
          InputLabelProps={{ shrink: true }}
        >
          <option value="all">Todas as categorias</option>
          {[...categories].map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </TextField>
        <TextField
          select
          label="Origem"
          size="small"
          value={filters.bank}
          onChange={(event) => setFilters({ ...filters, bank: event.target.value })}
          SelectProps={{ native: true }}
          InputLabelProps={{ shrink: true }}
        >
          <option value="all">Todas as origens</option>
          {banks
            .filter((bank) => bank.value !== 'all')
            .map((bank) => (
              <option key={bank.value} value={bank.value}>
                {bank.label}
              </option>
            ))}
        </TextField>
        <TextField
          select
          label="Tipo"
          size="small"
          value={filters.type}
          onChange={(event) => setFilters({ ...filters, type: event.target.value })}
          SelectProps={{ native: true }}
          InputLabelProps={{ shrink: true }}
        >
          <option value="all">Todos os tipos</option>
          {(['income', 'expense', 'saving', 'redemption'] as Transaction['type'][]).map((type) => (
            <option key={type} value={type}>
              {transactionTypeLabel(type)}
            </option>
          ))}
        </TextField>
        <TextField
          label="Data inicial"
          type="date"
          size="small"
          InputLabelProps={{ shrink: true }}
          value={filters.start}
          onChange={(event) => setFilters({ ...filters, start: event.target.value })}
        />
        <TextField
          label="Data final"
          type="date"
          size="small"
          InputLabelProps={{ shrink: true }}
          value={filters.end}
          error={invalidPeriod}
          helperText={
            invalidPeriod ? 'A data final deve ser igual ou posterior à inicial.' : undefined
          }
          onChange={(event) => setFilters({ ...filters, end: event.target.value })}
        />
        <Button variant="outlined" onClick={clear}>
          Limpar filtros
        </Button>
      </div>
      <div
        className="mb-4 flex flex-wrap justify-between gap-3 text-sm text-[#52635a]"
        role="status"
        aria-live="polite"
      >
        <span>
          mostrando {filtered.length} de {rows.length} lançamentos · Origem:{' '}
          {banks.find((bank) => bank.value === filters.bank)?.label ?? 'Não informado'}
        </span>
        <strong>Total filtrado (com sinal): {formatCurrency(total)}</strong>
      </div>
      {rows.length === 0 ? (
        <>
          <div className="flex justify-end">{exportAction}</div>
          <p className="py-8 text-center text-[#52635a]">
            Este período não tem lançamentos recebidos. Os resumos disponíveis continuam acima.
          </p>
        </>
      ) : (
        <TransactionsTable
          transactions={filtered}
          period={months.length === 1 ? months[0].label : 'Todos os meses'}
          filename={`lancamentos-${months.length === 1 ? months[0].id : 'todos-os-meses'}`}
          exportAction={exportAction}
        />
      )}
      <p className="mt-4 text-xs leading-5 text-[#52635a]">
        Todos os lançamentos recebidos são exibidos, sem paginação. Os totais dos resumos e
        categorias são os valores informados na fonte e podem diferir deste detalhamento.
      </p>
    </section>
  );
}
