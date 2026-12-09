import { describe, expect, it } from 'vitest'
import type { Loan, Person } from '@finance/contracts'
import { groupLoansByPerson, localToday, parseCents } from './loans'

describe('exact positive cents', () => {
  it.each([['0,01', 1], ['1.10', 110], ['1234,56', 123456], [' 20 ', 2000], ['90071992547409,91', Number.MAX_SAFE_INTEGER]])('parses %s without floating point arithmetic', (text, expected) => {
    expect(parseCents(text)).toBe(expected)
  })
  it.each(['', '0', '-1', '1,001', '1.234,56', '1e3', 'NaN', '90071992547409,92', '.5', '1,'])('rejects ambiguous, nonpositive or unsafe input %s', (text) => {
    expect(() => parseCents(text)).toThrow(/valor/i)
  })
})

it('uses the Brasilia calendar date instead of UTC or the browser timezone', () => {
  expect(localToday(new Date('2026-12-09T02:30:00Z'))).toBe('2026-12-08')
  expect(localToday(new Date('2026-12-09T03:00:00Z'))).toBe('2026-12-09')
})

it('groups all months by person ID, keeping equal names separate and people without loans', () => {
  const people: Person[] = [{ id: 'a', name: 'Ana' }, { id: 'b', name: 'Ana' }, { id: 'c', name: 'Bia' }]
  const loan = (id: string, personId: string, lentOn: string, principalCents: number, repaidCents: number): Loan => ({ id, personId, lentOn, principalCents, repaidCents, remainingCents: principalCents - repaidCents, repayments: [], dueOn: null, confirmedOn: null, sourceKey: null, description: '' })
  const loans = [loan('l1', 'a', '2026-01-01', 1000, 200), loan('l2', 'a', '2026-11-01', 2000, 500), loan('l3', 'b', '2026-12-01', 300, 300)]
  const groups = groupLoansByPerson(people, loans)
  expect(groups.map(({ person, principalCents, repaidCents, remainingCents, loans }) => [person.id, principalCents, repaidCents, remainingCents, loans.length])).toEqual([
    ['a', 3000, 700, 2300, 2], ['b', 300, 300, 0, 1], ['c', 0, 0, 0, 0],
  ])
})
