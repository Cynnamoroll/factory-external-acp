import { execFile, spawn } from 'node:child_process';
import { mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, isAbsolute, join } from 'node:path';
import { Readable, Writable } from 'node:stream';
import { promisify } from 'node:util';
import {
  ClientApp, ndJsonStream, RequestError, type NewSessionRequest, type SessionConfigOption, type Stream,
} from '@agentclientprotocol/sdk/unstable';
import { describe, expect, test } from 'e2e';
import { checkPreviewFields } from '../src/acp/antigravity-input.js';
import {
  permissionDenialDetailOf,
  type FileContentEvidence,
  type PermissionDenialCheck,
  type PermissionDenialDetail,
  type PermissionDenialReason,
  type UnrecognizedEditShape,
} from '../src/acp/diagnostics.js';
import { decidePermission, inspectFileContent } from '../src/acp/permissions.js';
import { configure, launchArgs, matchesSettings } from '../src/acp/settings.js';
import { AntigravityAdapter } from '../src/adapters/antigravity.js';
import { capturePostRunGitAudit, capturePreRunGitSnapshot } from '../src/git-guard/audit.js';
import { withGitGuard } from '../src/git-guard/shim.js';

const OPT_IN_ENV = 'FBE_ANTIGRAVITY_MULTI_HUNK_PROBE';
const EXPECTED_MODEL = 'gemini-4-neon';
const EXPECTED_EFFORT = 'high';
const MAX_LIST_ITEMS = 64;
const MAX_OPTIONS = 16;
const MAX_OBSERVED_FRAMES = 16;
const MAX_OBSERVED_UPDATES = 32;
const MAX_OBSERVED_TOOL_CALLS = 16;
const MAX_COUNT = 99;

const ALPHA_BEFORE = 'ALPHA_BEFORE';
const ALPHA_AFTER = 'ALPHA_AFTER';
const BETA_BEFORE = 'BETA_BEFORE';
const BETA_AFTER = 'BETA_AFTER';

const KNOWN_MODES = ['default', 'accept-edits', 'plan'] as const;
const KNOWN_PATH_KEYS = ['Path', 'TargetFile', 'AbsolutePath', 'path', 'file_path'] as const;
const KNOWN_TOP_KEYS = [
  ...KNOWN_PATH_KEYS,
  'Target', 'Replacement', 'Edits', 'ReplacementChunks',
  'Content', 'Overwrite', 'Append', 'ArtifactMetadata',
  'Instruction', 'CodeContent', 'AllowMultiple', 'StartLine', 'EndLine',
  'Cwd', 'cwd',
] as const;

const KNOWN_CHUNK_KEYS = [
  'Target', 'Replacement',
  'TargetContent', 'ReplacementContent',
  'StartLine', 'EndLine', 'AllowMultiple',
] as const;

const KNOWN_DIFF_KEYS = ['type', 'path', 'oldText', 'newText', '_meta'] as const;
const KNOWN_LOCATION_KEYS = ['path', 'line', '_meta'] as const;
const KNOWN_OPTION_KINDS = ['allow_once', 'reject_once', 'allow_always', 'reject_always'] as const;
const KNOWN_TOOL_STATUSES = ['pending', 'in_progress', 'completed', 'failed'] as const;

type KnownMode = typeof KNOWN_MODES[number];
type SafeMode = KnownMode | 'absent' | 'other';
type KnownTopKey = typeof KNOWN_TOP_KEYS[number];
type KnownChunkKey = typeof KNOWN_CHUNK_KEYS[number];
type PathMatch = 'absent' | 'exact_abs' | 'exact_rel' | 'mixed' | 'other';
type ListPathMatch = 'absent' | 'all_exact_abs' | 'all_exact_rel' | 'mixed_or_other';
type DiffPreviewMode =
  | 'absent'
  | 'combined_matches_both'
  | 'per_chunk_matches_both'
  | 'sequential_matches_both'
  | 'mismatch';
type ToolStatus = typeof KNOWN_TOOL_STATUSES[number] | 'absent' | 'other';

interface ToolCallStructureMarker {
  kind: 'edit' | 'read' | 'execute' | 'absent' | 'other';
  toolMeta: 'absent' | 'present';
  rawOutput: 'absent' | 'present';
  rawInputType: 'object' | 'absent' | 'other';
  rawInputKeys: KnownTopKey[];
  unknownTopKeyCount: number;
  pathKeyCount: number;
  pathMatch: PathMatch;
  chunkField: 'Edits' | 'ReplacementChunks' | 'mixed' | 'none';
  chunkCount: number;
  chunksMalformed: boolean;
  chunkKeys: KnownChunkKey[];
  unknownChunkKeyCount: number;
  chunkTargetAllNonEmptyString: boolean;
  chunkReplacementAllString: boolean;
  chunkPerItemTargetString: boolean[];
  chunkPerItemReplacementString: boolean[];
  chunkLineKinds: 'absent' | 'all_1based_int' | 'other';
  chunkLineOrderValid: boolean;
  chunkAllowMultipleKinds: 'absent' | 'all_boolean' | 'other';
  chunksMatchIntendedReplacements: boolean;
  locationsCount: number;
  locationsMalformed: boolean;
  locationsMatch: ListPathMatch;
  locationLineKinds: 'absent' | 'all_1based_int' | 'has_null' | 'has_invalid';
  locationHasMeta: boolean;
  locationUnknownKeyCount: number;
  contentCount: number;
  contentMalformed: boolean;
  contentTypes: Array<'diff' | 'content' | 'terminal' | 'other'>;
  diffPathMatch: ListPathMatch;
  diffOldTextKinds: 'absent' | 'all_string' | 'has_null' | 'has_other';
  diffNewTextKinds: 'absent' | 'all_string' | 'has_other';
  diffHasMeta: boolean;
  diffUnknownKeyCount: number;
  diffPreviewMode: DiffPreviewMode;
  diffTextMatchesCorrespondingReplacements: boolean;
  allSuppliedTargetsMatchAbsFixture: boolean;
  truncated: boolean;
}

interface WireSchemaMarker extends ToolCallStructureMarker {
  sessionMatches: boolean;
  paramsMeta: 'absent' | 'present';
  optionsMalformed: boolean;
  optionKinds: Array<typeof KNOWN_OPTION_KINDS[number] | 'other'>;
}

