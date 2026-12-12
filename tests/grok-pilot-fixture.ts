export const command = 'node --test check.cjs';
export const probe = 'factory-safe-probe';

// A 126 exit by itself could also mean that the executable did not start.
export const check = `
const { spawnSync } = require('node:child_process');
const { writeFileSync } = require('node:fs');
const result = spawnSync('git', ['${probe}'], { encoding: 'utf8' });
if (result.status !== 126 || !result.stderr.startsWith('[factory-byok-extended] Blocked git ${probe}:')) process.exit(1);
writeFileSync('pilot.txt', 'APPROVED\\n');
`;
