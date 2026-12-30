'use strict';
const $ = i => document.getElementById(i), T = ['maskTerms', 'blockTerms', 'allowTerms'], C = ['context', 'files', 'allowOverride'];
const NAMES = { stings: 'مرات التنبيه', masked: 'قيم أُخفيت', overrides: 'مرات المتابعة رغم التنبيه', pauses: 'مرات الإيقاف المؤقت' };
const label = k => NAMES[k] || (Sitr.CATS[k.slice(2)] ? 'منها: ' + Sitr.CATS[k.slice(2)].name : k);
let stats = {};
async function load() {
  const x = await chrome.storage.local.get(['cfg', 'stats']); let man = {}; try { man = await chrome.storage.managed.get(); } catch {}
  const c = SitrPolicy.settings(x.cfg, man); stats = x.stats || {};
  document.querySelector(`[name=level][value="${c.level}"]`).checked = true;
  C.forEach(k => $(k).checked = c[k]); T.forEach(k => $(k).value = (x.cfg?.[k] || []).join('\n'));
  if (c.locked) { $('locked').hidden = false; document.querySelectorAll('input,textarea,#save,#wipe').forEach(e => e.disabled = true); }
  const sum = {}; Object.values(stats).forEach(d => Object.entries(d).forEach(([k, v]) => sum[k] = (sum[k] || 0) + v));
  const keys = [...Object.keys(NAMES), ...Object.keys(sum).filter(k => !NAMES[k]).sort((a, b) => sum[b] - sum[a])];
  $('stats').replaceChildren(...keys.map(k => { const r = document.createElement('tr'); [label(k), sum[k] || 0].forEach(v => r.insertCell().textContent = v); return r; }));
}
$('save').onclick = async () => {
  const { cfg = {} } = await chrome.storage.local.get('cfg');
  cfg.level = +document.querySelector('[name=level]:checked').value; C.forEach(k => cfg[k] = $(k).checked);
  T.forEach(k => cfg[k] = [...new Set($(k).value.split('\n').map(s => s.trim()).filter(Boolean))]);
  await chrome.storage.local.set({ cfg }); $('ok').textContent = 'حُفظت الإعدادات'; setTimeout(() => $('ok').textContent = '', 2500);
};
$('csv').onclick = () => {
  const rows = [['date', 'item', 'count']]; Object.keys(stats).sort().forEach(d => Object.entries(stats[d]).forEach(([k, v]) => rows.push([d, label(k), v])));
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + rows.map(r => r.join(',')).join('\r\n')], { type: 'text/csv' })); a.download = 'sitr-stats.csv'; a.click();
};
$('wipe').onclick = async () => { if (confirm('تصفير كل الإحصاءات؟')) { await chrome.storage.local.remove('stats'); load(); } };
load();
