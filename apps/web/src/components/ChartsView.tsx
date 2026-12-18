import type { Month } from '@finance/contracts';
import { visibleCategories } from '@finance/contracts';
import { BarChart, LineChart } from '@mui/x-charts';
import type { ReactNode } from 'react';
import { formatCurrency } from '../utils';
import { summarizePaymentMethods } from '../view-model';
import { TableExportActions } from './TableExportActions';

const formatNumber = new Intl.NumberFormat('pt-BR');
const formatMethodList = new Intl.ListFormat('pt-BR');

export function ChartsView({
  month,
  months,
  includeUncategorized,
  compact = false,
  selectedCategory = '',
  onSelectCategory,
}: {
  month: Month;
  months: Month[];
  includeUncategorized: boolean;
  compact?: boolean;
  selectedCategory?: string;
  onSelectCategory?: (id: string) => void;
}) {
  const categories = visibleCategories(month, includeUncategorized).sort(
    (a, b) => b.total - a.total,
  );
  const total = categories.reduce((sum, category) => sum + category.total, 0);
  const chronologicalMonths = [...months].sort((a, b) => a.id.localeCompare(b.id));
  // Reserve enough SVG space for full labels; scroll rather than abbreviate categories.
  const labelWidth = Math.max(140, ...categories.map((category) => category.label.length * 9 + 32));
  const selectedIndex = categories.findIndex((category) => category.id === selectedCategory);
  const categoryValue = (value: number | null) =>
    `${formatCurrency(value ?? 0)} (${new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 }).format(total > 0 ? ((value ?? 0) / total) * 100 : 0)}%)`;
  const axisMoney = (value: number) =>
    new Intl.NumberFormat('pt-BR', { notation: 'compact', maximumFractionDigits: 1 }).format(value);

  return (
    <div className="min-w-0 space-y-6">
      <ChartCard title="Gastos por categoria" eyebrow="barras">
        <p className="mx-3 mb-2 text-xs text-[#6e7d74]">
          Selecione uma categoria para ver seus lançamentos. Percentuais sobre as categorias
          visíveis.
        </p>
        {categories.length === 0 ? (
          <p className="px-3 py-8 text-sm text-[#6e7d74]">
            Nenhuma categoria para exibir neste mês.
          </p>
        ) : (
          <div
            className="overflow-auto"
            style={{ maxHeight: compact ? 360 : 520 }}
            role="region"
            aria-label="Gastos por categoria. Use Tab e Enter ou Espaço para selecionar. Role para ver todas as categorias."
            tabIndex={0}
          >
            <div style={{ minWidth: labelWidth + 380 }}>
              <BarChart
                layout="horizontal"
                height={Math.max(220, categories.length * 46 + 70)}
                margin={{ left: labelWidth, right: 30, top: 16, bottom: 48 }}
                xAxis={[
                  {
                    min: 0,
                    tickNumber: 4,
                    valueFormatter: (value) => axisMoney(Number(value)),
                    tickLabelStyle: { fontSize: 11 },
                  },
                ]}
                yAxis={[
                  {
                    scaleType: 'band',
                    data: categories.map((category) => category.id),
                    valueFormatter: (id) =>
                      categories.find((category) => category.id === id)?.label ?? id,
                    tickLabelInterval: () => true,
                    tickLabelStyle: { fontSize: 12 },
                  },
                ]}
                series={[
                  {
                    id: 'categories',
                    data: categories.map((category) => category.total),
                    label: 'Gasto',
                    color: '#4f8d62',
                    valueFormatter: categoryValue,
                  },
                ]}
                tooltip={{ trigger: 'item' }}
                skipAnimation
                onItemClick={(_, item) => {
                  const category = categories[item.dataIndex];
                  if (category) onSelectCategory?.(category.id);
                }}
                slotProps={{
                  legend: { hidden: true },
                  bar: (ownerState) => {
                    const category = categories[ownerState.dataIndex];
                    // MUI can retain outgoing bars briefly when the month changes.
                    if (!category) return { tabIndex: -1, 'aria-hidden': true };
                    const selected = category.id === selectedCategory;
                    return {
                      tabIndex: 0,
                      role: 'button',
                      'aria-label': `${category.label}: ${categoryValue(category.total)}${selected ? ', selecionada' : ''}`,
                      'aria-pressed': selected,
                      'aria-disabled': !onSelectCategory,
                      style: {
                        cursor: onSelectCategory ? 'pointer' : 'default',
                        stroke: selected ? '#173d36' : undefined,
                        strokeWidth: selected ? 3 : undefined,
                      },
                      onKeyDown: (event) => {
                        if (event.key === 'Enter' || event.key === ' ') {
                          event.preventDefault();
                          onSelectCategory?.(category.id);
                        }
                      },
                    };
                  },
                }}
                sx={{
                  touchAction: 'pan-x pan-y',
                  '& .MuiBarElement-root:focus-visible': {
                    outline: '3px solid #173d36',
                    outlineOffset: '3px',
                  },
                }}
              />
            </div>
          </div>
        )}
        {selectedIndex >= 0 && (
          <p className="mx-3 mt-3 text-sm font-bold text-[#173d36]" role="status">
            Categoria selecionada: {categories[selectedIndex].label} ·{' '}
            {categoryValue(categories[selectedIndex].total)}
          </p>
        )}
      </ChartCard>

      <PaymentMethodCharts month={month} />

      <ChartCard title="Comparativo entre meses" eyebrow="evolução">
        {chronologicalMonths.length === 0 ? (
          <p className="px-3 py-8 text-sm text-[#6e7d74]">Nenhum mês para comparar.</p>
        ) : (
          <>
            <div
              className="overflow-x-auto"
              role="region"
              aria-label="Evolução mensal. Role horizontalmente para ver todos os meses."
              tabIndex={0}
            >
              <div style={{ minWidth: Math.max(580, chronologicalMonths.length * 90 + 120) }}>
                <LineChart
                  height={compact ? 280 : 350}
                  margin={{ left: 110, right: 30, top: 24, bottom: 50 }}
                  xAxis={[
                    {
                      scaleType: 'point',
                      data: chronologicalMonths.map((item) => item.id),
                      valueFormatter: formatMonth,
                      tickLabelInterval: () => true,
                      tickLabelStyle: { fontSize: 12 },
                    },
                  ]}
                  yAxis={[
                    {
                      valueFormatter: (value) => axisMoney(Number(value)),
                      tickLabelStyle: { fontSize: 11 },
                    },
                  ]}
                  series={[
                    {
                      id: 'income',
                      data: chronologicalMonths.map((item) => item.summary.incomeTotal),
                      label: 'Entradas',
                      color: '#4f8d62',
                      curve: 'linear',
                      showMark: true,
                      valueFormatter: (value) => formatCurrency(value ?? 0),
                    },
                    {
                      id: 'expenses',
                      data: chronologicalMonths.map((item) => item.summary.expenseTotal),
                      label: 'Gastos',
                      color: '#d47f7a',
                      curve: 'linear',
                      showMark: true,
                      valueFormatter: (value) => formatCurrency(value ?? 0),
                    },
                    {
                      id: 'saved',
                      data: chronologicalMonths.map((item) => item.summary.savedNet),
                      label: 'Guardado líquido',
                      color: '#d39b4b',
                      curve: 'linear',
                      showMark: true,
                      valueFormatter: (value) => formatCurrency(value ?? 0),
                    },
                  ]}
                  slotProps={{ legend: { hidden: true } }}
                  sx={{
                    touchAction: 'pan-x pan-y',
                    '& .MuiLineElement-series-expenses': { strokeDasharray: '8 4' },
                    '& .MuiLineElement-series-saved': { strokeDasharray: '2 4' },
                  }}
                />
              </div>
            </div>
            <p className="mx-3 text-xs text-[#52635a]">
              Valores em R$; eixos abreviados. Entradas: linha contínua. Gastos: linha tracejada.
              Guardado líquido: linha pontilhada. Consulte valores completos no tooltip ou na tabela
              abaixo.
            </p>
            <details className="mx-3 mt-4 text-sm text-[#173d36]">
              <summary className="cursor-pointer font-bold">Ver dados mensais em tabela</summary>
              <TableExportActions
                table={{
                  title: 'Comparativo entre meses',
                  filename: 'comparativo-mensal',
                  columns: [
                    { label: 'Mês' },
                    { label: 'Entradas', format: 'currency' },
                    { label: 'Gastos', format: 'currency' },
                    { label: 'Guardado líquido', format: 'currency' },
                  ],
                  rows: chronologicalMonths.map((item) => [
                    formatMonth(item.id),
                    item.summary.incomeTotal,
                    item.summary.expenseTotal,
                    item.summary.savedNet,
                  ]),
                }}
              />
              <div
                className="mt-3 overflow-x-auto"
                role="region"
                aria-label="Tabela de valores mensais"
                tabIndex={0}
              >
                <table className="w-full min-w-[540px] text-left text-xs">
                  <caption className="pb-3 text-left text-[#6e7d74]">
                    Valores oficiais por mês, em reais, em ordem cronológica.
                  </caption>
                  <thead>
                    <tr className="border-b border-[#dce4da]">
                      <th scope="col" className="p-2">
                        Mês
                      </th>
                      <th scope="col" className="p-2 text-right">
                        Entradas
                      </th>
                      <th scope="col" className="p-2 text-right">
                        Gastos
                      </th>
                      <th scope="col" className="p-2 text-right">
                        Guardado líquido
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {chronologicalMonths.map((item) => (
                      <tr key={item.id} className="border-b border-[#dce4da]">
                        <th scope="row" className="p-2 font-medium">
                          {formatMonth(item.id)}
                        </th>
                        <td className="whitespace-nowrap p-2 text-right">
                          {formatCurrency(item.summary.incomeTotal)}
                        </td>
                        <td className="whitespace-nowrap p-2 text-right">
                          {formatCurrency(item.summary.expenseTotal)}
                        </td>
                        <td className="whitespace-nowrap p-2 text-right">
                          {formatCurrency(item.summary.savedNet)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </>
        )}
      </ChartCard>
      <p className="-mt-2 text-xs text-[#6e7d74]">
        O comparativo mensal usa os totais oficiais, independentemente do filtro de categorias.
      </p>
    </div>
  );
}

function PaymentMethodCharts({ month }: { month: Month }) {
  const { methods, unknown } = summarizePaymentMethods(month.transactions);
  const metrics = [
    {
      key: 'count',
      title: 'Quantidade de pagamentos',
      leader: 'Mais usado',
      color: '#4f8d62',
      format: (value: number) => formatNumber.format(value),
    },
    {
      key: 'total',
      title: 'Valor total gasto',
      leader: 'Maior valor gasto',
      color: '#487881',
      format: formatCurrency,
    },
  ] as const;

  return (
    <ChartCard title="Gastos por forma de pagamento" eyebrow="formas de pagamento">
      <p className="mx-3 mb-3 text-xs text-[#6e7d74]">
        {month.label} · Gastos registrados no período, sem empréstimos.
      </p>
      {methods.length === 0 ? (
        <p className="px-3 py-5 text-sm text-[#52635a]">
          Nenhum gasto com forma de pagamento informada neste período.
        </p>
      ) : (
        <div className="grid gap-4 px-3 sm:grid-cols-2">
          {metrics.map(({ key, title, leader, color, format }) => {
            const ranked = [...methods].sort((a, b) => b[key] - a[key]);
            const maximum = ranked[0][key];
            const leaders = ranked.filter((entry) => entry[key] === maximum);
            return (
              <div key={key} className="min-w-0">
                <h3 className="text-sm font-bold text-[#173d36]">{title}</h3>
                <BarChart
                  layout="horizontal"
                  height={ranked.length * 34 + 55}
                  margin={{ left: 66, right: 14, top: 10, bottom: 32 }}
                  xAxis={[
                    {
                      min: 0,
                      tickNumber: 4,
                      valueFormatter: (value: number) =>
                        key === 'count' && !Number.isInteger(value)
                          ? ''
                          : formatNumber.format(value),
                      tickLabelStyle: { fontSize: 10 },
                    },
                  ]}
                  yAxis={[{ scaleType: 'band', data: ranked.map((entry) => entry.label) }]}
                  series={[
                    {
                      data: ranked.map((entry) => entry[key]),
                      color,
                      valueFormatter: (value) => format(value ?? 0),
                    },
                  ]}
                  tooltip={{ trigger: 'item' }}
                  skipAnimation
                />
                <p className="text-xs font-semibold text-[#173d36]">
                  {`${leader}: ${formatMethodList.format(leaders.map((entry) => entry.label))} · ${format(maximum)}`}
                </p>
                <details className="mt-2 text-xs text-[#52635a]">
                  <summary className="cursor-pointer">
                    Ver dados: {title.toLocaleLowerCase('pt-BR')}
                  </summary>
                  <ul className="mt-1 space-y-1">
                    {ranked.map((entry) => (
                      <li key={entry.method}>
                        {entry.label}: {format(entry[key])}
                      </li>
                    ))}
                  </ul>
                </details>
              </div>
            );
          })}
        </div>
      )}
      {unknown.count > 0 && (
        <p className="mx-3 mt-3 text-xs text-[#52635a]">
          Não informado: {formatNumber.format(unknown.count)}{' '}
          {unknown.count === 1 ? 'pagamento' : 'pagamentos'} · {formatCurrency(unknown.total)} fora
          dos rankings.
        </p>
      )}
    </ChartCard>
  );
}

function formatMonth(id: string): string {
  const [year, month] = id.split('-');
  const abbreviations = [
    'jan',
    'fev',
    'mar',
    'abr',
    'mai',
    'jun',
    'jul',
    'ago',
    'set',
    'out',
    'nov',
    'dez',
  ];
  return `${abbreviations[Number(month) - 1]}/${year.slice(-2)}`;
}

function ChartCard({
  title,
  eyebrow,
  children,
}: {
  title: string;
  eyebrow: string;
  children: ReactNode;
}) {
  return (
    <section className="min-w-0 overflow-hidden rounded-[26px] border border-[#dce4da] bg-white p-5 shadow-[0_14px_35px_rgba(42,62,51,0.05)] md:p-7">
      <div className="mb-1 text-xs font-bold uppercase tracking-[0.18em] text-[#89968e]">
        {eyebrow}
      </div>
      <h2 className="font-display text-xl font-bold text-[#173d36]">{title}</h2>
      <div className="-mx-3 mt-2">{children}</div>
    </section>
  );
}
