import type { CapturedStep, SnapdocProject } from '../types/step';
import { normalizeProject } from './project-metadata';

export interface CaptureSession {
  status: 'idle' | 'capturing' | 'processing' | 'editing' | 'error';
  activeTabId: number | null;
  steps: CapturedStep[];
  startedAt: number | null;
  recaptureMode: boolean;
  recaptureProjectId: string | null;
  recaptureStepId: string | null;
}

export const DEFAULT_CAPTURE_SESSION: CaptureSession = {
  status: 'idle',
  activeTabId: null,
  steps: [],
  startedAt: null,
  recaptureMode: false,
  recaptureProjectId: null,
  recaptureStepId: null,
};

export const captureSessionItem = storage.defineItem<CaptureSession>(
  'session:captureSession',
  {
    fallback: DEFAULT_CAPTURE_SESSION,
  },
);

export const projectIndexItem = storage.defineItem<string[]>(
  'local:projectIndex',
  {
    fallback: [],
  },
);

async function listProjectsForNaming(): Promise<
  Array<Pick<SnapdocProject, 'id' | 'name'>>
> {
  const projectIndex = await projectIndexItem.getValue();
  const projects = await Promise.all(
    projectIndex.map(async (id) => {
      const project = await storage.getItem<SnapdocProject>(`local:project:${id}`);
      if (!project) {
        return null;
      }

      return {
        id: project.id,
        name: project.name,
      };
    }),
  );

  return projects.filter(
    (project): project is Pick<SnapdocProject, 'id' | 'name'> => project !== null,
  );
}

export async function getActiveSession(): Promise<CaptureSession> {
  const session = await captureSessionItem.getValue();

  return {
    ...DEFAULT_CAPTURE_SESSION,
    ...session,
  };
}

export async function saveActiveSession(session: CaptureSession): Promise<void> {
  await captureSessionItem.setValue(session);
}

export async function clearActiveSession(): Promise<void> {
  await captureSessionItem.setValue(DEFAULT_CAPTURE_SESSION);
}

export async function saveProject(project: SnapdocProject): Promise<void> {
  const existingProjects = await listProjectsForNaming();
  const normalizedProject = normalizeProject(project, existingProjects).project;
  await storage.setItem(`local:project:${normalizedProject.id}`, normalizedProject);

  const projectIndex = await projectIndexItem.getValue();
  if (!projectIndex.includes(normalizedProject.id)) {
    await projectIndexItem.setValue([...projectIndex, normalizedProject.id]);
  }
}

export async function getProject(id: string): Promise<SnapdocProject | null> {
  const project = await storage.getItem<SnapdocProject>(`local:project:${id}`);

  if (!project) {
    return null;
  }

  const existingProjects = await listProjectsForNaming();
  const normalized = normalizeProject(project, existingProjects);

  if (normalized.changed) {
    await storage.setItem(`local:project:${id}`, normalized.project);
  }

  return normalized.project;
}

export async function listProjects(): Promise<SnapdocProject[]> {
  const projectIndex = await projectIndexItem.getValue();
  const projects = await Promise.all(projectIndex.map((id) => getProject(id)));

  return projects
    .filter((project): project is SnapdocProject => project !== null)
    .sort((left, right) => right.updatedAt - left.updatedAt);
}

export async function deleteProject(id: string): Promise<void> {
  await storage.removeItem(`local:project:${id}`);

  const projectIndex = await projectIndexItem.getValue();
  await projectIndexItem.setValue(
    projectIndex.filter((projectId) => projectId !== id),
  );
}
