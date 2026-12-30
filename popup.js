'use strict';
const $ = i => document.getElementById(i); let cfg, st = {}, tab, vault = [];
const send = m => chrome.runtime.sendMessage({ ...m, tab });
async function load() {
  st = await chrome.storage.local.get(['cfg', 'pausedUntil']); let man = {}; try { man = await chrome.storage.managed.get(); } catch {}
  cfg = SitrPolicy.settings(st.cfg, man); const off = !cfg.enabled || !cfg.locked && st.pausedUntil > Date.now();
  $('state').textContent = off ? 'متوقف مؤقتاً' : 'يعمل';
  $('power').textContent = off ? 'شغّل' : 'أوقف 10 د'; $('power').hidden = cfg.locked; $('power').dataset.off = off ? 1 : '';
}
$('power').onclick = async () => {
  if ($('power').dataset.off) await chrome.storage.local.set({ pausedUntil: 1, cfg: { ...(st.cfg || {}), enabled: true } });
  else { await chrome.storage.local.set({ pausedUntil: Date.now() + 6e5 }); send({ t: 'count', n: { pauses: 1 } }); }
  load();
};
function show(text, w) { $('out').hidden = $('copy').hidden = !text; $('out').textContent = text; $('warn').hidden = !w; $('warn').textContent = w || ''; }
$('mask').onclick = async () => {
  const t = $('t').value; if (!t.trim()) return;
  const r = SitrPolicy.check(t, cfg);
  if (r.action === 'block') return show('', 'لسعة العقرب: النص مصنّف أو فيه عبارة ممنوعة. لا يجوز إدخاله في أداة عامة، والإخفاء لا يكفي.');
  const m = Sitr.mask(t, r.spans, { vault }), items = m.map.map(x => ({ t: x.t, c: x.c, v: x.c === 'secret' ? '' : x.v }));
  vault.push(...items); if (items.length) { await send({ t: 'vault.add', items }); const n = { masked: m.count }; r.spans.forEach(s => n['c_' + s.cat] = (n['c_' + s.cat] || 0) + 1); send({ t: 'count', n }); }
  show(m.text, r.context || r.stamp ? 'قد يكون المحتوى نفسه سرياً حتى بعد إخفاء القيم. راجعه قبل مشاركته.' : m.count ? '' : 'لم تظهر بيانات حساسة معروفة. راجع النص بنفسك أيضاً.');
};
$('rest').onclick = () => { const r = Sitr.restore($('t').value, vault.filter(x => x.v)); show(r.text, r.count ? '' : 'لا توجد رموز معروفة من هذا التبويب في النص.'); };
$('copy').onclick = async () => { await navigator.clipboard.writeText($('out').textContent); $('copy').textContent = 'نُسخ'; setTimeout(() => $('copy').textContent = 'نسخ الناتج', 1500); };
$('opts').onclick = () => chrome.runtime.openOptionsPage();
(async () => { [{ id: tab } = {}] = await chrome.tabs.query({ active: true, currentWindow: true }); vault = await send({ t: 'vault.get' }) || []; load(); })();
