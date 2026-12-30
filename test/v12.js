// 30 cases written before the 1.2 fixes. [text, mustHide[], mustStay[], suggestOnly[]]  All values invented.
const S = require('../src/engine.js');
const C = [
 // passwords
 ['كلمة السر: سنبلة', ['سنبلة'], ['كلمة السر']],
 ['الباسورد = تفاحة وبعدها اضغط دخول', ['تفاحة'], ['اضغط دخول']],
 ['كلمة المرور للحاسبة الجديدة: بغداد', ['بغداد'], ['للحاسبة الجديدة']],
 ['كلمة المرور هي عصفور', [], [], ['عصفور']],
 ['الرمز السري هو نخيل، لا تعطيه لأحد', [], ['لأحد'], ['نخيل']],
 ['كلمة المرور ضرورية لكل موظف', [], ['كلمة المرور ضرورية لكل موظف']],
 ['كلمة السر: يجب تغييرها كل شهر', [], ['يجب تغييرها كل شهر']],
 ['نسيت كلمة المرور أمس', [], ['نسيت كلمة المرور أمس']],
 // obfuscated email
 ['راسلني على omar.k @ yahoo . com لطفاً', ['omar.k @ yahoo . com'], ['راسلني','لطفاً']],
 ['send it to sara dot nabil at outlook dot com today', ['sara dot nabil at outlook dot com'], ['send it to','today']],
 ['my address is m.jabar[at]proton(dot)me', ['m.jabar[at]proton(dot)me'], ['my address is']],
 ['الإيميل حيدر؟ لا، هو haider92 [at] gmail [dot] com', ['haider92 [at] gmail [dot] com'], ['الإيميل']],
 ['ايميلي noor نقطة sami at hotmail نقطة com', ['noor نقطة sami at hotmail نقطة com'], ['ايميلي']],
 ['We will look at the report and connect the dot later', [], ['look at the report and connect the dot later']],
 ['Meet me at gate three. Come at noon.', [], ['at gate three. Come at noon.']],
 ['The red dot at the top of the screen means recording', [], ['red dot at the top of the screen']],
 // phone in words
 ['call me on zero seven eight one two three four five six seven nine', ['zero seven eight one two three four five six seven nine'], ['call me on']],
 ['رقمه صفر سبعة سبعة واحد اثنين ثلاثة اربعة خمسة ستة سبعة ثمانية', ['صفر سبعة سبعة واحد اثنين ثلاثة اربعة خمسة ستة سبعة ثمانية'], ['رقمه']],
 ['اتصل على صفر، سبعه، خمسه، تسعه، ثنين، تلاثه، اربعه، ميه', [], ['ميه']],
 ['خابرني صفر سبعة تمانية صفر وحدة ثنتين تلاثة اربعة خمسة', ['صفر سبعة تمانية صفر وحدة ثنتين تلاثة اربعة خمسة'], ['خابرني']],
 ['Oh seven nine, double zero is not used; count one two three four five.', [], ['count one two three four five']],
 ['عد معي: واحد اثنين ثلاثة أربعة خمسة ستة سبعة', [], ['واحد اثنين ثلاثة أربعة خمسة ستة سبعة']],
 ['اشترينا خمسة كراسي وسبعة مكاتب وثلاثة أجهزة', [], ['خمسة كراسي وسبعة مكاتب وثلاثة أجهزة']],
 // street + number
 ['بيتنا في المنصور شارع 14 قرب الجامع', ['شارع 14'], ['قرب الجامع']],
 ['التسليم في شارع رقم ٣٠', ['شارع رقم ٣٠'], ['التسليم']],
 ['يسكن بالشارع 7 من حي الحسين', ['7'], ['حي الحسين']],
 ['He lives on Street 52, second house', ['Street 52'], ['second house']],
 ['سنلتقي في الكرادة أو زيونة', [], ['الكرادة','زيونة']],
 ['أغلقنا الشارع 3 أيام للصيانة', [], ['3 أيام']],
 ['شارع المتنبي مزدحم يوم الجمعة', [], ['شارع المتنبي مزدحم']],
];
const EXTRA = ['Look at the dot com bubble', 'I bought it at amazon dot com'];
let pass=0, h=0, hk=0, k=0, kk=0, g=0, gk=0; const fails=[];
C.forEach(([t,H,K,G=[]], i) => {
  const a=S.analyze(t,{level:2}), m=S.mask(t,a.spans), e=[];
  H.forEach(x=>{h++; const at=t.indexOf(x), end=at+x.length;
    // the whole value must be covered, not only part of it
    let cov=true; for(let j=at;j<end;j++) if(/[\p{L}\p{N}]/u.test(t[j]) && !a.spans.some(s=>s.hide&&j>=s.s&&j<s.e)) cov=false;
    cov?hk++:e.push('LEAK '+x);});
  G.forEach(x=>{g++; const s=a.spans.find(s=>s.v===x); s&&!s.hide?gk++:e.push((s?'HIDDEN-not-suggested ':'NOT-SUGGESTED ')+x);});
  K.forEach(x=>{k++; m.text.includes(x)?kk++:e.push('OVER '+x);});
  if(e.length) fails.push(`#${i+1} ${t}\n    -> ${m.text}\n    ${e.join(' | ')}`); else pass++;
});
console.log(fails.join('\n'));
console.log(`v12: cases ${pass}/${C.length}, hidden ${hk}/${h}, suggested ${gk}/${g}, kept ${kk}/${k}`);
const over=EXTRA.filter(t=>S.analyze(t).spans.some(x=>x.hide));
console.log(`v12 extra (added after the 30): ${EXTRA.length-over.length}/${EXTRA.length}`);
if(pass<C.length||over.length) process.exitCode=1;
