import { useCallback, useEffect, useState } from 'react';
import {
  deleteProject as deleteProjectFromStorage,
  getProject,
  listProjects,
  projectIndexItem,
  saveProject,
} from '../../../lib/storage';
import { renameProject as applyProjectRename } from '../../../lib/project-metadata';
import type { SnapdocProject } from '../../../types/step';

function isProjectStorageChangeKey(key: string): boolean {
  return (
    key === 'local:projectIndex' ||
    key === 'projectIndex' ||
    key.startsWith('local:project:') ||
    key.startsWith('project:')
  );
}

export function useProjects() {
  const [projects, setProjects] = useState<SnapdocProject[]>([]);
  const [loading, setLoading] = useState(true);

  const refreshProjects = useCallback(async () => {
    const fetchedProjects = await listProjects();
    setProjects(fetchedProjects);
    setLoading(false);
  }, []);

  useEffect(() => {
    void refreshProjects();
    const unwatch = projectIndexItem.watch(() => {
      void refreshProjects();
    });
    const handleStorageChange = (
      changes: Record<string, chrome.storage.StorageChange>,
      areaName: string,
    ): void => {
      if (areaName !== 'local') {
        return;
      }

      if (Object.keys(changes).some(isProjectStorageChangeKey)) {
        void refreshProjects();
      }
    };

    browser.storage.onChanged.addListener(handleStorageChange);

    return () => {
      unwatch();
      browser.storage.onChanged.removeListener(handleStorageChange);
    };
  }, [refreshProjects]);

  const openProject = useCallback(async (id: string) => {
    return getProject(id);
  }, []);

  const updateProject = useCallback(
    async (project: SnapdocProject) => {
      await saveProject({
        ...project,
        updatedAt: Date.now(),
      });
      await refreshProjects();
    },
    [refreshProjects],
  );

  const deleteProject = useCallback(async (id: string) => {
    await deleteProjectFromStorage(id);
  }, []);

  const renameProject = useCallback(
    async (id: string, name: string) => {
      const project = await getProject(id);

      if (!project) {
        return;
      }

      await saveProject({
        ...applyProjectRename(project, name),
        status: 'editing',
        updatedAt: Date.now(),
      });
      await refreshProjects();
    },
    [refreshProjects],
  );

  return {
    projects,
    loading,
    openProject,
    updateProject,
    deleteProject,
    renameProject,
    refreshProjects,
  };
}
