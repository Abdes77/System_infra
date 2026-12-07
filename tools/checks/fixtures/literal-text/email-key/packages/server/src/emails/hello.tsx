import { emailText } from './text.ts';

export function Hello() {
  return <p>{emailText('hello.body', 'en')}</p>;
}
