import type { FormulaFunction, FormulaName } from '../../src/formula-editor/index.ts';

const region: FormulaName[] = [
  { name: 'name', label: 'Name', kind: 'field' },
  { name: 'country', label: 'Country', kind: 'relation', children: () => [] },
];
const customer: FormulaName[] = [
  { name: 'name', label: 'Name', kind: 'field' },
  { name: 'status', label: 'Rank', kind: 'field', options: [{ id: 's1', label: 'Gold' }] },
  { name: 'region', label: 'Region', kind: 'relation', children: () => region },
];
const task: FormulaName[] = [
  { name: 'hours', label: 'Hours', kind: 'field' },
  {
    name: 'assignee',
    label: 'Assignee',
    kind: 'field',
    options: [{ id: 'a1', label: 'Ann' }],
  },
];

export const names: FormulaName[] = [
  { name: 'total', label: 'Gross total', kind: 'field' },
  {
    name: 'status',
    label: 'Status',
    kind: 'field',
    options: [
      { id: 'o1', label: 'Open' },
      { id: 'o2', label: 'Done' },
    ],
  },
  { name: 'customer', label: 'Customer', kind: 'relation', children: () => customer },
  { name: 'task', label: 'Tasks', kind: 'reverse', children: () => task },
  {
    name: 'old',
    label: 'Before the change',
    kind: 'variable',
    children: () => [
      { name: 'status', label: 'Status', kind: 'field' },
      { name: 'customer', label: 'Customer', kind: 'relation', children: () => customer },
    ],
  },
];

export const functions: FormulaFunction[] = [
  { name: 'IF', params: ['condition', 'then', 'else'], returns: 'any', volatile: false },
  { name: 'ROUND', params: ['number', 'places'], returns: 'number', volatile: false },
  { name: 'SUM', params: ['value1', 'value2'], returns: 'number', volatile: false },
  { name: 'SWITCH', params: ['value', 'case1', 'result1'], returns: 'any', volatile: false },
];
