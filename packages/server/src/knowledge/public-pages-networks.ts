// The networks whose pages the platform never asks for, whoever names them (Q45.1111): social
// networks, search and review sites, people registers and link shorteners. Their terms forbid it, or
// they show more about people than a business says itself, or nobody can tell where a link leads.
// The list is code, so a build that lengthens it holds for the rows that are there already: it is
// asked when an address is given, when it is confirmed and again by the job before a request.
//
// A name stands for its host and every host under it, compared label by label:
// `sv-se.facebook.com` is Facebook, `notfacebook.com` and `facebook.com.example.net` are not.

/** Networks with one public name. */
const NAMES: ReadonlySet<string> = new Set([
  // Social networks and their short links.
  'facebook.com',
  'fb.com',
  'fb.me',
  'fb.watch',
  'm.me',
  'instagram.com',
  'instagr.am',
  'threads.net',
  'threads.com',
  'linkedin.com',
  'lnkd.in',
  'x.com',
  'twitter.com',
  't.co',
  'tiktok.com',
  'youtube.com',
  'youtu.be',
  'pinterest.com',
  'pin.it',
  'snapchat.com',
  'reddit.com',
  'redd.it',
  'xing.com',
  'whatsapp.com',
  'wa.me',
  't.me',
  // Search, maps and reviews.
  'google.com',
  'goo.gl',
  'g.co',
  'g.page',
  'yelp.com',
  'tripadvisor.com',
  'trustpilot.com',
  'glassdoor.com',
  // Registers of people and firms: they show private addresses.
  'allabolag.se',
  'ratsit.se',
  'merinfo.se',
  'hitta.se',
  'eniro.se',
  'eniro.dk',
  'krak.dk',
  '1881.no',
  'gulesider.no',
  'birthday.se',
  'mrkoll.se',
  // Link shorteners: nobody can tell where they lead.
  'bit.ly',
  'tinyurl.com',
  'ow.ly',
]);

/** Networks with a name for each country too: `google.se`, `google.co.uk`, `tripadvisor.com.au`. */
const IN_COUNTRIES: ReadonlySet<string> = new Set([
  'google',
  'tripadvisor',
  'yelp',
  'pinterest',
  'glassdoor',
  'trustpilot',
  // A register of firms and who runs them.
  'proff',
]);

const COUNTRY = /^[a-z]{2}$/;
const SECOND_LEVEL: ReadonlySet<string> = new Set(['co', 'com']);

/** Whether the labels from `at` on are nothing but the ending of a country (`se`, `co.uk`). */
function isCountryEnding(labels: readonly string[], at: number): boolean {
  const [first = '', second, ...more] = labels.slice(at);
  if (more.length > 0) return false;
  return second === undefined
    ? COUNTRY.test(first)
    : SECOND_LEVEL.has(first) && COUNTRY.test(second);
}

/** Whether a host belongs to a network that is never asked. */
export function isRefusedNetwork(host: string): boolean {
  const labels = host.trim().toLowerCase().replace(/\.+$/, '').split('.');
  return labels.some(
    (label, at) =>
      NAMES.has(labels.slice(at).join('.')) ||
      (IN_COUNTRIES.has(label) && isCountryEnding(labels, at + 1)),
  );
}
