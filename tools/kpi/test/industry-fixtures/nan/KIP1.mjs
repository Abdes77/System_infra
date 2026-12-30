export const id = 'KIP1';
export const track = 'TIP1';
export const title = 'Ends badly';
export const figures = [{ key: 'count', says: 'count', atMost: 0 }];
export async function measure() {
  return { values: { count: Number.NaN } };
}
