import { useCallback, useEffect, useState } from 'react';
import {
  deleteProject as deleteProjectFromStorage,
  getProject,
  listProjects,
  projectIndexItem,
  saveProject,
} from '../../../lib/storage';
import type { SnapdocProject } from '../../../types/step';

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

    return unwatch;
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
        ...project,
        name,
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
