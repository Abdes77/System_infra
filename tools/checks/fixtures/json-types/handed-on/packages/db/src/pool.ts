import postgres from 'postgres';

const make = postgres;
export const open = (url: string) => make(url);
