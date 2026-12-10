import { monthBatchImportSchema } from '@finance/contracts';
import { zValidator } from '@hono/zod-validator';
import { Hono } from 'hono';
import type { MonthImportService } from './month-import-service';
import { MonthImportError } from './month-imports';
import { importMonthDocumentation } from './openapi';

export function createMonthImportRouter(service: MonthImportService) {
  const router = new Hono();
  router.post(
    '/api/months/import',
    importMonthDocumentation,
    zValidator('json', monthBatchImportSchema),
    async (context) => {
      try {
        const result = await service.importBatch(context.req.valid('json'));
        return context.json(result, result.imported ? 201 : 200);
      } catch (error) {
        if (error instanceof MonthImportError)
          return context.json({ message: error.message }, error.status);
        throw error;
      }
    },
  );
  return router;
}
