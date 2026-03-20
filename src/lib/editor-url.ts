export type EditorSurfaceView = 'editor' | 'diff-results';

export function buildEditorUrl(
  projectId: string,
  view: EditorSurfaceView = 'editor',
): string {
  const url = new URL(chrome.runtime.getURL('/editor.html'));
  url.searchParams.set('projectId', projectId);

  if (view !== 'editor') {
    url.searchParams.set('view', view);
  }

  return url.toString();
}

export async function openEditorTab(
  projectId: string,
  view: EditorSurfaceView = 'editor',
): Promise<void> {
  await chrome.tabs.create({
    url: buildEditorUrl(projectId, view),
    active: true,
  });
}

export function parseEditorLocation(locationLike: Location): {
  projectId: string | null;
  view: EditorSurfaceView;
} {
  const params = new URLSearchParams(locationLike.search);
  const requestedView = params.get('view');

  return {
    projectId: params.get('projectId'),
    view: requestedView === 'diff-results' ? 'diff-results' : 'editor',
  };
}
