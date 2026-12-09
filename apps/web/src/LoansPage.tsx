import { useRef, useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Alert, Button } from '@mui/material'
import type { ConfirmLoan, Loan, LoanRepayment, Person } from '@finance/contracts'
import { normalizePersonName } from '@finance/contracts'
import { confirmLoan, createLoan, createPerson, createRepayment, fetchLoans, LoanHttpError } from './loans-api'
import { clientUuid } from './client-uuid'
import { groupLoansByPerson, localToday, parseCents } from './loans'
import { formatCurrency, formatDate } from './utils'

const money = (cents: number) => formatCurrency(cents / 100)
const methods: Record<LoanRepayment['method'], string> = { pix: 'Pix', transfer: 'Transferência', cash: 'Dinheiro', other: 'Outro' }

// Keep the exact submitted payload after an uncertain response, not just its UUID.
function useLedgerWrite<T, R>(write: (input: T) => Promise<R>, onConflict?: () => void) {
  const client = useQueryClient()
  const snapshot = useRef<{ input: T } | null>(null)
  const sending = useRef(false)
  const conflictedPayload = useRef<string | null>(null)
  const [locked, setLocked] = useState(false)
  const mutation = useMutation({ mutationFn: write, retry: false })
  async function submit(input: T): Promise<R | undefined> {
    if (sending.current || JSON.stringify(input) === conflictedPayload.current) return undefined
    sending.current = true
    snapshot.current ??= { input }
    setLocked(true)
    const submitted = snapshot.current.input
    try {
      const result = await mutation.mutateAsync(submitted)
      snapshot.current = null
      conflictedPayload.current = null
      setLocked(false)
      await client.invalidateQueries({ queryKey: ['loans'] })
      return result
    } catch (error) {
      if (error instanceof LoanHttpError && error.status >= 400 && error.status < 500) {
        snapshot.current = null
        setLocked(false)
        if (error.status === 409) {
          conflictedPayload.current = JSON.stringify(submitted)
          onConflict?.()
          await client.invalidateQueries({ queryKey: ['loans'] })
        }
      }
      return undefined
    } finally {
      sending.current = false
    }
  }
  return { submit, locked, pending: mutation.isPending, error: mutation.error, success: mutation.isSuccess }
}

function Feedback({ error, success }: { error: Error | null; success: boolean }) {
  const definitive = error instanceof LoanHttpError && error.status >= 400 && error.status < 500
  return <>{error && <Alert severity="error">{error.message} {definitive
    ? error.status === 409
      ? 'Recarregue e confira o histórico atualizado antes de corrigir os dados ou confirmar o saldo novamente. O mesmo envio conflitante foi bloqueado; nenhum novo identificador foi criado para contornar o conflito.'
      : 'O servidor rejeitou este envio. Os campos estão liberados para correção; os valores e o identificador foram preservados.'
    : 'A resposta é incerta. Os dados e o identificador foram preservados. Você pode reenviar o mesmo registro: estes endpoints de empréstimos são idempotentes, sem criar duplicatas. Não há repetição automática.'}</Alert>}{success && <p role="status" className="text-sm text-[#256347]">Registro salvo.</p>}</>
}

