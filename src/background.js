/* Keeps the token table of each tab in memory only (storage.session) and counts events without any text. */
'use strict';
const K = id => 'vault_' + id;
let chain = Promise.resolve();
const today = () => new Date().toLocaleDateString('en-CA');
async function handle(m, tab) {
  if (m.t === 'vault.get') return tab ? (await chrome.storage.session.get(K(tab)))[K(tab)] || [] : [];
  if (m.t === 'vault.add' && tab) {
    const v = (await chrome.storage.session.get(K(tab)))[K(tab)] || [];
    for (const x of m.items) if (!v.some(y => y.t === x.t)) v.push(x);
    await chrome.storage.session.set({ [K(tab)]: v.slice(-1000) });
    return true;
  }
  if (m.t === 'count') {
    const { stats = {} } = await chrome.storage.local.get('stats'), d = stats[today()] ||= {};
    for (const k in m.n) d[k] = (d[k] || 0) + m.n[k];
    for (const k of Object.keys(stats).sort().slice(0, -90)) delete stats[k];
    await chrome.storage.local.set({ stats });
    return true;
  }
}
chrome.runtime.onMessage.addListener((m, s, reply) => {
  if (s.id !== chrome.runtime.id) return;
  const tab = s.tab?.id ?? m.tab;
  chain = chain.then(() => handle(m, tab)).then(reply, () => reply(null));
  return true;
});
chrome.tabs.onRemoved.addListener(id => chrome.storage.session.remove(K(id)));
