/* Scorpion (العقرب) rules and linear sensitivity classifier, ported from Python (Apache-2.0) to run in the browser.
 * Source: github.com/nawaralseelawi/scorpion : normalize.py, features.py, linear.py, policies/default.yaml */
(function (root) {
  'use strict';
  var LEVELS = ['public', 'internal', 'confidential', 'top_secret'];
  var LEVEL_AR = { public: 'عام', internal: 'داخلي', confidential: 'سري', top_secret: 'سري للغاية' };
  var SUB = { 'أ': 'ا', 'إ': 'ا', 'آ': 'ا', 'ٱ': 'ا', 'ى': 'ي', 'ة': 'ه' };
  var A = 'аеорсхуіјѕԁАВЕКМНОРСТХοανιρΑΒΕΙΚΜΝΟΡΤΧΖ', B = 'aeopcxyijsdABEKMHOPCTXoavipABEIKMNOPTXZ';
  for (var i = 0; i < A.length; i++) SUB[A[i]] = B[i];
  for (i = 0; i < 10; i++) { SUB[String.fromCharCode(0x660 + i)] = '' + i; SUB[String.fromCharCode(0x6F0 + i)] = '' + i; }
  var DROP = /[\u064B-\u065F\u0670\u0640\u200B-\u200F\u202A-\u202E\u2060\uFEFF]/;
  function norm(t) {
    var o = '';
    for (var ch of t) {
      if (DROP.test(ch)) continue;
      ch = SUB[ch] || ch;
      var f = ch.normalize('NFKC');
      o += Array.from(f).length === 1 ? f : ch;
    }
    return o;
  }
  function tokens(t) { return norm(t).toLowerCase().replace(/\p{Nd}+/gu, '0').match(/[\p{L}\p{N}_]+/gu) || []; }

  var TAB = new Uint32Array(256);
  for (i = 0; i < 256; i++) { var c = i; for (var k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; TAB[i] = c >>> 0; }
  var enc = new TextEncoder();
  function crc(s) { var b = enc.encode(s), c = 0xFFFFFFFF; for (var i = 0; i < b.length; i++) c = TAB[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }

  var W = null, M = null;
  function load() {
    if (W) return true;
    M = root.SitrModel; if (!M) return false;
    var s = atob(M.b64), u = new Uint8Array(s.length);
    for (var i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
    W = new Int16Array(u.buffer); M.b64 = null;
    return true;
  }
  // Returns {level, p: cumulative probability, probs} or null when there is too little text.
  function classify(text) {
    var tk = tokens(text.length > 20000 ? text.slice(0, 20000) : text);
    if (tk.length < 3 || !load()) return null;
    var cnt = new Map(), dim = M.dim;
    function bump(k) { var h = crc(k) % dim; cnt.set(h, (cnt.get(h) || 0) + 1); }
    tk.forEach(function (t, i) {
      bump('w:' + t);
      var p = Array.from('<' + t + '>');
      for (var n = 3; n < 6; n++) for (var j = 0; j + n <= p.length; j++) bump('c:' + p.slice(j, j + n).join(''));
      if (i) bump('b:' + tk[i - 1] + '_' + t);
    });
    var sq = 0; cnt.forEach(function (v, k) { v = 1 + Math.log(v); cnt.set(k, v); sq += v * v; });
    var z = M.intercept.slice(), nn = M.scale / Math.sqrt(sq);
    cnt.forEach(function (v, k) { for (var l = 0; l < 4; l++) z[l] += W[l * dim + k] * v * nn; });
    var mx = Math.max.apply(null, z), e = z.map(function (x) { return Math.exp(x - mx); }), sum = e.reduce(function (a, b) { return a + b; });
    var pr = e.map(function (x) { return x / sum; }), cum = 0;
    for (var l = 3; l > 0; l--) { cum += pr[l]; if (cum >= 0.5) return { level: LEVELS[l], p: cum, probs: pr }; }
    return { level: 'public', p: pr[0], probs: pr };
  }

  // ---------- explicit classification stamps (only in stamp-like positions) ----------
  var STAMPS = {
    top_secret: ['سري للغاية', 'سري جدا', 'top secret'],
    confidential: ['سري', 'سرية', 'سري وشخصي', 'سري وعاجل', 'secret', 'confidential', 'strictly confidential'],
    internal: ['للاستخدام الداخلي', 'للاستخدام الداخلي فقط', 'للاستخدام الرسمي فقط', 'داخلي', 'خاص بمنتسبي الشركة', 'internal use only', 'for official use only']
  };
  var ANY = { confidential: ['is confidential', 'is strictly confidential', 'هذا الكتاب سري', 'هذه الوثيقة سرية', 'هذا المستند سري'] };
  function esc(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  function alt(a) { return a.map(function (p) { return esc(norm(p)); }).sort(function (a, b) { return b.length - a.length; }).join('|'); }
  var L = '(?![\\p{L}\\p{N}_])', RX = {};
  Object.keys(STAMPS).forEach(function (lv) {
    var a = alt(STAMPS[lv]);
    RX[lv] = [
      new RegExp('(?:^|\\n)[ \\t]*[«"(\\[*/\\-–—]*[ \\t]*(' + a + ')[ \\t]*[»")\\]*/\\-–—.:!]*[ \\t]*(?=\\n|$)', 'iu'),
      new RegExp('(?:(?:درجه )?(?:ال)?(?:تصنيف|سريه|كتمان)(?: (?:ال)?(?:وثيقه|امني))?|classification)[ \\t]*[:：\\-][ \\t]*(' + a + ')' + L, 'iu')
    ];
    if (ANY[lv]) RX[lv].push(new RegExp('(?<![\\p{L}\\p{N}_])(' + alt(ANY[lv]) + ')' + L, 'iu'));
  });
  var SHOW = {}; [STAMPS, ANY].forEach(function (g) { Object.keys(g).forEach(function (l) { g[l].forEach(function (p) { SHOW[norm(p)] = p; }); }); });
  function stamp(text) {
    var t = norm(text);
    for (var i = 3; i > 0; i--) for (var r of RX[LEVELS[i]]) { var m = r.exec(t); if (m) return { level: LEVELS[i], text: SHOW[m[1].toLowerCase()] || m[1] }; }
    return null;
  }
  root.Scorpion = { LEVELS: LEVELS, LEVEL_AR: LEVEL_AR, norm: norm, classify: classify, stamp: stamp, rank: function (l) { return LEVELS.indexOf(l); } };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.Scorpion;
})(typeof window !== 'undefined' ? window : globalThis);
