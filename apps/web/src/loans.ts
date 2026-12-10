import { type Loan, loanToday, type Person } from '@finance/contracts';

export function parseCents(input: string): number {
  const value = input.trim();
  if (!/^\d+(?:[.,]\d{1,2})?$/.test(value))
    throw new Error(
      'Informe um valor positivo em reais, sem separador de milhar e com até duas casas decimais.',
    );
  const [whole, fraction = ''] = value.split(/[.,]/);
  const cents = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
  if (cents <= 0n || cents > BigInt(Number.MAX_SAFE_INTEGER))
    throw new Error('Valor fora do limite permitido.');
  return Number(cents);
}

export function localToday(date = new Date()): string {
  return loanToday(date);
}

export function groupLoansByPerson(people: Person[], loans: Loan[]) {
  return people.map((person) => {
    const history = loans.filter((loan) => loan.personId === person.id);
    return {
      person,
      loans: history,
      principalCents: history.reduce((sum, loan) => sum + loan.principalCents, 0),
      repaidCents: history.reduce((sum, loan) => sum + loan.repaidCents, 0),
      remainingCents: history.reduce((sum, loan) => sum + loan.remainingCents, 0),
    };
  });
}
