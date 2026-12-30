/* Sitr for Browser: stops a message before the page sees the send, shows what was found, and masks it on request.
 * It never presses send itself and makes no network requests. */
(function () {
  'use strict';
  if (window.top !== window) return;
  var cfg = SitrPolicy.settings(), vault = [], pausedUntil = 0, approved = new Set(), okFiles = new Set(), bypass = false, lastEd = null;

  // ---------- settings and messaging ----------
  var local = {}, managed = {};
  function apply() { cfg = SitrPolicy.settings(local.cfg, managed); pausedUntil = cfg.locked ? 0 : +local.pausedUntil || 0; badge(); }
  function msg(m) { try { return chrome.runtime.sendMessage(m).catch(function () { return null; }); } catch (e) { return Promise.resolve(null); } }
  function count(n) { msg({ t: 'count', n: n }); }
  chrome.storage.local.get(['cfg', 'pausedUntil']).then(function (x) { local = x; apply(); });
  chrome.storage.managed.get().then(function (x) { managed = x || {}; apply(); }, function () {});
  chrome.storage.onChanged.addListener(function (ch, area) {
    if (area === 'local') { if (ch.cfg) local.cfg = ch.cfg.newValue; if (ch.pausedUntil) local.pausedUntil = ch.pausedUntil.newValue; if (ch.cfg || ch.pausedUntil) apply(); }
    if (area === 'managed') chrome.storage.managed.get().then(function (x) { managed = x || {}; apply(); });
  });
  msg({ t: 'vault.get' }).then(function (v) { if (v) vault = v; });
  function active() { return cfg.enabled && Date.now() > pausedUntil; }

  // ---------- the page's text box ----------
  function editable(n) {
    if (!n || n.nodeType !== 1) n = n && n.parentElement;
    if (!n) return null;
    if (n.tagName === 'TEXTAREA') return n;
    if (!n.isContentEditable) return null;
    while (n.parentElement && n.parentElement.isContentEditable) n = n.parentElement;
    return n;
  }
  function read(el) {
    if (el.tagName === 'TEXTAREA') return el.value;
    var kids = Array.from(el.children), blocks = kids.length && kids.every(function (k) { return /^(?:P|DIV|UL|OL|PRE|BLOCKQUOTE|H\d)$/.test(k.tagName); });
    return (blocks ? kids.map(function (k) { return k.innerText.replace(/\n$/, ''); }).join('\n') : el.innerText).replace(/\u00A0/g, ' ');
  }
  function visible(el) { var r = el.getBoundingClientRect(); return r.width > 40 && r.height > 8; }
  function composer() {
    if (lastEd && lastEd.isConnected && visible(lastEd)) return lastEd;
    return Array.from(document.querySelectorAll('[contenteditable="true"], textarea')).map(editable).filter(function (e) { return e && visible(e); })
      .sort(function (a, b) { return read(b).length - read(a).length; })[0] || null;
  }
  function key(t) { return t.replace(/\s+/g, ' ').trim(); }
  function saveSel(el) {
    if (el.tagName === 'TEXTAREA') return [el.selectionStart, el.selectionEnd];
    var s = getSelection(); return s.rangeCount && el.contains(s.anchorNode) ? s.getRangeAt(0).cloneRange() : null;
  }
  function wait(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }
  // Puts text at the saved selection (sel) or over the whole box (sel === 'all'). Resolves true when the box really holds it.
  async function insert(el, text, sel) {
    el.focus();
    if (el.tagName === 'TEXTAREA') {
      var a = sel === 'all' ? 0 : sel ? sel[0] : el.value.length, b = sel === 'all' ? el.value.length : sel ? sel[1] : a;
      el.value = el.value.slice(0, a) + text + el.value.slice(b);
      el.selectionStart = el.selectionEnd = a + text.length;
      el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: text }));
      await wait(40); return el.value.indexOf(text) >= 0;
    }
    function select() {
      var g = getSelection(), r = sel && sel !== 'all' ? sel : document.createRange();
      if (r !== sel) { r.selectNodeContents(el); if (sel !== 'all') r.collapse(false); }
      g.removeAllRanges(); g.addRange(r);
    }
    function good() { var now = key(read(el)), want = key(text); return sel === 'all' ? now === want : now.indexOf(want) >= 0; }
    bypass = true;
    try {
      select(); await wait(30);
      var dt = new DataTransfer(); dt.setData('text/plain', text);
      var ev = new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true, composed: true });
      el.dispatchEvent(ev); await wait(60);
      if (good()) return true;
      if (!ev.defaultPrevented || sel === 'all') { if (sel === 'all') select(); await wait(30); document.execCommand('insertText', false, text); await wait(60); }
      return good();
    } finally { bypass = false; }
  }

  // ---------- masking ----------
  function doMask(text, spans) {
    var m = Sitr.mask(text, spans, { vault: vault });
    // passwords and keys are never kept, so they cannot be restored later
    var items = m.map.map(function (x) { return { t: x.t, c: x.c, v: x.c === 'secret' ? '' : x.v }; });
    items.forEach(function (x) { if (!vault.some(function (y) { return y.t === x.t; })) vault.push(x); });
    if (items.length) msg({ t: 'vault.add', items: items });
    var n = { masked: m.count }; spans.forEach(function (s) { n['c_' + s.cat] = (n['c_' + s.cat] || 0) + 1; }); count(n);
    return m.text;
  }
  function restoreText(t) { return Sitr.restore(t, vault.filter(function (x) { return x.v; })); }

  // ---------- guards (capture phase on window, so they run before the page's own handlers) ----------
  function kill(e) { e.preventDefault(); e.stopImmediatePropagation(); }
  function ours(e) { return host && (e.target === host || e.composedPath().indexOf(host) >= 0); }
  function guardSend(e, el) {
    var text = el ? read(el) : '', k = key(text);
    if (!k || approved.has(k)) return false;
    var r;
    try { r = SitrPolicy.check(text, cfg); } catch (x) { r = { spans: [], action: 'stop', canOverride: true, failed: true, level: 'internal' }; }
    if (r.action === 'allow' || r.action === 'note') return false;
    kill(e);
    if (!open) { count({ stings: 1 }); ask(r, { kind: 'send', el: el, text: text }); }
    return true;
  }
  addEventListener('keydown', function (e) {
    if (ours(e)) return;
    var ed = editable(e.composedPath()[0]); if (ed) lastEd = ed;
    if (bypass || !active() || e.key !== 'Enter' || e.shiftKey || e.altKey || e.isComposing || e.keyCode === 229 || !ed) return;
    guardSend(e, ed);
  }, true);
  var SEND = /(?:^|[^a-z])(?:send|submit)(?:[^a-z]|$)|إرسال|ارسال|أرسل/i;
  function sendButton(n) {
    var b = n && n.closest && n.closest('button,[role="button"],input[type="submit"]');
    if (!b) return null;
    var s = [b.getAttribute('data-testid'), b.getAttribute('aria-label'), b.id, b.title, b.getAttribute('mattooltip'), b.type === 'submit' && b.closest('form') ? 'submit' : '', typeof b.className === 'string' ? b.className.split(/\s+/).filter(function (c) { return /^send|send-button|submit-button/.test(c); }).join(' ') : ''].join(' ');
    var t = (b.textContent || '').trim();
    return SEND.test(s) || t.length < 20 && SEND.test(t) ? b : null;
  }
  ['pointerdown', 'mousedown', 'touchstart', 'click'].forEach(function (type) {
    addEventListener(type, function (e) {
      if (bypass || ours(e) || !active()) return;
      if (!sendButton(e.composedPath()[0])) return;
      guardSend(e, composer());
    }, { capture: true, passive: false });
  });
  addEventListener('submit', function (e) { if (!bypass && active()) guardSend(e, composer()); }, true);
  addEventListener('focusin', function (e) { var ed = editable(e.target); if (ed && !ours(e)) { lastEd = ed; soon(); } }, true);
  addEventListener('input', function (e) { var ed = editable(e.target); if (ed && !ours(e)) { lastEd = ed; soon(); } }, true);

  addEventListener('paste', function (e) {
    if (bypass || ours(e) || !active() || !e.clipboardData) return;
    if (e.clipboardData.files.length) return guardFiles(e, Array.from(e.clipboardData.files), 'paste');
    var ed = editable(e.composedPath()[0]), text = e.clipboardData.getData('text/plain');
    if (!ed || !text) return;
    lastEd = ed;
    var r = SitrPolicy.check(text, cfg);
    // a suspicion from meaning alone waits until send; values and stamps are stopped before the page sees them
    if (r.action !== 'block' && !(r.action === 'stop' && (r.stamp || r.spans.length))) return;
    kill(e); count({ stings: 1 });
    ask(r, { kind: 'paste', el: ed, text: text, sel: saveSel(ed) });
  }, true);

  // ---------- files ----------
  function sig(f) { return f.name + '|' + f.size; }
  function guardFiles(e, files, how) {
    if (!cfg.files || !files.length || files.every(function (f) { return okFiles.has(sig(f)); })) return;
    var target = e.composedPath()[0], dt = new DataTransfer(), at = { x: e.clientX, y: e.clientY };
    files.forEach(function (f) { dt.items.add(f); });
    kill(e);
    if (how === 'input') target.value = '';
    function replay() {
      files.forEach(function (f) { okFiles.add(sig(f)); }); bypass = true;
      try {
        if (how === 'input') { target.files = dt.files; target.dispatchEvent(new Event('input', { bubbles: true })); target.dispatchEvent(new Event('change', { bubbles: true })); }
        else if (how === 'drop') target.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, composed: true, dataTransfer: dt, clientX: at.x, clientY: at.y }));
        else target.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, composed: true, clipboardData: dt }));
      } finally { bypass = false; }
    }
    Promise.all(files.map(function (f) { return SitrFiles.read(f).then(function (t) { return { f: f, t: t, r: t ? SitrPolicy.check(t.text, cfg) : null }; }); })).then(function (rs) {
      var unread = rs.filter(function (x) { return !x.t || x.t.cut; }), hits = rs.filter(function (x) { return x.r && (x.r.action === 'stop' || x.r.action === 'block'); });
      if (!unread.length && !hits.length) { replay(); toast('فُحص الملف ولم تظهر فيه بيانات حساسة معروفة.'); return; }
      count({ stings: 1 }); askFile(hits, unread, replay);
    }).catch(function () { askFile([], files.map(function (f) { return { f: f }; }), replay); });
  }
  addEventListener('change', function (e) {
    var t = e.composedPath()[0];
    if (!bypass && active() && t && t.tagName === 'INPUT' && t.type === 'file' && t.files.length) guardFiles(e, Array.from(t.files), 'input');
  }, true);
  addEventListener('input', function (e) {  // some pages read files on "input", which fires first
    var t = e.composedPath()[0];
    if (!bypass && active() && cfg.files && t && t.type === 'file') e.stopImmediatePropagation();
  }, true);
  addEventListener('drop', function (e) {
    if (bypass || ours(e) || !active() || !e.dataTransfer) return;
    if (e.dataTransfer.files.length) return guardFiles(e, Array.from(e.dataTransfer.files), 'drop');
    var ed = editable(e.composedPath()[0]), text = e.dataTransfer.getData('text/plain');
    if (!ed || !text || SitrPolicy.check(text, cfg).action === 'allow') return;
    kill(e); toast('أُوقف إفلات نص فيه بيانات حساسة. الصقه بدل ذلك ليخفيها ستر.');
  }, true);

  // ---------- interface (closed shadow root: the page cannot read it) ----------
  var host, root, pill, layer, open = false, toastT;
  var CSS = `:host{all:initial}*{box-sizing:border-box;margin:0}
  .w{--bg:#fff;--ink:#17211f;--dim:#5a6a66;--line:#dbe3e0;--soft:#f1f5f3;--go:#0b6b5c;--goi:#fff;--red:#b3261e;--redb:#fdeceA;--amb:#8a5300;--ambb:#fdf1dc;
   font:15px/1.65 "Segoe UI",Tahoma,"Noto Sans Arabic",sans-serif;color:var(--ink);direction:rtl;text-align:right}
  @media(prefers-color-scheme:dark){.w{--bg:#1b2321;--ink:#e9f0ed;--dim:#a3b3ae;--line:#36423f;--soft:#242e2b;--go:#5cc7b2;--goi:#0c1f1b;--red:#ffb4ab;--redb:#4a211d;--amb:#f3c77c;--ambb:#42320f}}
  button{font:inherit;cursor:pointer;border-radius:8px;border:1px solid var(--line);background:var(--bg);color:var(--ink);padding:7px 14px;min-height:40px}
  button:focus-visible{outline:3px solid var(--go);outline-offset:2px}
  .go{background:var(--go);border-color:var(--go);color:var(--goi);font-weight:600}.quiet{border-color:transparent;color:var(--dim);background:none}
  .pill{position:fixed;z-index:2147483646;left:14px;bottom:14px;display:flex;gap:8px;align-items:center;padding:4px 12px;min-height:34px;font-size:13px;border-radius:17px;background:var(--bg);box-shadow:0 1px 6px #0003}
  .dot{width:9px;height:9px;border-radius:50%;background:var(--go)}.pill.hit .dot{background:var(--red)}.pill.note .dot{background:#d08a1d}.pill.off .dot{background:#98a4a0}
  .veil{position:fixed;inset:0;z-index:2147483647;background:#0007;display:grid;place-items:center;padding:16px}
  .box{width:min(520px,100%);max-height:min(86vh,720px);display:flex;flex-direction:column;background:var(--bg);border-radius:14px;box-shadow:0 12px 40px #0006;overflow:hidden}
  .hd{padding:16px 20px 12px;border-bottom:1px solid var(--line)}.hd h2{font-size:19px;line-height:1.45;font-weight:700}.hd p{color:var(--dim);margin-top:4px}
  .hd.red{background:var(--redb);border:0}.hd.red h2{color:var(--red)}.hd.red p{color:var(--ink)}
  .bd{padding:14px 20px;overflow:auto;display:grid;gap:12px}
  .it{display:grid;gap:3px}.it label{display:flex;gap:9px;align-items:flex-start}.it input{width:18px;height:18px;margin-top:4px;accent-color:var(--go);flex:none}
  .val{unicode-bidi:plaintext;overflow-wrap:anywhere;font-weight:600}.cat{color:var(--dim);font-size:13px}
  .tip{background:var(--ambb);color:var(--amb);border-radius:8px;padding:9px 12px}.pre{white-space:pre-wrap;overflow-wrap:anywhere;unicode-bidi:plaintext;background:var(--soft);border-radius:8px;padding:10px 12px;max-height:260px;overflow:auto}
  mark{background:var(--ambb);color:inherit;border-radius:3px;padding:0 2px}
  .ft{padding:12px 20px 16px;display:flex;flex-wrap:wrap;gap:8px;border-top:1px solid var(--line)}
  .toast{position:fixed;z-index:2147483647;bottom:60px;left:14px;max-width:min(420px,calc(100vw - 28px));background:var(--ink);color:var(--bg);border-radius:10px;padding:10px 16px;box-shadow:0 4px 18px #0005}`;
  function h(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function btn(text, cls, fn) { var b = h('button', cls, text); b.type = 'button'; b.addEventListener('click', function (e) { if (e.isTrusted) fn(e); }); return b; }
  function mount() {
    if (host && host.isConnected) return;
    if (!document.documentElement) return;
    if (!host) {
      host = document.createElement('sitr-guard'); root = host.attachShadow({ mode: 'closed' });
      var sh = new CSSStyleSheet(); sh.replaceSync(CSS); root.adoptedStyleSheets = [sh];
      layer = h('div', 'w'); root.append(layer);
      ['keydown', 'keyup', 'keypress', 'input', 'paste', 'copy', 'focusin'].forEach(function (t) { layer.addEventListener(t, function (e) { e.stopPropagation(); }); });
      pill = h('button', 'pill'); pill.type = 'button'; pill.addEventListener('click', function (e) { if (e.isTrusted) menu(); }); layer.append(pill);
    }
    document.documentElement.append(host);
  }
  function badge() {
    if (!document.body) return; mount();
    var t = 'ستر يعمل', c = '', ed = lastEd && lastEd.isConnected ? lastEd : null;
    if (!active()) { t = 'ستر متوقف'; c = 'off'; }
    else if (ed && read(ed).trim()) {
      var r; try { r = SitrPolicy.check(read(ed), cfg); } catch (e) { return; }
      var n = SitrPolicy.summary(r.spans).reduce(function (a, x) { return a + x.values.length; }, 0);
      if (r.action === 'block') { t = 'لا يجوز إرسال هذا النص'; c = 'hit'; }
      else if (r.action === 'stop') { t = n ? 'بيانات حساسة: ' + n : 'قد يكون النص سرياً'; c = 'hit'; }
      else if (r.action === 'note') { t = 'قيم يمكن إخفاؤها: ' + n; c = 'note'; }
    }
    pill.className = 'pill ' + c; pill.replaceChildren(h('span', 'dot'), h('span', '', t));
  }
  var bt; function soon() { clearTimeout(bt); bt = setTimeout(badge, 350); }
  function toast(t) {
    mount(); var o = root.querySelector('.toast'); if (o) o.remove(); clearTimeout(toastT);
    var d = h('div', 'toast', t); d.setAttribute('role', 'status'); layer.append(d); toastT = setTimeout(function () { d.remove(); }, 6500);
  }
  function dialog(title, sub, red, body, buttons, back) {
    mount(); close(); var old = root.querySelector('.toast'); if (old) old.remove();
    var v = h('div', 'veil'), b = h('div', 'box'), hd = h('div', 'hd' + (red ? ' red' : '')), bd = h('div', 'bd'), ft = h('div', 'ft'), t = h('h2', '', title);
    b.setAttribute('role', 'dialog'); b.setAttribute('aria-modal', 'true'); b.setAttribute('aria-label', title);
    hd.append(t); if (sub) hd.append(h('p', '', sub));
    body.forEach(function (x) { bd.append(x); }); buttons.forEach(function (x) { ft.append(x); });
    b.append(hd); if (body.length) b.append(bd); b.append(ft); v.append(b); layer.append(v); open = true;
    v.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') { close(); if (back) back.focus(); }
      if (e.key === 'Tab') {
        var f = Array.from(b.querySelectorAll('button,input')), i = f.indexOf(root.activeElement);
        if (e.shiftKey ? i <= 0 : i === f.length - 1) { e.preventDefault(); f[e.shiftKey ? f.length - 1 : 0].focus(); }
      }
    });
    var f = ft.querySelector('button'); if (f) f.focus();
  }
  function close() { open = false; var v = root && root.querySelector('.veil'); if (v) v.remove(); }

  function ask(r, ctx) {
    var sum = SitrPolicy.summary(r.spans), body = [], buttons = [], off = new Set();
    function cancel() { close(); ctx.el && ctx.el.focus(); }
    if (r.action === 'block') {
      return dialog('لسعة العقرب: لم تُرسل الرسالة',
        (r.term ? 'النص يحتوي عبارة ممنوعة في قائمة المؤسسة.' : 'النص يحمل ختم «' + r.stamp.text + '».') + ' لا يجوز إدخاله في أداة ذكاء اصطناعي عامة، والإخفاء لا يكفي هنا. اكتب سؤالاً عاماً دون تفاصيل المستند.',
        true, [], [btn('رجوع', 'go', cancel)], ctx.el);
    }
    sum.forEach(function (g) {
      g.values.slice(0, 30).forEach(function (v) {
        var d = h('div', 'it'), l = h('label'), c = h('input'), s = h('span');
        c.type = 'checkbox'; c.checked = true;
        if (g.sev >= 3 && (g.cat === 'secret' || g.cat === 'bank')) c.disabled = true;
        c.addEventListener('change', function () { c.checked ? off.delete(g.cat + v) : off.add(g.cat + v); });
        s.append(h('span', 'val', g.cat === 'secret' ? v.slice(0, 2) + '••••' : v), document.createElement('br'), h('span', 'cat', g.name)); l.append(c, s); d.append(l); body.push(d);
      });
      if (g.values.length > 30) body.push(h('div', 'cat', 'و' + (g.values.length - 30) + ' أخرى من «' + g.name + '» ستُخفى أيضاً.'));
    });
    if (r.stamp) body.unshift(h('div', 'tip', 'النص يحمل عبارة تصنيف: «' + r.stamp.text + '». تأكد أن مشاركته مسموحة أصلاً.'));
    if (r.context) body.unshift(h('div', 'tip', 'يبدو محتوى النص سرياً من معناه، لا من قيمة محددة فيه. هذا تقدير آلي قد يخطئ. إخفاء الأسماء والأرقام لا يخفي الفكرة نفسها.'));
    if (r.failed) body.unshift(h('div', 'tip', 'تعذر فحص النص. راجعه بنفسك قبل الإرسال.'));
    if (r.hard) body.push(h('div', 'cat', 'كلمات المرور والحسابات لا تُرسل كما هي. إن أرسلت كلمة مرور حقيقية سابقاً، فغيّرها.'));
    if (r.canMask) buttons.push(btn(ctx.kind === 'paste' ? 'الصق بعد الإخفاء' : 'أخفِ البيانات', 'go', async function () {
      var out = doMask(ctx.text, r.spans.filter(function (s) { return !off.has(s.cat + s.v); }));
      if (off.size) count({ overrides: 1 });
      close();
      var ok = ctx.el && ctx.el.isConnected && await insert(ctx.el, out, ctx.kind === 'paste' ? ctx.sel : 'all');
      if (ok) {
        approved.add(key(ctx.kind === 'paste' ? read(ctx.el) : out)); if (ctx.kind === 'send') approved.add(key(read(ctx.el)));
        toast(ctx.kind === 'paste' ? 'لُصق النص بعد إخفاء البيانات. راجعه ثم أرسله.' : 'أُخفيت البيانات. راجع النص ثم اضغط إرسال مرة أخرى.');
      } else manual(out);
      soon();
    }));
    if (r.canOverride) buttons.push(btn(ctx.kind === 'paste' ? 'الصق كما هو' : 'النص مسموح، سأرسله كما هو', r.canMask ? '' : 'go', async function () {
      count({ overrides: 1 }); close();
      if (ctx.kind === 'paste') { if (await insert(ctx.el, ctx.text, ctx.sel)) approved.add(key(read(ctx.el))); else manual(ctx.text); }
      else { approved.add(key(ctx.text)); ctx.el && ctx.el.focus(); toast('اضغط إرسال مرة أخرى للمتابعة.'); }
    }));
    buttons.push(btn('رجوع', 'quiet', cancel));
    dialog(ctx.kind === 'paste' ? 'أُوقف اللصق: في النص بيانات حساسة' : r.spans.length ? 'لسعة العقرب: في رسالتك بيانات حساسة' : 'انتبه قبل الإرسال',
      (ctx.kind === 'paste' ? 'لم يصل النص إلى الموقع.' : 'أُوقف الإرسال.') + (r.spans.length ? ' ألغِ التأشير عمّا لا تريد إخفاءه.' : ''), false, body, buttons, ctx.el);
  }
  function manual(t) {
    var p = h('div', 'pre', t);
    dialog('تعذر وضع النص في المربع', 'انسخ النص المخفي والصقه بنفسك بدل النص الأصلي.', false, [p], [btn('نسخ', 'go', function () { navigator.clipboard.writeText(t).then(function () { approved.add(key(t)); close(); toast('نُسخ النص المخفي.'); }); }), btn('إغلاق', 'quiet', close)]);
  }
  function askFile(hits, unread, replay) {
    var body = [], top = hits.some(function (x) { return x.r.action === 'block'; }), hard = hits.some(function (x) { return x.r.hard; });
    hits.forEach(function (x) {
      var d = h('div', 'it'); d.append(h('span', 'val', x.f.name));
      SitrPolicy.summary(x.r.spans).forEach(function (g) { d.append(h('span', 'cat', g.name + ': ' + g.values.length)); });
      if (x.r.stamp) d.append(h('span', 'cat', 'عبارة تصنيف: «' + x.r.stamp.text + '»')); if (x.r.term) d.append(h('span', 'cat', 'عبارة ممنوعة في قائمة المؤسسة'));
      if (x.r.context) d.append(h('span', 'cat', 'المحتوى يبدو سرياً من معناه')); body.push(d);
    });
    unread.forEach(function (x) { var d = h('div', 'it'); d.append(h('span', 'val', x.f.name), h('span', 'cat', x.t ? 'ملف طويل، فُحصت بدايته فقط' : 'لا يستطيع ستر قراءة هذا النوع (صورة أو PDF أو غيرهما)')); body.push(d); });
    var b = [btn('لا ترفعه', 'go', close)];
    if (!top && !hard && (cfg.allowOverride || !hits.length)) b.push(btn('راجعته، ارفعه', '', function () { count({ overrides: 1 }); close(); replay(); }));
    dialog(hits.length ? 'في الملف بيانات حساسة' : 'راجع الملف قبل رفعه', 'ستر لا يعدّل الملفات. الأفضل نسخ الجزء المطلوب منه ولصقه هنا ليُخفى ما فيه.', top, body, b);
  }
  // ---------- restore ----------
  function lastAnswer() {
    var s = String(getSelection()); if (s.trim()) return s;
    var q = document.querySelectorAll('[data-message-author-role="assistant"], .font-claude-response, .font-claude-message, message-content, .model-response-text');
    if (q.length) return q[q.length - 1].innerText;
    var w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), n, hit = null;
    while ((n = w.nextNode())) if (!editable(n) && vault.some(function (x) { return n.data.indexOf(x.t) >= 0; })) hit = n;
    return hit ? (hit.parentElement.closest('article,section,[class*="message"],[class*="response"]') || hit.parentElement).innerText : '';
  }
  function menu() {
    var t = lastAnswer(), n = vault.filter(function (x) { return x.v; }).length;
    if (!active()) return dialog('ستر متوقف', 'شغّله من أيقونة ستر في شريط المتصفح.', false, [], [btn('إغلاق', 'go', close)]);
    if (!n) return dialog('ستر يعمل على هذه الصفحة', 'يفحص ما تكتبه وتلصقه قبل إرساله. لم يُخفَ شيء في هذا التبويب بعد.', false, [], [btn('إغلاق', 'go', close)]);
    var r = restoreText(t), p = h('div', 'pre'), pos = 0;
    if (!r.count) return dialog('لا توجد رموز لاستعادتها', 'في هذا التبويب ' + n + ' من القيم المخفية، لكن آخر جواب لا يحتوي أياً منها. حدّد نصاً من الصفحة ثم اضغط هنا.', false, [], [btn('إغلاق', 'go', close)]);
    r.segs.forEach(function (s) { p.append(r.text.slice(pos, s[0]), h('mark', '', r.text.slice(s[0], s[1]))); pos = s[1]; }); p.append(r.text.slice(pos));
    dialog('الجواب بالقيم الأصلية', 'تظهر هنا فقط، ولا تُكتب في الصفحة.', false, [p], [btn('نسخ', 'go', function () { navigator.clipboard.writeText(r.text).then(function () { toast('نُسخ الجواب بالقيم الأصلية.'); }); }), btn('إغلاق', 'quiet', close)]);
  }
  function start() { badge(); setInterval(function () { mount(); if (pausedUntil && Date.now() > pausedUntil) { pausedUntil = 0; badge(); } }, 2000); }
  document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', start) : start();
})();
