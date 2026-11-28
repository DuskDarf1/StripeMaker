/* The Help window (help.html): the StripeMaker User Guide, laid out like a
   macOS user guide: a table of contents with collapsible sections on the left;
   Back, Forward, Home, the guide's title, and Search above the topic page. It
   uses SignalMaker's panels, square buttons, palette, and type. The theme
   follows the StripeMaker window that opened it (the system theme otherwise). */
(() => {
  const TYPE = 'stripemaker-help';
  const isMac = /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent || '');
  const root = document.documentElement;
  const system = window.matchMedia?.('(prefers-color-scheme: dark)');
  let followingApp = false;
  root.dataset.theme = system?.matches ? 'dark' : 'light';
  system?.addEventListener?.('change', () => { if (!followingApp) root.dataset.theme = system.matches ? 'dark' : 'light'; });

  const opener = () => { try { return window.opener && !window.opener.closed ? window.opener : null; } catch { return null; } };
  const sameApp = origin => origin === window.location.origin || (window.location.protocol === 'file:' && origin === 'null');
  const hello = () => { try { opener()?.postMessage({ type: TYPE, kind: 'hello' }, '*'); } catch {} };
  window.addEventListener('message', event => {
    const data = event.data;
    if (!data || data.type !== TYPE || data.kind !== 'theme' || event.source !== opener() || !sameApp(event.origin)) return;
    if (data.theme === 'dark' || data.theme === 'light') { followingApp = true; root.dataset.theme = data.theme; }
  });

  // [[Shift-Mod-Z]] → "Shift-Command-Z" on a Mac, "Ctrl+Shift+Z" elsewhere.
  function keys(text) {
    const parts = text.length > 1 && text.endsWith('-') ? [...text.slice(0, -2).split('-'), '-'] : text.split(/-(?=.)/);
    const mods = parts.slice(0, -1), key = parts.at(-1);
    if (isMac) {
      const name = { Mod: 'Command', Alt: 'Option', Ctrl: 'Control', Shift: 'Shift' };
      const order = ['Ctrl', 'Alt', 'Shift', 'Mod'];
      const all = [...mods, key].filter(p => order.includes(p)).sort((a, b) => order.indexOf(a) - order.indexOf(b)).map(p => name[p]);
      return order.includes(key) ? all.join('-') : [...all, key].join('-');
    }
    const name = { Mod: 'Ctrl', Alt: 'Alt', Ctrl: 'Ctrl', Shift: 'Shift', Delete: 'Backspace' };
    const order = ['Mod', 'Ctrl', 'Alt', 'Shift'];
    return [...mods.sort((a, b) => order.indexOf(a) - order.indexOf(b)), key].map(p => name[p] ?? p).join('+');
  }
  const ICON_LABELS = { add: 'Add' };
  const render = html => html
    .replace(/\[\[(.+?)\]\](?!\])/g, (_, k) => keys(k))
    .replace(/\{icon:([a-z_]+)\}/g, (_, name) => ICON_LABELS[name]
      ? `<span class="material-symbols-outlined helpIcon" role="img" aria-label="${ICON_LABELS[name]}">${name}</span>`
      : `<span class="material-symbols-outlined helpIcon" aria-hidden="true">${name}</span>`);
  const textOf = html => { const div = document.createElement('div'); div.innerHTML = render(html); div.querySelectorAll('.helpIcon').forEach(i => i.remove()); return div.textContent.replace(/\s+/g, ' ').trim(); };

  document.addEventListener('DOMContentLoaded', () => {
    const guide = window.StripeMakerHelp;
    const get = id => document.getElementById(id);
    const tocList = get('helpToc'), article = get('helpArticle'), search = get('helpSearch'), scroller = get('helpScroll');
    const back = get('helpBack'), forward = get('helpForward');
    const entries = [];
    let index = -1;
    const groupOf = new Map();
    const tocButtons = new Map();

    // Table of contents.
    const topicButton = id => {
      const li = document.createElement('li');
      const button = Object.assign(document.createElement('button'), { type: 'button', className: 'helpTocItem', textContent: guide.topics[id].title });
      button.dataset.topic = id;
      button.addEventListener('click', () => go({ topic: id }, { focus: true }));
      tocButtons.set(id, button);
      li.append(button);
      return li;
    };
    for (const entry of guide.toc) {
      if (typeof entry === 'string') { tocList.append(topicButton(entry)); continue; }
      const li = document.createElement('li');
      li.className = 'helpTocGroup';
      const toggle = Object.assign(document.createElement('button'), { type: 'button', className: 'helpTocItem helpTocToggle' });
      toggle.setAttribute('aria-expanded', 'false');
      const chevron = Object.assign(document.createElement('span'), { className: 'material-symbols-outlined helpChevron', textContent: 'chevron_right' });
      chevron.setAttribute('aria-hidden', 'true');
      toggle.append(chevron, document.createTextNode(entry.title));
      const list = Object.assign(document.createElement('ul'), { hidden: true });
      for (const id of entry.topics) { list.append(topicButton(id)); groupOf.set(id, toggle); }
      toggle.addEventListener('click', () => {
        const open = toggle.getAttribute('aria-expanded') !== 'true';
        expand(toggle, open);
        if (open && !entry.topics.includes(current()?.topic)) go({ topic: entry.topics[0] }, { focus: false });
      });
      li.append(toggle, list);
      tocList.append(li);
    }
    function expand(toggle, open) {
      toggle.setAttribute('aria-expanded', String(open));
      toggle.nextElementSibling.hidden = !open;
    }

    const current = () => entries[index];
    function show(entry, { focus = false } = {}) {
      article.replaceChildren();
      tocButtons.forEach(button => { button.classList.remove('active'); button.removeAttribute('aria-current'); });
      if (entry.search != null) showSearch(entry.search);
      else showTopic(guide.topics[entry.topic] ?? guide.topics[guide.home]);
      back.disabled = index <= 0;
      forward.disabled = index >= entries.length - 1;
      scroller.scrollTop = 0;
      if (focus) get('helpTopicTitle')?.focus({ preventScroll: true });
    }
    function showTopic(topic) {
      const title = Object.assign(document.createElement('h1'), { id: 'helpTopicTitle', className: 'helpTopicTitle', tabIndex: -1, textContent: topic.title });
      const body = document.createElement('div');
      body.className = 'helpBody';
      body.innerHTML = render(topic.html);
      article.append(title, body);
      if (topic.see.length) {
        const see = document.createElement('section');
        see.className = 'helpSeeAlso';
        see.setAttribute('aria-labelledby', 'helpSeeAlsoTitle');
        const heading = Object.assign(document.createElement('h2'), { id: 'helpSeeAlsoTitle', textContent: 'See also' });
        const list = document.createElement('ul');
        for (const id of topic.see) {
          const a = Object.assign(document.createElement('a'), { href: `#${id}`, textContent: guide.topics[id].title });
          const li = document.createElement('li'); li.append(a); list.append(li);
        }
        see.append(heading, list);
        article.append(see);
      }
      const button = tocButtons.get(topic.id);
      if (button) {
        button.classList.add('active');
        button.setAttribute('aria-current', 'page');
        const group = groupOf.get(topic.id);
        if (group) expand(group, true);
        button.scrollIntoView?.({ block: 'nearest' });
      }
      document.title = `${topic.title} – ${guide.title}`;
      if (location.hash.slice(1) !== topic.id) history.replaceState(null, '', `#${topic.id}`);
    }
    function showSearch(query) {
      const words = query.toLowerCase().split(/\s+/).filter(Boolean);
      const title = Object.assign(document.createElement('h1'), { id: 'helpTopicTitle', className: 'helpTopicTitle', tabIndex: -1, textContent: 'Search results' });
      article.append(title);
      const results = Object.values(guide.topics).map(topic => {
        const text = textOf(topic.html), haystack = `${topic.title} ${text}`.toLowerCase();
        if (!words.every(word => haystack.includes(word))) return null;
        const score = words.reduce((sum, word) => sum + (topic.title.toLowerCase().includes(word) ? 10 : 0) + haystack.split(word).length - 1, 0);
        const sentence = text.split(/(?<=[.!?])\s+/).find(s => words.some(word => s.toLowerCase().includes(word))) ?? text;
        return { topic, score, snippet: sentence.length > 160 ? `${sentence.slice(0, 157)}…` : sentence };
      }).filter(Boolean).sort((a, b) => b.score - a.score);
      if (!results.length) {
        article.append(Object.assign(document.createElement('p'), { textContent: `No results for “${query}”. Check the spelling, or try a different word.` }));
      } else {
        const list = document.createElement('ul');
        list.className = 'helpResults';
        for (const { topic, snippet } of results) {
          const li = document.createElement('li');
          const a = Object.assign(document.createElement('a'), { href: `#${topic.id}`, textContent: topic.title });
          li.append(a, Object.assign(document.createElement('p'), { textContent: snippet }));
          list.append(li);
        }
        article.append(list);
      }
      document.title = `Search – ${guide.title}`;
    }

    // History: Back and Forward step through the topics you've visited.
    function go(entry, options = {}) {
      const now = current();
      if (now && (entry.topic ? now.topic === entry.topic : now.search === entry.search)) { show(now, options); return; }
      if (entry.search != null && now?.search != null) entries[index] = entry;
      else { entries.splice(index + 1); entries.push(entry); index = entries.length - 1; }
      if (entry.topic && search.value) search.value = '';
      show(entry, options);
    }
    function step(delta) {
      const next = index + delta;
      if (next < 0 || next >= entries.length) return;
      index = next;
      search.value = current().search ?? '';
      show(current(), { focus: true });
    }
    back.addEventListener('click', () => step(-1));
    forward.addEventListener('click', () => step(1));
    get('helpHome').addEventListener('click', () => go({ topic: guide.home }, { focus: true }));

    article.addEventListener('click', event => {
      const link = event.target.closest('a[href^="#"]');
      if (!link || !guide.topics[link.hash.slice(1)]) return;
      event.preventDefault();
      go({ topic: link.hash.slice(1) }, { focus: true });
    });
    window.addEventListener('hashchange', () => {
      const id = location.hash.slice(1);
      if (guide.topics[id] && current()?.topic !== id) go({ topic: id });
    });

    search.addEventListener('input', () => {
      const query = search.value.trim();
      if (query) go({ search: query });
      else if (current()?.search != null) step(-1);
    });
    search.addEventListener('keydown', event => {
      if (event.key === 'Escape' && search.value) { event.preventDefault(); search.value = ''; if (current()?.search != null) step(-1); }
      if (event.key === 'Enter') { event.preventDefault(); article.querySelector('.helpResults a')?.focus(); }
    });
    document.addEventListener('keydown', event => {
      const mod = isMac ? event.metaKey : event.ctrlKey;
      if (mod && event.key.toLowerCase() === 'f') { event.preventDefault(); search.focus(); search.select(); }
      else if ((mod && event.key === '[') || (event.altKey && event.key === 'ArrowLeft')) { event.preventDefault(); step(-1); }
      else if ((mod && event.key === ']') || (event.altKey && event.key === 'ArrowRight')) { event.preventDefault(); step(1); }
    });

    const start = location.hash.slice(1);
    go({ topic: guide.topics[start] ? start : guide.home });
    hello();
    window.addEventListener('focus', hello);
  });
})();
