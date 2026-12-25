export const id = 'KIP2';
export const track = 'TIP1';
export const title = 'Figure 2';
export const figures = [{ key: 'count', says: 'count 2', atMost: 0 }];
export async function measure() {
  return { values: { count: 0 } };
}
