import { z } from 'zod';
import {
  openTest,
} from
  '@erp/server/experiments';

export const page = { input: z.object({}), openTest };
