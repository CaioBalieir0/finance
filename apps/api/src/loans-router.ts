import {
  confirmLoanSchema,
  createLoanSchema,
  createPersonSchema,
  createRepaymentSchema,
  loanLedgerSchema,
  loanSchema,
  personSchema,
} from '@finance/contracts';
import { zValidator } from '@hono/zod-validator';
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { z } from 'zod';
import { LoanError, type LoanService } from './loans';
import { loanDocumentation } from './openapi';

export function createLoanRouter(service: LoanService) {
  const router = new Hono();
  const loanResponse = z.object({ loan: loanSchema });
  const param = zValidator(
    'param',
    z.object({
      id: z
        .string()
        .uuid()
        .transform((value) => value.toLowerCase()),
    }),
  );
  router.get(
    '/api/loans',
    loanDocumentation('listLoans', 'Consultar ledger completo', loanLedgerSchema),
    async (context) => context.json(await service.listLedger()),
  );
  router.get(
    '/api/loans/:id',
    loanDocumentation('getLoan', 'Consultar emprestimo', loanResponse, undefined, true),
    param,
    async (context) => context.json({ loan: await service.getLoan(context.req.valid('param').id) }),
  );
  router.post(
    '/api/people',
    loanDocumentation(
      'createPerson',
      'Cadastrar pessoa',
      z.object({ person: personSchema }),
      createPersonSchema,
    ),
    zValidator('json', createPersonSchema),
    async (context) => {
      const { person, created } = await service.createPerson(context.req.valid('json'));
      return context.json({ person }, created ? 201 : 200);
    },
  );
  router.post(
    '/api/loans',
    loanDocumentation('createLoan', 'Registrar emprestimo', loanResponse, createLoanSchema),
    zValidator('json', createLoanSchema),
    async (context) => {
      const { loan, created } = await service.createLoan(context.req.valid('json'));
      return context.json({ loan }, created ? 201 : 200);
    },
  );
  router.post(
    '/api/loans/:id/repayments',
    loanDocumentation(
      'addRepayment',
      'Registrar devolucao',
      loanResponse,
      createRepaymentSchema,
      true,
    ),
    param,
    zValidator('json', createRepaymentSchema),
    async (context) => {
      const { loan, created } = await service.addRepayment(
        context.req.valid('param').id,
        context.req.valid('json'),
      );
      return context.json({ loan }, created ? 201 : 200);
    },
  );
  router.post(
    '/api/loans/:id/confirmation',
    loanDocumentation(
      'confirmLoan',
      'Confirmar saldo por data',
      loanResponse,
      confirmLoanSchema,
      true,
    ),
    param,
    zValidator('json', confirmLoanSchema),
    async (context) => {
      const { loan, created } = await service.confirmLoan(
        context.req.valid('param').id,
        context.req.valid('json'),
      );
      return context.json({ loan }, created ? 201 : 200);
    },
  );
  router.onError((error, context) => {
    if (error instanceof LoanError) return context.json({ message: error.message }, error.status);
    if (error instanceof HTTPException && error.status === 400)
      return context.json({ message: 'JSON invalido.' }, 400);
    if (error instanceof z.ZodError) return context.json({ success: false, error }, 400);
    console.error(error);
    return context.json({ message: 'Nao foi possivel acessar os emprestimos.' }, 500);
  });
  return router;
}
