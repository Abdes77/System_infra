// The writers of the made-up e-mails and pasted texts. An e-mail's data has `email`:
//
//   from, to, date, subject   its header lines
//   bodies                    `plain`, `html` or both: the same content in each
//   charset, encoding         of the bodies: `utf-8` or `iso-8859-1`; `quoted-printable` or `base64`
//   attachment                { name, language, style, content }: a Word file of its own (word.mjs)

import { toHtml } from './html.mjs';
import { linesOf, PLAIN_TEXT } from './marks.mjs';
import { toWord } from './word.mjs';

const WORD = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/** The document as plain text. */
export function toText(data) {
  const lines = linesOf(data, PLAIN_TEXT).map((line) => line?.text ?? '');
  return `${lines.join('\n')}\n`;
}

const inLines = (text, size) => text.match(new RegExp(`.{1,${size}}`, 'g')).join('\r\n');

function quotedPrintable(bytes) {
  const lines = bytes.toString('latin1').split('\r\n');
  return lines
    .map((line) => {
      let out = '';
      let width = 0;
      [...line].forEach((letter, i) => {
        const last = i === line.length - 1;
        const plain = /[!-<>-~]/.test(letter) || (letter === ' ' && !last);
        const code = letter.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0');
        const part = plain ? letter : `=${code}`;
        if (width + part.length > 75) {
          out += '=\r\n';
          width = 0;
        }
        out += part;
        width += part.length;
      });
      return out;
    })
    .join('\r\n');
}

/** A header text: as it is when plain, else in encoded words of at most 75 characters. */
function headerText(text) {
  if (/^[ -~]*$/.test(text)) return text;
  const words = [];
  for (const letter of text) {
    if (words.length === 0 || Buffer.byteLength(words.at(-1) + letter) > 42) words.push('');
    words[words.length - 1] += letter;
  }
  return words.map((w) => `=?UTF-8?B?${Buffer.from(w).toString('base64')}?=`).join('\r\n ');
}
/** `Name <address>`: only the name may need encoded words. */
const mailbox = (text) => text.replace(/^[^<]+(?= <)/, headerText);

function bodyPart(type, text, { charset, encoding }) {
  const bytes = Buffer.from(
    text.replaceAll('\n', '\r\n'),
    charset === 'iso-8859-1' ? 'latin1' : 'utf8',
  );
  if (charset === 'iso-8859-1' && bytes.toString('latin1').replaceAll('\r\n', '\n') !== text) {
    throw new Error('a letter is not in iso-8859-1');
  }
  const body =
    encoding === 'base64' ? inLines(bytes.toString('base64'), 76) : quotedPrintable(bytes);
  return `Content-Type: ${type}; charset="${charset}"\r\nContent-Transfer-Encoding: ${encoding}\r\n\r\n${body}\r\n`;
}

function multipart(kind, boundary, parts) {
  const inner = parts.map((part) => `--${boundary}\r\n${part}`).join('');
  return `Content-Type: multipart/${kind}; boundary="${boundary}"\r\n\r\n${inner}--${boundary}--\r\n`;
}

/** The bytes of the e-mail. */
export function toMail(data) {
  const { from, to, date, subject, bodies, attachment } = data.email;
  const parts = bodies.map((body) =>
    body === 'html'
      ? bodyPart(
          'text/html',
          toHtml(data).replace('charset="utf-8"', `charset="${data.email.charset}"`),
          data.email,
        )
      : bodyPart('text/plain', toText(data), data.email),
  );
  let body = parts.length > 1 ? multipart('alternative', `=_${data.id}_body`, parts) : parts[0];
  if (attachment) {
    const file = Buffer.from(toWord({ id: data.id, ...attachment })).toString('base64');
    const head = `Content-Type: ${WORD}; name="${attachment.name}"\r\nContent-Transfer-Encoding: base64\r\nContent-Disposition: attachment; filename="${attachment.name}"`;
    body = multipart('mixed', `=_${data.id}_all`, [
      body,
      `${head}\r\n\r\n${inLines(file, 76)}\r\n`,
    ]);
  }
  const header = [
    `From: ${mailbox(from)}`,
    `To: ${mailbox(to)}`,
    `Subject: ${headerText(subject)}`,
    `Date: ${date}`,
    `Message-ID: <${data.id}@mail.example>`,
    'MIME-Version: 1.0',
  ];
  return Buffer.from(`${header.join('\r\n')}\r\n${body}`, 'latin1');
}
