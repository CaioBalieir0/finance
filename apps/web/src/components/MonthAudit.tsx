import type { Month } from '@finance/contracts';
import { formatCurrency, formatDate } from '../utils';

export function MonthAudit({ month }: { month: Month }) {
  const { audit, importMetadata: metadata } = month;
  const status = audit
    ? { ok: 'Sem divergências', warnings: 'Avisos', divergences: 'Divergências' }[audit.status]
    : 'Auditoria não disponível';
  const sources = metadata?.sources ?? [];
  const bankName = (id?: string) =>
    id == null ? 'Não informado' : sources.find((source) => source.bankId === id)?.bankLabel || id;
  return (
    <details className="panel mt-5">
      <summary className="cursor-pointer font-semibold leading-7 text-[#173d36]">
        Auditoria · {month.label} · {status}
      </summary>
      <div className="mt-5 space-y-5 text-sm text-[#52635a]">
        <p>
          Somente leitura. Valores em reais, sem arredondamento para milhares. Diferença = apurado
          menos esperado.
        </p>
        {!audit ? (
          <p>Auditoria não disponível para este mês.</p>
        ) : (
          <>
            <div
              className="table-scroll"
              role="region"
              aria-label={`Conferências de ${month.label}, role horizontalmente`}
              tabIndex={0}
            >
              <table className="audit-table w-full min-w-[600px] text-left">
                <caption className="sr-only">Conferências de {month.label}</caption>
                <thead>
                  <tr>
                    <th scope="col">Conferência</th>
                    <th scope="col">Esperado</th>
                    <th scope="col">Apurado</th>
                    <th scope="col">Diferença</th>
                  </tr>
                </thead>
                <tbody>
                  {audit.checks.map((check, index) => (
                    <tr key={`${check.id}-${index}`}>
                      <th scope="row">{check.label}</th>
                      <td>{formatCurrency(check.expected)}</td>
                      <td>{formatCurrency(check.actual)}</td>
                      <td>{formatCurrency(check.difference)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div>
              <h3 className="font-semibold text-[#173d36]">
                Totais dos lançamentos por tipo (magnitudes positivas)
              </h3>
              <dl className="mt-2 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {(
                  [
                    { type: 'income', label: 'Entradas operacionais' },
                    { type: 'expense', label: 'Gastos' },
                    { type: 'saving', label: 'Aplicações' },
                    { type: 'redemption', label: 'Resgates' },
                  ] as const
                ).map(({ type, label }) => (
                  <div key={type}>
                    <dt>{label}</dt>
                    <dd className="font-mono">{formatCurrency(audit.transactionTotals[type])}</dd>
                  </div>
                ))}
              </dl>
            </div>
            <p>
              <strong>Dinheiro incluído nos totais acima, fora do extrato bancário:</strong>{' '}
              entradas {formatCurrency(audit.transactionTotals.cashIncome ?? 0)} · gastos{' '}
              {formatCurrency(audit.transactionTotals.cashExpense ?? 0)}.
            </p>
            <p>
              <strong>Sem categoria:</strong> {audit.uncategorized.count} lançamentos · total
              absoluto: {formatCurrency(audit.uncategorized.total)} · total com sinal:{' '}
              {formatCurrency(audit.uncategorized.signedTotal)}
            </p>
            <div>
              <h3 className="font-semibold text-[#173d36]">Possíveis duplicados</h3>
              {audit.duplicates.length === 0 ? (
                <p>Nenhum duplicado sinalizado.</p>
              ) : (
                <>
                  <p>
                    Índices originais dos lançamentos, iniciando em zero. Nenhum lançamento foi
                    alterado ou removido.
                  </p>
                  <ul className="list-inside list-disc">
                    {audit.duplicates.map((duplicate, index) => (
                      <li key={index}>Índices: {duplicate.indexes.join(', ')}</li>
                    ))}
                  </ul>
                </>
              )}
            </div>
            {audit.warnings.length > 0 && (
              <div>
                <h3 className="font-semibold text-[#173d36]">Avisos</h3>
                <ul className="list-inside list-disc">
                  {audit.warnings.map((warning, index) => (
                    <li key={index}>{warning}</li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
        <div>
          <h3 className="font-semibold text-[#173d36]">Fontes declaradas</h3>
          <p>
            Cobertura do detalhamento:{' '}
            {metadata?.detailCoverage === 'complete'
              ? 'Completa'
              : metadata?.detailCoverage === 'partial'
                ? 'Parcial'
                : 'Não informada'}
            .
          </p>
          {sources.length === 0 ? (
            <p>Nenhuma fonte declarada.</p>
          ) : (
            <ul className="list-inside list-disc">
              {sources.map((source, index) => (
                <li key={index}>
                  {source.fileName ?? 'Arquivo não informado'} ·{' '}
                  {source.bankLabel || source.bankId || 'Não informado'}
                  {source.bankId && source.bankLabel ? ` (${source.bankId})` : ''}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <h3 className="font-semibold text-[#173d36]">Transferências internas ignoradas</h3>
          <p>Não compõem entradas, gastos, aplicações ou resgates.</p>
          {!metadata?.ignoredTransfers?.length ? (
            <p>Nenhuma transferência interna informada.</p>
          ) : (
            <div
              className="table-scroll"
              role="region"
              aria-label={`Transferências internas de ${month.label}, role horizontalmente`}
              tabIndex={0}
            >
              <table className="audit-table w-full min-w-[650px] text-left">
                <thead>
                  <tr>
                    {['Data', 'Descrição', 'Origem', 'Destino', 'Valor'].map((label) => (
                      <th scope="col" key={label}>
                        {label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {metadata.ignoredTransfers.map((transfer, index) => (
                    <tr key={index}>
                      <td>{transfer.date ? formatDate(transfer.date) : 'Não informada'}</td>
                      <td>{transfer.description ?? 'Não informada'}</td>
                      <td>{bankName(transfer.fromBankId)}</td>
                      <td>{bankName(transfer.toBankId)}</td>
                      <td>{formatCurrency(transfer.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </details>
  );
}
