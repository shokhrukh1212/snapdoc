export default defineBackground(() => {
  void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
  console.log('Snapdoc service worker initialized');
});