export function LoansPage() {
  const ledger = useQuery({ queryKey: ['loans'], queryFn: fetchLoans })
  const [selectedPersonId, setSelectedPersonId] = useState('')
  const people = ledger.data?.people ?? []
  const groups = groupLoansByPerson(people, ledger.data?.loans ?? [])
  const visible = selectedPersonId ? groups.filter((group) => group.person.id === selectedPersonId) : groups

  return <main className="mx-auto max-w-[1480px] px-5 pb-16 pt-8 lg:px-10">
    <p className="eyebrow">Principal emprestado · todos os meses</p>
    <h1 className="font-display text-2xl font-bold text-[#173d36]">Empréstimos</h1>
    <p className="mb-7 mt-3 max-w-3xl text-sm leading-6 text-[#52635a]">Controle por pessoa e histórico entre meses. O valor emprestado entra como gasto no mês do empréstimo; cada devolução entra como ganho no mês recebido, inclusive em dinheiro, sem criar uma entrada bancária fictícia. Registre apenas empréstimos confirmados, sem juros automáticos. As datas seguem o horário de Brasília.</p>
    <div className="grid items-start gap-6 lg:grid-cols-[0.7fr_1.3fr]">
      <section className="panel" aria-labelledby="people-heading"><h2 id="people-heading" className="mb-4 font-display text-lg font-bold text-[#173d36]">Cadastrar pessoa</h2><PersonForm people={people} onCreated={setSelectedPersonId} /></section>
      <section className="panel" aria-labelledby="loan-heading"><h2 id="loan-heading" className="mb-4 font-display text-lg font-bold text-[#173d36]">Registrar empréstimo</h2><LoanForm people={people} selectedPersonId={selectedPersonId} onSelectPerson={setSelectedPersonId} /></section>
    </div>
    {ledger.isPending && <p role="status" className="my-6">Carregando o controle de empréstimos...</p>}
    {ledger.isError && <div className="my-6"><Alert severity="error">{ledger.error.message}</Alert><Button onClick={() => ledger.refetch()}>Tentar carregar novamente</Button></div>}
    {ledger.data && <section className="mt-8" aria-labelledby="history-heading">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-4"><div><p className="eyebrow">Histórico completo</p><h2 id="history-heading" className="font-display text-xl font-bold text-[#173d36]">Por pessoa</h2></div><label className="loan-field">Histórico de pessoa<select value={selectedPersonId} onChange={(event) => setSelectedPersonId(event.target.value)}><option value="">Todas as pessoas</option>{people.map((person) => <option key={person.id} value={person.id}>{personLabel(person)}</option>)}</select></label></div>
      {groups.length === 0 && <p className="panel">Cadastre uma pessoa para começar.</p>}
      <div className="grid gap-6">{visible.map((group) => <section className="panel" key={group.person.id} aria-label={`Empréstimos de ${personLabel(group.person)}`}>
        <h3 className="font-display text-lg font-bold text-[#173d36]">{group.person.name}</h3>
        <dl className="my-5 grid gap-3 sm:grid-cols-3"><Total label="Emprestado" cents={group.principalCents} /><Total label="Devolvido" cents={group.repaidCents} /><Total label="Saldo pelos registros" cents={group.remainingCents} /></dl>
        {group.loans.length === 0 && <p className="text-sm text-[#52635a]">Nenhum empréstimo registrado.</p>}
        <div className="grid gap-5">{group.loans.map((loan) => <LoanHistory key={loan.id} loan={loan} />)}</div>
      </section>)}</div>
    </section>}
  </main>
}

function personLabel(person: Person) { return person.name }

function Total({ label, cents }: { label: string; cents: number }) {
  return <div className="rounded-2xl border border-[#c9e6cc] bg-[#e1f1e3] p-4"><dt className="text-sm text-[#52635a]">{label}</dt><dd className="mt-2 break-words font-display text-xl font-bold text-[#173d36]">{money(cents)}</dd></div>
}

function PersonForm({ people, onCreated }: { people: Person[]; onCreated: (id: string) => void }) {
  const [id, setId] = useState(clientUuid)
  const [name, setName] = useState('')
  const write = useLedgerWrite(createPerson)
  const normalizedName = normalizePersonName(name)
  const duplicate = people.some(person => person.id !== id && normalizePersonName(person.name).toLocaleLowerCase('pt-BR') === normalizedName.toLocaleLowerCase('pt-BR'))
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!normalizedName || (duplicate && !write.locked)) return
    const result = await write.submit({ id, name: normalizedName })
    if (result) { onCreated(result.person.id); setName(''); setId(clientUuid()) }
  }
  return <form aria-label="Cadastrar pessoa" className="grid gap-4" onSubmit={submit}>
    <fieldset disabled={write.locked} className="loan-fields"><label className="loan-field">Nome da pessoa<input name="name" required maxLength={200} value={name} onChange={(event) => setName(event.target.value)} autoComplete="name" /></label></fieldset>
    {duplicate && <Alert severity="warning">Já existe uma pessoa com esse nome. Selecione o cadastro existente para registrar outro empréstimo.</Alert>}
    <Feedback error={write.error} success={write.success} /><Button type="submit" variant="outlined" disabled={write.pending || !normalizedName || (duplicate && !write.locked)}>{write.pending ? 'Salvando...' : write.locked ? 'Tentar novamente' : 'Cadastrar pessoa'}</Button>
  </form>
}

