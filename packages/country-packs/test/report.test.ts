// Tax-report arithmetic in the `browser` project of vitest.config.ts (happy-dom), where a package's
// tests land by default (design part 14, P5). `report.node.test.ts` runs the same tests in node.
import { registerReportTests } from './report-run.ts';

registerReportTests('object');
