// The rows of `billing` (packages/api-contract/src/contract/billing.ts). What changes or opens
// the paying of the subscription is left to the user on the billing page.
import { defineRules } from './registry.ts';

defineRules('billing', {
  status: {
    class: 'read',
    about:
      "Tells the workspace's plan, seats and payment state. Use it for trial end, overdue payment or who pays.",
    words: ['subscription', 'invoice', 'trial', 'seats'],
    grounds: 'overflow',
  },
  plans: {
    class: 'read',
    about: 'Lists the current plan and the public plans with their prices and limits on seats.',
    words: ['subscription', 'pricing', 'price', 'upgrade'],
    grounds: 'overflow',
  },
  preview: {
    class: 'never',
    why: 'It sends the plan and the number of seats asked for to the payment provider.',
    page: '/billing',
  },
  change: {
    class: 'never',
    why: 'It is about paying for the subscription, which the user does on the billing page.',
    page: '/billing',
  },
  checkout: {
    class: 'never',
    why: 'It is about paying for the subscription, which the user does on the billing page.',
    page: '/billing',
  },
  cancel: {
    class: 'never',
    why: 'It ends the subscription, which the user does on the billing page.',
    page: '/billing',
  },
  resume: {
    class: 'never',
    why: 'It is about paying for the subscription, which the user does on the billing page.',
    page: '/billing',
  },
  takeOffer: {
    class: 'never',
    why: 'It changes what the workspace has and how long it goes on, which the user does on the billing page.',
    page: '/billing',
  },
  portal: {
    class: 'never',
    why: 'It is about paying for the subscription, which the user does on the billing page.',
    page: '/billing',
  },
});
