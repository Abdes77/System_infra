// The rows of `payments` (packages/api-contract/src/contract/payments.ts): the money of the
// workspace's own customers. No page of the client does these yet, so no row names one.
import { defineRules } from './registry.ts';

defineRules('payments', {
  // The stored state; Stripe is not asked, and no account id is in it.
  'account.get': {
    class: 'read',
    about:
      "Tells whether the workspace's own Stripe account is connected and can take card payments.",
    words: ['stripe', 'card payments', 'connected', 'payouts'],
    grounds: 'none',
  },
  'account.connect': {
    class: 'never',
    why: "It gives a link into the workspace's Stripe account that works by itself.",
  },
  // It names no account: a second call would close one that was connected after the first.
  'account.disconnect': {
    class: 'always',
    about:
      "Disconnects the workspace's Stripe account: no new card payments. Only when the user asks for it.",
    words: ['stripe', 'card payments', 'stop', 'switch off'],
    repeat: 'once',
  },
  refund: {
    class: 'never',
    why: 'It gives money back that cannot be fetched again; no card here can name the payment and payer.',
  },
});
