import { describe, expect, it } from 'vitest';
import { normalizeProject } from '../project-metadata';
import type { CapturedStep, SnapdocProject } from '../../types/step';

function makeLegacyStep(overrides: Partial<CapturedStep> = {}): CapturedStep {
  return {
    id: 'step-1',
    index: 0,
    url: 'https://example.com/tasks',
    pageTitle: 'Tasks',
    timestamp: 1000,
    stepType: 'click',
    selector: '.task-title',
    elementMetadata: {
      tagName: 'button',
      id: null,
      classList: ['task-title'],
      ariaLabel: null,
      innerText: 'Publish release notes',
      placeholder: null,
      dataTestId: null,
      boundingRect: {
        top: 10,
        left: 20,
        width: 100,
        height: 30,
        right: 120,
        bottom: 40,
        pageTop: 10,
        pageLeft: 20,
      },
      parentContext: null,
    },
    screenshotDataUrl: null,
    croppedScreenshotDataUrl: null,
    caption: 'Click Publish release notes',
    userEditedCaption: null,
    userEditedStepType: null,
    userEditedTargetElement: null,
    userNotes: null,
    captureViewport: null,
    resolvedCapture: null,
    annotationApplied: false,
    ...overrides,
  };
}

function makeProject(step: CapturedStep): SnapdocProject {
  return {
    id: 'project-1',
    name: 'Tasks',
    nameSource: 'user',
    sourceDomain: 'example.com',
    createdAt: 1000,
    updatedAt: 1000,
    steps: [step],
    status: 'editing',
  };
}

describe('normalizeProject', () => {
  it('adds semantic metadata defaults to legacy steps without a migration', () => {
    const legacyProject = makeProject(makeLegacyStep());

    const { project, changed } = normalizeProject(legacyProject);
    const metadata = project.steps[0].elementMetadata;

    expect(changed).toBe(true);
    expect(metadata.metadataVersion).toBe(2);
    expect(metadata.semanticTargetType).toBeNull();
    expect(metadata.semanticRole).toBeNull();
    expect(metadata.containerIdentity).toBeNull();
    expect(metadata.groupContext).toBeNull();
    expect(metadata.structuralFingerprint).toBeNull();
    expect(metadata.fieldState).toBeNull();
    expect(metadata.knownValues).toEqual([]);
    expect(metadata.nullSentinels).toEqual([]);
    expect(metadata.isUserIdentity).toBe(false);
  });

  it('preserves existing semantic metadata while normalizing arrays and nested objects', () => {
    const projectWithSemanticData = makeProject(makeLegacyStep({
      elementMetadata: {
        ...makeLegacyStep().elementMetadata,
        metadataVersion: 2,
        semanticTargetType: 'status',
        semanticRole: 'status-control',
        containerIdentity: {
          selector: '.card',
          label: 'Card A',
          role: 'article',
          id: 'card-1',
          index: 0,
          fingerprint: 'article:card-1',
        },
        groupContext: {
          selector: '.column',
          label: 'In Progress',
          role: 'region',
          id: 'column-1',
          index: 1,
          fingerprint: 'section:column-1',
        },
        structuralFingerprint: {
          parentChain: 'button:0 > div:1',
          siblingIndex: 0,
          siblingCount: 4,
        },
        fieldState: {
          value: 'In Progress',
          selectedOption: 'In Progress',
          checked: null,
          placeholder: null,
          associatedLabel: 'Status',
        },
        knownValues: ['In Progress', 'Done'],
        nullSentinels: [''],
        isUserIdentity: false,
      },
    }));

    const { project, changed } = normalizeProject(projectWithSemanticData);
    const metadata = project.steps[0].elementMetadata;

    expect(changed).toBe(false);
    expect(metadata.metadataVersion).toBe(2);
    expect(metadata.semanticTargetType).toBe('status');
    expect(metadata.containerIdentity?.label).toBe('Card A');
    expect(metadata.groupContext?.label).toBe('In Progress');
    expect(metadata.fieldState?.selectedOption).toBe('In Progress');
    expect(metadata.knownValues).toEqual(['In Progress', 'Done']);
    expect(metadata.nullSentinels).toEqual(['']);
  });
});
