import { useQuery } from '@tanstack/react-query'
import { Link, useLocation } from '@tanstack/react-router'
import { Alert, Button, CircularProgress, FormControlLabel, Switch, TextField } from '@mui/material'
import { BarChart3, ChevronRight, Database, Filter, LayoutDashboard, RefreshCw, Search, Sparkles, WalletCards } from 'lucide-react'
import { useMemo, useState } from 'react'
import { fetchMonths } from './api'
import { ChartsView } from './components/ChartsView'
import { CategoryTable } from './components/CategoryTable'
import { TransactionsTable } from './components/TransactionsTable'
import { formatCurrency } from './utils'
import type { Month } from '@finance/contracts'

export default function App() {
  const location = useLocation()
  const monthsQuery = useQuery({ queryKey: ['months'], queryFn: fetchMonths })
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [includeUncategorized, setIncludeUncategorized] = useState(true)
  const [search, setSearch] = useState('')
  const [categoryFilter, setCategoryFilter] = useState('all')

  const months = monthsQuery.data ?? []
  const selectedMonth = months.find((month) => month.id === selectedId) ?? months[0]

  const filteredTransactions = useMemo(() => {
    if (!selectedMonth) return []
    const normalizedSearch = search.trim().toLocaleLowerCase('pt-BR')
    return selectedMonth.transactions.filter((transaction) => {
      const matchesSearch = transaction.description.toLocaleLowerCase('pt-BR').includes(normalizedSearch)
      const matchesCategory = categoryFilter === 'all' || transaction.categoryId === categoryFilter
      return matchesSearch && matchesCategory
    })
  }, [categoryFilter, search, selectedMonth])

  if (monthsQuery.isPending) return <LoadingState />
  if (monthsQuery.isError) return <ErrorState message={monthsQuery.error.message} onRetry={() => monthsQuery.refetch()} />
  if (months.length === 0) return <EmptyState />
  if (!selectedMonth) return <ErrorState message="O mês selecionado não está disponível." onRetry={() => setSelectedId(null)} />

  const isChartsPage = location.pathname === '/graficos'

  return (
    <div className="min-h-screen bg-[#f3f5f0] text-[#17221f]">
      <header className="border-b border-[#d9e0d8] bg-[#f8faf6]/90 backdrop-blur">
        <div className="mx-auto flex max-w-[1480px] items-center justify-between gap-4 px-5 py-5 lg:px-10">
          <div className="flex items-center gap-3">
            <div className="grid h-11 w-11 place-items-center rounded-2xl bg-[#173d36] text-[#d9f99d] shadow-[0_8px_24px_rgba(23,61,54,0.2)]">
              <WalletCards size={22} />
            </div>
            <div>
              <p className="font-display text-lg font-bold tracking-tight">Minhas finanças</p>
              <p className="text-xs text-[#6c7a73]">Painel pessoal • somente local</p>
            </div>
          </div>
          <div className="flex items-center gap-2 rounded-full border border-[#d9e0d8] bg-white/70 px-3 py-2 text-xs text-[#66746d]">
            <span className="h-2 w-2 rounded-full bg-[#86b96b]" /> Dados locais protegidos
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-[1480px] px-5 pb-16 pt-8 lg:px-10">
        <div className="mb-7 flex flex-col justify-between gap-5 md:flex-row md:items-end">
          <div>
            <p className="mb-2 flex items-center gap-2 text-xs font-bold uppercase tracking-[0.2em] text-[#7b8b82]"><Sparkles size={14} /> Visão geral</p>
            <h1 className="font-display text-4xl font-bold tracking-[-0.04em] text-[#173d36] md:text-5xl">Seu dinheiro, sem ruído.</h1>
            <p className="mt-3 max-w-xl text-sm leading-6 text-[#64736b]">Acompanhe o que entrou, o que foi gasto e o que você conseguiu guardar com uma leitura simples do seu mês.</p>
          </div>
          <div className="flex items-center gap-2 rounded-2xl border border-[#d9e0d8] bg-white/60 p-1.5">
            <Link to="/" className={`nav-pill ${!isChartsPage ? 'nav-pill-active' : ''}`}><LayoutDashboard size={15} /> Resumo</Link>
            <Link to="/graficos" className={`nav-pill ${isChartsPage ? 'nav-pill-active' : ''}`}><BarChart3 size={15} /> Gráficos</Link>
          </div>
        </div>

        <section className="mb-8 overflow-hidden rounded-[28px] bg-[#173d36] p-5 text-white shadow-[0_20px_60px_rgba(23,61,54,0.15)] md:p-7">
          <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <div className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-[0.18em] text-[#b8cdbd]"><Database size={14} /> Meses cadastrados</div>
              <div className="flex flex-wrap gap-2">
                {months.map((month) => <button key={month.id} onClick={() => setSelectedId(month.id)} className={`month-tab ${selectedMonth.id === month.id ? 'month-tab-active' : ''}`}>{month.label}</button>)}
              </div>
            </div>
            <div className="max-w-sm text-sm leading-6 text-[#c1d2c6]">Os totais oficiais vêm do JSON do mês. Lançamentos individuais podem ser apenas uma amostra.</div>
          </div>
        </section>

        <div className="mb-5 flex flex-col justify-between gap-3 md:flex-row md:items-center">
          <div><p className="text-xs font-bold uppercase tracking-[0.18em] text-[#7b8b82]">Mês em foco</p><h2 className="font-display text-2xl font-bold text-[#173d36]">{selectedMonth.label}</h2></div>
          <FormControlLabel control={<Switch checked={includeUncategorized} onChange={(event) => setIncludeUncategorized(event.target.checked)} color="success" />} label={<span className="text-sm text-[#52635a]">Incluir sem categoria</span>} />
        </div>

        {isChartsPage ? <ChartsView month={selectedMonth} months={months} includeUncategorized={includeUncategorized} /> : <>
          <SummaryGrid month={selectedMonth} />
          <div className="mt-8 grid gap-6 xl:grid-cols-[1.05fr_0.95fr]">
            <CategoryTable month={selectedMonth} includeUncategorized={includeUncategorized} />
            <ChartsView month={selectedMonth} months={months} includeUncategorized={includeUncategorized} compact />
          </div>
          <section className="mt-8 rounded-[26px] border border-[#dce4da] bg-white p-5 shadow-[0_14px_35px_rgba(42,62,51,0.05)] md:p-7">
            <div className="mb-5 flex flex-col justify-between gap-4 md:flex-row md:items-center"><div><p className="text-xs font-bold uppercase tracking-[0.18em] text-[#89968e]">Detalhamento</p><h2 className="font-display text-2xl font-bold text-[#173d36]">Lançamentos do mês</h2></div><div className="flex flex-col gap-2 sm:flex-row"><TextField size="small" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Buscar descrição" InputProps={{ startAdornment: <Search size={16} className="mr-2 text-[#89968e]" /> }} /><TextField select size="small" value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value)} SelectProps={{ native: true }} InputProps={{ startAdornment: <Filter size={16} className="mr-2 text-[#89968e]" /> }}><option value="all">Todas as categorias</option>{selectedMonth.categories.map((category) => <option key={category.id} value={category.id}>{category.label}</option>)}</TextField></div></div>
            <TransactionsTable month={selectedMonth} transactions={filteredTransactions} />
          </section>
        </>}
      </main>
      <footer className="mx-auto flex max-w-[1480px] items-center justify-between border-t border-[#d9e0d8] px-5 py-6 text-xs text-[#829087] lg:px-10"><span>Feito para leitura pessoal.</span><span>Guardado não é gasto · resgate não é renda</span></footer>
    </div>
  )
}

function SummaryGrid({ month }: { month: Month }) {
  const cards = [
    { label: 'Entradas operacionais', value: month.summary.incomeTotal, tone: 'mint', note: 'sem resgates' },
    { label: 'Gasto real', value: month.summary.expenseTotal, tone: 'coral', note: 'sem aplicações' },
    { label: 'Guardado líquido', value: month.summary.savedNet, tone: 'lime', note: `${formatCurrency(month.summary.savedApplied)} aplicados` },
    { label: 'Resultado operacional', value: month.summary.incomeTotal - month.summary.expenseTotal, tone: 'sand', note: 'entradas menos gastos' },
  ]
  return <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{cards.map((card) => <div key={card.label} className={`summary-card summary-${card.tone}`}><p className="text-sm font-medium text-[#5e6f65]">{card.label}</p><p className="mt-4 font-display text-2xl font-bold tracking-[-0.04em] text-[#173d36]">{formatCurrency(card.value)}</p><p className="mt-3 text-xs text-[#728077]">{card.note}</p></div>)}</div>
}

function LoadingState() {
  return <div className="grid min-h-screen place-items-center bg-[#f3f5f0] p-6"><div className="flex items-center gap-3 text-[#173d36]"><CircularProgress size={22} color="inherit" /> Carregando seus meses...</div></div>
}

function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return <div className="grid min-h-screen place-items-center bg-[#f3f5f0] p-6"><div className="w-full max-w-md"><Alert severity="error" className="mb-4">{message}</Alert><Button variant="contained" startIcon={<RefreshCw size={16} />} onClick={onRetry}>Tentar novamente</Button></div></div>
}

function EmptyState() {
  return <div className="grid min-h-screen place-items-center bg-[#f3f5f0] p-6"><div className="max-w-md rounded-[28px] border border-[#dce4da] bg-white p-8 text-center shadow-sm"><Database className="mx-auto mb-4 text-[#5e9a73]" size={32} /><h1 className="font-display text-2xl font-bold text-[#173d36]">Nenhum mês cadastrado</h1><p className="mt-3 text-sm leading-6 text-[#6a786f]">Para adicionar um mês, envie um JSON para <code>POST /api/months/import</code>.</p><ChevronRight className="mx-auto mt-5 text-[#9aac9f]" size={20} /></div></div>
}
