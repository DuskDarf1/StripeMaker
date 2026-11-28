/* Help: the toolbar's last button (and the ? shortcut) opens help.html, the
   StripeMaker User Guide, in its own window so it can stay beside the drawing.
   The windows talk only by postMessage (file:// pages can't reach into each
   other), and only to keep the guide's light/dark theme matching this one. */
(() => {
  const app = window.StripeMaker ??= {};
  const TYPE = 'stripemaker-help';
  let helpWindow = null;
  const theme = () => document.documentElement.dataset.theme;
  const sameApp = origin => origin === window.location.origin || (window.location.protocol === 'file:' && origin === 'null');
  const post = target => { try { target?.postMessage({ type: TYPE, kind: 'theme', theme: theme() }, '*'); } catch {} };

  window.addEventListener('message', event => {
    const data = event.data;
    if (!data || data.type !== TYPE || data.kind !== 'hello' || !event.source || !sameApp(event.origin)) return;
    helpWindow = event.source;
    post(helpWindow);
  });
  new MutationObserver(() => { if (helpWindow && !helpWindow.closed) post(helpWindow); })
    .observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  function openHelp() {
    if (helpWindow && !helpWindow.closed) { helpWindow.focus(); return helpWindow; }
    const width = Math.min(1000, screen.availWidth - 40), height = Math.min(720, screen.availHeight - 60);
    const left = Math.max(0, (window.screenX ?? 0) + (window.outerWidth ?? width) - width - 24), top = Math.max(0, (window.screenY ?? 0) + 48);
    helpWindow = window.open('help.html', 'StripeMakerHelp', `popup=yes,width=${width},height=${height},left=${left},top=${top}`);
    helpWindow?.focus();
    if (!helpWindow) { const status = document.getElementById('actionStatus'); if (status) status.textContent = 'Allow pop-ups for StripeMaker to open Help.'; }
    return helpWindow;
  }

  document.addEventListener('DOMContentLoaded', () => document.getElementById('helpButton')?.addEventListener('click', openHelp));
  app.help = { open: openHelp };
})();
