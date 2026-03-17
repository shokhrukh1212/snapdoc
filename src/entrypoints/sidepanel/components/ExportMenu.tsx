import { downloadMarkdown } from '../../../lib/markdown-exporter';
import type { SnapdocProject } from '../../../types/step';

interface ExportMenuProps {
  project: SnapdocProject;
}

export function ExportMenu({ project }: ExportMenuProps) {
  return (
    <details className="group relative">
      <summary className="list-none rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm font-medium text-gray-700 transition hover:bg-gray-50">
        Export
      </summary>

      <div className="absolute top-11 right-0 z-10 min-w-44 rounded-2xl border border-gray-200 bg-white p-2 shadow-lg">
        <button
          type="button"
          onClick={() => {
            downloadMarkdown(project);
          }}
          className="w-full rounded-xl px-3 py-2 text-left text-sm text-gray-800 transition hover:bg-gray-100"
        >
          Markdown (.md)
        </button>
        <button
          type="button"
          disabled
          className="w-full rounded-xl px-3 py-2 text-left text-sm text-gray-400"
        >
          Notion (Coming soon)
        </button>
      </div>
    </details>
  );
}
