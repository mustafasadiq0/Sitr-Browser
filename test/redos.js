// Adversarial and long inputs must finish quickly: a hang here would freeze the browser tab.
const E=require('../src/engine.js');let bad=0;
const seeds=['contract a','po aaaa ','letter a/','كتاب م/','a','1 ','1.','0 ','a.','-','ا ','بئر ا','A-','علي ','password a','x@x.','[شخص','12,','a:','1:','/','\\\\a','"','AAAA ','%','address a','account 1 ','راتب ا','حي ','Mr A','Al-A ','eyJa','a b ','١ ','zero ','صفر ','صفر، ','a dot ','a at ','a @ ','a . ','a[at]b','a نقطة ','شارع ','street 1','double ','كلمة السر: ','password: ا','letter aaaa ','contract aaaa '];
for(const s of seeds)for(const n of [3000,20000]){const t=s.repeat(Math.ceil(n/s.length)),t0=Date.now();E.analyze(t);const d=Date.now()-t0;if(d>(n>3000?3000:600)){bad++;console.log('SLOW',JSON.stringify(s),n,d+'ms')}}
// ordinary sentences that froze an earlier engine
for(const t of ['Please review the main points about our company and send comments','contract '+'a'.repeat(60),'The purchase order documentation requirements are described below','letter internationalization considerations','Our agreement notwithstanding circumstances otherwise','x'.repeat(20000)+'@','a.'.repeat(9000)+'at '+'b.'.repeat(9000)]){const t0=Date.now();E.analyze(t);const d=Date.now()-t0;if(d>3000){bad++;console.log('SLOW',t.slice(0,50),d+'ms')}}
console.log(bad?'redos FAIL '+bad:'redos ok');process.exit(bad?1:0)
