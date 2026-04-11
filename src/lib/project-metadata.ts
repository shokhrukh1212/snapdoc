import type {
  BoundingRect,
  CapturedStep,
  FieldState,
  ResolvedCaptureTarget,
  SemanticContainerIdentity,
  SnapdocProject,
  StepElementMetadata,
  StructuralFingerprint,
} from '../types/step';

const LEGACY_NAME_PATTERN = /^Guide\s+\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/;
const LOW_QUALITY_TITLE_PATTERNS = [
  /^untitled$/i,
  /^new tab$/i,
  /^home$/i,
  /^login$/i,
  /^sign in$/i,
  /^dashboard$/i,
] as const;
const STEP_METADATA_VERSION = 2;

function normalizeStringArray(values: string[] | undefined, keepEmpty = false): string[] {
  return Array.isArray(values)
    ? values
        .map((value) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : ''))
        .filter((value) => keepEmpty || Boolean(value))
    : [];
}

function normalizeNullableString(value: string | null | undefined): string | null {
  if (typeof value !== 'string') {
    return null;
  }

  const normalized = value.replace(/\s+/g, ' ').trim();
  return normalized || null;
}

function normalizeContainerIdentity(
  value: SemanticContainerIdentity | null | undefined,
): SemanticContainerIdentity | null {
  if (!value) {
    return null;
  }

  return {
    selector: normalizeNullableString(value.selector),
    label: normalizeNullableString(value.label),
    role: normalizeNullableString(value.role),
    id: normalizeNullableString(value.id),
    index: typeof value.index === 'number' ? value.index : null,
    fingerprint: normalizeNullableString(value.fingerprint),
  };
}

function normalizeStructuralFingerprint(
  value: StructuralFingerprint | null | undefined,
): StructuralFingerprint | null {
  if (!value) {
    return null;
  }

  return {
    parentChain: normalizeNullableString(value.parentChain) ?? '',
    siblingIndex: typeof value.siblingIndex === 'number' ? value.siblingIndex : null,
    siblingCount: typeof value.siblingCount === 'number' ? value.siblingCount : null,
  };
}

function normalizeFieldState(value: FieldState | null | undefined): FieldState | null {
  if (!value) {
    return null;
  }

  return {
    value: normalizeNullableString(value.value),
    selectedOption: normalizeNullableString(value.selectedOption),
    checked: typeof value.checked === 'boolean' ? value.checked : null,
    placeholder: normalizeNullableString(value.placeholder),
    associatedLabel: normalizeNullableString(value.associatedLabel),
  };
}

function normalizeBoundingRect(value: BoundingRect | null | undefined): BoundingRect | null {
  if (!value) {
    return null;
  }

  return {
    top: typeof value.top === 'number' ? value.top : 0,
    left: typeof value.left === 'number' ? value.left : 0,
    width: typeof value.width === 'number' ? value.width : 0,
    height: typeof value.height === 'number' ? value.height : 0,
    right:
      typeof value.right === 'number'
        ? value.right
        : (typeof value.left === 'number' ? value.left : 0) + (typeof value.width === 'number' ? value.width : 0),
    bottom:
      typeof value.bottom === 'number'
        ? value.bottom
        : (typeof value.top === 'number' ? value.top : 0) + (typeof value.height === 'number' ? value.height : 0),
    pageTop: typeof value.pageTop === 'number' ? value.pageTop : undefined,
    pageLeft: typeof value.pageLeft === 'number' ? value.pageLeft : undefined,
    pageRight: typeof value.pageRight === 'number' ? value.pageRight : undefined,
    pageBottom: typeof value.pageBottom === 'number' ? value.pageBottom : undefined,
  };
}

function normalizeResolvedCapture(
  value: ResolvedCaptureTarget | null | undefined,
): ResolvedCaptureTarget | null {
  if (!value) {
    return null;
  }

  return {
    strategy: value.strategy ?? null,
    selector: normalizeNullableString(value.selector),
    targetRect: normalizeBoundingRect(value.targetRect),
    cropRect: normalizeBoundingRect(value.cropRect),
    text: normalizeNullableString(value.text),
    value: normalizeNullableString(value.value),
  };
}

function normalizeStepElementMetadata(metadata: StepElementMetadata): StepElementMetadata {
  return {
    ...metadata,
    metadataVersion: STEP_METADATA_VERSION,
    semanticTargetType: metadata.semanticTargetType ?? null,
    semanticRole: normalizeNullableString(metadata.semanticRole),
    containerIdentity: normalizeContainerIdentity(metadata.containerIdentity),
    groupContext: normalizeContainerIdentity(metadata.groupContext),
    structuralFingerprint: normalizeStructuralFingerprint(metadata.structuralFingerprint),
    fieldState: normalizeFieldState(metadata.fieldState),
    knownValues: normalizeStringArray(metadata.knownValues),
    nullSentinels: normalizeStringArray(metadata.nullSentinels, true),
    isUserIdentity: Boolean(metadata.isUserIdentity),
  };
}

function normalizeStep(step: CapturedStep): CapturedStep {
  return {
    ...step,
    elementMetadata: normalizeStepElementMetadata(step.elementMetadata),
    resolvedCapture: normalizeResolvedCapture(step.resolvedCapture),
  };
}

