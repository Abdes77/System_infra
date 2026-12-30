export const id = 'KIP1';
export const track = 'TIP1';
export const title = 'Figure 1';
export const figures = [{ key: 'count', says: 'count 1', atMost: 0 }];
export async function measure() {
  return { values: { count: 1 } };
}
