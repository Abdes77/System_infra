export const send = (body: string) => fetch('https://api.resend.com/emails', { method: 'POST', body });