function deepEqual(left: unknown, right: unknown): boolean {
  if (left === right) {
    return true;
  }

  if (Array.isArray(left) && Array.isArray(right)) {
    return left.length === right.length && left.every((value, index) => deepEqual(value, right[index]));
  }

  if (
    typeof left === 'object' &&
    left !== null &&
    typeof right === 'object' &&
    right !== null
  ) {
    const leftKeys = Object.keys(left as Record<string, unknown>).sort();
    const rightKeys = Object.keys(right as Record<string, unknown>).sort();

    if (leftKeys.length !== rightKeys.length) {
      return false;
    }

    return leftKeys.every((key, index) =>
      key === rightKeys[index]
      && deepEqual(
        (left as Record<string, unknown>)[key],
        (right as Record<string, unknown>)[key],
      ));
  }

  return false;
}

function tryParseUrl(value: string | undefined): URL | null {
  if (!value) {
    return null;
  }

  try {
    return new URL(value);
  } catch {
    return null;
  }
}

function toTitleCaseSegment(segment: string): string {
  return segment
    .split(/[-_]/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ');
}

function humanizeHostname(hostname: string): string {
  const bareHostname = hostname.replace(/^www\./i, '');
  const [primarySegment] = bareHostname.split('.');

  if (!primarySegment) {
    return bareHostname;
  }

  return toTitleCaseSegment(primarySegment);
}

function normalizeWhitespace(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function normalizeComparisonName(value: string): string {
  return normalizeWhitespace(value).toLocaleLowerCase();
}

function isMeaningfulTitle(title: string | null | undefined): title is string {
  if (!title) {
    return false;
  }

  const normalized = normalizeWhitespace(title);
  if (!normalized || normalized.length < 4) {
    return false;
  }

  return !LOW_QUALITY_TITLE_PATTERNS.some((pattern) => pattern.test(normalized));
}

export function getProjectSourceDomain(project: Pick<SnapdocProject, 'sourceDomain' | 'steps'>): string | null {
  if (project.sourceDomain) {
    return project.sourceDomain;
  }

  const firstStepUrl = project.steps[0]?.url;
  const parsed = tryParseUrl(firstStepUrl);
  return parsed?.hostname.replace(/^www\./i, '') ?? null;
}

export function buildProjectNameFromStep(step: CapturedStep | undefined): {
  name: string;
  sourceDomain: string | null;
} {
  const parsedUrl = tryParseUrl(step?.url);
  const sourceDomain = parsedUrl?.hostname.replace(/^www\./i, '') ?? null;

  if (isMeaningfulTitle(step?.pageTitle)) {
    return {
      name: normalizeWhitespace(step.pageTitle),
      sourceDomain,
    };
  }

  if (sourceDomain) {
    return {
      name: `${humanizeHostname(sourceDomain)} workflow`,
      sourceDomain,
    };
  }

  return {
    name: 'Untitled guide',
    sourceDomain: null,
  };
}

export function buildUniqueAutoProjectName(
  baseName: string,
  existingProjects: Array<Pick<SnapdocProject, 'id' | 'name'>>,
  projectId?: string,
): string {
  const normalizedBaseName = normalizeWhitespace(baseName) || 'Untitled guide';
  const matchingNames = new Set(
    existingProjects
      .filter((project) => project.id !== projectId)
      .map((project) => normalizeComparisonName(project.name)),
  );

  if (!matchingNames.has(normalizeComparisonName(normalizedBaseName))) {
    return normalizedBaseName;
  }

  let copyNumber = 2;
  while (
    matchingNames.has(
      normalizeComparisonName(`${normalizedBaseName} (${copyNumber})`),
    )
  ) {
    copyNumber += 1;
  }

  return `${normalizedBaseName} (${copyNumber})`;
}

export function isLegacyProjectName(name: string): boolean {
  return LEGACY_NAME_PATTERN.test(name.trim());
}

export function normalizeProject(
  project: SnapdocProject,
  existingProjects: Array<Pick<SnapdocProject, 'id' | 'name'>> = [],
): {
  project: SnapdocProject;
  changed: boolean;
} {
  const fallback = buildProjectNameFromStep(project.steps[0]);
  const sourceDomain = project.sourceDomain ?? fallback.sourceDomain;
  const shouldRenameLegacy = isLegacyProjectName(project.name);
  const nextNameSource =
    project.nameSource ?? (shouldRenameLegacy ? 'auto' : 'user');
  const autoNameBase = shouldRenameLegacy ? fallback.name : project.name;

  const nextName =
    nextNameSource === 'auto'
      ? buildUniqueAutoProjectName(autoNameBase, existingProjects, project.id)
      : project.name;
  const normalizedSteps = project.steps.map(normalizeStep);

  const nextProject: SnapdocProject = {
    ...project,
    name: nextName,
    nameSource: nextNameSource,
    sourceDomain,
    steps: normalizedSteps,
  };

  const changed =
    nextProject.name !== project.name ||
    nextProject.nameSource !== project.nameSource ||
    nextProject.sourceDomain !== project.sourceDomain ||
    !deepEqual(normalizedSteps, project.steps);

  return {
    project: nextProject,
    changed,
  };
}

export function renameProject(
  project: SnapdocProject,
  name: string,
): SnapdocProject {
  return {
    ...project,
    name: normalizeWhitespace(name) || project.name,
    nameSource: 'user',
  };
}
