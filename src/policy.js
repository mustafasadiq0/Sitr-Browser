/* One decision for a text: what was found, how serious it is, and which ways forward exist. */
(function (root) {
  'use strict';
  var DEFAULTS = { enabled: true, level: 2, context: true, allowOverride: true, files: true, maskTerms: [], blockTerms: [], allowTerms: [], locked: false };
  var CONTEXT_P = 0.8, CONTEXT_MIN_WORDS = 8;
  var HARD = { secret: 1, bank: 1 };
  function settings(local, managed) {
    var c = Object.assign({}, DEFAULTS, local || {}), m = managed || {};
    Object.keys(m).forEach(function (k) {
      if (!(k in DEFAULTS)) return;
      c[k] = /^(?:mask|block)Terms$/.test(k) ? (m[k] || []).concat((local || {})[k] || []) : m[k];
    });
    if (c.locked) { c.enabled = true; c.allowTerms = []; }
    c.level = Math.min(3, Math.max(1, +c.level || 2));
    return c;
  }
  function words(t) { return (t.match(/[\p{L}\p{N}]+/gu) || []).length; }
  function hasTerm(text, terms) {
    var t = ' ' + Scorpion.norm(text).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ') + ' ';
    return terms.find(function (w) {
      var k = Scorpion.norm(w).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
      return k && new RegExp(' (?:[وبلفك]{0,2}(?:ال)?)?' + k + ' ', 'u').test(t);
    });
  }
  /* action: 'allow' | 'note' (badge only) | 'stop' (ask) | 'block' (no way to send) */
  function check(text, cfg) {
    var r = { spans: [], stamp: null, context: null, term: null, action: 'allow', canMask: false, canOverride: false, level: 'public' };
    if (!text || !text.trim()) return r;
    var a = Sitr.analyze(text, {
      level: cfg.level, allow: cfg.allowTerms,
      dict: cfg.maskTerms.map(function (t) { return { t: t, c: 'custom' }; })
    });
    r.spans = a.spans.filter(function (s) { return s.hide; });
    r.stamp = Scorpion.stamp(text);
    r.term = hasTerm(text, cfg.blockTerms) || null;
    if (cfg.context && words(text) >= CONTEXT_MIN_WORDS) {
      var c = Scorpion.classify(text), p = c ? c.probs[2] + c.probs[3] : 0;
      if (p >= CONTEXT_P) r.context = { p: p };
    }
    var serious = r.spans.filter(function (s) { return Sitr.CATS[s.cat].sev >= 2; });
    var hard = r.spans.some(function (s) { return HARD[s.cat]; });
    var top = r.term || r.stamp && r.stamp.level === 'top_secret';
    if (top) r.level = 'top_secret';
    else if (r.stamp && r.stamp.level === 'confidential' || hard || r.context || r.spans.some(function (s) { return s.cat === 'id'; })) r.level = 'confidential';
    else if (r.stamp || r.spans.length) r.level = 'internal';
    if (top) r.action = 'block';
    else if (serious.length || r.context || r.stamp) r.action = 'stop';
    else if (r.spans.length) r.action = 'note';
    r.canMask = !top && r.spans.length > 0;
    r.canOverride = r.action === 'stop' && !hard && cfg.allowOverride;
    r.hard = hard;
    return r;
  }
  function summary(spans) {
    var n = {}, order = [];
    spans.forEach(function (s) { if (!n[s.cat]) { n[s.cat] = []; order.push(s.cat); } if (n[s.cat].indexOf(s.v) < 0) n[s.cat].push(s.v); });
    return order.sort(function (a, b) { return Sitr.CATS[b].sev - Sitr.CATS[a].sev; }).map(function (c) { return { cat: c, name: Sitr.CATS[c].name, sev: Sitr.CATS[c].sev, values: n[c] }; });
  }
  root.SitrPolicy = { DEFAULTS: DEFAULTS, settings: settings, check: check, summary: summary };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.SitrPolicy;
})(typeof window !== 'undefined' ? window : globalThis);
