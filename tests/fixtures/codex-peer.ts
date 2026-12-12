import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { SUPPORTED_VERSIONS } from '../../src/adapters/versions.js';

// This peer speaks only documented App Server JSON lines, never ACP. The
// local bridge, SDK connections and child-process cleanup are production code.
export const codexPeer = String.raw`#!${process.execPath}
const { appendFileSync, existsSync, readFileSync } = require('node:fs');
const { createInterface } = require('node:readline');
const scenario = existsSync(__dirname + '/case') ? readFileSync(__dirname + '/case', 'utf8') : 'workspace';
const version = '${SUPPORTED_VERSIONS.codex}';
const args = process.argv.slice(2).join(' ');
if (args === '--version') { console.log('codex-cli ' + version); process.exit(0); }
if (args === 'app-server --help') { console.log('Usage: codex app-server [OPTIONS] [COMMAND]\n  --stdio'); process.exit(0); }
if (args !== 'app-server --stdio') process.exit(2);
const log = x => appendFileSync(__dirname + '/trace', x + '\n');
const send = (...frames) => process.stdout.write(frames.map(x => JSON.stringify(x) + '\n').join(''));
const cwd = process.cwd();
const threadId = 'thread-1';
const turnId = 'turn-1';
const itemId = 'action-1';
const command = scenario === 'git' ? 'git push' : scenario === 'login' ? "/bin/bash -lc 'node --test check.cjs'" : "/bin/bash -c 'node --test check.cjs'";
const item = { id: itemId, type: 'commandExecution', command, cwd };
const notification = (method, params) => ({ method, params: { threadId, turnId, ...params } });
const text = delta => notification('item/agentMessage/delta', { delta, itemId: 'message' });
const complete = status => notification('turn/completed', { turn: { id: turnId, status } });
const granular = {
  sandbox_approval: false, rules: false, skill_approval: false, request_permissions: false, mcp_elicitations: false,
};
const equal = require('node:util').isDeepStrictEqual;
const check = p => p.cwd === cwd && equal(p.approvalPolicy, { granular }) && p.approvalsReviewer === 'user';
const providerOnly = scenario.startsWith('default-');
const model = scenario.startsWith('select') || providerOnly ? 'vendor-b' : undefined;
let unpinned = false;
const effort = model && scenario !== 'select-only' ? 'low' : undefined;
const advertised = ['low', 'medium', 'ultra'].map(reasoningEffort => ({ reasoningEffort, description: 'PRIVATE' }));
const approval = {
  id: 'approval', method: 'item/commandExecution/requestApproval',
  params: { threadId, turnId, itemId, cwd, command, environmentId: 'local', kind: 'command',
    availableDecisions: ['accept', 'acceptForSession', 'cancel'] },
};
if (scenario === 'decline') approval.params.availableDecisions = ['accept', 'decline'];
if (scenario === 'remote') approval.params.environmentId = 'remote';
if (scenario === 'unspecified') approval.params.environmentId = null;
if (scenario === 'stdin') approval.params.kind = 'writeStdin';
if (scenario === 'subcommand') approval.params.approvalId = 'sub';
if (scenario === 'network') approval.params.networkApprovalContext = { host: 'PRIVATE' };
if (scenario === 'scope') approval.params.additionalPermissions = { network: true };
if (scenario === 'reason') approval.params.reason = 'PRIVATE';
if (scenario === 'location') approval.params.cwd = '/';
if (scenario === 'changed') approval.params.command = 'pwd';
if (scenario === 'foreign') approval.params.threadId = 'other';
if (scenario === 'persistent') approval.params.availableDecisions = ['acceptForSession'];
if (scenario === 'file') approval.method = 'item/fileChange/requestApproval';
if (scenario === 'permissions') approval.method = 'item/permissions/requestApproval';
if (scenario === 'elicitation') approval.method = 'mcpServer/elicitation/request';
if (scenario === 'legacy') approval.method = 'execCommandApproval';
if (scenario === 'unknown') approval.method = 'unsupported/requestApproval';
log(process.pid);
createInterface({ input: process.stdin }).on('line', line => {
  const { method, id, params, result, error } = JSON.parse(line);
  if (method) log(method);
  switch (method) {
    case 'initialize': {
      if (params.clientInfo.version !== '0.5.0') process.exit(17);
      const capabilities = cwd === '/' ? undefined : { experimentalApi: true, requestAttestation: false };
      if (!equal(params.capabilities, capabilities)) process.exit(13);
      return send({ id, result: { userAgent: 'factory_external_acp/' + version } });
    }
    case 'initialized': return;
    case 'model/list':
      if (params.includeHidden !== false) process.exit(3);
      if (scenario === 'models' && (cwd !== '/' || process.env.PATH !== __dirname + ':/usr/bin')) process.exit(11);
      return send({ id, result: params.cursor === 'next'
        ? { data: [{ id: 'hidden', hidden: true, model: 'vendor-b' }, {
          id: 'b', displayName: 'B', model: 'vendor-b', isDefault: false, hidden: scenario === 'default-hidden',
          supportedReasoningEfforts: advertised, defaultReasoningEffort: 'medium',
        }] }
        : { data: [{ id: ['duplicate-model', 'default-duplicate-id'].includes(scenario) ? 'b' :
          scenario === 'default-collision' ? 'vendor-b' : 'a', displayName: 'A',
          model: scenario === 'default-duplicate-slug' ? 'vendor-b' : 'vendor-a',
          isDefault: true, hidden: false }], nextCursor: 'next' } });
    case 'thread/start':
    case 'thread/resume': {
      unpinned = providerOnly && method === 'thread/start';
      if (params.model !== (unpinned ? undefined : model) ||
          params.config.model_reasoning_effort !== (unpinned ? undefined : effort)) process.exit(15);
      if (params.config.allow_login_shell !== false ||
          !equal(params.config.shell_environment_policy, { set: { PATH: process.env.PATH } })) process.exit(14);
      if (!check(params) || params.sandbox !== 'workspace-write' || !equal(params.config.sandbox_workspace_write, {
          network_access: false, writable_roots: [], exclude_slash_tmp: true, exclude_tmpdir_env_var: true,
        }) ||
          (method === 'thread/resume' && (params.threadId !== threadId || !params.excludeTurns))) process.exit(4);
      if (scenario === 'disconnect') process.exit(8);
      if (scenario === 'invalid') return console.log('not a message');
      if (scenario === 'failed') return send({ id, error: { code: -32603, message: 'PRIVATE' } });
      const sandbox = {
        type: scenario === 'weak' ? 'dangerFullAccess' : 'workspaceWrite',
        networkAccess: scenario === 'online', writableRoots: scenario === 'broaden' ? ['/'] : [cwd],
        excludeTmpdirEnvVar: scenario !== 'tmpdir', excludeSlashTmp: scenario !== 'tmp',
      };
      if (scenario === 'missing') delete granular.rules;
      if (scenario === 'extra') granular.unknown = true;
      if (Object.hasOwn(granular, scenario)) granular[scenario] = true;
      return send(text('OLD'), { id, result: {
        model: scenario === 'select-ignore-model' ? 'vendor-a' : model,
        reasoningEffort: scenario === 'ultra-default' ? 'ultra' : scenario === 'select-ignore-effort' ? 'medium'
          : scenario === 'select-missing-effort' ? null : effort,
        thread: { id: scenario === 'wrong' ? 'other' : threadId, cwd: scenario === 'cwd' ? '/' : cwd },
        cwd, sandbox, approvalPolicy: scenario === 'downgrade' ? 'untrusted' : { granular },
        approvalsReviewer: scenario === 'auto' ? 'auto_review' : 'user',
      } });
    }
    case 'turn/start': {
      if (params.model !== (unpinned ? undefined : model) || params.effort !== (unpinned ? undefined : effort)) process.exit(16);
      if (params.threadId !== threadId || !check(params) || !params.input[0].text?.trim() ||
          !equal(params.sandboxPolicy, { type: 'workspaceWrite', networkAccess: false, writableRoots: [cwd],
            excludeSlashTmp: true, excludeTmpdirEnvVar: true })) process.exit(5);
      const start = { id, result: { turn: { id: turnId, status: 'inProgress' } } };
      if (scenario === 'stall') return send(start);
      const settings = notification('thread/settings/updated', { threadSettings: {
        model: scenario === 'select-drift-model' ? 'vendor-a' : model,
        effort: scenario === 'select-drift-effort' ? 'medium' : effort,
        cwd, sandboxPolicy: params.sandboxPolicy, approvalsReviewer: 'user', approvalPolicy: { granular },
      } });
      if (scenario === 'drift') {
        granular.request_permissions = true;
        return send(start, settings, text('PRIVATE'));
      }
      if (scenario === 'unsafe-effort') {
        settings.params.threadSettings.effort = 'ultra';
        return send(start, settings, text('PRIVATE'), complete('completed'));
      }
      if (scenario === 'cancel') return send(start, text('Ready '));
      if (scenario === 'select-rerouted') return send(start, notification('model/rerouted', {
        fromModel: model, toModel: 'PRIVATE',
      }), text('PRIVATE'), complete('completed'));
      if (scenario.startsWith('select-drift')) return send(start, settings, text('PRIVATE'), complete('completed'));
      if (scenario === 'select-before-id') {
        settings.params.threadSettings.effort = 'medium';
        return send(settings, start, text('PRIVATE'));
      }
      if (scenario === 'select' || scenario === 'select-only' || providerOnly) return send(start, settings,
        notification('model/rerouted', { turnId: 'other' }),
        notification('thread/settings/updated', { threadId: 'other' }), text('Ready now'), complete('completed'));
      const opening = [start, notification('item/agentMessage/delta', { turnId: 'other', delta: 'PRIVATE' }),
        notification('item/reasoning/textDelta', { delta: 'PRIVATE' }), settings, text('Ready ')];
      if (scenario.startsWith('nonShell:')) {
        const [, type, status, progress] = scenario.split(':');
        const tool = { type, id: 'PRIVATE-id', tool: 'PRIVATE-tool', server: 'PRIVATE-server',
          arguments: { input: 'PRIVATE' }, result: { content: ['PRIVATE'] }, prompt: 'PRIVATE' };
        const finished = { ...tool, status };
        if (type === 'dynamicToolCall') finished.success = false;
        if (type === 'mcpToolCall' && status === 'failed') finished.error = { message: 'PRIVATE' };
        return send(...(progress ? opening : [start]),
          notification('item/started', { item: { ...tool, status: 'inProgress' } }),
          notification('item/completed', { item: finished }), complete('completed'));
      }
      if (['workspace', 'declined', 'toolFailed'].includes(scenario)) {
        const status = scenario === 'workspace' ? 'completed' : scenario === 'toolFailed' ? 'failed' : 'declined';
        return send(...opening, notification('item/started', { item }),
          notification('item/completed', { item: { ...item, status, exitCode: status === 'completed' ? 0 : 1 } }),
          text('now'), complete('completed'));
      }
      return send(...opening, notification('item/started', { item }), approval);
    }
    case 'turn/interrupt':
      if (params.threadId !== threadId || params.turnId !== turnId) process.exit(6);
      return send({ id, result: {} }, complete('interrupted'));
    case 'thread/unsubscribe':
      if (params.threadId !== threadId) process.exit(7);
      return send({ id, result: { status: 'unsubscribed' } });
    case undefined: {
      if (scenario === 'permissions') {
        if (result.scope !== 'turn' || Object.keys(result.permissions).length !== 0) process.exit(9);
        log('restricted');
      } else if (scenario === 'elicitation') {
        if (result.content !== null || result._meta !== null) process.exit(12);
        log(result.action);
      } else if (scenario === 'unknown' && error?.code === -32601) log('unsupported');
      else log(result.decision);
      if (scenario === 'duplicate' && id === 'approval') return send({ ...approval, id: 'duplicate' });
      if (scenario === 'deniedFailed') return send(complete('failed'));
      if (scenario === 'noItem') return send(complete('completed'));
      return send(notification('item/completed', {
        item: { ...item, status: 'declined', exitCode: 1, aggregatedOutput: 'PRIVATE' },
      }), text('now'), complete(result?.decision === 'cancel' ? 'interrupted' : 'completed'));
    }
    default: process.exit(10);
  }
});
`;

export async function writeCodexPeer(binDir: string, scenario = 'workspace'): Promise<string> {
  const binary = join(binDir, 'codex');
  await writeFile(join(binDir, 'case'), scenario);
  await writeFile(binary, codexPeer, { mode: 0o700 });
  return binary;
}
