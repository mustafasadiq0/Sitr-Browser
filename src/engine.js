/* Sitr (ستر) engine: detects sensitive data in Arabic/Iraqi/Arabizi/English text,
 * replaces it with reversible tokens, and restores it later. No network, no dependencies.
 * Runs unchanged in the browser, in the Android WebView and in Node (tests). */
(function (root) {
  'use strict';

  // ---------- categories ----------
  // level: 1 = basic, 2 = balanced, 3 = strict (a category is on when level <= chosen level)
  var CATS = {
    secret:   { ar: 'سر',      en: 'SECRET',     name: 'كلمات المرور والمفاتيح', level: 1, sev: 3 },
    bank:     { ar: 'حساب',    en: 'ACCOUNT',    name: 'البطاقات والحسابات المصرفية', level: 1, sev: 3 },
    id:       { ar: 'هوية',    en: 'ID',         name: 'أرقام الهويات والجوازات', level: 1, sev: 3 },
    phone:    { ar: 'هاتف',    en: 'PHONE',      name: 'أرقام الهواتف', level: 1, sev: 2 },
    email:    { ar: 'بريد',    en: 'EMAIL',      name: 'البريد الإلكتروني', level: 1, sev: 2 },
    user:     { ar: 'مستخدم',  en: 'USER',       name: 'أسماء المستخدمين', level: 1, sev: 2 },
    person:   { ar: 'شخص',     en: 'PERSON',     name: 'أسماء الأشخاص', level: 2, sev: 2 },
    address:  { ar: 'عنوان',   en: 'ADDRESS',    name: 'عناوين السكن', level: 2, sev: 2 },
    geo:      { ar: 'موقع',    en: 'LOCATION',   name: 'الإحداثيات', level: 2, sev: 2 },
    net:      { ar: 'شبكة',    en: 'NETWORK',    name: 'العناوين الشبكية (IP وMAC)', level: 2, sev: 3 },
    host:     { ar: 'خادم',    en: 'HOST',       name: 'الخوادم والروابط الداخلية', level: 2, sev: 3 },
    path:     { ar: 'مسار',    en: 'PATH',       name: 'مسارات الملفات', level: 2, sev: 1 },
    well:     { ar: 'بئر',     en: 'WELL',       name: 'أسماء الآبار', level: 2, sev: 2 },
    contract: { ar: 'عقد',     en: 'CONTRACT',   name: 'أرقام العقود والمناقصات', level: 2, sev: 2 },
    letter:   { ar: 'كتاب',    en: 'LETTER',     name: 'أرقام الكتب الرسمية', level: 2, sev: 2 },
    money:    { ar: 'مبلغ',    en: 'AMOUNT',     name: 'المبالغ والرواتب', level: 2, sev: 1 },
    prod:     { ar: 'قياس',    en: 'READING',    name: 'أرقام الإنتاج والضغط', level: 2, sev: 2 },
    num:      { ar: 'رقم',     en: 'NUMBER',     name: 'أرقام طويلة وتسلسلية', level: 2, sev: 1 },
    asset:    { ar: 'معدة',    en: 'ASSET',      name: 'رموز المعدات', level: 3, sev: 1 },
    field:    { ar: 'حقل',     en: 'FIELD',      name: 'أسماء الحقول النفطية', level: 3, sev: 1 },
    org:      { ar: 'جهة',     en: 'ORG',        name: 'الشركات والجهات', level: 3, sev: 1 },
    date:     { ar: 'تاريخ',   en: 'DATE',       name: 'التواريخ', level: 3, sev: 1 },
    url:      { ar: 'رابط',    en: 'URL',        name: 'الروابط العامة', level: 3, sev: 1 },
    custom:   { ar: 'خاص',     en: 'CUSTOM',     name: 'كلمات قاموسك', level: 1, sev: 2 }
  };
  var PRIO = ['secret', 'bank', 'id', 'custom', 'net', 'host', 'email', 'phone', 'user', 'contract', 'letter', 'well',
    'geo', 'address', 'person', 'money', 'prod', 'path', 'url', 'asset', 'org', 'field', 'date', 'num'];

  // ---------- normalization (keeps a map back to the original offsets) ----------
  var AR = '\\u0621-\\u064A\\u066E-\\u06D3';
  var LT = 'A-Za-z0-9_' + AR;
  function skippable(c) {
    return (c >= 0x064B && c <= 0x065F) || c === 0x0670 || c === 0x0640 || (c >= 0x200B && c <= 0x200F) ||
      (c >= 0x202A && c <= 0x202E) || (c >= 0x2060 && c <= 0x2069) || c === 0xFEFF || c === 0x00AD;
  }
  function normChar(ch, c) {
    if (c >= 0x0660 && c <= 0x0669) return String.fromCharCode(48 + c - 0x0660);
    if (c >= 0x06F0 && c <= 0x06F9) return String.fromCharCode(48 + c - 0x06F0);
    if (c >= 0xFF01 && c <= 0xFF5E) return String.fromCharCode(c - 0xFEE0);
    switch (c) {
      case 0x0623: case 0x0625: case 0x0622: case 0x0671: return '\u0627';
      case 0x0629: return '\u0647';
      case 0x06A9: return '\u0643';
      case 0x06CC: return '\u064A';
      case 0x066B: return '.';
      case 0x066C: return ',';
      case 0x00A0: case 0x202F: case 0x2009: return ' ';
      case 0x2010: case 0x2011: case 0x2012: case 0x2013: case 0x2014: case 0x2212: return '-';
    }
    return ch;
  }
  function normalize(t) {
    var out = [], map = [];
    for (var i = 0; i < t.length; i++) {
      var c = t.charCodeAt(i);
      if (skippable(c)) continue;
      out.push(normChar(t[i], c)); map.push(i);
    }
    var n = out.join('');
    var low = n.replace(/[A-Z]+/g, function (m) { return m.toLowerCase(); });
    return { n: n, low: low, map: map, src: t };
  }
  function nkey(s) { return normalize(s).low.replace(/\s+/g, ' ').trim(); }
  function esc(s) { return s.replace(/[.*+?^${}()|[\]\\\/-]/g, '\\$&'); }
  // Build a regex whose Arabic keywords are normalized the same way as the text. "~" = word start.
  function R(src, flags) {
    var s = src.replace(/[\u0623\u0625\u0622]/g, '\u0627').replace(/\u0629/g, '\u0647');
    s = s.replace(/~/g, '(?:^|[^' + LT + '])(?:[\u0648\u0641\u0628\u0644\u0643]{1,2})?').replace(/@AR@/g, AR);
    return new RegExp(s, flags || 'g');
  }
  var END = '(?![' + LT + '])';

  // ---------- checksums ----------
  function digits(s) { return s.replace(/\D/g, ''); }
  function luhn(s) {
    var d = digits(s), sum = 0, alt = false;
    for (var i = d.length - 1; i >= 0; i--) {
      var x = +d[i]; if (alt) { x *= 2; if (x > 9) x -= 9; } sum += x; alt = !alt;
    }
    return d.length > 0 && sum % 10 === 0;
  }
  function ibanOk(s) {
    s = s.replace(/\s/g, '').toUpperCase();
    if (s.length < 15 || s.length > 34) return false;
    var r = s.slice(4) + s.slice(0, 4), m = 0;
    for (var i = 0; i < r.length; i++) {
      var v = parseInt(r[i], 36); if (isNaN(v)) return false;
      m = (v > 9 ? m * 100 + v : m * 10 + v) % 97;
    }
    return m === 1;
  }

  // ---------- names ----------
  function set(s) { var o = Object.create(null); normalize(s).low.split(/\s+/).forEach(function (w) { if (w) o[w] = 1; }); return o; }
  // Names that are also everyday words: a pair needs at least one unambiguous name.
  var AMB = set('نور أمل كريم جميل صادق سعيد حسن محمود ماجد صالح ناجح فرح هدى منى رحيم سلام جواد عادل خالد رائد زين أسعد فاضل كامل شاكر ' +
    'وسام رياض جبار حكيم أمين ثائر ضياء إيمان شروق رضا منتظر نصر فارس غالب طالب سالم ناصر شريف عزيز بشير صباح نجاح وليد نبيل لطيف مهدي هادي ' +
    'حامد راضي ظاهر باسم مجيد أنور أكرم أمير سيف بدر حمد وفاء رجاء إخلاص ابتسام بشرى أحلام سماح رحمة حنان نعمة جمال كمال جلال رافع مازن واثق كاظم هاني شهد ملاك تقى زهور ورود شمس قمر ندى');
  var NAMES = set('محمد أحمد علي حسين حسن عباس جعفر موسى موسي عيسى عيسي مصطفى مصطفي مرتضى مرتضي كاظم جاسم قاسم كرار حيدر سجاد مقتدى باقر صادق رضا مهدي هادي ' +
    'عمار عمر عثمان زيد ياسر ياسين يوسف يونس إبراهيم إسماعيل إسحاق يعقوب داود داوود سليمان نوح لؤي ليث سيف سعد سعدون سعيد سامر سامي سمير سنان سلمان سلام سالم ' +
    'كريم رحيم حليم حميد حامد حمزة حمد حمود محمود محسن مجيد ماجد مؤيد مؤمل منتظر منصور مهند مروان مازن مالك ميثم مشتاق مثنى معتز نبيل نزار نصير ناصر نصر ناظم نعيم ' +
    'نوار نوري نور هاشم هيثم هشام همام هاني وائل وسام وليد وعد واثق أسامة أسعد أكرم أمجد أمير أمين أنس أنمار أنور أوس إياد أيمن أيوب أزهر أركان آدم بلال باسم باسل بهاء بشار بشير ' +
    'بكر تحسين توفيق ثامر ثائر جابر جاسب جبار جلال جمال جميل جمعة جواد حازم حاتم حارث حبيب حسام حسنين خالد خضير خضر خليل خلف ذو الفقار ذوالفقار رائد رافد رافع راضي ربيع رعد رامي رياض ريسان ' +
    'زكي زين زهير زياد زينل ساجد ستار شاكر شهاب شكر شوقي شريف صباح صبري صبيح صفاء صلاح صالح ضرغام ضياء طارق طالب طاهر طه ظافر عادل عارف عاصم عامر عبود عبيد عبد عبدالله عدنان عدي عزيز عصام عقيل علاء ' +
    'عماد غالب غسان غانم غيث فائز فاخر فادي فارس فاروق فاضل فالح فراس فرحان فلاح فهد فؤاد فيصل قحطان قصي قيس كامل كنعان كمال لطيف لفتة مخلد مسلم مطشر معاذ مفيد مكي مناف منير ' +
    'مهيمن ناجي نجم نجاح نشأت نعمة وهاب ولاء يحيى يحيي يعرب زغير چاسب شنشول غضبان دخيل عودة عواد عطية جبر جبير سوادي حنون خزعل زامل شياع صكر طعمة عجيل عبدالحسين عبدالزهرة كاطع مزهر مطر هليل ' +
    'فاطمة زينب مريم عائشة خديجة رقية سكينة زهراء الزهراء بتول نرجس كوثر حوراء إسراء آلاء آيات آية أسماء أسيل إيمان إيناس ابتسام ابتهال أحلام إخلاص أمل أميرة أنفال أنسام ' +
    'بان براء بشرى تبارك تقى جنان حنان حنين دعاء دنيا ديانا رباب رحاب رحمة رسل رشا رغد رنا رند رؤى روان ريام ريم زهرة زهور ساجدة سارة سجى سحر سرى سعاد سلمى سلوى سماح سمر سميرة سناء سندس سوسن ' +
    'شذى شروق شهد شيماء صابرين ضحى طيبة عبير عذراء علياء غدير غفران فاتن فرح فردوس لبنى لمياء لينا ليلى مروة منار منى مها ميس ميساء ميسون نادية ندى نبأ نجلاء نور نورا نورس نوال هالة هبة هدى هديل هند وجدان وسن وفاء ياسمين يسرى إيلاف إلهام');
  var LNAMES = set('mohammed mohammad muhammad mohamed ahmed ahmad ali hussein hussain husain hassan hasan abbas jaafar jafar mustafa mostafa murtadha murtada kadhim kadhum kazem jassim jasim qasim qassim ' +
    'karrar haider hayder haidar sajjad sajad baqir baqer sadiq sadeq redha ridha mahdi hadi ammar omar othman zaid zaid yasir yasser yousif yousef yusuf youssef younis ibrahim ismail dawood suleiman salman saad saeed ' +
    'samir sami samer karim kareem raheem rahim hameed hamid hamza mahmood mahmoud mohsen muhsin majid majeed muntadher muntazer mansour muhannad marwan mazin mazen malik maytham mushtaq nabil nabeel nizar nasser nasir nazar ' +
    'nawar noor hashim haitham hisham wael wisam waleed walid osama usama akram amjad ameer amir ameen anas anwar ayad ayman ayoub adam bilal basim bassam bahaa bashar taha tariq thamer jabbar jawad jamal hazim hatem hussam ' +
    'khalid khaled khudhair khalil raed rafid raad rami riyadh zaki zain zuhair ziyad sattar shaker shakir salah saleh salih dhiaa adil adel aqeel alaa imad ghalib ghassan ghaith faris farouk fadhil falah firas fuad faisal ' +
    'qusay qais kamil kamal latif lateef najm naji yahya abdullah abdulla abdul fatima fatimah zainab zaynab maryam mariam aisha khadija ruqaya zahraa zahra batool hawraa israa alaa ayat asmaa aseel eman enas raghad ' +
    'rana reem ruaa sara sarah shaimaa shahad nadia noora hanan huda hiba duaa manar manal marwa elaf john david michael james robert smith wang li zhang chen');
  var LAMB = set('ali li noor amir sara hiba adam eman smith david wang chen');
  // Words that follow a title but are roles, not names.
  var STOP = set('المدير مدير الوزير وزير المعاون معاون رئيس الرئيس المحترم المحترمة المحترمون المحترمين العام العامة المسؤول مسؤول الوكيل وكيل النائب نائب المهندس المهندسين الدكتور الأستاذ المفتش القاضي المحافظ محافظ العميد عميد ' +
    'المقاول المشرف مشرف المقيم المختص المختصين الموظف الموظفين في من إلى على عن الذي التي هذا هذه هو هي ان أن مع بعد قبل كان قد لا ما لم لن ثم او أو الكامل الثلاثي الرباعي الأول الثاني التجاري العلمي المستعار ' +
    'الممثل ممثل الأمين أمين السكرتير مقرر المقرر رقم اسم قسم شعبة وحدة هيئة لجنة شركة دائرة وزارة المستخدم الأعضاء عضو السادة الكرام الفاضل الفاضلة المدراء التنفيذي الفني الإداري المالي القانوني الذين يرجى نرجو تحية طيبة');
  var LSTOP = set('the a an and or of in on at to is was for with manager director minister sir madam team department required field file user');
  var PLACE_PAIR = { 'صلاح الدين': 1, 'زين الدين': 0, 'الامام علي': 1, 'علي الغربي': 1, 'علي الشرقي': 1, 'قلعه صالح': 1 };
  var HARD = '(?:(?:السيد|السيدة|الست|الدكتور|الدكتورة|دكتور|دكتورة|المدعو|المدعوة|اسمي|اسمه|اسمها)(?![@AR@])|د\\s?\\.|أ\\s?\\.|م\\s?\\.|أ\\s?\\.\\s?[دم]\\s?\\.|م\\s?\\.\\s?د\\s?\\.|الاسم(?:\\s+(?:الكامل|الثلاثي|الرباعي))?\\s*[:：])';
  var SOFT = '(?:الأستاذ|الأستاذة|أستاذ|استاذة|المهندس|المهندسة|مهندس|مهندسة|الشيخ|الحاج|الحاجة|حجي|المواطن|المواطنة|الموظف|الموظفة|موظف|الزميل|الزميلة|زميلي|المدير|مدير|المشغل|السائق|الفني|المقاول|العقيد|العميد|اللواء|النقيب|الرائد|الملازم|المريض|المريضة|المتهم|الطالب|الطالبة|صديقي|أخي|اخوي|أبو|ابو|أم|السادة)(?![@AR@])';

  var FAMILY = set('الشبندر الجلبي الحداد النجار الخياط العطار الصباغ الخباز البزاز الصفار الجراح الحكيم الصدر الهدى الزهراء القزاز الدباغ الصراف البناء الوكيل الملا الحسين الحسن العباس الأمير الشمر الجبر الحمد العلي المالك الراوي');
  function isNisba(w) { return /^ال[\u0621-\u064A]{2,}[يى]$/.test(w); }
  function isName(w) { return NAMES[w] === 1 || /^عبد(?:ال)[\u0621-\u064A]{2,}$/.test(w); }

  function findNames(T, add, level) {
    var low = T.low, n = T.n, toks = [], m;
    var re = new RegExp('[' + AR + ']+', 'g');
    while ((m = re.exec(low))) toks.push({ w: m[0], s: m.index, e: m.index + m[0].length });
    function adj(i) { return i + 1 < toks.length && /^[ \t]{1,3}$/.test(low.slice(toks[i].e, toks[i + 1].s)); }
    // Extend a name from token i; returns the index after the last name token and counts.
    function extend(i, firstFree) {
      var j = i, solid = 0, cnt = 0, nis = 0;
      while (j < toks.length && cnt < 6) {
        if (j > i && !adj(j - 1)) break;
        var w = toks[j].w, ok = false;
        if ((w === 'عبد') && adj(j) && /^ال/.test(toks[j + 1].w)) { j += 2; cnt++; solid++; continue; }
        if (cnt > 0 && (w === 'بن' || w === 'ابن' || w === 'ابو' || w === 'ال' || w === 'بنت') && adj(j)) { j++; continue; }
        if (w === 'ذو' && adj(j) && toks[j + 1].w === 'الفقار') { j += 2; cnt++; solid++; continue; }
        if (isName(w)) { ok = true; if (!AMB[w]) solid++; }
        else if (cnt > 0 && (isNisba(w) || FAMILY[w]) && !STOP[w]) { ok = true; nis++; j++; cnt++; if (w === 'الهدى' || w === 'الزهراء') continue; break; }
        else if (cnt > 0 && /^الدين$/.test(w)) { ok = true; }
        else if (j === i && firstFree) ok = true;
        if (!ok) break;
        j++; cnt++;
      }
      return { j: j, cnt: cnt, solid: solid, nis: nis };
    }
    var byStart = Object.create(null);
    toks.forEach(function (t, i) { byStart[t.s] = i; });
    var used = [];
    function push(i, j, conf, off) { add(toks[i].s + (off || 0), toks[j - 1].e, 'person', conf); for (var k = i; k < j; k++) used[k] = 1; }

    // 1) after a title
    [[HARD, true], [SOFT, false]].forEach(function (p) {
      var r = R('(~)([ولبف]{0,2}' + p[0] + ')(\\s{0,3}(?:[/:：]\\s{0,2})?)(?=[@AR@])'), x;
      while ((x = r.exec(low))) {
        var at = x.index + x[0].length; r.lastIndex = x.index + x[1].length + x[2].length;
        var i = byStart[at]; if (i === undefined) continue;
        // chained titles: "السيد المهندس علي"
        var w = toks[i].w;
        if (/\n/.test(x[3])) continue;
        if (isName(w)) {
          var a = extend(i, false);
          if (a.cnt) {
            push(i, a.j, (p[1] || a.cnt > 1 || a.solid) ? 3 : 2);
            // an unknown word after the name may be a family name: only suggest it
            if (!a.nis && a.j < toks.length && adj(a.j - 1) && /^ال/.test(toks[a.j].w) && !STOP[toks[a.j].w] && toks[a.j].w.length > 4) add(toks[a.j].s, toks[a.j].e, 'person', 1);
          }
          continue;
        }
        if (STOP[w] || w.length < 3) continue;
        var b = extend(i, true);
        if (b.cnt > 1 && (b.solid || b.nis) && !/^ال/.test(w)) push(i, b.j, 2);
        else if (p[1] && !/^ال/.test(w) && !/^(?:بال|لل|وال)/.test(w)) push(i, i + 1, 2);
      }
    });
    // 2) runs of two or more known names
    for (var i = 0; i < toks.length; i++) {
      if (used[i]) continue;
      var w = toks[i].w, off = 0;
      if (!isName(w) && /^[ولبف]/.test(w) && isName(w.slice(1)) && w.length > 4) off = 1;
      if (!isName(w) && !off) continue;
      var prev = i > 0 && adj(i - 1) ? toks[i - 1].w : '';
      if (/^(?:محافظة|محافظه|شارع|ساحه|مدينه|قضاء|ناحيه|جامع|حسينيه|مدرسه|مستشفى|مستشفي|جامعه|الامام|حي|منطقه)$/.test(prev)) { continue; }
      if (w === 'باسم' && adj(i) && isName(toks[i + 1].w)) continue;
      if (adj(i) && PLACE_PAIR[w + ' ' + toks[i + 1].w]) { i++; continue; }
      var savedW = toks[i].w; if (off) toks[i].w = w.slice(1);
      var c = extend(i, false);
      toks[i].w = savedW;
      var first = off ? w.slice(1) : w;
      var good = c.cnt >= 3 || (c.cnt === 2 && (c.nis ? !AMB[first] : c.solid >= 1));
      if (good) { push(i, c.j, 3, off); i = c.j - 1; }
      else if (c.cnt === 1 && !AMB[first] && first.length > 2 && first !== 'عبد' && first !== 'نوح') {
        add(toks[i].s + off, toks[i].e, 'person', level >= 3 ? 2 : 1);
      }
    }
    // 3) Latin script names
    var LW = "[A-Z][A-Za-z'’]+(?:-[A-Z][A-Za-z'’]+)?", y;
    var lt = new RegExp('(^|[^' + LT + '])((?:Mr|Mrs|Ms|Miss|Dr|Eng|Engr|Prof|Sheikh|Capt|Hajji)\\.?\\s+|(?:[Nn]ame|[Ee]mployee|[Pp]atient)\\s*:\\s*)(' + LW + '(?:[ \\t]+(?:bin |al |Al )?' + LW + '){0,3})', 'g');
    while ((y = lt.exec(n))) {
      var f = y[3].split(/\s+/)[0].toLowerCase();
      if (LSTOP[f]) continue;
      var st = y.index + y[1].length + y[2].length; add(st, st + y[3].length, 'person', 3);
    }
    var ll = [], z, lw = /[A-Za-z][A-Za-z'’]*(?:-[A-Za-z'’]+)*/g;
    while ((z = lw.exec(n))) ll.push({ w: z[0], l: z[0].toLowerCase(), s: z.index, e: z.index + z[0].length });
    for (var a1 = 0; a1 < ll.length; a1++) {
      if (!LNAMES[ll[a1].l]) continue;
      if (/[@._\-\/\\0-9]/.test(n[ll[a1].s - 1] || ' ') || /[@_\/\\0-9]/.test(n[ll[a1].e] || ' ')) continue;
      var b1 = a1 + 1, sol = LAMB[ll[a1].l] ? 0 : 1;
      while (b1 < ll.length && b1 - a1 < 5 && /^[ \t]{1,2}(?:[A-Z]\.[ \t])?$/.test(n.slice(ll[b1 - 1].e, ll[b1].s)) &&
        (LNAMES[ll[b1].l] || /^al-?[a-z]{3,}/.test(ll[b1].l) && /^A/.test(ll[b1].w) && !/^(?:also|all|although|already|almost|always|alarm|along)$/.test(ll[b1].l) || /^[A-Z][a-z]{2,}$/.test(ll[b1].w) && /^[A-Z]/.test(ll[a1].w) && !LSTOP[ll[b1].l] && b1 - a1 < 3)) {
        if (LNAMES[ll[b1].l] && !LAMB[ll[b1].l]) sol++;
        b1++;
      }
      if (b1 - a1 >= 2 && sol) { add(ll[a1].s, ll[b1 - 1].e, 'person', 3); a1 = b1 - 1; }
      else if (b1 - a1 >= 2) { add(ll[a1].s, ll[b1 - 1].e, 'person', 2); a1 = b1 - 1; }
      else if (sol) add(ll[a1].s, ll[a1].e, 'person', level >= 3 ? 2 : 1);
    }
  }

  // ---------- passwords in context ----------
  var PWKEY = '(?:كلم[ةهات]+\\s+(?:ال)?(?:مرور|سر)|(?:ال)?باسو+رد(?:ات)?|(?:ال)?باسورد|(?:ال)?باس\\s?وورد|الرقم السري|رقم سري|رمز الدخول|الرمز السري|رمز سري|(?:رمز|كود|باس)\\s(?:ال)?واي\\s?فاي|رمز الشبكة|' +
    '(?:el|al|il)?\\s?(?:password|passwd|passcode|passphrase|pwd|psk|psksecret)|pass(?=\\s*[:=])|pin(?:\\s?code)?(?=\\s*(?:[:=]|is|هو))|pre-?shared\\s?key|ramz|ilramz|api[\\s_-]?key|secret(?:[\\s_-]?key)?(?=\\s*[:=])|access[\\s_-]?(?:key|token)|auth[\\s_-]?token|token(?=\\s*[:=])|community(?:\\s+string)?(?=\\s*[:=]))';
  var PWSTOP = set('required must should minimum policy reset change expired is are the a your new old incorrect wrong weak strong manager field length and or not with for protected hash null none true false نفس انتهت ضعيف ضعيفة قوية');
  // Arabic words that follow "password:" in ordinary prose and are not the password itself.
  var ARPWSTOP = set('يجب لا ليس غير مطلوب مطلوبة مطلوبه مهم مهمة ضروري ضرورية سري سرية شخصي شخصية خاطئة خاطئه صحيحة صحيحه جديدة جديده قديمة قديمه منتهية مفقودة نفسها نفسه ' +
    'تتكون يتكون تكون يكون ينبغي يرجى الرجاء يتم سيتم تم قيد هي هو في من على عن إلى مع بعد قبل عند لكل كل أن إن استخدم اكتب ادخل أدخل اضغط راجع غير تغيير اختر هذا هذه التي الذي ما لم لن قد');
  function findPasswords(T, add) {
    var low = T.low, n = T.n, r = R('~(' + PWKEY + ')'), m;
    while ((m = r.exec(low))) {
      var at = m.index + m[0].length;
      if (new RegExp('[' + LT + ']').test(low[at] || ' ') && !/^(?:ه|ها|ي|ك|كم|نا|s)(?![A-Za-z0-9\u0621-\u064A])/.test(low.slice(at))) continue;
      var line = n.slice(at, at + 110).split('\n');
      var rest = line[0], base = at;
      if (/^\s*[:=]?\s*$/.test(rest) && line.length > 1 && /[:=]/.test(rest)) { base = at + rest.length + 1; rest = ': ' + line[1]; base -= 2; }
      var sep = /^([^:=\n]{0,55}?)(?:[:=]+>?|\s(?:هو|هي|صار|صارت|اصبحت|اصبح|is|hiya|huwa|hwa|hya)(?=\s))\s*(?:ENC\s+)?["'«“`(\[]?/i.exec(rest);
      var v, vs, strong = false;
      if (sep) {
        var after = rest.slice(sep[0].length); v = /^\S+/.exec(after); vs = base + sep[0].length; strong = /[:=]/.test(sep[0]);
      } else v = null;
      if (v) {
        var val = strip(v[0]);
        if (plausible(val, strong)) { add(vs, vs + val.length, 'secret', 3); continue; }
        // one Arabic word: hidden after ":" or "=", only suggested after هو/هي
        if (/^[\u0621-\u064A]{3,}$/.test(val) && !ARPWSTOP[nkey(val)] && sep[1].trim().split(/\s+/).length <= 3) {
          if (strong) { add(vs, vs + val.length, 'secret', 3); continue; }
          if (/(?:هو|هي)\s*["'«“`(\[]?$/.test(sep[0])) add(vs, vs + val.length, 'secret', 1);
        }
      }
      // no separator: first token nearby that looks like a secret
      var wre = /\S+/g, w, k = 0;
      while ((w = wre.exec(rest)) && k < 8) {
        k++; var t = w[0].replace(/^["'«“`(\[:=]+/, ''), lead = w[0].length - t.length; t = strip(t);
        if (/[A-Za-z0-9]/.test(t) && !/^[\u0621-\u064A]/.test(t) && (/\d/.test(t) && (/[A-Za-z]/.test(t) || /[!@#$%^&*]/.test(t)) || /^\d{4,}$/.test(t) && k <= 3 || /[A-Za-z]/.test(t) && /[!@#$%^&*]/.test(t))) {
          add(base + w.index + lead, base + w.index + lead + t.length, 'secret', 3); break;
        }
      }
    }
    function strip(s) { return s.replace(/["'»”`)\],،؛;]+$/, '').replace(/[.؟?]$/, ''); }
    function plausible(s, strong) {
      if (s.length < 3 || /^\[/.test(s)) return false;
      if (PWSTOP[nkey(s)]) return false;
      if (/^[\u0621-\u064A]+$/.test(s)) return false;
      if (/^[A-Za-z]+$/.test(s)) return strong && s.length >= 4;
      return /[A-Za-z0-9]/.test(s);
    }
  }

  // ---------- pattern rules: [category, regex source, confidence, validator] ; group 1 = text before the value, group 2 = the value ----------
  var NO = '(?:\\s*(?:رقم|المرقم|المرقمة|ذي الرقم|بالرقم|ذو الرقم|ذي العدد|المرقمين|no|nr|number|num|id|[#:：.()]))';
  // Every repeated letter group must end in a separator and is bounded: the earlier form backtracked exponentially.
  var CODE = '((?:[@AR@]{1,2}\\s(?=[@AR@]{1,2}/))?(?:[A-Za-z]{1,12}[\\-_/. ]|[@AR@]{1,5}[./\\-]{1,2}\\s?){0,4}[A-Za-z]{0,12}\\d[A-Za-z0-9]*(?:[\\-_/.]{1,3}[A-Za-z0-9@AR@]+)*)';
  var NUMB = '\\d{1,3}(?:[,٬]\\d{3})+(?:\\.\\d+)?|\\d+(?:\\.\\d+)?';
  var CUR = '(?:دينار(?:ا|اً)?|دنانير|دولار(?:ا|اً)?|د\\.ع|يورو|iqd|usd|eur|euros?|dinars?|dollars?|\\$|€)';
  var MULT = '(?:\\s*(?:مليون|ملايين|مليار|مليارات|ألف|آلاف|تريليون|million|billion|thousand|mn|bn|k|m))?';
  // Obfuscated email. A bare \"at\" needs a spelled-out dot; \"@\" or \"[at]\" may use a plain dot.
  var WDOT = '(?:\\s*[\\[({]\\s*(?:dot|نقطة|\\.)\\s*[\\])}]\\s*|\\s+(?:dot|نقطة)\\s+)';
  var ANYDOT = '(?:' + WDOT + '|\\s*\\.\\s*)';
  var MLAB = '[a-z0-9_%+\\-]+';
  var TLD = '(?:com|net|org|edu|gov|info|iq|me|io|co|uk|de|tr)(?![a-z0-9])';
  var LOCAL = MLAB + '(?:(?:' + WDOT + '|\\.)' + MLAB + '){0,3}';
  var SYMAT = '(?:\\s*@\\s*|\\s*[\\[({]\\s*(?:at|@)\\s*[\\])}]\\s*)';
  // Spoken digits (English, Arabic, Iraqi); eight or more in a row read as a phone number.
  var DW = '(?:zero|oh|one|two|three|four|five|six|seven|eight|nine|صفر|واحد|وحدة|وحده|وحد|اثنين|اثنان|إثنين|ثنين|ثنتين|اتنين|ثلاثة|ثلاث|تلاثة|تلاته|تلات|أربعة|أربع|خمسة|خمس|ستة|ست|سبعة|سبع|ثمانية|ثمانيه|ثمان|تمانية|تمنية|تسعة|تسع)';
  var DWU = '(?:(?:double|triple)[ \\-]+)?و?' + DW + '(?![a-z@AR@])';
  var NOTUNIT = '(?![\\d]|[.,:/]\\d|\\s*(?:%|(?:أيام|يوم|يوما|أشهر|شهر|سنة|سنوات|ساعة|ساعات|دقيقة|دقائق|متر|أمتار|كم|مرات|days?|months?|years?|hours?|meters?|km)(?![a-z@AR@])))';
  function hasMark(m) { return /[\/\-_]|[A-Za-z]/.test(m); }
  var RULES = [
    ['secret', '()(-----begin [a-z ]*private key-----[\\s\\S]*?(?:-----end [a-z ]*private key-----|$))', 3],
    ['secret', '(^|[^A-Za-z0-9])((?:ghp_|gho_|github_pat_|glpat-|hf_|sk-|sk_live_|rk_live_|xox[abprs]-|akia|aiza|ya29\\.)[A-Za-z0-9_\\-]{12,})', 3],
    ['secret', '(^|[^A-Za-z0-9])(eyj[A-Za-z0-9_\\-]{8,}\\.[A-Za-z0-9_\\-]{8,}(?:\\.[A-Za-z0-9_\\-]*)?)', 3],
    ['secret', '(bearer\\s+)([A-Za-z0-9._\\-]{16,})', 3],
    ['secret', '((?:^|\\s)enc\\s+)([A-Za-z0-9+/=]{10,})', 3],
    ['secret', '()([a-z][a-z0-9+.\\-]*://[^\\s:/@]+:[^\\s@/]+@[^\\s]+)', 3],
    ['secret', '(~(?:رمز (?:ال)?(?:تحقق|تفعيل|تأكيد)|كود (?:ال)?(?:تحقق|تفعيل|تأكيد)|الكود|otp|cvv2?|cvc|verification code)[^\\d\\n]{0,22})(\\d{3,8})(?!\\d)', 3],
    ['email', '(^|[^A-Za-z0-9._%+\\-])([A-Za-z0-9._%+\\-]+\\s?@\\s?[A-Za-z0-9\\-]+(?:\\.[A-Za-z0-9\\-]+)*\\.[A-Za-z]{2,})', 3],
    ['user', '(~(?:اسم المستخدم|اليوزر\\s?(?:نيم)?|يوزر(?:\\s?نيم)?|user\\s?name|user|login|account name)\\s*(?:[:=]|هو|is)\\s*)([A-Za-z0-9][A-Za-z0-9._\\\\@\\-]{1,40})', 3, function (v) { return !/^(?:is|the|name|and|password)$/.test(v); }],
    ['user', '(^|[^A-Za-z0-9\\\\:])([A-Z][A-Z0-9\\-]{1,14}\\\\[A-Za-z][A-Za-z0-9._\\-]{1,30})', 3, null, 'n'],
    ['email', '(^|[^a-z0-9._%+\\-])(' + LOCAL + SYMAT + MLAB + '(?:' + ANYDOT + MLAB + '){0,3}?' + ANYDOT + TLD + ')', 3],
    ['email', '(^|[^a-z0-9._%+\\-])((?!(?:look|looking|it|is|are|me|us|them|work|works|worked)\\s)' + LOCAL + '\\s+at\\s+(?!(?:the|a|an|this|that|its|our|your|their)\\s)' + MLAB + '(?:' + WDOT + MLAB + '){0,3}?' + WDOT + TLD + ')', 3],
    // phones
    ['phone', '(^|[^a-z@AR@])((?:(?:plus|زائد)\\s+)?' + DWU + '(?:[ \\t,،.\\-]+' + DWU + '){7,})', 3],
    ['phone', '(^|[^0-9A-Za-z+.\\-/])((?:(?:\\+|00)\\s?964[ \\-.()]{0,2}0?|0)?7[3-9](?:[ \\-.]?\\d){8})(?![\\d])', 3],
    ['phone', '(^|[^0-9A-Za-z+])((?:\\+|00)[1-9](?:[ \\-.()]{0,2}\\d){7,14})(?!\\d)', 3],
    ['phone', '(~(?:هاتف(?:ه|ها|ي)?|الهاتف|تلفون(?:ه|ها|ي)?|التلفون|موبايل(?:ه|ها|ي)?|الموبايل|رقمي|رقم الوات?ساب|واتساب|phone|mobile|tel|whatsapp|raqmi|rakmi|telephone)[^\\d\\n+]{0,18})(\\+?\\d(?:[ \\-.]?\\d){4,13})(?!\\d)', 3],
    // ids
    ['id', '(~(?:الرقم الوطني|البطاقة (?:الوطنية|الموحدة)|بطاقة (?:السكن|وطنية|موحدة)|البطاقة التموينية|هوية الأحوال|هوية(?=\\s*(?:رقم|:))|رقم (?:ال)?هوي(?:ة|ته|تي|تها)|هويته|هويتي|هويتها|الهوية|جنسية|رقم (?:ال)?جواز|جواز(?: سفر)?(?:ه|ها|ي)?|الجواز|إجازة السوق|إجازة سوق|national id|id (?:no|number|card)|passport|driving licen[sc]e|hawiya|hawiyti|jawaz(?:i)?|الرقم الوظيفي|رقم الموظف|الرقم الإحصائي|رقم الباج|الباج|employee (?:id|no|number)|badge|staff (?:id|no))[^\\d\\n]{0,28}?)((?:[A-Za-z]{1,3}-?)?\\d[A-Za-z0-9\\-/]{2,18})', 3],
    ['id', '(^|[^0-9A-Za-z+.\\-/,])((?:19|20)\\d{10})(?![\\d.,])', 2],
    ['id', '(^|[^0-9A-Za-z+.\\-/,])([ABGS]\\d{8})(?![A-Za-z0-9])', 2, null, 'n'],
    // banking
    ['bank', '(^|[^0-9A-Za-z])(\\d(?:[ \\-]?\\d){12,18})(?!\\d)', 3, luhn],
    ['bank', '(^|[^A-Za-z0-9])([a-z]{2}\\d{2}(?: ?[a-z0-9]{4}){2,7}(?: ?[a-z0-9]{1,3})?)(?![A-Za-z0-9])', 3, ibanOk],
    ['bank', '(~(?:رقم (?:ال)?حساب(?:ه|ها|ي|نا)?|حساب(?:ه|ها|ي|نا)?(?: المصرفي)?|الحساب(?: المصرفي)?|الآيبان|آيبان|iban|account(?: no| number| num)?|acct|raqam (?:al)?(?:hisab|7sab)|(?:hisabi|7sabi|hsabi)|كي\\s?كارد|الكي\\s?كارد|رقم (?:ال)?بطاقة|ماستر\\s?كارد|فيزا|card(?: no| number)?|swift)[^\\d\\n]{0,24}?)((?:[A-Za-z]{2}\\d{2}[A-Za-z0-9 ]{8,30}|\\d(?:[ \\-]?\\d){5,22}))', 3],
    // network
    ['net', '(^|[^0-9A-Za-z.])(\\d{1,3}(?:\\.\\d{1,3}){3}(?:/\\d{1,2}|:\\d{1,5})?)(?![0-9A-Za-z]|\\.\\d)', 3, function (v, pre, low, s) {
      if (!v.split(/[\/:]/)[0].split('.').every(function (x) { return +x < 256; })) return false;
      return !/(?:version|ver|\bv|الاصدار|اصدار|النسخه|firmware|build)\.?\s*$/.test(low.slice(Math.max(0, s - 14), s));
    }],
    ['net', '(^|[^0-9A-Fa-f:\\-.])([0-9a-f]{2}(?:[:\\-][0-9a-f]{2}){5}|[0-9a-f]{4}\\.[0-9a-f]{4}\\.[0-9a-f]{4})(?![0-9a-f:\\-])', 3],
    ['net', '(^|[^0-9A-Za-z:])((?:[0-9a-f]{1,4}:){7}[0-9a-f]{1,4}|(?:[0-9a-f]{1,4}:){1,6}:(?:[0-9a-f]{1,4}(?::[0-9a-f]{1,4}){0,5})?)(?:/\\d{1,3})?(?![0-9A-Za-z:])', 3, function (v) { return v.length > 5; }],
    ['host', '(^|[^A-Za-z0-9@.\\-/])((?:https?://)?(?!www\\.)(?:[a-z0-9\\-]+\\.)+(?:local|lan|internal|intranet|intra|corp|home|oil\\.gov\\.iq)(?::\\d+)?(?:/[^\\s<>"]*)?)(?![A-Za-z0-9])', 3],
    ['host', '()(https?://(?:localhost|10\\.|192\\.168\\.|172\\.(?:1[6-9]|2\\d|3[01])\\.|[a-z0-9\\-]+(?=[:/]))[^\\s<>"]*)', 3],
    ['host', '(~(?:hostname|host name|server name|computer name|اسم (?:ال)?(?:خادم|سيرفر|جهاز|حاسبة))\\s*(?:[:=]|هو|is)?\\s*)([A-Za-z][A-Za-z0-9\\-_.]{2,40})', 3],
    ['host', '(^|[^A-Za-z0-9\\-_])((?:srv|dc|fw|sw|db|web|mail|app|file|vpn|rtr|core|esx|hmi|plc|rtu|scada|historian)[\\-_][a-z0-9]+(?:[\\-_][a-z0-9]+)*)(?![A-Za-z0-9])', 3, function (v) { return /\d/.test(v); }],
    ['path', '(^|[^A-Za-z0-9])(\\\\\\\\[A-Za-z0-9._\\-]+\\\\[^\\s"<>|]+|[a-z]:\\\\[^\\s"<>|]+|/(?:home|users|mnt|srv|etc|var)/[^\\s"<>|]+)', 3],
    // places
    ['geo', '(^|[^0-9.])(-?\\d{1,3}\\.\\d{3,}\\s*[°]?\\s*[nsNS]?\\s*[,،;/ ]\\s*-?\\d{1,3}\\.\\d{3,}\\s*[°]?\\s*[ew]?)(?![0-9.])', 3, function (v) {
      var p = v.match(/-?\d{1,3}\.\d+/g); return Math.abs(+p[0]) <= 90 && Math.abs(+p[1]) <= 180;
    }],
    ['geo', '()(\\d{1,3}\\s*°\\s*\\d{1,2}\\s*[\'′’]\\s*(?:\\d{1,2}(?:\\.\\d+)?\\s*["″”])?\\s*[nsew]?(?:\\s*[,،]?\\s*\\d{1,3}\\s*°\\s*\\d{1,2}\\s*[\'′’]\\s*(?:\\d{1,2}(?:\\.\\d+)?\\s*["″”])?\\s*[nsew]?)?)', 3],
    ['geo', '()(https?://(?:maps\\.app\\.goo\\.gl|goo\\.gl/maps|maps\\.google\\.[a-z.]+|www\\.google\\.[a-z.]+/maps)[^\\s]*)', 3],
    ['address', '(~)((?:محلة|م)\\s*[:/.]?\\s*\\d{1,4}\\s*[\\-،,/ ]*\\s*(?:زقاق|ز)\\s*[:/.]?\\s*\\d{1,4}(?:\\s*[\\-،,/ ]*\\s*(?:دار|د|بيت)\\s*[:/.]?\\s*\\d{1,5}(?:/\\d+)?)?)', 3],
    ['address', '(~(?:عنوان السكن|عنوان(?:ه|ها|ي)|السكن|يسكن في|تسكن في|ساكن ب|اسكن في|home address|address)\\s*[:：]?\\s*)((?:في )?[^\\n.،,؛;:]{4,60})', 2, function (v, pre) { return /[:：]\s*$/.test(pre) || /^(?:حي|محله|شارع|منطقه|قضاء|في)/.test(v) || /\d/.test(v); }],
    ['address', '(~(?:ال)?)(شارع\\s*(?:(?:رقم(?:ه)?|المرقم)\\s*)?[:#]?\\s*\\d{1,3}' + NOTUNIT + ')', 3],
    ['address', '(^|[^a-z0-9])((?:street|st\\.)\\s*(?:(?:no\\.?|number|#)\\s*)?\\d{1,3}' + NOTUNIT + ')', 3],
    // oil and paperwork
    ['well', '(~(?:بئر|البئر|آبار|الآبار|بير|البير|wells?)\\s*(?:رقم|المرقم|no\\.?|number|#|:)?\\s*)((?:[A-Za-z]{1,12}|(?!(?:رقم|رقمه|انتاجه|بعمق|عمقه|في|من|على|تم|الى)' + END + ')[@AR@]{2,14}(?:\\s(?:غرب|شرق|شمال|جنوب|[@AR@]{3,10}))?)?\\s?[\\-_/]?\\s?\\d{1,4}[A-Za-z]{0,2}(?:-?\\d{1,2})?)(?![\\d])' + END, 3],
    ['well', '(^|[^A-Za-z0-9\\-/])((?:BU|BUZ|BZ|FQ|FK|AG|AGH|HF|HFY|MJ|RU|ZB|WQ|NS|GH|NR|DJ|KM|AM|RF|HW)-\\d{1,4}[A-Z]{0,3}(?:-?\\d{1,2})?)(?![A-Za-z0-9])', 3, null, 'n'],
    ['contract', '(~(?:ال)?(?:عقد|مناقصة|طلبية|أمر\\s(?:ال)?شراء|امر\\s(?:ال)?شراء|(?:contract|agreement|tender|rfq|rfp|purchase order|p\\.?o\\.?)(?![A-Za-z]))' + NO + '*\\s*)' + CODE, 3, function (v, pre) {
      return new RegExp('(?:رقم|مرقم|عدد|no|nr|number|num|#|:)').test(pre.slice(2)) || hasMark(v);
    }],
    ['contract', '(^|[^A-Za-z0-9])((?:PO|RFQ|RFP|ITT|CON|CTR)[\\-_/ ]?\\d{2,}(?:[\\-_/]\\d+)*)(?![A-Za-z0-9])', 3, null, 'n'],
    ['letter', '(~(?:كتاب(?:كم|نا|هم)?|الكتاب|مذكرة|المذكرة|مذكرتكم|(?:ال)?أمر (?:ال)?(?:إداري|ديواني|وزاري)|(?:ال)?إعمام|العدد|بالعدد|ذي العدد|المرقم|(?:letter|memo|ref(?:erence)?)(?![A-Za-z]))' + NO + '*\\s*)' + CODE, 3, function (v, pre) {
      return /(?:رقم|مرقم|ذي العدد|بالعدد|no|#)/.test(pre) || /امر /.test(pre) && digits(v).length >= 2 || hasMark(v) || (/:/.test(pre) && digits(v).length >= 3);
    }],
    ['letter', '(~(?:كتاب|الكتاب|مذكرة|إعمام)(?:\\s+[@AR@]{2,14}){1,5}\\s+(?:رقم|المرقمة?|ذي العدد|بالعدد)\\s*[:(]?\\s*)' + CODE, 3],
    ['money', '(^|[^0-9A-Za-z.,/\\-])((?:' + NUMB + ')' + MULT + '\\s*' + CUR + ')(?![A-Za-z])', 3],
    ['money', '(^|[^0-9A-Za-z])((?:\\$|€|usd|iqd)\\s?(?:' + NUMB + ')' + MULT + ')(?![\\d])', 3],
    ['money', '(~(?:راتب(?:ه|ها|ي|هم)?|الراتب|المخصصات|قيمة العقد|كلفة|بكلفة|الكلفة|مبلغ|بمبلغ|salary|ratib(?:i|a)?)[^\\d\\n]{0,24}?)((?:' + NUMB + ')' + MULT + ')(?![\\d/%])', 3],
    ['prod', '(^|[^0-9A-Za-z.,/\\-])((?:' + NUMB + ')' + MULT + '\\s*(?:برميل(?:ا|اً)?(?:\\s*(?:باليوم|يومياً?|/\\s*(?:ال)?يوم|في اليوم))?|bbls?(?:/d(?:ay)?)?|bopd|bwpd|bpd|barrels?(?: per day)?|mmscfd?|mscfd?|مقمق(?:/يوم)?|psig?|بار|kpa|mpa))' + END, 3],
    ['num', '(~(?:الرقم التسلسلي|رقم تسلسلي|سيريال(?: نمبر)?|serial(?: no\\.?| number)?|s/n|sn|imei|رقم (?:ال)?سيارة|لوحة (?:ال)?سيارة|رقم (?:ال)?لوحة|plate(?: no)?)\\s*[:#.=]?\\s*)([A-Za-z0-9@AR@]{0,12}[\\- ]?\\d[A-Za-z0-9\\-]{2,25})', 3],
    ['num', '(~(?:رقم (?:ال)?سيارة|لوحة (?:ال)?سيارة|رقم (?:ال)?لوحة)\\s*[:#]?\\s*)(\\d{1,3}\\s?[@AR@A-Za-z]{1,2}\\s?\\d{3,6})', 3],
    ['num', '(^|[^0-9A-Za-z.,/\\-_])(\\d{9,})(?![0-9A-Za-z.,])', 2],
    // strict only
    ['asset', '(^|[^A-Za-z0-9\\-/])((?!(?:CVE|ISO|IEC|IEEE|RFC|NIST|SHA|AES|RSA|UTF|GPT|RTX|GTX|COVID|WPA|TLS|API|USB|PDF|CIS|SP)-)[A-Z]{1,4}-\\d{2,5}[A-Z]?(?:/[A-Z])?)(?![A-Za-z0-9\\-])', 2, null, 'n'],
    ['field', '(~(?:حقل|حقول|field)\\s+)((?:ال|أبو |غرب |شرق |نهر )?[@AR@]{3,12}|[A-Za-z][a-z]{3,})', 2],
    ['field', '(~)([وبلف]?(?:البزركان|بزركان|الفكة|أبو غرب|الحلفاية|حلفاية|مجنون|الرميلة|الزبير|غرب القرنة|buzurgan|halfaya|fauqi|abu ghirab|majnoon|rumaila|zubair|west qurna))' + END, 2],
    ['org', '(~(?:شركة|الشركة|مصرف|مكتب|مقاولات)\\s+)((?!(?:من|في|على|التي|الى|عامة)' + END + ')[@AR@]{2,14}(?:\\s+ال[@AR@]{2,14})?)', 2],
    ['org', '(~)(petrochina|cnooc|schlumberger|halliburton|baker hughes|weatherford|huawei|lukoil|basra oil|missan oil(?: company)?|eni|totalenergies|bp|exxonmobil)' + END, 2],
    ['date', '(^|[^0-9A-Za-z./\\-])(\\d{1,2}\\s?[/\\-.]\\s?\\d{1,2}\\s?[/\\-.]\\s?(?:19|20)\\d{2}|(?:19|20)\\d{2}\\s?[/\\-.]\\s?\\d{1,2}\\s?[/\\-.]\\s?\\d{1,2})(?![0-9A-Za-z/\\-])', 2],
    ['date', '(^|[^0-9])(\\d{1,2}\\s+(?:كانون (?:الثاني|الأول)|شباط|آذار|نيسان|أيار|حزيران|تموز|آب|أيلول|تشرين (?:الأول|الثاني)|يناير|فبراير|مارس|أبريل|مايو|يونيو|يوليو|أغسطس|سبتمبر|أكتوبر|نوفمبر|ديسمبر|jan[a-z]*|feb[a-z]*|mar(?:ch)?|apr[a-z]*|may|june?|july?|aug[a-z]*|sep[a-z]*|oct[a-z]*|nov[a-z]*|dec[a-z]*)(?:\\s+(?:19|20)\\d{2})?)' + END, 2],
    ['url', '()((?:https?://|www\\.)[^\\s<>"]+)', 2]
  ].map(function (r) { return { cat: r[0], re: R(r[1], r[4] === 'n' ? 'g' : 'gi'), conf: r[2], ok: r[3], on: r[4] || 'low' }; });
  // Birth dates are identity data at every level, unlike ordinary dates.
  RULES.push({ cat: 'id', re: R('(~(?:تاريخ (?:ال)?(?:ميلاد|تولد|ولادة)(?:ه|ها|ي)?|مواليد|المواليد|تولد|date of birth|dob|born(?: on)?)\\s*[:：]?\\s*)(\\d{1,4}(?:\\s?[/\\-.]\\s?\\d{1,4}){0,2})(?!\\d)', 'gi'), conf: 3, on: 'low' });

  // ---------- document-level warnings ----------
  var MARKS = [
    R('~(سري للغاية|سري جداً?|سري وشخصي|سري وعاجل|سري وفوري|محدود التداول|سري ومكتوم|للاستخدام الداخلي(?: فقط)?|غير قابل للنشر|لا يجوز تداوله?|top secret|strictly confidential|company confidential|confidential|internal use only|restricted distribution)' + END, 'i'),
    R('(?:^|\\n)\\s*[«"(\\[*]*\\s*(سري)\\s*[»")\\]*]*\\s*(?:\\n|$)', 'i'),
    R('~(?:درجة (?:ال)?(?:سرية|كتمان)|تصنيف (?:ال)?وثيقة)\\s*[:：]?\\s*(سري|سرية|مكتوم|محدود)' + END, 'i')
  ];
  var TOPICS = [
    ['health', 'معلومات صحية', R('~(?:ال)?(?:تقرير(?: ال)?طبي|مريض|مريضة|تشخيص|مصاب(?:ة)? ب|سرطان|السكري|اكتئاب|عملية جراحية|diagnosis|diagnosed|patient)' + END, 'i')],
    ['probe', 'تحقيق أو مخالفة', R('~(?:ال)?(?:لجنة(?: ال)?تحقيقية|مجلس تحقيقي|تحقيق إداري|تحقيقية|اختلاس|رشوة|فساد مالي|عقوبة|شكوى ضد|investigation|bribery|fraud)' + END, 'i')],
    ['sec', 'تفاصيل أمنية', R('~(?:ال)?(?:ثغرة|ثغرات|اختراق|تم اختراق|config system|config firewall|vulnerabilit(?:y|ies)|penetration test|exploit|set srcintf)' + END, 'i')],
    ['safety', 'حادث أو إصابة عمل', R('~(?:حادث عمل|إصابة عمل|وفاة|انفجار|تسرب غاز|h2s|lost time injury|fatality)' + END, 'i')]
  ];

  // ---------- analyze ----------
  function analyze(text, opt) {
    opt = opt || {};
    var level = opt.level || 2, ov = opt.cats || {};
    var T = normalize(text), raw = [];
    function isOn(c) { return ov[c] === undefined ? CATS[c].level <= level : !!ov[c]; }
    function add(s, e, cat, conf, label) {
      while (s < e && /\s/.test(T.low[s])) s++;
      while (e > s && /[\s]/.test(T.low[e - 1])) e--;
      if (e > s) raw.push({ s: s, e: e, cat: cat, conf: conf, label: label });
    }
    var prot = [], pm, pre = tokenRegex(null);
    while ((pm = pre.exec(T.n))) prot.push([pm.index, pm.index + pm[0].length]);

    RULES.forEach(function (r) {
      if (!isOn(r.cat)) return;
      var str = r.on === 'n' ? T.n : T.low, m; r.re.lastIndex = 0;
      while ((m = r.re.exec(str))) {
        var s = m.index + m[1].length, v = m[2];
        var tail = /[.,،؛;:)\]}»"'!؟?]+$/.exec(v);
        if (tail && r.cat !== 'secret' && r.cat !== 'geo' && r.cat !== 'money') v = v.slice(0, -tail[0].length);
        if (v && (!r.ok || r.ok(v, m[1], T.low, s))) add(s, s + v.length, r.cat, r.conf);
        r.re.lastIndex = Math.max(s + Math.max(v.length, 1), m.index + 1);
      }
    });
    if (isOn('secret')) {
      findPasswords(T, add);
      var he = /[A-Za-z0-9+\/_=\-]{24,}/g, h;
      while ((h = he.exec(T.n))) if (/\d/.test(h[0]) && /[a-z]/.test(h[0]) && /[A-Z]/.test(h[0]) && !/^(?:https?|www)/.test(h[0]) && !/[\/]{1}.*[\/].*[\/]/.test(h[0])) add(h.index, h.index + h[0].length, 'secret', 2);
    }
    if (isOn('person')) findNames(T, add, level);

    // user dictionary: [{t:'word', c:'custom'}]
    (opt.dict || []).forEach(function (d) {
      var k = nkey(d.t); if (k.length < 2) return;
      eachWhole(T.low, k, true, function (s, e) { add(s, e, CATS[d.c] ? d.c : 'custom', 4); });
    });
    // manual marks: values the user tapped
    (opt.manual || []).forEach(function (d) {
      var k = nkey(d.t); if (!k) return;
      eachWhole(T.low, k, false, function (s, e) { add(s, e, CATS[d.c] ? d.c : 'custom', 5); });
    });

    raw = raw.filter(function (x) { return !prot.some(function (p) { return x.s < p[1] && x.e > p[0]; }); });

    // merge overlaps: the longest member names the cluster, the span covers all members
    raw.sort(function (a, b) { return a.s - b.s || b.e - a.e; });
    var out = [], cur = null;
    raw.forEach(function (x) {
      if (cur && x.s < cur.e) {
        var manual = x.conf >= 4 || cur.conf >= 4;
        // a weak guess never stretches a firm hit
        if (!manual && x.conf === 1) return;
        if (!manual && cur.conf === 1) { cur.s = Math.min(cur.s, x.s); cur.e = Math.max(cur.e, x.e); cur.cat = x.cat; cur.conf = x.conf; cur.len = x.e - x.s; return; }
        var better = x.conf >= 4 && x.conf > cur.conf || !(cur.conf >= 4 && cur.conf > x.conf) &&
          ((x.e - x.s) > cur.len || (x.e - x.s) === cur.len && PRIO.indexOf(x.cat) < PRIO.indexOf(cur.cat));
        if (better) { cur.cat = x.cat; cur.len = x.e - x.s; }
        cur.e = Math.max(cur.e, x.e); cur.conf = Math.max(cur.conf, x.conf);
      } else { cur = { s: x.s, e: x.e, cat: x.cat, conf: x.conf, len: x.e - x.s }; out.push(cur); }
    });

    // propagate: the same value elsewhere in the text is hidden too
    var seen = Object.create(null), extra = [];
    out.forEach(function (x) {
      if (x.conf < 2) return;
      var v = T.low.slice(x.s, x.e), k = v.replace(/\s+/g, ' ');
      if (k.length >= 4 && !seen[k]) { seen[k] = 1; eachWhole(T.low, k, false, function (s, e) { extra.push({ s: s, e: e, cat: x.cat, conf: 2 }); }); }
      if (x.cat === 'person' && / /.test(k)) {
        var f = k.split(' ')[0];
        if (f.length >= 3 && f !== 'عبد' && !AMB[f] && !LAMB[f] && !seen[f]) { seen[f] = 1; eachWhole(T.low, f, false, function (s, e) { extra.push({ s: s, e: e, cat: 'person', conf: 2 }); }); }
      }
    });
    extra.forEach(function (x) {
      var hit = out.filter(function (o) { return x.s < o.e && x.e > o.s; });
      if (!hit.length) out.push({ s: x.s, e: x.e, cat: x.cat, conf: x.conf });
      else if (hit.length === 1 && hit[0].conf === 1) { hit[0].conf = 2; }
    });
    out.sort(function (a, b) { return a.s - b.s; });

    var allow = Object.create(null); (opt.allow || []).forEach(function (w) { allow[nkey(w)] = 1; });
    var spans = [];
    out.forEach(function (x) {
      var s = T.map[x.s], e = T.map[x.e - 1] + 1;
      while (e < text.length && text.charCodeAt(e) >= 0x064B && text.charCodeAt(e) <= 0x0652) e++;
      var v = text.slice(s, e);
      if (allow[nkey(v)]) return;
      spans.push({ s: s, e: e, v: v, cat: x.cat, conf: Math.min(x.conf, 3), hide: x.conf >= 2, key: nkey(v) });
    });
    var mark = null;
    MARKS.some(function (r) { var m = r.exec(T.low); if (m) { var a = m.index + m[0].lastIndexOf(m[1]); mark = text.slice(T.map[a], T.map[a + m[1].length - 1] + 1); } return !!m; });
    var topics = TOPICS.filter(function (t) { return t[2].test(T.low); }).map(function (t) { return { id: t[0], name: t[1] }; });
    return { spans: spans, mark: mark, topics: topics };
  }
  // Find whole-word occurrences; with prefix=true an attached Arabic و/ب/ل/ف/ك/ال prefix is allowed but not covered.
  function eachWhole(low, k, prefix, cb) {
    var r = new RegExp('(^|[^' + LT + '])' + (prefix ? '((?:[وبلفك]{0,2}(?:ال)?)?)' : '()') + '(' + esc(k).replace(/ /g, '\\s+') + ')(?![' + LT + '])', 'g'), m;
    while ((m = r.exec(low))) { var s = m.index + m[1].length + m[2].length; cb(s, s + m[3].length); r.lastIndex = s + m[3].length; }
  }

  // ---------- tokens ----------
  var LABELS = {}; Object.keys(CATS).forEach(function (c) { LABELS[CATS[c].ar] = c; LABELS[CATS[c].en] = c; LABELS[nkey(CATS[c].ar)] = c; });
  function tokenRegex() {
    var l = Object.keys(LABELS).sort(function (a, b) { return b.length - a.length; }).map(esc).join('|');
    var sp = '[\\s\\u200B-\\u200F\\u202A-\\u202E\\u2066-\\u2069*`]*', num = '([0-9\\u0660-\\u0669\\u06F0-\\u06F9]+)';
    return new RegExp('[\\[［【(<{]' + sp + '(' + l + ')' + sp + '[_\\-–\\\\ ]+' + sp + num + sp + '[\\]］】)>}]|(?:^|(?![' + LT + ']).)()(' + l + ')\\\\?_' + num + '(?![0-9])', 'gi');
  }
  function tok(cat, n, lang) { return '[' + CATS[cat][lang] + '_' + n + ']'; }
  function pickLang(text) {
    var a = (text.match(/[\u0621-\u064A]/g) || []).length, b = (text.match(/[A-Za-z]/g) || []).length;
    return a * 1.2 >= b ? 'ar' : 'en';
  }
  // mode: 'token' (reversible) or 'black' (permanent)
  function mask(text, spans, opt) {
    opt = opt || {};
    var lang = opt.lang === 'ar' || opt.lang === 'en' ? opt.lang : pickLang(text);
    var cnt = {}, byKey = Object.create(null), map = [], parts = [], pos = 0, out = '', m, r = tokenRegex();
    (opt.vault || []).forEach(function (x) {
      var q = /_(\d+)\]$/.exec(x.t); if (!q) return;
      cnt[x.c] = Math.max(cnt[x.c] || 0, +q[1]);
      if (LABELS[x.t.slice(1, x.t.lastIndexOf('_'))] && x.t === tok(x.c, +q[1], lang)) byKey[x.c + '|' + nkey(x.v)] = x.t;
    });
    while ((m = r.exec(text))) { var c0 = LABELS[m[1] || m[4]] || LABELS[(m[1] || m[4]).toUpperCase()], k0 = +nkey(m[2] || m[5]); if (c0) cnt[c0] = Math.max(cnt[c0] || 0, k0); }
    spans.forEach(function (x) {
      if (!x.hide) return;
      if (x.s < pos) return;
      out += text.slice(pos, x.s);
      var t;
      if (opt.mode === 'black') t = '█████';
      else {
        var id = x.cat + '|' + x.key;
        if (!byKey[id]) { cnt[x.cat] = (cnt[x.cat] || 0) + 1; byKey[id] = tok(x.cat, cnt[x.cat], lang); map.push({ t: byKey[id], v: x.v, c: x.cat }); }
        t = byKey[id];
      }
      x.token = t; parts.push({ s: out.length, e: out.length + t.length }); out += t; pos = x.e;
    });
    out += text.slice(pos);
    return { text: out, map: map, lang: lang, count: parts.length };
  }
  function restore(text, map) {
    var idx = Object.create(null), used = Object.create(null), unknown = Object.create(null), n = 0;
    map.forEach(function (x) { var m = /\[(.+)_(\d+)\]/.exec(x.t); if (m) idx[LABELS[m[1]] + '_' + m[2]] = x; });
    var segs = [];
    var last = 0, r = tokenRegex(), m, out = '';
    while ((m = r.exec(text))) {
      var lab = m[1] || m[4], c = LABELS[lab] || LABELS[lab.toUpperCase()] || LABELS[nkey(lab)], num = +nkey(m[2] || m[5]);
      var s = m.index, full = m[0];
      if (m[4]) { var off = full.length - (/[^\s]*$/.exec(full) ? full.slice(full.search(new RegExp(esc(lab), 'i'))).length : 0); s += off; full = full.slice(off); }
      var hit = idx[c + '_' + num];
      if (hit) { out += text.slice(last, s); segs.push([out.length, out.length + hit.v.length]); out += hit.v; last = s + full.length; used[hit.t] = 1; n++; }
      else unknown[full] = 1;
    }
    out += text.slice(last);
    return { text: out, count: n, segs: segs, missing: map.filter(function (x) { return !used[x.t]; }), unknown: Object.keys(unknown) };
  }
  var NOTE = {
    ar: 'ملاحظة: النص يحتوي رموزاً بين أقواس مثل {x}. هي بدائل لبيانات محجوبة. أبقِها في جوابك كما هي حرفياً، ولا تترجمها ولا تخمّن معناها.',
    en: 'Note: the text contains bracketed tokens such as {x}. They stand for withheld data. Keep them exactly as written in your answer; do not translate them or guess what they mean.'
  };
  function note(lang, map) { return NOTE[lang].replace('{x}', map.length ? map[0].t : tok('person', 1, lang)); }

  root.Sitr = { version: '1.2-ext', CATS: CATS, analyze: analyze, mask: mask, restore: restore, note: note, pickLang: pickLang, nkey: nkey, normalize: normalize, luhn: luhn };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.Sitr;
})(typeof window !== 'undefined' ? window : globalThis);
