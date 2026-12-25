// What the setup pages add to the inputs and selects of the settings pages: 44 px on the phone, text
// of 16 px there (below that a phone zooms into a field), and a select that is `aria-disabled`.
import { cn } from '@erp/ui';
import { SELECT_CLASS } from '../../parts/controls';

export const INPUT = 'max-md:h-11';

export const SELECT = cn(SELECT_CLASS, 'text-base aria-disabled:opacity-50 max-md:h-11 md:text-sm');
