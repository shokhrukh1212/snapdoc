import { TRUST_COPY_LINES } from '../../../lib/trust-copy';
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
          <h2 className="text-lg font-semibold text-gray-900">
            Privacy & Permissions
          </h2>
          <div className="mt-3 space-y-2 text-sm leading-6 text-gray-600">
            {TRUST_COPY_LINES.map((line) => (
              <p key={line}>{line}</p>
            ))}
            <p className="pt-2">
              activeTab and tab access let Snapdoc capture the visible page you chose.
            </p>
            <p>Storage keeps your guides, screenshots, and settings on this browser.</p>
            <p>Screenshot capture runs only while a guide is active.</p>
            <p>Notion auth is used only when you connect Notion and export a guide.</p>
            <p>AI captions send step metadata to your configured AI service when you use captions.</p>
          </div>
        </section>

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
