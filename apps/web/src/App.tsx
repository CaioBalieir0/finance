import type { Month } from '@finance/contracts';
import { Alert, Button, CircularProgress, IconButton, Tooltip } from '@mui/material';
import { useQuery } from '@tanstack/react-query';
import { useLocation } from '@tanstack/react-router';
import { Database, FileJson, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { fetchMonths } from './api';
import { CategoryTable } from './components/CategoryTable';
import { ChartsView } from './components/ChartsView';
import { MonthAudit } from './components/MonthAudit';
import { TransactionsSection } from './components/TransactionsSection';
import { downloadFile } from './download-file';
import { composeLoanMonths } from './loan-months';
import { fetchLoans } from './loans-api';
import { createMonthExport } from './month-export';
import { formatCurrency } from './utils';
import { aggregateMonths } from './view-model';

export default function App() {
  const location = useLocation();
  const monthsQuery = useQuery({ queryKey: ['months'], queryFn: fetchMonths });
  const loansQuery = useQuery({ queryKey: ['loans'], queryFn: fetchLoans });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [exportError, setExportError] = useState(false);

  const refresh = () => Promise.all([monthsQuery.refetch(), loansQuery.refetch()]);
  if (monthsQuery.isPending || loansQuery.isPending) return <LoadingState />;
  if (monthsQuery.isError || loansQuery.isError)
    return (
      <ErrorState
        message={monthsQuery.error?.message ?? loansQuery.error!.message}
        onRetry={refresh}
      />
    );

  let months: Month[];
  try {
    months = composeLoanMonths(monthsQuery.data, loansQuery.data);
  } catch (error) {
    return <ErrorState message={(error as Error).message} onRetry={refresh} />;
  }
  const allMonths = selectedId === 'all';
  const selectedMonth = allMonths
    ? aggregateMonths(months)
    : (months.find((month) => month.id === selectedId) ?? months[0]);
  const selectMonth = (id: string) => {
    setSelectedId(id);
    setCategoryFilter('all');
  };

  if (months.length === 0) return <EmptyState />;
  if (!selectedMonth)
    return (
      <ErrorState
        message="O mês selecionado não está disponível."
        onRetry={() => setSelectedId(null)}
      />
    );

  const isChartsPage = location.pathname === '/graficos';
  const scopedMonths = allMonths ? months : [selectedMonth];
  const originalMonths = monthsQuery.data.filter(
    (month) => allMonths || month.id === selectedMonth.id,
  );
  const exportMonths = () => {
    setExportError(false);
    try {
      downloadFile(createMonthExport(originalMonths, allMonths));
    } catch {
      setExportError(true);
    }
  };
  const uncategorized = selectedMonth.transactions.filter(
    (transaction) => transaction.categoryId === 'sem-categoria',
  );
  const selectCategory = (id: string) => setCategoryFilter(id === categoryFilter ? 'all' : id);

  return (
    <div className="min-h-screen bg-[#f3f5f0] text-[#17221f]">
      <header className="border-b border-[#d9e0d8] bg-[#f8faf6]">
        <div className="mx-auto flex max-w-[1480px] flex-wrap items-center gap-3 px-5 py-3 lg:px-10">
          <nav aria-label="Meses cadastrados" className="flex min-w-0 flex-1 gap-1 overflow-x-auto">
            <button
              type="button"
              aria-pressed={allMonths}
              onClick={() => selectMonth('all')}
              className={`month-tab ${allMonths ? 'month-tab-active' : ''}`}
            >
              Todos os meses
            </button>
            {months.map((month) => (
              <button
                type="button"
                key={month.id}
                aria-pressed={selectedMonth.id === month.id}
                onClick={() => selectMonth(month.id)}
                className={`month-tab ${selectedMonth.id === month.id ? 'month-tab-active' : ''}`}
              >
                {month.label}
              </button>
            ))}
          </nav>
        </div>
      </header>

      <main className="mx-auto max-w-[1480px] px-5 pb-16 pt-8 lg:px-10">
        <div className="mb-5 flex flex-col justify-between gap-3 md:flex-row md:items-center">
          <div>
            <p className="eyebrow">
              {allMonths ? `${months.length} meses disponíveis` : 'Mês em foco'}
            </p>
            <h1 className="font-display text-2xl font-bold text-[#173d36]">
              {selectedMonth.label}
            </h1>
          </div>
          <span className="text-sm text-[#52635a]">
            Banco e dinheiro + empréstimos e devoluções
          </span>
        </div>

        <SummaryGrid month={selectedMonth} monthCount={allMonths ? months.length : undefined} />
        {originalMonths.map((month) => (
          <MonthAudit key={month.id} month={month} />
        ))}
        <div className="my-5 flex flex-wrap items-center gap-3 rounded-2xl border border-[#dce4da] bg-white p-4 text-sm">
          <Button
            variant={categoryFilter === 'sem-categoria' ? 'contained' : 'outlined'}
            aria-pressed={categoryFilter === 'sem-categoria'}
            onClick={() => selectCategory('sem-categoria')}
          >
            Sem categoria
          </Button>
          <span>
            {uncategorized.length} lançamentos recebidos · total com sinal:{' '}
            <strong>
              {formatCurrency(
                uncategorized.reduce((sum, transaction) => sum + transaction.amount, 0),
              )}
            </strong>
          </span>
        </div>
        {categoryFilter !== 'all' && (
          <div className="mb-5 flex flex-wrap items-center gap-3" role="status">
            <span className="text-sm">
              Categoria selecionada:{' '}
              {[...selectedMonth.categories, ...selectedMonth.incomeSources].find(
                (item) => item.id === categoryFilter,
              )?.label ?? 'Sem categoria'}
            </span>
            <Button onClick={() => setCategoryFilter('all')}>Ver todas as categorias</Button>
          </div>
        )}
        {isChartsPage ? (
          <ChartsView
            month={selectedMonth}
            months={months}
            includeUncategorized
            selectedCategory={categoryFilter}
            onSelectCategory={selectCategory}
          />
        ) : (
          <>
            <div className="mt-8 grid gap-6 xl:grid-cols-[1.05fr_0.95fr]">
              <CategoryTable
                month={selectedMonth}
                selectedCategory={categoryFilter}
                onSelectCategory={setCategoryFilter}
              />
              <ChartsView
                month={selectedMonth}
                months={months}
                includeUncategorized
                selectedCategory={categoryFilter}
                onSelectCategory={selectCategory}
                compact
              />
            </div>
          </>
        )}
        <TransactionsSection
          key={selectedMonth.id}
          months={scopedMonths}
          category={categoryFilter}
          onCategoryChange={setCategoryFilter}
          exportAction={
            <Tooltip title="Baixar JSON · Documentos importados, sem filtros da tabela">
              <span>
                <IconButton
                  aria-label="Baixar JSON"
                  onClick={exportMonths}
                  disabled={originalMonths.length === 0}
                  sx={{ color: '#173d36', minWidth: 44, minHeight: 44 }}
                >
                  <FileJson size={20} />
                </IconButton>
              </span>
            </Tooltip>
          }
        />
        {exportError && (
          <Alert severity="error" className="mt-3">
            Não foi possível gerar o arquivo. Tente novamente.
          </Alert>
        )}
      </main>
      <footer className="mx-auto flex max-w-[1480px] items-center justify-between border-t border-[#d9e0d8] px-5 py-6 text-xs text-[#829087] lg:px-10">
        <span>Feito para leitura pessoal.</span>
        <span>Guardado não é gasto · resgate não é renda</span>
      </footer>
    </div>
  );
}

function SummaryGrid({ month, monthCount }: { month: Month; monthCount?: number }) {
  const cards = [
    {
      label: 'Ganhos',
      value: month.summary.incomeTotal,
      tone: 'mint',
      note: 'banco e dinheiro, incluindo devoluções de empréstimos; sem resgates',
    },
    {
      label: 'Gastos',
      value: month.summary.expenseTotal,
      tone: 'coral',
      note: 'banco e dinheiro, incluindo empréstimos concedidos; sem aplicações',
    },
    {
      label: 'Guardado líquido',
      value: month.summary.savedNet,
      tone: 'lime',
      note: `${formatCurrency(month.summary.savedApplied)} aplicados`,
    },
    {
      label: 'Resultado do mês',
      value:
        (Math.round(month.summary.incomeTotal * 100) -
          Math.round(month.summary.expenseTotal * 100)) /
        100,
      tone: 'sand',
      note: 'ganhos menos gastos',
    },
  ];
  if (month.summary.loansLentTotal !== undefined)
    cards.push({
      label: 'Principal emprestado (extrato)',
      value: month.summary.loansLentTotal,
      tone: 'sand',
      note: 'somente movimentos bancários classificados',
    });
  if (month.summary.loanRepaymentsTotal !== undefined)
    cards.push({
      label: 'Principal devolvido (extrato)',
      value: month.summary.loanRepaymentsTotal,
      tone: 'mint',
      note: 'somente movimentos bancários classificados; sem dinheiro',
    });
  return (
    <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {cards.map((card) => (
        <div key={card.label} className={`summary-card summary-${card.tone}`}>
          <p className="text-sm font-medium text-[#52635a]">{card.label}</p>
          <p className="summary-value mt-4 font-display text-2xl font-bold tracking-[-0.04em] text-[#173d36]">
            {formatCurrency(card.value)}
          </p>
          <p className="mt-3 text-xs text-[#52635a]">{card.note}</p>
          {monthCount && (
            <p className="mt-2 text-xs text-[#52635a]">
              Média mensal: {formatCurrency(card.value / monthCount)}
            </p>
          )}
        </div>
      ))}
    </div>
  );
}

function LoadingState() {
  return (
    <div className="grid min-h-screen place-items-center bg-[#f3f5f0] p-6">
      <div role="status" className="flex items-center gap-3 text-[#173d36]">
        <CircularProgress size={22} color="inherit" aria-label="Carregando" /> Carregando seus
        meses...
      </div>
    </div>
  );
}

function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="grid min-h-screen place-items-center bg-[#f3f5f0] p-6">
      <div className="w-full max-w-md">
        <Alert severity="error" className="mb-4">
          {message}
        </Alert>
        <Button variant="contained" startIcon={<RefreshCw size={16} />} onClick={onRetry}>
          Tentar novamente
        </Button>
      </div>
    </div>
  );
}

function EmptyState() {
  return (
    <div className="grid min-h-screen place-items-center bg-[#f3f5f0] p-6">
      <div className="max-w-md rounded-[28px] border border-[#dce4da] bg-white p-8 text-center shadow-sm">
        <Database className="mx-auto mb-4 text-[#5e9a73]" size={32} />
        <h1 className="font-display text-2xl font-bold text-[#173d36]">Nenhum mês disponível</h1>
        <p className="mt-3 text-sm leading-6 text-[#52635a]">
          Não há dados disponíveis para consulta neste momento.
        </p>
      </div>
    </div>
  );
}
