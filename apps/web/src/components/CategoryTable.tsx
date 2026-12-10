import type { Month } from '@finance/contracts';
import { formatCurrency } from '../utils';
import { TableExportActions } from './TableExportActions';

export function CategoryTable({
  month,
  selectedCategory,
  onSelectCategory,
}: {
  month: Month;
  selectedCategory: string;
  onSelectCategory: (id: string) => void;
}) {
  const categories = [...month.categories].sort((a, b) => b.total - a.total);
  const total = categories.reduce((sum, category) => sum + category.total, 0);
  return (
    <section className="panel" aria-labelledby="categories-title">
      <p className="eyebrow">Planilha de categorias</p>
      <h2 id="categories-title" className="font-display text-2xl font-bold text-[#173d36]">
        Para onde foi?
      </h2>
      <p className="my-3 text-sm text-[#52635a]">
        Selecione uma categoria para filtrar os lançamentos.
      </p>
      <button
        type="button"
        className="category-button mb-3"
        aria-pressed={selectedCategory === 'all'}
        onClick={() => onSelectCategory('all')}
      >
        Todas as categorias
      </button>
      <TableExportActions
        table={{
          title: `Categorias - ${month.label}`,
          filename: `categorias-${month.id}`,
          columns: [
            { label: 'Categoria' },
            { label: 'Total', format: 'currency' },
            { label: 'Participação', format: 'percent' },
          ],
          rows: categories.map((category) => [
            category.label,
            category.total,
            total ? (category.total / total) * 100 : 0,
          ]),
          footer: ['Total informado', total, ''],
        }}
      />
      <div className="table-scroll" role="region" aria-label="Totais por categoria" tabIndex={0}>
        <table className="w-full min-w-[480px] text-left">
          <caption className="sr-only">
            Totais informados por categoria e participação nos gastos
          </caption>
          <thead>
            <tr className="border-b text-xs uppercase text-[#52635a]">
              <th scope="col" className="pb-3">
                Categoria
              </th>
              <th scope="col" className="pb-3 text-right">
                Total
              </th>
              <th scope="col" className="pb-3 pl-5">
                Participação
              </th>
            </tr>
          </thead>
          <tbody>
            {categories.map((category) => {
              const selected = selectedCategory === category.id;
              const percentage = total ? (category.total / total) * 100 : 0;
              return (
                <tr
                  key={category.id}
                  className={`border-b border-[#eef2ed] ${selected ? 'bg-[#edf4e9]' : ''}`}
                >
                  <th scope="row" className="py-2 pr-3">
                    <button
                      type="button"
                      className="category-button"
                      aria-pressed={selected}
                      onClick={() => onSelectCategory(selected ? 'all' : category.id)}
                    >
                      {category.label}
                      {selected ? ' (selecionada)' : ''}
                    </button>
                  </th>
                  <td className="whitespace-nowrap text-right font-mono text-sm">
                    {formatCurrency(category.total)}
                  </td>
                  <td className="pl-5">
                    <span className="text-sm">{percentage.toFixed(1)}%</span>
                    <div aria-hidden="true" className="mt-1 h-2 w-24 rounded-full bg-[#e9f0e8]">
                      <div
                        className="h-2 rounded-full bg-[#4f8d62]"
                        style={{ width: `${percentage}%` }}
                      />
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row" className="pt-4">
                Total informado
              </th>
              <td className="whitespace-nowrap pt-4 text-right font-mono text-sm font-bold">
                {formatCurrency(total)}
              </td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>
      {categories.length === 0 && (
        <p className="py-6 text-sm">Nenhuma categoria disponível neste período.</p>
      )}
    </section>
  );
}
