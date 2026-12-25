import assert from 'node:assert/strict';

const load = path => import(new URL(`../dist/${path}`, import.meta.url).href);

const { createDefaultRegistry } = await load('index.js');
assert.equal(typeof createDefaultRegistry, 'function');

const bridge = await load('claude/index.js');
assert.equal(typeof bridge.connectClaude, 'function');
assert.equal(typeof bridge.listClaudeModels, 'function');

console.log('Verified dist imports.');
