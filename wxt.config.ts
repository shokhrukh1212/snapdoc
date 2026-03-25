import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'wxt';

export default defineConfig({
  srcDir: 'src',
  publicDir: '../public',
  modules: ['@wxt-dev/module-react'],
  manifest: {
    name: 'Snapdoc',
    description:
      'Capture browser workflows and generate step-by-step documentation',
    version: '0.1.0',
    icons: {
      '16': 'icons/icon-16.png',
      '32': 'icons/icon-32.png',
      '48': 'icons/icon-48.png',
      '128': 'icons/icon-128.png',
    },
    host_permissions: [
      'https://api.anthropic.com/*',
      'https://api.notion.com/*',
    ],
    optional_host_permissions: ['<all_urls>', 'http://*/*', 'https://*/*'],
    permissions: [
      'activeTab',
      'downloads',
      'storage',
      'unlimitedStorage',
      'tabs',
      'sidePanel',
      'offscreen',
      'identity',
      'scripting',
    ],
    action: {
      default_title: 'Snapdoc',
      default_icon: {
        '16': 'icons/icon-16.png',
        '32': 'icons/icon-32.png',
      },
    },
  },
  vite: () => {
    const tailwindPlugins = tailwindcss() as unknown as [];

    return {
      plugins: [...tailwindPlugins],
    };
  },
});