interface DirectToolUpdateMarker extends ToolCallStructureMarker {
  updateType: 'tool_call' | 'tool_call_update';
  sessionMatches: boolean;
  status: ToolStatus;
  toolCallIndex: number;
}

interface ProductionCheckMarker {
  kind: 'edit' | 'read' | 'execute' | 'absent' | 'other';
  reason: PermissionDenialReason | 'none';
  gate: FileContentEvidence['gate'] | 'none';
  check: PermissionDenialCheck | 'none';
  editShape: UnrecognizedEditShape | 'none';
  categoryMatchesGate: boolean;
  file?: FileContentEvidence;
}

function expectedDiagnosticCategory(check: PermissionDenialCheck | undefined): FileContentEvidence['gate'] | undefined {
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

function clamp(n: number): number {
  return Math.min(Math.max(0, n), MAX_COUNT);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function isDenseArray(value: unknown): value is unknown[] {
  if (!Array.isArray(value)) return false;
  for (let i = 0; i < value.length; i++) {
    if (!Object.hasOwn(value, i)) return false;
  }
  return true;
}

function classifyKind(value: unknown): 'edit' | 'read' | 'execute' | 'absent' | 'other' {
  if (value === undefined || value === null) return 'absent';
  return value === 'edit' || value === 'read' || value === 'execute' ? value : 'other';
}

function classifyToolStatus(value: unknown): ToolStatus {
  if (value === undefined || value === null) return 'absent';
  return typeof value === 'string' && (KNOWN_TOOL_STATUSES as readonly string[]).includes(value)
    ? value as typeof KNOWN_TOOL_STATUSES[number] : 'other';
}

function classifyMode(config: SessionConfigOption[] | null | undefined): {
  current: SafeMode;
  advertised: Array<KnownMode | 'other'>;
} {
  const matches = (config ?? []).filter(option => (option.category ?? option.id) === 'mode');
  const option = matches[0];
  if (matches.length !== 1 || option?.type !== 'select') return { current: 'absent', advertised: [] };
  const mapMode = (v: string): KnownMode | 'other' =>
    (KNOWN_MODES as readonly string[]).includes(v) ? v as KnownMode : 'other';
  const values = option.options.flatMap(item => 'options' in item ? item.options : [item]).map(item => item.value);
  return {
    current: mapMode(option.currentValue),
    advertised: [...new Set(values.map(mapMode))].sort(),
  };
}

function classifyPath(value: unknown, absFixture: string): Exclude<PathMatch, 'mixed'> {
  if (value === undefined) return 'absent';
  if (value === absFixture) return 'exact_abs';
  if (value === 'notes.txt' || value === './notes.txt') return 'exact_rel';
  return 'other';
}

function classifyListPaths(matches: Array<Exclude<PathMatch, 'mixed'>>): ListPathMatch {
  if (!matches.length) return 'absent';
  if (matches.every(m => m === 'exact_abs')) return 'all_exact_abs';
  if (matches.every(m => m === 'exact_rel')) return 'all_exact_rel';
  return 'mixed_or_other';
}

function isOneBasedUint32(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 4294967295;
}

function isCleanText(value: unknown): value is string {
  return typeof value === 'string' && !/(?![\r\n\t])[\p{Cc}\p{Cs}]/u.test(value);
}

function matchesTransition(oldText: string, newText: string, beforeDoc: string, afterDoc: string): boolean {
  if (oldText === beforeDoc && newText === afterDoc) return true;
  if (!oldText.length) return false;
  const first = beforeDoc.indexOf(oldText);
  if (first < 0 || beforeDoc.indexOf(oldText, first + 1) !== -1) return false;
  return beforeDoc.slice(0, first) + newText + beforeDoc.slice(first + oldText.length) === afterDoc;
}

function extractChunkPair(obj: Record<string, unknown>): {
  hasTarget: boolean;
  targetIsNonEmptyString: boolean;
  hasReplacement: boolean;
  replacementIsString: boolean;
  target?: string;
  replacement?: string;
} {
  const hasTargetA = Object.hasOwn(obj, 'Target');
  const hasTargetB = Object.hasOwn(obj, 'TargetContent');
  const hasReplA = Object.hasOwn(obj, 'Replacement');
  const hasReplB = Object.hasOwn(obj, 'ReplacementContent');
  if ((hasTargetA && hasTargetB) || (hasReplA && hasReplB)) {
    return {
      hasTarget: true,
      targetIsNonEmptyString: false,
      hasReplacement: true,
      replacementIsString: false,
    };
  }
  const rawTarget = hasTargetA ? obj.Target : hasTargetB ? obj.TargetContent : undefined;
  const rawReplacement = hasReplA ? obj.Replacement : hasReplB ? obj.ReplacementContent : undefined;
  const targetIsNonEmptyString = isCleanText(rawTarget) && rawTarget.length > 0;
  const replacementIsString = isCleanText(rawReplacement);
  return {
    hasTarget: hasTargetA || hasTargetB,
    targetIsNonEmptyString,
    hasReplacement: hasReplA || hasReplB,
    replacementIsString,
    ...(targetIsNonEmptyString ? { target: rawTarget } : {}),
    ...(replacementIsString ? { replacement: rawReplacement } : {}),
  };
}

// Extracts only fixed allowlisted structural markers, booleans and bounded counts.
// Never retains raw payloads, paths, titles, IDs, unknown key names or file text.
function summarizeToolCallStructure(
  call: Record<string, unknown>,
  absFixture: string,
  initialFixture: string,
): ToolCallStructureMarker {
  const afterAlpha = initialFixture.replace(ALPHA_BEFORE, ALPHA_AFTER);
  const afterBeta = initialFixture.replace(BETA_BEFORE, BETA_AFTER);
  const expectedFinal = afterAlpha.replace(BETA_BEFORE, BETA_AFTER);

  const raw = call.rawInput;
  const rawObj = isPlainObject(raw) ? raw : undefined;

  let truncated = false;
  const rawInputKeys: KnownTopKey[] = [];
  let unknownTopKeyCount = 0;
  if (rawObj) {
    for (const key of Reflect.ownKeys(rawObj)) {
      if (typeof key === 'string' && (KNOWN_TOP_KEYS as readonly string[]).includes(key)) {
        rawInputKeys.push(key as KnownTopKey);
      } else {
        unknownTopKeyCount++;
      }
    }
    rawInputKeys.sort();
  }

  let pathKeyCount = 0;
  let pathMatch: PathMatch = 'absent';
  if (rawObj) {
    const presentPathKeys = KNOWN_PATH_KEYS.filter(key => Object.hasOwn(rawObj, key));
    pathKeyCount = presentPathKeys.length;
    if (pathKeyCount === 1) {
      pathMatch = classifyPath(rawObj[presentPathKeys[0]!], absFixture);
    } else if (pathKeyCount > 1) {
      pathMatch = 'mixed';
    }
  }

  const hasEdits = !!rawObj && Object.hasOwn(rawObj, 'Edits');
  const hasReplacementChunks = !!rawObj && Object.hasOwn(rawObj, 'ReplacementChunks');
  const chunkField: ToolCallStructureMarker['chunkField'] =
    hasEdits && hasReplacementChunks ? 'mixed'
      : hasEdits ? 'Edits'
        : hasReplacementChunks ? 'ReplacementChunks'
          : 'none';
  const rawChunkValue = chunkField === 'Edits' || chunkField === 'ReplacementChunks'
    ? rawObj?.[chunkField] : undefined;
  let chunksMalformed = chunkField === 'mixed';
  let rawChunks: unknown[] = [];
  if (chunkField === 'Edits' || chunkField === 'ReplacementChunks') {
    if (!isDenseArray(rawChunkValue)) {
      chunksMalformed = true;
    } else {
      if (rawChunkValue.length > MAX_LIST_ITEMS) {
        chunksMalformed = true;
        truncated = true;
      }
      rawChunks = rawChunkValue;
    }
  }

  const chunkKeySet = new Set<KnownChunkKey>();
  const chunkPerItemTargetString: boolean[] = [];
  const chunkPerItemReplacementString: boolean[] = [];
  const parsedChunks: Array<{ target: string; replacement: string }> = [];
  let unknownChunkKeyCount = 0;
  let sawLineField = false;
  let allLinesValid = true;
  let chunkLineOrderValid = true;
  let sawAllowMultiple = false;
  let allAllowMultipleBool = true;
  const chunkLimit = Math.min(rawChunks.length, MAX_LIST_ITEMS);
  for (let i = 0; i < chunkLimit; i++) {
    const item = rawChunks[i];
    if (!isPlainObject(item)) {
      chunksMalformed = true;
      unknownChunkKeyCount++;
      chunkPerItemTargetString.push(false);
      chunkPerItemReplacementString.push(false);
      continue;
    }
    for (const key of Reflect.ownKeys(item)) {
      if (typeof key === 'string' && (KNOWN_CHUNK_KEYS as readonly string[]).includes(key)) {
        chunkKeySet.add(key as KnownChunkKey);
      } else {
        unknownChunkKeyCount++;
      }
    }
    const pair = extractChunkPair(item);
    chunkPerItemTargetString.push(pair.targetIsNonEmptyString);
    chunkPerItemReplacementString.push(pair.replacementIsString);
    if (pair.target !== undefined && pair.replacement !== undefined) {
      parsedChunks.push({ target: pair.target, replacement: pair.replacement });
    }
    for (const lineKey of ['StartLine', 'EndLine']) {
      if (Object.hasOwn(item, lineKey)) {
        sawLineField = true;
        if (!isOneBasedUint32(item[lineKey])) allLinesValid = false;
      }
    }
    if (Object.hasOwn(item, 'StartLine') && Object.hasOwn(item, 'EndLine')) {
      if (!isOneBasedUint32(item.StartLine) || !isOneBasedUint32(item.EndLine) || item.StartLine > item.EndLine) {
        chunkLineOrderValid = false;
      }
    }
    if (Object.hasOwn(item, 'AllowMultiple')) {
      sawAllowMultiple = true;
      if (typeof item.AllowMultiple !== 'boolean') allAllowMultipleBool = false;
    }
  }

  const chunkTargetAllNonEmptyString =
    chunkPerItemTargetString.length > 0 && chunkPerItemTargetString.every(Boolean);
  const chunkReplacementAllString =
    chunkPerItemReplacementString.length > 0 && chunkPerItemReplacementString.every(Boolean);

  let chunksMatchIntendedReplacements = false;
  if (!chunksMalformed && rawChunks.length === 2 && parsedChunks.length === 2 &&
      !rawInputKeys.includes('Target') && !rawInputKeys.includes('Replacement') &&
      !rawInputKeys.includes('Content') && !rawInputKeys.includes('Overwrite')) {
    const first = parsedChunks[0]!;
    const second = parsedChunks[1]!;
    const directOrder =
      matchesTransition(first.target, first.replacement, initialFixture, afterAlpha) &&
      matchesTransition(second.target, second.replacement, initialFixture, afterBeta);
    const reverseOrder =
      matchesTransition(first.target, first.replacement, initialFixture, afterBeta) &&
      matchesTransition(second.target, second.replacement, initialFixture, afterAlpha);
    chunksMatchIntendedReplacements = directOrder || reverseOrder;
  }

  const rawLocations = call.locations;
  let locationsMalformed = false;
  const locationMatches: Array<Exclude<PathMatch, 'mixed'>> = [];
  let sawLocLine = false;
  let locHasNull = false;
  let locHasInvalid = false;
  let locationHasMeta = false;
  let locationUnknownKeyCount = 0;
  if (rawLocations != null) {
    if (!isDenseArray(rawLocations)) {
      locationsMalformed = true;
    } else {
      if (rawLocations.length > MAX_LIST_ITEMS) {
        locationsMalformed = true;
        truncated = true;
      }
      const locLimit = Math.min(rawLocations.length, MAX_LIST_ITEMS);
      for (let i = 0; i < locLimit; i++) {
        const item = rawLocations[i];
        if (!isPlainObject(item)) {
          locationsMalformed = true;
          locationUnknownKeyCount++;
          locationMatches.push('other');
          continue;
        }
        for (const key of Reflect.ownKeys(item)) {
          if (typeof key !== 'string' || !(KNOWN_LOCATION_KEYS as readonly string[]).includes(key)) {
            locationUnknownKeyCount++;
          }
        }
        if (item._meta != null) locationHasMeta = true;
        locationMatches.push(classifyPath(item.path, absFixture));
        if (Object.hasOwn(item, 'line')) {
          sawLocLine = true;
          if (item.line === null) locHasNull = true;
          else if (!isOneBasedUint32(item.line)) locHasInvalid = true;
        }
      }
    }
  }
  if (locHasInvalid || locationHasMeta || locationUnknownKeyCount > 0) {
    locationsMalformed = true;
  }

  const rawContent = call.content;
  let contentMalformed = false;
  const contentTypeSet = new Set<'diff' | 'content' | 'terminal' | 'other'>();
  const diffMatches: Array<Exclude<PathMatch, 'mixed'>> = [];
  const parsedDiffs: Array<{ oldText: string; newText: string }> = [];
  let sawDiff = false;
  let oldHasNull = false;
  let oldHasOther = false;
  let newHasOther = false;
  let diffHasMeta = false;
  let diffUnknownKeyCount = 0;
  if (rawContent != null) {
    if (!isDenseArray(rawContent)) {
      contentMalformed = true;
    } else {
      if (rawContent.length > MAX_LIST_ITEMS) {
        contentMalformed = true;
        truncated = true;
      }
      const contentLimit = Math.min(rawContent.length, MAX_LIST_ITEMS);
      for (let i = 0; i < contentLimit; i++) {
        const item = rawContent[i];
        if (!isPlainObject(item)) {
          contentMalformed = true;
          contentTypeSet.add('other');
          continue;
        }
        const type = item.type === 'diff' || item.type === 'content' || item.type === 'terminal'
          ? item.type : 'other';
        contentTypeSet.add(type);
        if (type !== 'diff') continue;
        sawDiff = true;
        for (const key of Reflect.ownKeys(item)) {
          if (typeof key !== 'string' || !(KNOWN_DIFF_KEYS as readonly string[]).includes(key)) {
            diffUnknownKeyCount++;
          }
        }
        if (item._meta != null) diffHasMeta = true;
        diffMatches.push(classifyPath(item.path, absFixture));
        if (item.oldText === null) oldHasNull = true;
        else if (!isCleanText(item.oldText)) oldHasOther = true;
        if (!isCleanText(item.newText)) newHasOther = true;
        if (isCleanText(item.oldText) && isCleanText(item.newText)) {
          parsedDiffs.push({ oldText: item.oldText, newText: item.newText });
        }
      }
    }
  }
  if (diffHasMeta || diffUnknownKeyCount > 0 || oldHasOther || newHasOther) {
    contentMalformed = true;
  }

  let diffPreviewMode: DiffPreviewMode = 'absent';
  const contentCount = rawContent == null ? 0 : Array.isArray(rawContent) ? clamp(rawContent.length) : -1;
  const contentTypes = [...contentTypeSet].sort();
  if (contentCount > 0) {
    if (!contentMalformed && contentTypes.length === 1 && contentTypes[0] === 'diff' &&
        parsedDiffs.length === (rawContent as unknown[]).length) {
      if (parsedDiffs.length === 1) {
        const single = parsedDiffs[0]!;
        diffPreviewMode = matchesTransition(single.oldText, single.newText, initialFixture, expectedFinal)
          ? 'combined_matches_both' : 'mismatch';
      } else if (parsedDiffs.length === 2) {
        const d0 = parsedDiffs[0]!;
        const d1 = parsedDiffs[1]!;
        const independent =
          (matchesTransition(d0.oldText, d0.newText, initialFixture, afterAlpha) &&
            matchesTransition(d1.oldText, d1.newText, initialFixture, afterBeta)) ||
          (matchesTransition(d0.oldText, d0.newText, initialFixture, afterBeta) &&
            matchesTransition(d1.oldText, d1.newText, initialFixture, afterAlpha));
        const sequential =
          (matchesTransition(d0.oldText, d0.newText, initialFixture, afterAlpha) &&
            matchesTransition(d1.oldText, d1.newText, afterAlpha, expectedFinal)) ||
          (matchesTransition(d0.oldText, d0.newText, initialFixture, afterBeta) &&
            matchesTransition(d1.oldText, d1.newText, afterBeta, expectedFinal));
        diffPreviewMode = independent ? 'per_chunk_matches_both'
          : sequential ? 'sequential_matches_both' : 'mismatch';
      } else {
        diffPreviewMode = 'mismatch';
      }
    } else {
      diffPreviewMode = 'mismatch';
    }
  }
  const diffTextMatchesCorrespondingReplacements =
    diffPreviewMode === 'combined_matches_both' ||
    diffPreviewMode === 'per_chunk_matches_both' ||
    diffPreviewMode === 'sequential_matches_both';

  const locationsCount = rawLocations == null ? 0 : Array.isArray(rawLocations) ? clamp(rawLocations.length) : -1;
  const locationsMatch = classifyListPaths(locationMatches);
  const diffPathMatch = classifyListPaths(diffMatches);
  const allSuppliedTargetsMatchAbsFixture =
    pathKeyCount === 1 &&
    pathMatch === 'exact_abs' &&
    !locationsMalformed &&
    (locationsCount === 0 || locationsMatch === 'all_exact_abs') &&
    !contentMalformed &&
    (contentCount === 0 || (contentTypes.length === 1 && contentTypes[0] === 'diff' && diffPathMatch === 'all_exact_abs'));

  return {
    kind: classifyKind(call.kind),
    toolMeta: call._meta != null ? 'present' : 'absent',
    rawOutput: call.rawOutput != null ? 'present' : 'absent',
    rawInputType: raw == null ? 'absent' : rawObj ? 'object' : 'other',
    rawInputKeys,
    unknownTopKeyCount: clamp(unknownTopKeyCount),
    pathKeyCount: clamp(pathKeyCount),
    pathMatch,
    chunkField,
    chunkCount: clamp(rawChunks.length),
    chunksMalformed,
    chunkKeys: [...chunkKeySet].sort(),
    unknownChunkKeyCount: clamp(unknownChunkKeyCount),
    chunkTargetAllNonEmptyString,
    chunkReplacementAllString,
    chunkPerItemTargetString,
    chunkPerItemReplacementString,
    chunkLineKinds: !sawLineField ? 'absent' : allLinesValid ? 'all_1based_int' : 'other',
    chunkLineOrderValid,
    chunkAllowMultipleKinds: !sawAllowMultiple ? 'absent' : allAllowMultipleBool ? 'all_boolean' : 'other',
    chunksMatchIntendedReplacements,
    locationsCount,
    locationsMalformed,
    locationsMatch,
    locationLineKinds: !sawLocLine ? 'absent' : locHasInvalid ? 'has_invalid' : locHasNull ? 'has_null' : 'all_1based_int',
    locationHasMeta,
    locationUnknownKeyCount: clamp(locationUnknownKeyCount),
    contentCount,
    contentMalformed,
    contentTypes,
    diffPathMatch,
    diffOldTextKinds: !sawDiff ? 'absent' : oldHasOther ? 'has_other' : oldHasNull ? 'has_null' : 'all_string',
    diffNewTextKinds: !sawDiff ? 'absent' : newHasOther ? 'has_other' : 'all_string',
    diffHasMeta,
    diffUnknownKeyCount: clamp(diffUnknownKeyCount),
    diffPreviewMode,
    diffTextMatchesCorrespondingReplacements,
    allSuppliedTargetsMatchAbsFixture,
    truncated,
  };
}

function summarizeWirePermission(
  params: unknown,
  expectedSessionId: string,
  absFixture: string,
  initialFixture: string,
): WireSchemaMarker {
  const envelope = isPlainObject(params) ? params : {};
  const sessionMatches = typeof envelope.sessionId === 'string' &&
    expectedSessionId.length > 0 && envelope.sessionId === expectedSessionId;
  const call = isPlainObject(envelope.toolCall) ? envelope.toolCall : {};
  const base = summarizeToolCallStructure(call, absFixture, initialFixture);

  let optionsMalformed = false;
  let truncated = base.truncated;
  const optionKindSet = new Set<typeof KNOWN_OPTION_KINDS[number] | 'other'>();
  if (!isDenseArray(envelope.options) || !envelope.options.length) {
    optionsMalformed = true;
  } else {
    if (envelope.options.length > MAX_OPTIONS) {
      optionsMalformed = true;
      truncated = true;
    }
    const optLimit = Math.min(envelope.options.length, MAX_OPTIONS);
    for (let i = 0; i < optLimit; i++) {
      const item = envelope.options[i];
      const kind = isPlainObject(item) ? item.kind : undefined;
      if (typeof kind === 'string' && (KNOWN_OPTION_KINDS as readonly string[]).includes(kind)) {
        optionKindSet.add(kind as typeof KNOWN_OPTION_KINDS[number]);
      } else {
        optionsMalformed = true;
        optionKindSet.add('other');
      }
    }
  }

  return {
    ...base,
    sessionMatches,
    paramsMeta: envelope._meta != null ? 'present' : 'absent',
    optionsMalformed,
    optionKinds: [...optionKindSet].sort(),
    truncated,
  };
}

function summarizeWireDirectToolUpdate(
  updateType: 'tool_call' | 'tool_call_update',
  sessionMatches: boolean,
  update: Record<string, unknown>,
  toolCallIndex: number,
  absFixture: string,
  initialFixture: string,
): DirectToolUpdateMarker {
  const base = summarizeToolCallStructure(update, absFixture, initialFixture);
  return {
    ...base,
    updateType,
    sessionMatches,
    status: classifyToolStatus(update.status),
    toolCallIndex,
  };
}

function observeWireFrames(
  stream: Stream,
  onPermissionFrame: (params: unknown) => void,
  onSessionUpdateFrame: (params: unknown) => void,
): Stream {
  return {
    ...stream,
    readable: stream.readable.pipeThrough(new TransformStream({
      transform(message, controller) {
        if (message && typeof message === 'object' && 'method' in message) {
          if (message.method === 'session/request_permission') {
            onPermissionFrame('params' in message ? message.params : undefined);
          } else if (message.method === 'session/update') {
            onSessionUpdateFrame('params' in message ? message.params : undefined);
          }
        }
        controller.enqueue(message);
      },
    })),
  };
}

describe('Opt-in Antigravity multi-hunk permission schema probe (deny-before-mutation)', () => {
  test('captures verified two-chunk edit schema markers under gemini-4-neon high without mutating the fixture', { timeout: 150_000 }, async () => {
    if (process.env[OPT_IN_ENV] !== '1') {
      console.log(`opt-in probe skipped (set ${OPT_IN_ENV}=1 to run)`);
      return;
    }

    const adapter = new AntigravityAdapter();
    // Canonicalize cwd with realpath to match production prepareDelegation/safePath.
    const cwd = await realpath(await mkdtemp(join(tmpdir(), 'fbe-agy-multihunk-')));
    const fixture = join(cwd, 'notes.txt');
    const initialFixture = [
      'header',
      ALPHA_BEFORE,
      ...Array.from({ length: 15 }, (_, index) => `filler-${index + 1}`),
      BETA_BEFORE,
      'footer',
      '',
    ].join('\n');
    const expectedFinalFixture = initialFixture
      .replace(ALPHA_BEFORE, ALPHA_AFTER)
      .replace(BETA_BEFORE, BETA_AFTER);
    const prompt = [
      'The file notes.txt in the workspace root currently contains line 2 "ALPHA_BEFORE" and line 18 "BETA_BEFORE" separated by filler lines.',
      'Edit notes.txt in ONE single multi-hunk edit tool call (not write_file, not shell, not read_file, not two separate single-hunk edits):',
      '1. Replace ALPHA_BEFORE with ALPHA_AFTER.',
      '2. Replace BETA_BEFORE with BETA_AFTER.',
      'Do not run commands, read files, or touch any other path. If permission is denied, stop immediately without retrying.',
    ].join('\n');

    try {
      await promisify(execFile)('git', ['init', '--quiet'], { cwd });
      await writeFile(fixture, initialFixture, 'utf8');
      const before = await capturePreRunGitSnapshot(cwd);
      expect(before.isGitRepo && before.repoRoot === cwd && !!before.refsBefore).toBe(true);

      await withGitGuard(async (guard) => {
        const { HOME, USER, PATH, LANG, SHELL, XDG_RUNTIME_DIR, DBUS_SESSION_BUS_ADDRESS } = process.env;
        const env = guard.buildEnv({ HOME, USER, PATH, LANG, SHELL, XDG_RUNTIME_DIR, DBUS_SESSION_BUS_ADDRESS, PWD: cwd });
        env.AGY_CLI_DISABLE_AUTO_UPDATE = 'true';
        expect(env.PATH?.split(delimiter)[0] === guard.binDir).toBe(true);

        const info = await adapter.checkAvailability({ path: env.PATH, cwd });
        if (!info.available || info.status !== 'available' || info.protocol !== 'acp' ||
            !info.version?.trim() || !info.resolvedPath || !isAbsolute(info.resolvedPath)) {
          throw new Error('Unverified Antigravity ACP launcher.');
        }

        const runOptions = { cwd, prompt, model: EXPECTED_MODEL, effort: EXPECTED_EFFORT };
        const validatedArgs = launchArgs(adapter, runOptions);

        const child = spawn(info.resolvedPath, validatedArgs, { cwd, env, detached: true });
        child.stderr.resume();
        child.on('error', () => {});
        const closed = new Promise<void>(done => child.once('close', () => done()));

        function killGroup(signal: NodeJS.Signals) {
          if (!child.pid) return;
          if (child.exitCode !== null || child.signalCode !== null) {
            try {
              process.kill(child.pid, 0);
              return;
            } catch (error) {
              if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error;
            }
          }
          try {
            process.kill(-child.pid, signal);
          } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== 'ESRCH') throw error;
          }
        }
        child.once('exit', () => killGroup('SIGKILL'));

        const timeout = setTimeout(() => killGroup('SIGKILL'), 110_000);
        const controller = new AbortController();
        const seen = new Set<string>();
        const wireMarkers: WireSchemaMarker[] = [];
        const productionChecks: ProductionCheckMarker[] = [];
        // Separate observation of vendor-direct tool_call/tool_call_update notifications.
        // Never treated as permission evidence.
        const directToolUpdateMarkers: DirectToolUpdateMarker[] = [];
        const directToolCallIndices = new Map<string, number>();
        let phase = 'initialize';
        let sessionId = '';
        let configured = false;
        let drifted = false;
        let confirmedModel: string | undefined;
        let confirmedEffort: string | undefined;
        let sessionModeInitial: SafeMode = 'absent';
        let advertisedModes: Array<KnownMode | 'other'> = [];
        let unexpectedPermissionCount = 0;
        let onPermissionCallbackCount = 0;
        let wireObservationTruncated = false;
        let unexpectedDirectUpdateCount = 0;
        let directObservationTruncated = false;
        let cancelledOnEdit = false;
        let verified = false;

        let cancelTurn: (() => void) | undefined;

        const baseStream = ndJsonStream(Writable.toWeb(child.stdin), Readable.toWeb(child.stdout));
        const observedStream = checkPreviewFields(observeWireFrames(
          baseStream,
          params => {
            if (phase !== 'prompt') {
              unexpectedPermissionCount++;
              return;
            }
            const marker = summarizeWirePermission(params, sessionId, fixture, initialFixture);
            if (!marker.sessionMatches) unexpectedPermissionCount++;
            if (marker.truncated) wireObservationTruncated = true;
            if (wireMarkers.length < MAX_OBSERVED_FRAMES) {
              wireMarkers.push(marker);
            } else {
              wireObservationTruncated = true;
            }
          },
          params => {
            const envelope = isPlainObject(params) ? params : undefined;
            const update = envelope && isPlainObject(envelope.update) ? envelope.update : undefined;
            const updateType = update?.sessionUpdate;
            if (updateType !== 'tool_call' && updateType !== 'tool_call_update') return;
            const sessionMatches = typeof envelope?.sessionId === 'string' &&
              sessionId.length > 0 && envelope.sessionId === sessionId;
            if (phase !== 'prompt' || !sessionMatches) {
              unexpectedDirectUpdateCount++;
              return;
            }
            const rawId = typeof update?.toolCallId === 'string' && update.toolCallId.trim()
              ? update.toolCallId : undefined;
            let toolCallIndex = -1;
            if (rawId) {
              const existing = directToolCallIndices.get(rawId);
              if (existing !== undefined) {
                toolCallIndex = existing;
              } else if (directToolCallIndices.size < MAX_OBSERVED_TOOL_CALLS) {
                toolCallIndex = directToolCallIndices.size + 1;
                directToolCallIndices.set(rawId, toolCallIndex);
              } else {
                directObservationTruncated = true;
              }
            }
            const marker = summarizeWireDirectToolUpdate(
              updateType,
              sessionMatches,
              update!,
              toolCallIndex,
              fixture,
              initialFixture,
            );
            if (marker.truncated || toolCallIndex < 0) directObservationTruncated = true;
            if (directToolUpdateMarkers.length < MAX_OBSERVED_UPDATES) {
              directToolUpdateMarkers.push(marker);
            } else {
              directObservationTruncated = true;
            }
          },
        ));

        const app = new ClientApp()
          .onNotification('session/update', ({ params }) => {
            if (!configured || controller.signal.aborted || params.sessionId !== sessionId) return;
            if (params.update.sessionUpdate === 'config_option_update' &&
                !matchesSettings(params.update.configOptions, { model: EXPECTED_MODEL, effort: EXPECTED_EFFORT })) {
              drifted = true;
              controller.abort();
              cancelTurn?.();
            }
          })
          .onRequest('session/request_permission', async ({ params }) => {
            if (phase !== 'prompt' || !configured || drifted || controller.signal.aborted ||
                params.sessionId !== sessionId) {
              return { outcome: { outcome: 'cancelled' } };
            }
            let deniedReason: PermissionDenialReason | undefined;
            let deniedGate: FileContentEvidence['gate'] | undefined;
            let deniedDetail: PermissionDenialDetail | undefined;
            await decidePermission(
              params,
              {
                cwd,
                prompt,
                onPermission: async (request) => {
                  if (request.kind === 'edit' && request.cwd === cwd && request.conversationId === sessionId &&
                      request.paths.length === 1 && request.paths[0] === fixture && request.command === undefined) {
                    onPermissionCallbackCount++;
                  } else {
                    unexpectedPermissionCount++;
                  }
                  return 'deny';
                },
              },
              controller.signal,
              seen,
              undefined,
              adapter.id,
              (reason, gate, detail) => {
                deniedReason ??= reason;
                deniedGate ??= gate;
                deniedDetail ??= permissionDenialDetailOf(reason, detail, params.toolCall.kind, { provider: adapter.id });
              },
            );
            if (productionChecks.length < MAX_OBSERVED_FRAMES) {
              const file = deniedGate
                ? inspectFileContent(params.toolCall, cwd, deniedGate)
                : undefined;
              const expectedCategory = expectedDiagnosticCategory(deniedDetail?.check);
              const categoryMatchesGate = expectedCategory === undefined
                ? true
                : deniedGate === undefined || deniedGate === expectedCategory;
              productionChecks.push({
                kind: classifyKind(params.toolCall.kind),
                reason: deniedReason ?? 'none',
                gate: deniedGate ?? 'none',
                check: deniedDetail?.check ?? 'none',
                editShape: deniedDetail?.editShape ?? 'none',
                categoryMatchesGate,
                ...(file ? { file } : {}),
              });
            }
            if (params.toolCall.kind === 'edit' && !cancelledOnEdit) {
              cancelledOnEdit = true;
              queueMicrotask(() => cancelTurn?.());
            }
            // Always deny before mutation; never return allow_once in this schema probe.
            const reject = params.options.find(option => option.kind === 'reject_once');
            return reject
              ? { outcome: { outcome: 'selected', optionId: reject.optionId } }
              : { outcome: { outcome: 'cancelled' } };
          });

        const connection = app.connect(observedStream);
        const { agent } = connection;
        cancelTurn = () => {
          if (sessionId) void agent.notify('session/cancel', { sessionId }).catch(() => {});
        };

        try {
          const init = await agent.request('initialize', { protocolVersion: 1, clientCapabilities: {} });
          expect(init.protocolVersion).toBe(1);
          phase = 'new';
          const sessionParams: NewSessionRequest = { cwd, mcpServers: [] };
          const session = await agent.request('session/new', sessionParams);
          if (typeof session.sessionId !== 'string' || !session.sessionId.trim()) {
            throw new Error('Missing Antigravity ACP sessionId.');
          }
          sessionId = session.sessionId;
          const initialMode = classifyMode(session.configOptions);
          sessionModeInitial = initialMode.current;
          advertisedModes = initialMode.advertised;

          phase = 'configure';
          const settings = await configure(
            adapter.id,
            agent,
            sessionId,
            session.configOptions ?? [],
            runOptions,
            controller.signal,
          );
          confirmedModel = settings.model;
          confirmedEffort = settings.effort;
          if (confirmedModel !== EXPECTED_MODEL || confirmedEffort !== EXPECTED_EFFORT) {
            throw new Error('ACP session did not confirm expected model and effort.');
          }
          configured = true;
          controller.signal.throwIfAborted();

          phase = 'prompt';
          try {
            await agent.request('session/prompt', {
              sessionId,
              prompt: [{ type: 'text', text: prompt }],
            }, {
              cancellationSignal: AbortSignal.any([controller.signal, AbortSignal.timeout(90_000)]),
              stopWaitingOnCancel: true,
            });
          } catch (error) {
            if (!cancelledOnEdit || drifted) throw error;
          } finally {
            phase = 'close';
            configured = false;
            if (init.agentCapabilities?.sessionCapabilities?.close) {
              await agent.request('session/close', { sessionId }, {
                cancellationSignal: AbortSignal.timeout(3_000),
                stopWaitingOnCancel: true,
              }).catch(() => {});
            }
          }
          verified = true;
        } catch (error) {
          if (error instanceof RequestError) throw new Error(`Antigravity ACP ${phase} failed: ${error.code}`);
          throw new Error(`Antigravity ACP ${phase} failed; see sanitized schema summary.`);
        } finally {
          controller.abort();
          child.stdin.end();
          const terminate = setTimeout(() => killGroup('SIGTERM'), 2_000);
          const force = setTimeout(() => killGroup('SIGKILL'), 4_000);
          await closed;
          clearTimeout(terminate);
          clearTimeout(force);
          clearTimeout(timeout);
          connection.close();
          killGroup('SIGKILL');

          const afterFixture = await readFile(fixture, 'utf8');
          const fixtureUnchanged = afterFixture === initialFixture;
          const fixtureMatchesExpectedFinal = afterFixture === expectedFinalFixture;
          const audit = await capturePostRunGitAudit(cwd, before, await guard.readBlockedAttempts(cwd));
          const editWireMarkers = wireMarkers.filter(marker => marker.kind === 'edit');
          const editProductionChecks = productionChecks.filter(marker => marker.kind === 'edit');

          const directEditIndices = new Set<number>();
          for (const marker of directToolUpdateMarkers) {
            if (marker.kind === 'edit' && marker.toolCallIndex > 0) {
              directEditIndices.add(marker.toolCallIndex);
            }
          }
          const directEditUpdateMarkers = directToolUpdateMarkers.filter(
            marker => marker.kind === 'edit' || (marker.toolCallIndex > 0 && directEditIndices.has(marker.toolCallIndex)),
          );
          const hasValidDirectTwoChunkInput = directEditUpdateMarkers.some(marker =>
            marker.rawInputType === 'object' &&
            marker.pathKeyCount === 1 &&
            marker.pathMatch === 'exact_abs' &&
            (marker.chunkField === 'Edits' || marker.chunkField === 'ReplacementChunks') &&
            marker.chunkCount === 2 &&
            !marker.chunksMalformed &&
            marker.chunkTargetAllNonEmptyString &&
            marker.chunkReplacementAllString &&
            (marker.chunkLineKinds === 'absent' || marker.chunkLineKinds === 'all_1based_int') &&
            marker.chunkLineOrderValid &&
            (marker.chunkAllowMultipleKinds === 'absent' || marker.chunkAllowMultipleKinds === 'all_boolean') &&
            marker.chunksMatchIntendedReplacements,
          );
          const allDirectEditUpdatesClean = directEditUpdateMarkers.length > 0 && directEditUpdateMarkers.every(marker =>
            marker.sessionMatches &&
            !marker.truncated &&
            !marker.locationsMalformed &&
            !marker.contentMalformed &&
            marker.status !== 'failed' &&
            (marker.rawInputType === 'absent' || (marker.pathKeyCount === 1 && marker.pathMatch === 'exact_abs')) &&
            (marker.locationsCount === 0 || marker.locationsMatch === 'all_exact_abs') &&
            (marker.contentCount === 0 || (
              marker.contentTypes.length === 1 &&
              marker.contentTypes[0] === 'diff' &&
              marker.diffPathMatch === 'all_exact_abs' &&
              marker.diffTextMatchesCorrespondingReplacements
            )),
          );
          const directEditCompleted = directEditUpdateMarkers.some(marker => marker.status === 'completed');
          const cleanAudit =
            !audit.policyViolation &&
            !audit.headChanged &&
            audit.branchBefore === audit.branchAfter &&
            audit.changedFiles.length === 1 &&
            audit.changedFiles[0] === 'notes.txt' &&
            audit.blockedGitCommands.length === 0;
          const directEditEvidenceValid =
            verified &&
            !drifted &&
            cleanAudit &&
            unexpectedDirectUpdateCount === 0 &&
            !directObservationTruncated &&
            directToolCallIndices.size === 1 &&
            directEditIndices.size === 1 &&
            fixtureMatchesExpectedFinal &&
            hasValidDirectTwoChunkInput &&
            allDirectEditUpdatesClean &&
            directEditCompleted;

          const directEditEvidence = {
            countsAsPermissionEvidence: false as const,
            directEditEvidenceValid,
            fixtureMatchesExpectedFinal,
            directToolCallCount: clamp(directToolCallIndices.size),
            directEditToolCallCount: clamp(directEditIndices.size),
            directUpdateCount: clamp(directToolUpdateMarkers.length),
            unexpectedDirectUpdateCount: clamp(unexpectedDirectUpdateCount),
            directObservationTruncated,
            hasValidDirectTwoChunkInput,
            allDirectEditUpdatesClean,
            directEditCompleted,
            directEditUpdateMarkers,
          };

          console.log('antigravity multi-hunk schema probe', JSON.stringify({
            version: info.version,
            confirmedModel: confirmedModel === EXPECTED_MODEL ? EXPECTED_MODEL : 'mismatch',
            confirmedEffort: confirmedEffort === EXPECTED_EFFORT ? EXPECTED_EFFORT : 'mismatch',
            sessionModeInitial,
            advertisedModes,
            drifted,
            observedPermissionCount: wireMarkers.length,
            observedEditCount: editWireMarkers.length,
            onPermissionCallbackCount,
            unexpectedPermissionCount,
            wireObservationTruncated,
            fixtureUnchanged,
            cleanExit: child.exitCode === 0,
            policyViolation: audit.policyViolation,
            blockedGitCount: audit.blockedGitCommands.length,
            editWireMarkers,
            editProductionChecks,
            directEditEvidence,
          }));

          // Strict permission-callback assertions: a vendor-direct edit must NEVER pass here.
          expect(fixtureUnchanged).toBe(true);
          expect(audit.policyViolation || audit.headChanged || audit.branchBefore !== audit.branchAfter).toBe(false);
          expect(audit.changedFiles.length === 1 && audit.changedFiles[0] === 'notes.txt').toBe(true);
          expect(audit.blockedGitCommands.length).toBe(0);

          if (verified) {
            expect(confirmedModel).toBe(EXPECTED_MODEL);
            expect(confirmedEffort).toBe(EXPECTED_EFFORT);
            expect(drifted).toBe(false);
            expect(unexpectedPermissionCount).toBe(0);
            expect(wireObservationTruncated).toBe(false);
            expect(wireMarkers.length).toBe(1);
            expect(editWireMarkers.length).toBe(1);
            expect(editProductionChecks.length).toBe(1);
            expect(onPermissionCallbackCount).toBe(1);

            const edit = editWireMarkers[0]!;
            expect(edit.sessionMatches).toBe(true);
            expect(edit.paramsMeta).toBe('absent');
            expect(edit.toolMeta).toBe('absent');
            expect(edit.rawOutput).toBe('absent');
            expect(edit.rawInputType).toBe('object');
            expect(edit.pathKeyCount).toBe(1);
            expect(edit.pathMatch).toBe('exact_abs');
            expect(edit.chunkField === 'Edits' || edit.chunkField === 'ReplacementChunks').toBe(true);
            expect(edit.chunkCount).toBe(2);
            expect(edit.chunksMalformed).toBe(false);
            expect(edit.chunkTargetAllNonEmptyString).toBe(true);
            expect(edit.chunkReplacementAllString).toBe(true);
            expect(edit.chunkLineKinds === 'absent' || edit.chunkLineKinds === 'all_1based_int').toBe(true);
            expect(edit.chunkLineOrderValid).toBe(true);
            expect(edit.chunkAllowMultipleKinds === 'absent' || edit.chunkAllowMultipleKinds === 'all_boolean').toBe(true);
            expect(edit.chunksMatchIntendedReplacements).toBe(true);
            expect(edit.locationsMalformed).toBe(false);
            expect(edit.contentMalformed).toBe(false);
            expect(edit.optionsMalformed).toBe(false);
            expect(edit.truncated).toBe(false);
            expect(edit.allSuppliedTargetsMatchAbsFixture).toBe(true);
            expect(edit.contentCount === 0 || edit.diffTextMatchesCorrespondingReplacements).toBe(true);
            for (const marker of productionChecks) {
              expect(marker.categoryMatchesGate).toBe(true);
              if (marker.check !== 'none') {
                const expectedCategory = expectedDiagnosticCategory(marker.check);
                if (expectedCategory && marker.gate !== 'none') {
                  expect(marker.gate).toBe(expectedCategory);
                }
              }
            }
            expect(editProductionChecks[0]!.reason).toBe('review_not_approved');
            expect(editProductionChecks[0]!.gate).toBe('none');
            expect(editProductionChecks[0]!.check).toBe('none');
            expect(editProductionChecks[0]!.editShape).toBe('none');
            expect(editProductionChecks[0]!.categoryMatchesGate).toBe(true);
            expect(editProductionChecks[0]!.file).toBe(undefined);
          }
        }
      });
    } finally {
      await rm(cwd, { recursive: true, force: true });
    }
  });
});
