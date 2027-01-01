// The planted faults of KPO3: a pretended network with one rule stricter than the most the check can let
// through, for each number of each rule file. None is written by hand; a new number has its fault at once.
import { mulberry32, seedOf } from '../automations-kernel/random.mjs';
import { ALL_NUMBERS, LIMITS, limitCase, roundCase } from './kpo3-limits.mjs';
import { NETWORKS, rulesOf } from './kpo3-parts.mjs';
import { judgeCase } from './kpo3-send.mjs';

/** After so many documents a fault is not found. */
export const PLANT_DOCUMENTS = 500;

const changed = (network, change) => {
  const rules = structuredClone(rulesOf(network));
  change(rules);
  return rules;
};
/** Stands in every text of the group "text.refused", and no network refuses it. */
const FURTHER_SIGN = '%';
const FURTHER_CHOICE = {
  key: 'planted',
  type: 'one',
  of: ['yes'],
  max: null,
  required: true,
  when: null,
};

/** Every fault: its name, whose documents it is looked for with, and the network's rules with it. */
export function plantsOf() {
  const numbers = ALL_NUMBERS.map(({ network, path }) => {
    const { of, stricter } = LIMITS[path];
    const rules = changed(network, (r) => stricter(r, of(rulesOf(network))));
    return { name: `${network}:${path}`, network, path, rules };
  });
  const others = NETWORKS.flatMap((network) => [
    {
      name: `${network}:text.refused`,
      network,
      path: 'text.refused',
      rules: changed(network, (r) => r.text.refused.push(FURTHER_SIGN)),
    },
    {
      name: `${network}:choices`,
      network,
      path: 'choices',
      rules: changed(network, (r) => r.choices.push(FURTHER_CHOICE)),
    },
    // Every answer that says something of the link asks for one, or bars it.
    ...(rulesOf(network).choices.some((one) => one.link)
      ? ['needs', 'bars'].map((way) => ({
          name: `${network}:choices.link.${way}`,
          network,
          path: 'choices',
          rules: changed(network, (r) => {
            for (const one of r.choices) if (one.link) one.link[way] = one.of;
          }),
        }))
      : []),
    ...(rulesOf(network).text.count === 'x_weighted'
      ? [
          {
            name: `${network}:text.count`,
            network,
            path: 'text.max',
            rules: changed(network, (r) => {
              r.text.count = 'utf16';
            }),
          },
        ]
      : []),
  ]);
  return [...numbers, ...others, { name: 'check', network: null, path: null, rules: null }];
}

/** Looks for one fault: the first document that is accepted and that only the changed network refuses. */
export function findPlant({ name, network, path, rules }, seed) {
  for (let index = 0; index < PLANT_DOCUMENTS; index += 1) {
    const next = mulberry32(seedOf(seed, 99, index));
    const isCheck = name === 'check';
    const kase = isCheck ? roundCase(next, index) : limitCase(next, { network, path }, index);
    const options = isCheck ? { ignore: true } : { rules: { [network]: rules } };
    const { pairs } = judgeCase(kase, options);
    const found = pairs.find((one) => (one.sent?.refused ?? null) !== null);
    if (found === undefined) continue;
    // Refused by the network as it is: that is a disagreement of its own and not this fault.
    if (!isCheck && judgeCase(kase).pairs.some((one) => (one.sent?.refused ?? null) !== null))
      continue;
    return { name, found: true, documents: index + 1, code: found.sent.refused };
  }
  return { name, found: false, documents: PLANT_DOCUMENTS, code: null };
}
