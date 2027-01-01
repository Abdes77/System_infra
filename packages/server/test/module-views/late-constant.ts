// A module with SQL of its own that `sql.test.ts` loads for the first time while a view answers.
import { codeSql } from '../../src/module-views/index.ts';

export const constant = codeSql('true');
