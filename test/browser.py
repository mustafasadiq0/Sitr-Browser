# Loads the extension in Chromium against local stand-in pages that use the same editor libraries (ProseMirror, Quill, textarea).
# Setup: pip install playwright python-docx; playwright install chromium; (cd test/pages && npm install && npm run build)
import json,pathlib,shutil,sys,tempfile
from playwright.sync_api import sync_playwright
src=pathlib.Path(__file__).resolve().parent.parent; T=tempfile.mkdtemp(); work=T+'/ext'
shutil.copytree(src,work,ignore=shutil.ignore_patterns('node_modules','.git'))
c=open(work+'/src/content.js',encoding='utf8').read(); assert c.count("mode: 'closed'")==1
open(work+'/src/content.js','w',encoding='utf8').write(c.replace("mode: 'closed'","mode: 'open'"))
def page(js,btn): return f'''<!doctype html><meta charset=utf-8><body style="font-family:sans-serif;padding:30px"><div id=log></div><script>window.sent=[];window.pasted=[];window.files=[]</script>
<div id=ed style="border:1px solid #aaa;min-height:60px;width:600px"></div>{btn}<input type=file id=f multiple><div id=dz style="height:40px;width:300px;border:1px dashed">drop</div>
<script>document.addEventListener('change',e=>{{if(e.target.id=='f')for(const x of e.target.files)files.push(x.name)}});dz.ondrop=e=>{{e.preventDefault();for(const x of e.dataTransfer.files)files.push('d:'+x.name)}};dz.ondragover=e=>e.preventDefault()</script><script>{js}</script>'''
pm=open(src/'test/pages/out/pm.js',encoding='utf8').read().replace('</script','<\\/script'); ql=open(src/'test/pages/out/ql.js',encoding='utf8').read().replace('</script','<\\/script')
ta="const a=document.createElement('textarea');a.style.width='560px';a.rows=4;ed.append(a);function send(){if(a.value.trim()){sent.push(a.value);a.value=''}}a.onkeydown=e=>{if(e.key=='Enter'&&!e.shiftKey){e.preventDefault();send()}};s.onclick=send"
P={'https://chatgpt.com/':page(pm,'<button id=s data-testid="send-button">x</button>'),'https://claude.ai/new':page(pm,'<button id=s aria-label="إرسال الرسالة">x</button>'),
   'https://gemini.google.com/app':page(ql,'<button id=s class="send-button" aria-label="Send message">x</button>'),'https://chatgpt.com/ta':page(ta,'<button id=s aria-label="Send prompt">x</button>')}
