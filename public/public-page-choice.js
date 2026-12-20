// Only use with manual Web Analytics installation. Auto-injection bypasses this choice.
(() => {
  'use strict';
  const host = 'amovingservice.com';
  const key = 'public-page-count-v1';
  const allowed = new Set(["/", "/contact", "/services", "/about"]);
  const w3 = host === 'w3develops.org';
  const eligible = () => location.protocol === 'https:' &&
    [host, 'www.' + host].includes(location.hostname) &&
    allowed.has(location.pathname) && !location.search && !location.hash &&
    navigator.globalPrivacyControl !== true && navigator.doNotTrack !== '1';
  if (window.top !== window || !eligible() || document.getElementById('public-page-choice')) return;
  const read = name => { try { return localStorage.getItem(name); } catch { return null; } };
  const optedIn = () => read(key) === 'allow' && (!w3 || read('w3-consent-analytics') === 'granted');
  let running = false;
  function sync() {
    if (running && !optedIn()) { location.reload(); return; }
    if (running || !eligible() || !optedIn() || document.querySelector('script[data-cf-beacon]')) return;
    // Avoid forwarding a private referring path or a URL with parameters.
    if (document.referrer) {
      const prior = new URL(document.referrer);
      if (prior.search || prior.hash || prior.pathname !== '/') return;
    }
    const tag = document.createElement('script');
    tag.src = 'https://static.cloudflareinsights.com/beacon.min.js';
    tag.referrerPolicy = 'no-referrer';
    tag.setAttribute('data-cf-beacon', JSON.stringify({ token: '6e1dc7ea931c4d618b1fc107abfd5b32', spa: false }));
    running = true;
    document.head.append(tag);
  }
  window.addEventListener('storage', e => {
    if (!e.key || e.key === key || e.key === 'w3-consent-analytics') sync();
  });
  if (w3) {
    window.addEventListener('w3-consent-change', sync);
  } else {
    const panel = document.createElement('details');
    panel.id = 'public-page-choice';
    panel.open = read(key) === null;
    const heading = document.createElement('summary');
    const description = document.createElement('p');
    description.textContent = 'Allow Cloudflare Web Analytics to count visits on selected public pages? It receives the page address, referrer and browser performance data. This is optional. This browser stores your choice. You can change it here.';
    panel.append(heading, description);
    function update() {
      heading.textContent = 'Analytics settings · ' + (optedIn() ? 'allowed' : 'off');
    }
    for (const [label, value] of [['Keep off', 'deny'], ['Allow analytics', 'allow']]) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      button.addEventListener('click', () => {
        try { localStorage.setItem(key, value); } catch {
          description.textContent = 'Unable to save your choice. Analytics stays off.';
          if (running) location.reload();
          return;
        }
        panel.open = false;
        update();
        heading.focus();
        sync();
      });
      panel.append(button);
    }
    update();
    window.addEventListener('storage', update);
    document.body.append(panel);
  }
  sync();
})();
