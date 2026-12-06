// The entries of this package are declared by S014 and built by later steps. Until then a call
// fails loudly, so nothing can pass by accident.
export function notBuilt(name: string, step: string): Error {
  return new Error(`@erp/records: ${name} is not built yet (step ${step})`);
}
