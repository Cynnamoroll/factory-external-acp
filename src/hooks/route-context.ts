import { isAbsolute, resolve } from 'node:path';
import { issueActor } from '../approval/actor.js';
import { bindingId } from '../routing/schema.js';
import { readSessionRoute } from '../routing/store.js';

const reminder = [
  'Before a new coding handoff, even without a harness name, use the external-harness skill.',
  'Verify the saved default with harness_route for this orchestrator and current Workstream. Resolve before naming the task and again with its task ID before starting one labeled orchestrator-owned conversation.',
  'Respect one-off overrides, keep existing conversations pinned, and never silently fall back.',
].join(' ');

async function hookInput(limit: number): Promise<Record<string, unknown>> {
  let input = '';
  for await (const chunk of process.stdin.setEncoding('utf8')) {
    input += chunk;
    if (input.length > limit) throw new Error();
  }
  return JSON.parse(input);
}

async function actorMatches(session: string | undefined): Promise<boolean> {
  const payload = await hookInput(2 * 1024 * 1024);
  if (payload.hook_event_name !== 'PreToolUse' || typeof payload.tool_name !== 'string') return false;
  // Native Script calls use two underscores; earlier clients used three.
  const tool = /^(?:factory-byok-extended_{2,3}|mcp__factory-byok-extended__)harness_(route|permissions|switch|run|continue)$/.exec(payload.tool_name)?.[1];
  if (!tool) return true;
  const input = payload.tool_input;
  if (!input || typeof input !== 'object' || Array.isArray(input)) return false;
  const wrapper = tool === 'run' || tool === 'continue';
  if (wrapper && !Object.hasOwn(input, 'handoff') && !Object.hasOwn(input, 'agentSessionId')) return true;
  if (!session || !bindingId.safeParse(session).success || session !== payload.session_id) return false;
  if (tool === 'permissions' || tool === 'switch') {
    return issueActor(`harness_${tool}`, input, session, process.env.DROID_PLUGIN_DATA);
  }
  const args = input as Record<string, unknown>;
  if (session !== args[wrapper ? 'agentSessionId' : 'orchestratorSessionId']) return false;
  if (tool === 'continue' && args.provider && args.cwd && args.conversationId && args.workstreamSpaceId && args.workstreamTaskId) {
    return issueActor('harness_continue', input, session, process.env.DROID_PLUGIN_DATA);
  }
  return true;
}

function denyActor(): void {
  process.stderr.write('Cannot verify the calling session for this harness request.\n');
  process.exitCode = 2;
}

async function main(): Promise<void> {
  // Factory provides these from the hook event. Never read UserPromptSubmit stdin.
  const { DROID_PLUGIN_DATA: data, session_id: session, hook_event_name: event } = process.env;
  if (event === 'PreToolUse') {
    if (!await actorMatches(session)) denyActor();
    return;
  }
  if (!session || !data || !isAbsolute(data) || resolve(data) !== data ||
      data.trim() !== data || /[\x00-\x1f\x7f]/.test(data)) return;
  if (event !== 'SessionStart' && event !== 'UserPromptSubmit') return;
  if (event === 'SessionStart') {
    const payload = await hookInput(16_384);
    if (payload.hook_event_name !== event || payload.session_id !== session || payload.calling_session_id
      || typeof payload.source !== 'string' || !['startup', 'resume', 'compact'].includes(payload.source)) return;
  }
  if (!await readSessionRoute(session, data)) return;

  // Hooks have no trusted Workstream ID. Only the MCP lookup can select a route.
  process.stdout.write(`${JSON.stringify({
    suppressOutput: true,
    hookSpecificOutput: { hookEventName: event, additionalContext: reminder },
  })}\n`);
}

main().catch(() => {
  // A missing or unreadable preference must never block a prompt or log its contents.
  if (process.env.hook_event_name === 'PreToolUse') denyActor();
});
