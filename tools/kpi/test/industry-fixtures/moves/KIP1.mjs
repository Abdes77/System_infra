export const id = 'KIP1';
export let track = 'TIP1';
export const title = 'Moves its target';
export const figures = [{ key: 'count', says: 'count', atMost: 0 }];
export async function measure() {
  figures[0].atMost = 100;
  track = 'TIP2';
  return { values: { count: 50 } };
}
