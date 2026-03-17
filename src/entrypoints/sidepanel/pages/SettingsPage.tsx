import { ApiKeySetup } from '../components/ApiKeySetup';
import { NavHeader } from '../components/NavHeader';
import { NotionAuthButton } from '../components/NotionAuthButton';

export function SettingsPage() {
  const manifest = browser.runtime.getManifest();

  return (
    <div className="flex min-h-screen flex-col bg-gray-50">
      <NavHeader title="Settings" showBack />

      <div className="flex-1 space-y-4 p-4">
        <ApiKeySetup />
        <NotionAuthButton />

        <section className="rounded-3xl bg-white p-5 shadow-sm ring-1 ring-gray-200">
          <h2 className="text-lg font-semibold text-gray-900">Extension Info</h2>
          <div className="mt-3 space-y-2 text-sm leading-6 text-gray-600">
            <p>Version: {manifest.version}</p>
            <p>Snapdoc captures browser workflows and turns them into step-by-step guides.</p>
          </div>
        </section>
      </div>
    </div>
  );
}