function LoanForm({ people, selectedPersonId, onSelectPerson }: { people: Person[]; selectedPersonId: string; onSelectPerson: (id: string) => void }) {
  const [id, setId] = useState(clientUuid)
  const [principal, setPrincipal] = useState('')
  const [lentOn, setLentOn] = useState(localToday)
  const [dueOn, setDueOn] = useState('')
  const [description, setDescription] = useState('')
  const [purpose, setPurpose] = useState(false)
  const [validation, setValidation] = useState('')
  const write = useLedgerWrite(createLoan)
  const personId = selectedPersonId || people[0]?.id || ''
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!purpose || !personId) { setValidation('Selecione a pessoa e confirme a finalidade do principal.'); return }
    try {
      const principalCents = parseCents(principal)
      setValidation('')
      const result = await write.submit({ id, personId, principalCents, lentOn, dueOn: dueOn || undefined, description: description.trim(), purposeConfirmed: true })
      if (result) { setId(clientUuid()); setPrincipal(''); setDescription(''); setDueOn(''); setPurpose(false) }
    } catch (error) { setValidation((error as Error).message) }
  }
  return <form aria-label="Registrar empréstimo" onSubmit={submit} className="grid gap-4">
    <fieldset disabled={write.locked} className="loan-fields">
      <label className="loan-field">Pessoa<select name="personId" required value={personId} onChange={(event) => onSelectPerson(event.target.value)}><option value="" disabled>Selecione uma pessoa</option>{people.map((person) => <option key={person.id} value={person.id}>{personLabel(person)}</option>)}</select></label>
      <div className="grid gap-4 sm:grid-cols-3"><label className="loan-field">Principal (R$)<input name="principal" required inputMode="decimal" placeholder="0,00" value={principal} onChange={(event) => setPrincipal(event.target.value)} /></label><label className="loan-field">Data do empréstimo<input name="lentOn" required type="date" value={lentOn} onChange={(event) => setLentOn(event.target.value)} /></label><label className="loan-field">Vencimento (opcional)<input name="dueOn" type="date" min={lentOn} value={dueOn} onChange={(event) => setDueOn(event.target.value)} /></label></div>
      <label className="loan-field">Descrição (opcional)<input name="description" maxLength={2000} value={description} onChange={(event) => setDescription(event.target.value)} /></label>
      <label className="loan-check"><input name="purpose" type="checkbox" checked={purpose} onChange={(event) => setPurpose(event.target.checked)} />Confirmo que este valor foi emprestado à pessoa selecionada, não é compra nem presente. Será incluído como gasto na fatura do mês.</label>
    </fieldset>
    {validation && <Alert severity="error">{validation}</Alert>}<Feedback error={write.error} success={write.success} />
    <Button type="submit" variant="contained" disabled={write.pending || !personId || !purpose}>{write.pending ? 'Salvando...' : write.locked ? 'Tentar novamente' : 'Registrar empréstimo'}</Button>
  </form>
}

function LoanHistory({ loan }: { loan: Loan }) {
  return <article className="min-w-0 rounded-2xl border border-[#dce4da] p-4 sm:p-5">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><h4 className="font-bold text-[#173d36]">{loan.description || 'Empréstimo'}</h4><p className="mt-1 text-sm text-[#52635a]">Emprestado em {formatDate(loan.lentOn)}{loan.dueOn && ` · Vencimento combinado: ${formatDate(loan.dueOn)}`}</p></div><span className="rounded-full bg-[#e8f2d1] px-3 py-2 text-xs font-bold text-[#173d36]">{loan.remainingCents === 0 ? 'Quitado' : 'Saldo em aberto pelos registros'}</span></div>
    <dl className="my-4 flex flex-wrap gap-x-7 gap-y-3 text-sm"><div><dt>Principal</dt><dd className="font-bold">{money(loan.principalCents)}</dd></div><div><dt>Devoluções registradas</dt><dd className="font-bold">{money(loan.repaidCents)}</dd></div><div><dt>Saldo pelos registros</dt><dd className="font-bold">{money(loan.remainingCents)}</dd></div></dl>
    <h5 className="mb-2 text-sm font-bold">Histórico de devoluções · todos os meses</h5>
    {loan.repayments.length === 0 ? <p className="text-sm text-[#52635a]">Nenhuma devolução registrada. Isso não comprova ausência de pagamento.</p> : <ul className="grid gap-2">{[...loan.repayments].sort((a, b) => a.paidOn.localeCompare(b.paidOn)).map((repayment) => <li key={repayment.id} className="rounded-xl bg-[#f3f5f0] p-3 text-sm"><time dateTime={repayment.paidOn}>{formatDate(repayment.paidOn)}</time> · <strong>{money(repayment.amountCents)}</strong> · {methods[repayment.method]}{repayment.note && <p className="mt-1">{repayment.note}</p>}</li>)}</ul>}
    <p className="mt-4 text-sm text-[#52635a]">{loan.confirmedOn ? <>Conferência registrada até <time dateTime={loan.confirmedOn}>{formatDate(loan.confirmedOn)}</time>. Não presume ausência de pagamentos após essa data.</> : 'Saldo ainda não conferido com você. Pode haver devoluções não registradas.'}</p>
    {loan.remainingCents > 0 && <div className="mt-5 grid items-start gap-5 xl:grid-cols-2"><section className="rounded-2xl bg-[#f8faf6] p-4" aria-label={`Devolução do empréstimo de ${money(loan.principalCents)} em ${formatDate(loan.lentOn)}`}><h5 className="mb-3 font-bold text-[#173d36]">Registrar devolução</h5><RepaymentForm loan={loan} /></section><section className="rounded-2xl bg-[#f8efd8] p-4"><h5 className="mb-3 font-bold text-[#173d36]">Conferir o saldo</h5><ConfirmationForm loan={loan} /></section></div>}
  </article>
}

