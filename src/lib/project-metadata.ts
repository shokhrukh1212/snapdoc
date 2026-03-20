import type { CapturedStep, SnapdocProject } from '../types/step';

const LEGACY_NAME_PATTERN = /^Guide\s+\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/;
const LOW_QUALITY_TITLE_PATTERNS = [
  /^untitled$/i,
  /^new tab$/i,
  /^home$/i,
  /^login$/i,
  /^sign in$/i,
  /^dashboard$/i,
] as const;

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

  const nextProject: SnapdocProject = {
    ...project,
    name: nextName,
    nameSource: nextNameSource,
    sourceDomain,
  };

  const changed =
    nextProject.name !== project.name ||
    nextProject.nameSource !== project.nameSource ||
    nextProject.sourceDomain !== project.sourceDomain;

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
