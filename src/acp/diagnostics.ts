import { z } from 'zod';

export const adapterIssue = z.enum(['protocol_version', 'session_missing']);
export const investigation = z.object({
  issue: z.enum(['file_content', 'file_shape', 'file_location', ...adapterIssue.options]),
  input: z.enum(['explicit', 'replacement', 'unsupported', 'session']),
  provider: z.enum(['antigravity', 'grok']),
  audit: z.literal('checked'),
}).strict();
export type Investigation = z.infer<typeof investigation>;

export const fileContentEvidence = z.object({
  gate: z.enum(['file_content', 'file_shape', 'file_location']),
  target: z.enum(['single', 'invalid']),
  location: z.enum(['absent', 'matching', 'unsupported_line', 'conflicting']),
  preview: z.enum(['same_target_diff', 'other_diff', 'other', 'multiple', 'absent']),
  output: z.boolean(),
  metadata: z.boolean(),
  directory: z.boolean(),
  replacement: z.literal(true).optional(),
}).strict();
export type FileContentEvidence = z.infer<typeof fileContentEvidence>;

// Fixed, content-free codes only. Never add request text, paths, IDs or
// verifier messages here; every code may appear in polling, final and saved status.

/** One per denied action: the first gate that stopped it. */
export const PERMISSION_DENIAL_REASONS = [
  // Retained for saved run history; no current provider emits it.
  'no_escalation',
  // Permission policy (decidePermission), in order of precedence.
  'request_cancelled',
  'options_invalid',
  'request_repeated',
  'request_unrecognized',
  'request_ineligible',
  'review_disabled',
  'review_failed',
  'review_expired',
  // Forwarded to review without an approval. Not evidence of a reviewer's choice.
  'review_not_approved',
] as const;

/** Stages after the policy forwards an eligible request for review. */
export const PERMISSION_STAGE_CODES = [
  // Runner checks before the reviewer.
  'session_unverified',
  'turn_stopping',
  // Live controller.
  'request_not_reviewable',
  'review_unavailable',
  'review_not_allowed',
  'permission_expired',
  'permission_cancelled',
  // Review delivery and rechecks.
  'review_unverified',
  'review_link_changed',
  'review_declined',
  'review_lost',
] as const;

/** Observable outcomes that are not plugin permission denials. */
export const RUN_SIGNALS = [
  'provider_refused',
  'provider_cancelled',
  'access_required',
  'tool_failed',
  'sync_failed',
  'progress_not_saved',
] as const;

export const permissionDenialReason = z.enum(PERMISSION_DENIAL_REASONS);
export const permissionDiagnostic = z.enum([...PERMISSION_DENIAL_REASONS, ...PERMISSION_STAGE_CODES]);
export const runSignal = z.enum(RUN_SIGNALS);
export type PermissionDenialReason = z.infer<typeof permissionDenialReason>;
export type PermissionDiagnostic = z.infer<typeof permissionDiagnostic>;
export type RunSignal = z.infer<typeof runSignal>;

/** Allowlisted first-failing checks for Antigravity recognition denials (`request_unrecognized`). */
export const UNRECOGNIZED_DENIAL_CHECKS = [
  'unrecognized_request_metadata',
  'unrecognized_input_shape',
  'unrecognized_identifier',
  'unrecognized_title',
  'unrecognized_file_fields',
  'unrecognized_execute_fields',
  'unrecognized_cwd',
  'unrecognized_preview',
  'unrecognized_output',
  'unrecognized_metadata',
  'unrecognized_target_count',
  'unrecognized_target_type',
  'unrecognized_target_conflict',
  'unrecognized_location_count',
  'unrecognized_location_shape',
  'unrecognized_location_path',
  'unrecognized_location_line',
  'unrecognized_command_fields',
] as const;

/** Allowlisted first-failing checks for Antigravity eligibility denials (`request_ineligible`). */
export const INELIGIBLE_DENIAL_CHECKS = [
  'ineligible_cwd',
  'ineligible_path_count',
  'ineligible_identifier',
  'ineligible_title',
  'ineligible_path_safety',
  'ineligible_command_fields',
  'ineligible_command_restriction',
  'ineligible_kind',
] as const;

export const PERMISSION_DENIAL_CHECKS = [
  ...UNRECOGNIZED_DENIAL_CHECKS,
  ...INELIGIBLE_DENIAL_CHECKS,
] as const;

/** Opaque fixed key-set codes for Antigravity edits rejected for unrecognized file fields. */
export const UNRECOGNIZED_EDIT_SHAPES = [
  's0',
  's1',
  's2',
  's3',
  's4',
  's5',
] as const;

export const unrecognizedDenialCheck = z.enum(UNRECOGNIZED_DENIAL_CHECKS);
export const ineligibleDenialCheck = z.enum(INELIGIBLE_DENIAL_CHECKS);
export const permissionDenialCheck = z.enum(PERMISSION_DENIAL_CHECKS);
export const unrecognizedEditShape = z.enum(UNRECOGNIZED_EDIT_SHAPES);

export type UnrecognizedDenialCheck = z.infer<typeof unrecognizedDenialCheck>;
export type IneligibleDenialCheck = z.infer<typeof ineligibleDenialCheck>;
export type PermissionDenialCheck = z.infer<typeof permissionDenialCheck>;
export type UnrecognizedEditShape = z.infer<typeof unrecognizedEditShape>;

export interface PermissionDenialDetail {
  readonly check: PermissionDenialCheck;
  readonly editShape?: UnrecognizedEditShape;
}

export function isPermissionDenialReason(value: unknown): value is PermissionDenialReason {
  return permissionDenialReason.safeParse(value).success;
}

