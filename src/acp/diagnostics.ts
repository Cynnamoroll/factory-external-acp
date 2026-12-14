import { z } from 'zod';

// Fixed, content-free codes only. Never add request text, paths, IDs or
// verifier messages here; every code may appear in polling, final and saved status.

/** One per denied action: the first gate that stopped it. */
export const PERMISSION_DENIAL_REASONS = [
  // ACP client, before the permission policy sees the request.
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

export function isPermissionDenialReason(value: unknown): value is PermissionDenialReason {
  return permissionDenialReason.safeParse(value).success;
}

export function isPermissionDiagnostic(value: unknown): value is PermissionDiagnostic {
  return permissionDiagnostic.safeParse(value).success;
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
