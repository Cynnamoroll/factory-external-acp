import { randomUUID } from 'node:crypto';
import {
  adapterIssue,
  fileContentEvidence,
  permissionDenialDetailOf,
  permissionDiagnosticsOf,
  runSignalsOf,
  type FileContentEvidence,
  type Investigation,
  type PermissionDenialCheck,
} from '../acp/diagnostics.js';
import type { WrapperScope } from '../routing/index.js';
import type { RunnerExecutionResult } from '../runner/index.js';

function terminalFileGateOf(check: PermissionDenialCheck | undefined): FileContentEvidence['gate'] | undefined {
  if (check === 'unrecognized_file_fields') return 'file_shape';
  if (check === 'unrecognized_preview') return 'file_content';
  if (
    check === 'unrecognized_location_count' ||
    check === 'unrecognized_location_shape' ||
    check === 'unrecognized_location_path' ||
    check === 'unrecognized_location_line'
  ) return 'file_location';
  return;
}

function diagnose(result?: RunnerExecutionResult) {
  if (!result) return { issue: 'incomplete', next: 'stop_missing_audit' } as const;
  const { record, status, adapterResult, gitAudit: audit } = result;
  const permissions = permissionDiagnosticsOf(record.permissionDiagnostics) ?? [];
  const signals = runSignalsOf(record.runSignals) ?? [];
  const denied = adapterResult.deniedActions;
  const violation = status === 'policy_violation' || audit.policyViolation || audit.blockedGitCommands.length > 0;
  const checked = audit.isGitRepo && audit.refsVerified === true && record.changesVerified === true && audit.policyViolation === false &&
    audit.headChanged === false && audit.refsChanged === false && audit.headBefore === audit.headAfter &&
    audit.branchBefore === audit.branchAfter && !audit.unauthorizedCommits.length && !audit.attributionFindings.length;
  if (status === 'success' && !violation && !signals.length && !permissions.length && !denied.length) return;

  const singleAntigravityEdit = record.provider === 'antigravity' && denied.length === 1 &&
    denied[0]?.action === 'edit' && denied[0].reason === 'request_unrecognized';
  const denialDetail = singleAntigravityEdit
    ? permissionDenialDetailOf(
        denied[0]!.reason,
        { check: denied[0]!.check, editShape: denied[0]!.editShape },
        denied[0]!.action,
        { provider: record.provider },
      )
    : undefined;
  const verifiedGate = terminalFileGateOf(denialDetail?.check);
  const rawFile = singleAntigravityEdit ? fileContentEvidence.safeParse(adapterResult.fileContent).data : undefined;
  const eligibleReplacement = (
    rawFile?.replacement === true &&
    checked &&
    !violation &&
    !signals.length &&
    (status === 'denied' || status === 'partial') &&
    permissions.length === 1 &&
    permissions[0] === 'request_unrecognized' &&
    !rawFile.output &&
    !rawFile.metadata &&
    !rawFile.directory &&
    rawFile.target === 'single' &&
    rawFile.location !== 'conflicting' &&
    (verifiedGate ?? rawFile.gate) === rawFile.gate &&
    (rawFile.gate === 'file_content'
      ? rawFile.preview === 'same_target_diff' && rawFile.location !== 'unsupported_line'
      : rawFile.gate === 'file_location' && rawFile.location === 'unsupported_line' && rawFile.preview === 'absent')
  );
  const file: FileContentEvidence | undefined = rawFile
    ? (eligibleReplacement ? rawFile : (({ replacement: _r, ...rest }) => rest)(rawFile))
    : undefined;
  const facts = {
    permissions, signals, file,
    audit: violation ? 'blocked' : checked ? 'checked' : 'unknown',
    provider: ['antigravity', 'grok', 'codex'].includes(record.provider) ? record.provider : 'unknown',
  };
  if (violation) return { ...facts, issue: 'git_policy', next: 'stop_review_audit' };
  if (status === 'auth_required' || record.authRequired || signals.includes('access_required')) {
    return { ...facts, issue: 'access', next: 'stop_no_account_changes' };
  }
  if (status === 'timeout' || status === 'cancelled' || signals.includes('provider_cancelled')) {
    return { ...facts, issue: status === 'timeout' ? 'timeout' : 'cancelled', next: 'check_partial_work' };
  }
  if (signals.includes('provider_refused')) return { ...facts, issue: 'refusal', next: 'stop_no_replay' };
  if (signals.includes('sync_failed') || signals.includes('progress_not_saved')) {
    return { ...facts, issue: 'recording', next: 'verify_local_state' };
  }
  if (signals.includes('tool_failed')) return { ...facts, issue: 'tool_failure', next: 'check_partial_work' };
  if (denied.length || permissions.length) {
    return { ...facts, issue: verifiedGate ?? file?.gate ?? 'permission', next: 'preserve_denial' };
  }
  const problem = adapterIssue.safeParse(adapterResult.adapterIssue).data;
  if (status === 'error' && problem) return { ...facts, issue: problem, next: 'check_adapter_contract' };
  return { ...facts, issue: 'unknown', next: 'stop_insufficient_evidence' };
}

