const S = require('../src/engine.js'), C = require('./cases.js');
let bad = 0;
for (const name of ['dev','holdout','holdout2']) {
  let hide = 0, hideOk = 0, keep = 0, keepOk = 0, caseOk = 0;
  C[name].forEach(([t, h, k, lv]) => {
    const a = S.analyze(t, { level: lv || 2 }), m = S.mask(t, a.spans), e = [];
    h.forEach(x => { hide++; m.text.includes(x) ? e.push('LEAK ' + x) : hideOk++; });
    k.forEach(x => { keep++; m.text.includes(x) ? keepOk++ : e.push('OVER ' + x); });
    const r = S.restore(m.text, m.map); if (S.nkey(r.text) !== S.nkey(t)) e.push('RESTORE ' + r.text);
    if (e.length) console.log(`[${name}] ${t}\n   -> ${m.text}\n   ${e.join(' | ')}`); else caseOk++;
  });
  console.log(`${name}: cases ${caseOk}/${C[name].length}, hidden ${hideOk}/${hide}, kept ${keepOk}/${keep}`);
  if (caseOk < C[name].length) bad++;
}
// ---- token handling ----
let p = 0, f = 0; const ok = (n, c) => { c ? p++ : (f++, console.log('FAIL', n)); };
const t = 'اتصل بالسيد كرار حيدر على 07701234567 بخصوص العقد رقم 45/2026. كرار ينتظر.', a = S.analyze(t), m = S.mask(t, a.spans);
const tk = c => m.map.find(x => x.c === c).t;
ok('same person first name hidden', !m.text.includes('كرار'));
ok('plain', S.restore(m.text, m.map).text === t);
ok('spaces', S.restore('سلام [شخص 1]', m.map).text.includes('كرار حيدر'));
ok('arabic digits', S.restore('سلام [شخص_١]', m.map).text.includes('كرار حيدر'));
ok('bold', S.restore('**[هاتف_1]**', m.map).text === '**07701234567**');
ok('no brackets', S.restore('رقم هاتف_1 فقط', m.map).text === 'رقم 07701234567 فقط');
ok('escaped', S.restore('[هاتف\\_1]', m.map).text === '07701234567');
ok('unknown', S.restore('[شخص_9]', m.map).unknown.length === 1);
ok('missing', S.restore('لا شيء', m.map).missing.length === m.map.length);
ok('no [x_1] in [x_11]', S.restore('[هاتف_11]', m.map).text === '[هاتف_11]');
const en = S.mask('Call 07701234567', S.analyze('Call 07701234567').spans);
ok('english', en.text === 'Call [PHONE_1]' && S.restore('call [phone_1]', en.map).text === 'call 07701234567');
const pre = '[هاتف_1] و 07701234567', q = S.mask(pre, S.analyze(pre).spans); ok('no collision', q.text === '[هاتف_1] و [هاتف_2]');
const inj = S.restore('[سر_1] [سر_2]', [{ t: '[سر_1]', v: '[سر_2]', c: 'secret' }, { t: '[سر_2]', v: 'x', c: 'secret' }]); ok('single pass', inj.text === '[سر_2] x');
ok('dict', !S.mask('مشروع الفجر وبالفجر', S.analyze('مشروع الفجر وبالفجر', { dict: [{ t: 'الفجر', c: 'custom' }] }).spans).text.includes('مشروع الفجر'));
ok('allow', S.mask('اتصل 07701234567', S.analyze('اتصل 07701234567', { allow: ['07701234567'] }).spans).count === 0);
ok('off', S.mask('اتصل 07701234567', S.analyze('اتصل 07701234567', { cats: { phone: false, num: false } }).spans).count === 0);
ok('mark', S.analyze('سري للغاية\nنص').mark && S.analyze('م/ تقرير\nسري\nنص').mark && !S.analyze('الرقم السري للبطاقة').mark);
ok('zero width', !/123/.test(S.mask('0770\u200b123\u200b4567', S.analyze('0770\u200b123\u200b4567').spans).text));
ok('diacritics', !S.mask('السيد مُحَمَّد عَلِيّ', S.analyze('السيد مُحَمَّد عَلِيّ').spans).text.includes('حَمَّد'));
ok('black', S.mask(t, a.spans, { mode: 'black' }).map.length === 0);
const big = (t + '\n').repeat(2500), t0 = Date.now(); S.mask(big, S.analyze(big).spans); const ms = Date.now() - t0; ok('speed ' + ms, ms < 4000);
console.log(`tokens: ${p}/${p + f}; ${Math.round(big.length / 1000)}k chars in ${ms} ms`);
process.exit(bad || f ? 1 : 0);
