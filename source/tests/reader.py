"""A stand-in for a page-reading extension: whenever the page changes it reads the whole page once per text box."""
import asyncio,sys
from playwright.async_api import async_playwright
FAKE=open('/home/claude/hf9000/tests/fakeserial.js').read()
EXT="""()=>{let busy=0,runs=0,boxes=0;const scan=()=>{const t=performance.now(),q=[...document.querySelectorAll('input:not([type=button]):not([type=checkbox]):not([type=range]):not([type=file]),textarea')];boxes=Math.max(boxes,q.length);for(const el of q){let s='';const w=document.createTreeWalker(document,4);while(w.nextNode())s+=w.currentNode.data;window.__k=s.replace(/\\s+/g,' ').length}busy+=performance.now()-t;runs++};
 new MutationObserver(scan).observe(document.body,{subtree:true,childList:true,attributes:true});window.__ext=()=>{const r=[Math.round(busy),runs,boxes];busy=runs=boxes=0;return r}}"""
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
        for name,url in (('4.0','/home/claude/HF9000PH_V4_0_beta.html'),('new','/home/claude/hf9000/dist/HF9000PH_flat.html')):
            pg=await b.new_page(viewport={'width':1600,'height':860}); errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)[:200])); await pg.add_init_script(FAKE); await pg.goto('file://'+url); await pg.wait_for_function("document.querySelectorAll('#rig button').length>40"); await pg.wait_for_timeout(1500)
            print(name,'page text MB',await pg.evaluate("+(document.documentElement.textContent.length/1e6).toFixed(3)"),'fonts',await pg.evaluate("[...document.fonts].filter(f=>f.status=='loaded').length"))
            await pg.evaluate(EXT); await pg.click('[data-id="setup"]',force=True); await pg.wait_for_timeout(300); await pg.evaluate("__ext()")
            for t in ('radio','cat','audio','cwset','rtty','bandplan','transmit','ptc'):
                await pg.click(f'.tabs button[data-t="{t}"]',timeout=120000); await pg.wait_for_timeout(1200); r=await pg.evaluate("__ext()"); print(f'   {t:9} extension busy {r[0]:6} ms in 1.2 s, text boxes {r[2]}')
            print('   errors',errs); await pg.close()
        await b.close()
asyncio.run(main())
