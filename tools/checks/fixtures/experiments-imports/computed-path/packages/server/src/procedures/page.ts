const ENGINE = '@erp/server/experiments';
const folder = '../experiments' as const;

export const byConstant = () => import(ENGINE);
export const byCast = () => import('../experiments/index.ts' as string);
export const bySum = () => import('../' + 'experiments/index.ts');
export const byTemplate = (name: string) => import(`${folder}/${name}.ts`);
export const notTheEngine = (name: string) => import(`../${name}/experiments.ts`);