res=[]
def ok(n,v,d=''): res.append(bool(v)); print('ok  ' if v else 'FAIL',n,'' if v else d)
with sync_playwright() as p:
    cx=p.chromium.launch_persistent_context(T+'/profile',headless=False,channel='chromium',args=['--headless=new','--no-sandbox','--disable-extensions-except='+work,'--load-extension='+work],viewport={'width':900,'height':700})
    net=[]
    def rt(r):
        u=r.request.url
        if u in P: r.fulfill(status=200,content_type='text/html; charset=utf-8',body=P[u],headers={'content-security-policy':"style-src 'self'; default-src 'self' 'unsafe-inline'; style-src-elem 'self'"})
        else: net.append(u); r.abort()
    cx.route('**/*',lambda r: r.continue_() if r.request.url.startswith('chrome-extension') else rt(r))
    sw=cx.service_workers[0] if cx.service_workers else cx.wait_for_event('serviceworker')
    eid=sw.url.split('/')[2]
    cx.grant_permissions(['clipboard-read','clipboard-write'])
    def setcfg(o): sw.evaluate('c=>chrome.storage.local.set({cfg:c})',o)
    for u in P:
        n=u.split('//')[1]; g=cx.new_page(); errs=[]; g.on('pageerror',lambda e:errs.append(str(e))); g.goto(u); g.wait_for_timeout(500)
        ed=g.locator('#ed textarea' if u.endswith('ta') else '#ed [contenteditable=true]').first
        S=lambda:g.evaluate('sent'); box=g.locator('sitr-guard .box')
        def press(): q=g.locator('#s').bounding_box(); g.mouse.click(q['x']+q['width']/2,q['y']+q['height']/2)
        def clear(): ed.click(); g.keyboard.press('Control+a'); g.keyboard.press('Delete')
        def paste(t): g.evaluate('t=>navigator.clipboard.writeText(t)',t); ed.click(); g.keyboard.press('Control+End'); g.keyboard.press('Control+v'); g.wait_for_timeout(250)
        ok(n+' badge shows',g.locator('sitr-guard .pill').is_visible())
        ed.click(); g.keyboard.type('اشرح لي الفرق بين الراوتر والسويج'); g.keyboard.press('Enter'); ok(n+' clean text passes',len(S())==1,S())
        ed.click(); g.keyboard.type('راسل السيد علي حسن الساعدي على 07701234567 بخصوص الصيانة'); g.keyboard.press('Enter'); g.wait_for_timeout(200)
        ok(n+' Enter stopped',len(S())==1 and box.is_visible(),S())
        if n=='chatgpt.com/': g.wait_for_timeout(300); g.screenshot(path=T+'/a.png')
        g.get_by_role('button',name='أخفِ البيانات').click(); g.wait_for_timeout(600); ok(n+' not auto-sent',len(S())==1)
        g.keyboard.press('Enter'); g.wait_for_timeout(200); s=S(); ok(n+' masked text sent',len(s)==2 and '0770' not in s[1] and 'علي' not in s[1] and '[هاتف_1]' in s[1] and 'الصيانة' in s[1],s)
        ed.click(); g.keyboard.type('اتصل على 07701234567 غداً'); press(); g.wait_for_timeout(250); ok(n+' send button stopped',len(S())==2 and box.is_visible(),S())
        g.get_by_role('button',name='أخفِ البيانات').click(); g.wait_for_timeout(600); press(); g.wait_for_timeout(150); s=S(); ok(n+' same value keeps its token',len(s)==3 and '[هاتف_1]' in s[2] and '0770' not in s[2],s)
        # paste, multi-line
        g.evaluate('pasted.length=0'); paste('تقرير يومي\nالسيرفر 10.20.30.40\npassword: Zx12!oilQ\nانتهى'); ok(n+' paste stopped',box.is_visible() and not g.evaluate('pasted').__len__(),g.evaluate('pasted'))
        ok(n+' no send-as-is for passwords',g.get_by_role('button',name='الصق كما هو').count()==0)
        ok(n+' password is not displayed',  'Zx12!oilQ' not in box.inner_text())
        g.get_by_role('button',name='الصق بعد الإخفاء').click(); g.wait_for_timeout(600); press(); g.wait_for_timeout(200); s=S()
        ok(n+' masked multi-line paste sent',len(s)==4 and 'Zx12' not in s[3] and '10.20' not in s[3] and [x.strip() for x in s[3].split('\n') if x.strip()].__len__()==4,s[3:])
        # override
        ed.click(); g.keyboard.type('بريدي ali.k@example.com'); g.keyboard.press('Enter'); g.wait_for_timeout(150); g.get_by_role('button',name='النص مسموح').click(); g.wait_for_timeout(150); g.keyboard.press('Enter'); g.wait_for_timeout(150); s=S(); ok(n+' override works',len(s)==5 and 'ali.k@' in s[4],s)
        # stamp
        paste('سري للغاية\nجدول الحراسة الليلية'); ok(n+' top secret stamp blocked',box.is_visible() and box.locator('button').count()==1); 
        if n=='claude.ai/new': g.screenshot(path=T+'/b.png')
        g.keyboard.press('Escape'); ok(n+' Escape closes',not box.is_visible())
        # restore
        g.evaluate("()=>{const d=document.createElement('div');d.dataset.messageAuthorRole='assistant';d.textContent='اتصل بـ [شخص_1] على [هاتف_1] ثم استخدم [سر_1]';document.body.prepend(d)}")
        g.evaluate('getSelection().removeAllRanges()'); g.locator('sitr-guard .pill').click(); g.wait_for_timeout(200); t=box.inner_text(); ok(n+' restore in panel','07701234567' in t and 'علي حسن الساعدي' in t and '[سر_1]' in t,t)
        ok(n+' page text untouched','07701234567' not in g.evaluate("document.body.innerText"))
        if n=='gemini.google.com/app': g.screenshot(path=T+'/c.png')
        g.keyboard.press('Escape')
        for q,leak in (('كلمة السر: سنبلة','سنبلة'),('راسلني على omar.k @ yahoo . com لطفاً','omar.k'),('رقمه صفر سبعة سبعة واحد اثنين ثلاثة اربعة خمسة ستة سبعة ثمانية','سبعة'),('بيتنا في المنصور شارع 14 قرب الجامع','شارع 14')):
            clear(); k=len(S()); ed.click(); g.keyboard.type(q); g.keyboard.press('Enter'); g.wait_for_timeout(200); stopped=len(S())==k and box.is_visible()
            g.get_by_role('button',name='أخفِ البيانات').click(); g.wait_for_timeout(600); g.keyboard.press('Enter'); g.wait_for_timeout(200); ok(n+' hides '+leak,stopped and len(S())==k+1 and leak not in S()[-1],S()[k:])
        clear(); k=len(S()); ed.click(); g.keyboard.type('Please review the main points about our company and send comments'); g.keyboard.press('Enter'); g.wait_for_timeout(300); ok(n+' long English sentence does not freeze',len(S())==k+1,S()[k:])
        ok(n+' no page errors',not errs,errs)
        if n=='chatgpt.com/':
            f=g.locator('#f'); F=lambda:g.evaluate('files')
            f.set_input_files({'name':'ok.txt','mimeType':'text/plain','buffer':'ملاحظات عامة عن الطقس'.encode()}); g.wait_for_timeout(400); ok('clean file passes',F()==['ok.txt'],F())
            f.set_input_files({'name':'bad.csv','mimeType':'text/csv','buffer':'الاسم,هاتف\nعلي حسن الساعدي,07701234567'.encode()}); g.wait_for_timeout(400); ok('sensitive file stopped',F()==['ok.txt'] and box.is_visible(),F()); g.get_by_role('button',name='لا ترفعه').click()
            import docx,io; d=docx.Document(); d.add_paragraph('كتاب إلى السيد علي حسن الساعدي'); d.add_paragraph('رقم الهاتف 07701234567'); b=io.BytesIO(); d.save(b)
            f.set_input_files({'name':'letter.docx','mimeType':'application/octet-stream','buffer':b.getvalue()}); g.wait_for_timeout(500); t=box.inner_text(); ok('Word file is read','أرقام الهواتف: 1' in t,t); g.screenshot(path=T+'/d.png'); g.get_by_role('button',name='لا ترفعه').click()
            f.set_input_files({'name':'p.png','mimeType':'image/png','buffer':b'x'}); g.wait_for_timeout(300); g.get_by_role('button',name='راجعته، ارفعه').click(); g.wait_for_timeout(200); ok('image after confirm',F()[-1]=='p.png',F())
            g.evaluate("()=>{const dt=new DataTransfer();dt.items.add(new File(['كلام عام'],'x.txt',{type:'text/plain'}));dz.dispatchEvent(new DragEvent('drop',{bubbles:true,cancelable:true,dataTransfer:dt}))}"); g.wait_for_timeout(400); ok('dropped clean file passes',F()[-1]=='d:x.txt',F())
            leak='Our minimum acceptable price in the negotiation with the contractor is lower than what we told them, and the board wants this kept away from the press until signing'
            ed.click(); g.keyboard.type(leak); g.keyboard.press('Enter'); g.wait_for_timeout(200); ok('meaning-only warning',box.is_visible() and 'من معناه' in box.inner_text()); g.keyboard.press('Escape'); clear()
            setcfg({'blockTerms':['مشروع النهر'],'maskTerms':['الواحة']}); g.wait_for_timeout(200)
            ed.click(); k=len(S()); g.keyboard.type('لخص وثيقة لمشروع النهر'); g.keyboard.press('Enter'); g.wait_for_timeout(150); blocked=len(S())==k and box.is_visible(); g.keyboard.press('Escape'); clear(); 
            g.keyboard.type('لخص وثيقة مشروع النهر'); g.keyboard.press('Enter'); g.wait_for_timeout(150); ok('blocked term',len(S())==k and box.is_visible(),S()); print('     prefixed form لمشروع blocked:',blocked); g.keyboard.press('Escape'); clear(); setcfg({})
            g.wait_for_timeout(200); sw.evaluate('()=>chrome.storage.local.set({pausedUntil:Date.now()+600000})'); g.wait_for_timeout(200); g.keyboard.type('07701234567'); g.keyboard.press('Enter'); g.wait_for_timeout(100); ok('pause lets text through',S()[-1]=='07701234567'); sw.evaluate('()=>chrome.storage.local.set({pausedUntil:1})')
    v=sw.evaluate('()=>chrome.storage.session.get()'); ok('passwords never stored','Zx12' not in json.dumps(v)); L=json.dumps(sw.evaluate('()=>chrome.storage.local.get()'),ensure_ascii=False); ok('disk holds counts only','0770' not in L and 'علي' not in L and 'masked' in L,L)
    g=cx.new_page(); g.set_viewport_size({'width':360,'height':560}); e2=[]; g.on('pageerror',lambda e:e2.append(str(e))); g.on('console',lambda m:m.type=='error' and e2.append(m.text)); g.goto(f'chrome-extension://{eid}/popup.html'); g.wait_for_timeout(300); g.fill('#t','راسل د. حيدر الموسوي على haider@example.com عن البئر AG-15'); g.click('#mask'); g.wait_for_timeout(200); t=g.inner_text('#out'); ok('popup masks','haider' not in t and '[بريد_' in t,t); g.screenshot(path=T+'/e.png'); g.fill('#t',t); g.click('#rest'); ok('popup restores','haider@example.com' in g.inner_text('#out'))
    g.set_viewport_size({'width':900,'height':1500}); g.goto(f'chrome-extension://{eid}/options.html'); g.wait_for_timeout(300); g.check('[value="3"]'); g.click('#save'); g.wait_for_timeout(200); ok('settings save',sw.evaluate('()=>chrome.storage.local.get("cfg")')['cfg']['level']==3); g.screenshot(path=T+'/f.png'); ok('extension pages clean',not e2,e2)
    ok('no network requests from extension',not [x for x in net if 'favicon' not in x],net); cx.close()
print(sum(res),'/',len(res)); print('screenshots in',T); sys.exit(0 if all(res) else 1)
