import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'wxt';

export default defineConfig({
  srcDir: 'src',
  modules: ['@wxt-dev/module-react'],
  manifest: {
    name: 'Snapdoc',
    description:
      'Capture browser workflows and generate step-by-step documentation',
    version: '0.1.0',
    host_permissions: ['<all_urls>'],
    permissions: [
      'activeTab',
      'storage',
      'unlimitedStorage',
      'tabs',
      'sidePanel',
      'offscreen',
      'identity',
      'scripting',
    ],
    action: {},
  },
  vite: () => {
    const tailwindPlugins = tailwindcss() as unknown as [];

    return {
      plugins: [...tailwindPlugins],
    };
  },
});
