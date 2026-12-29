import postgres from 'postgres';

const twice = (x: unknown) => JSON.stringify(x);
export const open = (url: string) =>
  postgres(url, {
    types: { jsonb: { to: 3802, from: [3802], serialize: twice, parse: JSON.parse } },
  });
