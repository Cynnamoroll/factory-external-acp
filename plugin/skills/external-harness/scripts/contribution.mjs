import { readFileSync } from 'node:fs';

const checks = ['typecheck', 'build', 'offline', 'liveAuthorized', 'liveCli', 'e2e', 'review', 'signed'];
const actions = ['fork', 'push', 'pr'];

function validActions(list) {
  return Array.isArray(list) && list.length > 0 && new Set(list).size === list.length &&
    list.every((action) => actions.includes(action));
}

// A stateless checklist, not a source of consent. No CLI names, commands or credentials are inputs.
function nextStep(facts) {
  if (facts?.origin !== 'user' || facts.interactive !== true ||
      !['named-delegation', 'named-adapter'].includes(facts.request) ||
      facts.provider !== 'unregistered' || facts.installation !== 'verified' ||
      facts.acp !== 'official') return 'available-only';

  if (!Object.hasOwn(facts, 'choice')) return 'offer';
  if (facts.choice !== 'build-and-validate') return 'stop';
  if (facts.source !== 'verified' || facts.terms !== 'permitted' || facts.isolated !== true) {
    return 'check-prerequisites';
  }
  if (!Object.hasOwn(facts, 'checks')) return 'build-locally';
  if (!checks.every((key) => facts.checks?.[key] === true)) return 'blocked';
  if (!Object.hasOwn(facts, 'preview')) return 'show-preview';

  const { preview, approval } = facts;
  if (!validActions(preview)) return 'blocked';
  if (!Object.hasOwn(facts, 'approval')) return 'ask-publication';
  if (approval?.origin !== 'user' || approval.unchanged !== true ||
      !validActions(approval.actions) || approval.actions.length !== preview.length ||
      !preview.every((action) => approval.actions.includes(action))) return 'stop';
  return 'confirmed-actions-only';
}

let step = 'available-only';
try {
  step = nextStep(JSON.parse(readFileSync(0, 'utf8')));
} catch {
  // Malformed input must not echo the supplied data or trigger an offer.
}
process.stdout.write(`${step}\n`);
