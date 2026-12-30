/* Reads text out of plain-text and Office (docx, xlsx, pptx) files inside the browser. Nothing is uploaded. */
(function (root) {
  'use strict';
  var TEXT = /\.(?:txt|csv|tsv|md|json|xml|ya?ml|log|ini|conf|cfg|env|sql|py|js|ts|html?|css|sh|ps1|bat|java|c|cpp|cs|php|rb|go|rs|rtf|eml)$/i;
  var OFFICE = /\.(?:docx|xlsx|pptx|docm|xlsm|pptm)$/i;
  var PART = /^(?:word\/(?:document|header\d*|footer\d*|footnotes|comments)\.xml|xl\/(?:sharedStrings|worksheets\/sheet\d+|comments\d*)\.xml|ppt\/(?:slides\/slide\d+|notesSlides\/notesSlide\d+)\.xml)$/;
  var MAX = 8e6, MAX_TEXT = 4e5;
  async function inflate(buf, limit) {
    var rd = new Blob([buf]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(), out = [], n = 0, x;
    while (!(x = await rd.read()).done) { out.push(x.value); n += x.value.length; if (n > limit) { rd.cancel(); throw new Error('too big'); } }
    return new Blob(out).text();
  }
  async function office(file) {
    var b = await file.arrayBuffer(), d = new DataView(b), e = b.byteLength - 22, td = new TextDecoder();
    while (e >= 0 && d.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) return null;
    var n = d.getUint16(e + 10, true), p = d.getUint32(e + 16, true), xs = [];
    for (var i = 0; i < n; i++) {
      if (d.getUint32(p, true) !== 0x02014b50) return null;
      var method = d.getUint16(p + 10, true), size = d.getUint32(p + 20, true), nl = d.getUint16(p + 28, true), xl = d.getUint16(p + 30, true), cl = d.getUint16(p + 32, true), off = d.getUint32(p + 42, true);
      var name = td.decode(new Uint8Array(b, p + 46, nl)); p += 46 + nl + xl + cl;
      if (!PART.test(name)) continue;
      var st = off + 30 + d.getUint16(off + 26, true) + d.getUint16(off + 28, true), raw = b.slice(st, st + size);
      if (method !== 0 && method !== 8) return null;
      xs.push(method ? await inflate(raw, 3e7) : td.decode(raw));
    }
    if (!xs.length) return null;
    return xs.join('\n').replace(/<\/(?:w:p|a:p|row|si)>|<w:br\/>/g, '\n').replace(/<\/(?:c|w:tc)>|<w:tab\/>/g, '\t').replace(/<[^>]+>/g, '')
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  }
  // Returns {text, cut} or null when the content cannot be read here.
  async function read(file) {
    try {
      if (file.size > MAX) return null;
      var t = OFFICE.test(file.name) ? await office(file) : TEXT.test(file.name) || /^text\//.test(file.type) ? await file.text() : null;
      if (t === null) return null;
      return { text: t.slice(0, MAX_TEXT), cut: t.length > MAX_TEXT };
    } catch (e) { return null; }
  }
  root.SitrFiles = { read: read };
})(typeof window !== 'undefined' ? window : globalThis);
