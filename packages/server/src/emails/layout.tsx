// The frame every email shares. Styles only; every text comes from the caller through emailText.

import type { ReactNode } from 'react';
import { Body, Container, Head, Heading, Html, Preview } from 'react-email';

const body = { backgroundColor: '#f6f7f9', fontFamily: 'Helvetica, Arial, sans-serif' };
const container = {
  backgroundColor: '#ffffff',
  borderRadius: '8px',
  margin: '24px auto',
  maxWidth: '480px',
  padding: '32px',
};
const heading = { color: '#111827', fontSize: '22px', margin: '0 0 16px' };

export function EmailLayout(props: {
  lang: string;
  dir: 'ltr' | 'rtl';
  preview: string;
  heading: string;
  children: ReactNode;
}) {
  return (
    <Html lang={props.lang} dir={props.dir}>
      <Head />
      <Preview>{props.preview}</Preview>
      <Body lang={props.lang} dir={props.dir} style={body}>
        <Container style={container}>
          <Heading style={heading}>{props.heading}</Heading>
          {props.children}
        </Container>
      </Body>
    </Html>
  );
}

export const textStyle = { color: '#374151', fontSize: '15px', lineHeight: '22px' };
export const mutedStyle = { color: '#6b7280', fontSize: '13px', lineHeight: '20px' };
