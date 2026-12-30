// The rows of `advertising` (packages/api-contract/src/contract/advertising/). What is saved here
// goes to an advertising platform when it makes the customer's account, so each change is asked.
import { defineRules } from './registry.ts';

defineRules('advertising', {
  'details.get': {
    class: 'read',
    about:
      'Shows the business details for advertising accounts: name, address, phone, website, trade; what is missing or waited for.',
    words: ['ads', 'advertiser', 'business', 'address', 'missing', 'account'],
    grounds: 'none',
  },
  // The members that are named get the values that are named: a second call changes nothing more.
  'details.set': {
    class: 'always',
    about:
      'Changes the business details that advertising accounts are made with. Only an admin may. Show the details first.',
    words: ['ads', 'advertiser', 'business', 'address', 'trade', 'edit'],
    repeat: 'safe',
  },
});