export function isPermissionDiagnostic(value: unknown): value is PermissionDiagnostic {
  return permissionDiagnostic.safeParse(value).success;
}

export function isPermissionDenialCheck(value: unknown): value is PermissionDenialCheck {
  return permissionDenialCheck.safeParse(value).success;
}

export function isUnrecognizedEditShape(value: unknown): value is UnrecognizedEditShape {
  return unrecognizedEditShape.safeParse(value).success;
}

export function isCompatibleDenialCheck(
  reason: PermissionDenialReason,
  check: unknown,
): check is PermissionDenialCheck {
  if (reason === 'request_unrecognized') return unrecognizedDenialCheck.safeParse(check).success;
  if (reason === 'request_ineligible') return ineligibleDenialCheck.safeParse(check).success;
  return false;
}

const READ_OR_EDIT_ONLY_CHECKS = new Set<PermissionDenialCheck>([
  'unrecognized_request_metadata',
  'unrecognized_file_fields',
  'unrecognized_preview',
  'unrecognized_output',
  'unrecognized_metadata',
  'unrecognized_target_count',
  'unrecognized_location_count',
  'unrecognized_location_shape',
  'unrecognized_location_path',
  'unrecognized_location_line',
]);

const EXECUTE_ONLY_CHECKS = new Set<PermissionDenialCheck>([
  'unrecognized_execute_fields',
  'ineligible_command_restriction',
]);

const NON_FILE_ACTION_CHECKS = new Set<PermissionDenialCheck>([
  'unrecognized_command_fields',
  'unrecognized_target_conflict',
]);

function isActionCompatibleDenialCheck(
  check: PermissionDenialCheck,
  action?: unknown,
  allowAnonymizedAction = false,
): boolean {
  if (action == null || (allowAnonymizedAction && action === 'Denied action')) return true;
  if (typeof action !== 'string') return false;
  if (READ_OR_EDIT_ONLY_CHECKS.has(check)) return action === 'read' || action === 'edit';
  if (EXECUTE_ONLY_CHECKS.has(check)) return action === 'execute';
  if (NON_FILE_ACTION_CHECKS.has(check)) return action !== 'read' && action !== 'edit';
  if (check === 'ineligible_kind') return action !== 'read' && action !== 'edit' && action !== 'execute';
  return true;
}

export interface DenialDetailScope {
  readonly provider?: unknown;
  readonly allowAnonymizedAction?: boolean;
}

export function permissionDenialDetailOf(
  reason: unknown,
  detail: unknown,
  action?: unknown,
  scope?: DenialDetailScope,
): PermissionDenialDetail | undefined {
  if (scope && 'provider' in scope && scope.provider !== 'antigravity') return;
  if (!isPermissionDenialReason(reason) || !detail || typeof detail !== 'object' || Array.isArray(detail)) return;
  const candidate = detail as { check?: unknown; editShape?: unknown };
  if (!isCompatibleDenialCheck(reason, candidate.check)) return;
  const allowAnonymized = scope?.allowAnonymizedAction === true;
  if (!isActionCompatibleDenialCheck(candidate.check, action, allowAnonymized)) return;
  const editShape = reason === 'request_unrecognized' &&
    candidate.check === 'unrecognized_file_fields' &&
    (action === undefined || action === 'edit' || (allowAnonymized && action === 'Denied action')) &&
    isUnrecognizedEditShape(candidate.editShape)
    ? candidate.editShape
    : undefined;
  return editShape ? { check: candidate.check, editShape } : { check: candidate.check };
}

function codes<T>(values: unknown, valid: (value: unknown) => value is T): T[] | undefined {
  if (!Array.isArray(values)) return;
  const kept = [...new Set(values.filter(valid))];
  return kept.length ? kept : undefined;
}

/** Drops unknown or duplicate codes, keeping first-seen order. */
export function permissionDiagnosticsOf(values: unknown): PermissionDiagnostic[] | undefined {
  return codes(values, isPermissionDiagnostic);
}

export function runSignalsOf(values: unknown): RunSignal[] | undefined {
  return codes(values, (value): value is RunSignal => runSignal.safeParse(value).success);
}

const SAFE_CHECK_LABEL_RE =
  /^(?:(?:npm|pnpm|yarn|bun)(?: run)? (?:test|build|lint|typecheck|check)|(?:pnpm|yarn|npm) exec (?:vitest|jest|tsc|eslint|tsx)|npx (?:vitest|jest|tsc|eslint|tsx)|node --test|cargo (?:test|check|build|clippy|fmt)|cmake|ctest|pytest|python3? -m pytest|go (?:test|vet)|vitest|jest|tsc|bash -n|shellcheck|ruff(?: check)?|eslint|make (?:test|check))(?=\s|$)/;

export function safeCheckLabel(command: string): string | undefined {
  const trimmed = command.trim();
  if (!trimmed || /[\x00-\x08\x0b-\x1f\x7f]/.test(trimmed)) return undefined;
  return SAFE_CHECK_LABEL_RE.exec(trimmed)?.[0];
}

export function classifyToolKind(text: string): 'read' | 'edit' | 'execute' | undefined {
  const normalized = text.replaceAll('_', ' ').trim();
  if (/^(?:read|view|list|search|find|grep|glob|inspect|cat|ls)\b/i.test(normalized)) return 'read';
  if (/^(?:edit|write|replace|patch|create|delete|move|update|apply|str replace)\b/i.test(normalized)) return 'edit';
  if (/^(?:execute|exec|bash|command|run|shell|terminal)\b/i.test(normalized)) return 'execute';
  return undefined;
}