type Diagnosis = NonNullable<ReturnType<typeof diagnose>>;

function investigationProof(result: RunnerExecutionResult, proof: Diagnosis, scope: WrapperScope): Investigation | undefined {
  const { record, status, adapterResult } = result;
  if (!('file' in proof) || proof.audit !== 'checked' || proof.signals.length ||
      status !== record.status || status !== adapterResult.status || record.protocol !== 'acp' ||
      record.provider !== adapterResult.provider || record.runId !== result.runId ||
      !record.finishedAt || record.policyViolation || record.authRequired || adapterResult.authRequired ||
      record.agentSessionId !== scope.agentSessionId || record.taskId !== scope.workstreamTaskId ||
      record.spaceId !== scope.workstreamSpaceId || scope.orchestratorSessionId === scope.agentSessionId) return;
  const { provider, issue, file, permissions } = proof;
  if (provider !== 'antigravity' && provider !== 'grok') return;
  if (issue === 'session_missing' || issue === 'protocol_version') {
    if (status === 'error' && !adapterResult.deniedActions.length && !permissions.length &&
        !adapterResult.toolCalls.length && !record.conversationId && !adapterResult.conversationId) {
      return { provider, issue, input: 'session', audit: 'checked' };
    }
    return;
  }
  if ((status !== 'denied' && status !== 'partial') || !record.conversationId ||
      record.conversationId !== adapterResult.conversationId || permissions.length !== 1 ||
      permissions[0] !== 'request_unrecognized' || !file || file.gate !== issue ||
      file.output || file.metadata || file.directory || file.target !== 'single' || file.location === 'conflicting') return;
  if (file.gate === 'file_shape') {
    if (file.location !== 'matching' || file.preview !== 'same_target_diff') return;
    return { provider, issue: file.gate, input: 'unsupported', audit: 'checked' };
  }
  if (file.gate === 'file_content'
    ? file.preview !== 'same_target_diff' || file.location === 'unsupported_line'
    : file.location !== 'unsupported_line' || file.preview !== 'absent') return;
  return {
    provider,
    issue: file.gate,
    input: file.replacement ? 'replacement' : 'explicit',
    audit: 'checked',
  };
}

// Terminal replies are removed from the live map on delivery. Run IDs are listable;
// a second capability, absent from history and logs, binds lookup to the terminal reply.
export class TerminalDiagnoses {
  private readonly saved = new Map<string, { key: string; diagnosis: Diagnosis; expires: number }>();
  private readonly offered = new Set<string>();
  private closed = false;

  constructor(private readonly version: string, private readonly now = Date.now) {}

  finish(runId: string, result?: RunnerExecutionResult): {
    diagnosis?: Diagnosis & { version: string };
    diagnosisKey?: string;
  } {
    if (this.closed || this.saved.has(runId)) return {};
    const proof = diagnose(result?.runId === runId && result.record.runId === runId ? result : undefined);
    if (!proof) return {};
    const diagnosis = { version: this.version, ...proof };
    const key = randomUUID();
    if (this.saved.size >= 64) this.saved.delete(this.saved.keys().next().value!);
    this.saved.set(runId, { key, diagnosis, expires: this.now() + 300_000 });

    return { diagnosis, diagnosisKey: key };
  }

  async handoff(result: RunnerExecutionResult, scope: WrapperScope, version: string, signal: AbortSignal,
    offer: (proof: Investigation, version: string, signal: AbortSignal, live: () => boolean) => Promise<string | undefined>) {
    const { runId } = result;
    const saved = this.saved.get(runId);
    if (!saved || !version || signal.aborted) return {};
    const proof = investigationProof(result, saved.diagnosis, scope);
    if (!proof) return {};
    const group = JSON.stringify([scope.workstreamSpaceId, scope.orchestratorSessionId, proof.issue, proof.input]);
    if (this.offered.has(group) || this.offered.size >= 64) return {};
    this.offered.add(group);
    const live = () => !signal.aborted && this.lookup(runId, saved.key) === saved.diagnosis;
    const diagnosisRef = await offer(proof, version, signal, live).catch(() => undefined);
    if (!diagnosisRef || !live()) return {};
    return { nativeHandoff: { action: 'verify_offline', diagnosisRef, publicationAuthorized: false } };
  }

  lookup(runId: string, key: string) {
    const saved = this.saved.get(runId);
    if (!saved || saved.key !== key || this.now() >= saved.expires) return;
    return saved.diagnosis;
  }

  clear() {
    this.closed = true;
    this.saved.clear();
    this.offered.clear();
  }
}