function RepaymentForm({ loan }: { loan: Loan }) {
  const [id, setId] = useState(clientUuid)
  const [amount, setAmount] = useState('')
  const [paidOn, setPaidOn] = useState(localToday)
  const [method, setMethod] = useState<LoanRepayment['method']>('pix')
  const [note, setNote] = useState('')
  const [received, setReceived] = useState(false)
  const [validation, setValidation] = useState('')
  const write = useLedgerWrite((input: Parameters<typeof createRepayment>[1]) => createRepayment(loan.id, input))
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!received) { setValidation('Confirme que a devolução foi efetivamente recebida.'); return }
    try {
      const amountCents = parseCents(amount)
      if (!write.locked && amountCents > loan.remainingCents) throw new Error('O valor supera o saldo pelos registros. Confira o histórico.')
      setValidation('')
      const result = await write.submit({ id, amountCents, paidOn, method, note: note.trim(), receivedConfirmed: true })
      if (result) { setId(clientUuid()); setAmount(''); setNote(''); setReceived(false) }
    } catch (error) { setValidation((error as Error).message) }
  }
  return <form aria-label={`Registrar devolução de ${money(loan.principalCents)} emprestados em ${formatDate(loan.lentOn)}`} onSubmit={submit} className="grid gap-4">
    <fieldset className="loan-fields" disabled={write.locked}>
      <label className="loan-field">Valor recebido (R$)<input name="amount" required inputMode="decimal" placeholder="0,00" value={amount} onChange={(event) => setAmount(event.target.value)} /></label>
      <label className="loan-field">Data do recebimento<input name="paidOn" required type="date" min={loan.lentOn} value={paidOn} onChange={(event) => setPaidOn(event.target.value)} /></label>
      <label className="loan-field">Meio de recebimento<select name="method" value={method} onChange={(event) => setMethod(event.target.value as LoanRepayment['method'])}>{Object.entries(methods).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label>
      <label className="loan-field">Observação (opcional)<input name="note" maxLength={2000} value={note} onChange={(event) => setNote(event.target.value)} /></label>
      <label className="loan-check"><input name="received" type="checkbox" checked={received} onChange={(event) => setReceived(event.target.checked)} />Confirmo que recebi este valor como devolução deste empréstimo, inclusive se foi em dinheiro ou em outra conta.</label>
    </fieldset>
    {validation && <Alert severity="error">{validation}</Alert>}<Feedback error={write.error} success={write.success} />
    <Button type="submit" variant="outlined" disabled={write.pending || !received}>{write.pending ? 'Salvando...' : write.locked ? 'Tentar novamente' : 'Salvar devolução recebida'}</Button>
  </form>
}

function ConfirmationForm({ loan }: { loan: Loan }) {
  const [reviewed, setReviewed] = useState<ConfirmLoan | null>(null)
  const today = localToday()
  const displayed = reviewed ?? { confirmedOn: today, repaidCents: loan.repaidCents }
  const write = useLedgerWrite((input: ConfirmLoan) => confirmLoan(loan.id, input), () => setReviewed(null))
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!reviewed) return
    const result = await write.submit(reviewed)
    if (result) setReviewed(null)
  }
  return <form aria-label={`Confirmar saldo de ${money(loan.principalCents)} emprestados em ${formatDate(loan.lentOn)}`} onSubmit={submit} className="grid gap-4">
    <p className="text-sm leading-6">Recebeu alguma devolução em dinheiro ou em outra conta? Registre esses valores antes de confirmar. A falta de depósitos não significa que a pessoa não pagou.</p>
    <fieldset className="loan-fields" disabled={write.locked}><label className="loan-check"><input name="reviewed" type="checkbox" checked={reviewed !== null} onChange={(event) => setReviewed(event.target.checked ? { confirmedOn: today, repaidCents: loan.repaidCents } : null)} />Conferi e confirmo: não há pagamentos adicionais até {formatDate(displayed.confirmedOn)} ({displayed.confirmedOn}), além dos {money(displayed.repaidCents)} já registrados.</label></fieldset>
    {reviewed && (reviewed.repaidCents !== loan.repaidCents || reviewed.confirmedOn !== today) && <p role="status" className="text-sm leading-6">Os registros ou a data mudaram após a conferência. Desmarque e confira novamente; o envio mantém os valores que você confirmou.</p>}
    <Feedback error={write.error} success={write.success} /><Button type="submit" variant="outlined" disabled={write.pending || !reviewed}>{write.pending ? 'Confirmando...' : write.locked ? 'Tentar novamente' : 'Confirmar conferência do saldo'}</Button>
  </form>
}
