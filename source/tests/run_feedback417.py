"""4.17: a visible way to type the frequency; the meter sharp and with a high-resolution display; everyday voice phrases."""
import os
s=open(os.path.dirname(os.path.abspath(__file__))+'/run_mic412.py').read().split('async def run(f)')[0]; exec(s)
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path=os.environ.get('CHROME','/usr/bin/google-chrome'),args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream','--autoplay-policy=no-user-gesture-required'])
        pg=await b.new_page(viewport={'width':1920,'height':1000}); errs=[]; pg.on('pageerror',lambda e:errs.append(str(e.stack or e)[:300])); await pg.add_init_script(FAKE); await pg.goto('file://'+H+'/../dist/HF9000PH_flat.html'); await pg.wait_for_function('window.HF&&HF.panel'); ev=pg.evaluate; w=pg.wait_for_timeout
        await ev("(async()=>{SIM.use('kw');HF.radio.selectProfile('qmxp');await HF.radio.connect();await HF.audio.start();HF.radio.setMode('USB');HF.radio.setFreq(7074000)})()"); await w(1500)
        op=lambda: ev("HF.win.isOpen('keypad')")
        # frequency
        await pg.click('#fent'); await w(300); ok(await op(),'ENTER FREQ in the display opens the pad'); 
        for k in '3573': await pg.click(f'[data-k="{k}"]')
        await pg.click('[data-u=kHz]'); await w(400); ok(await ev('HF.radio.freq')==3573000 and not await op(),'typed 3573 kHz',await ev('HF.radio.freq'))
        bx=await ev("(()=>{const f=document.querySelector('#freq').getBoundingClientRect(),e=document.querySelector('#fent').getBoundingClientRect();const l=[...document.querySelectorAll('#freq span')].pop().getBoundingClientRect();return [l.right,e.left,f.top+f.height/2]})()"); await pg.mouse.click((bx[0]+bx[1])/2,bx[2]); await w(300); ok(await op(),'a click beside the digits opens it too',bx); await ev('HF.win.closeTop()'); await w(200)
        d=pg.locator('#freq span').nth(4); await d.click(); await w(600); ok(not await op() and await ev("HF.settings.get('step')")==1000,'one click on a digit still chooses the step',await ev("HF.settings.get('step')")); await d.dblclick(); await w(300); ok(await op(),'a double click on the digits opens the pad'); await ev('HF.win.closeTop()'); await w(200)
        await pg.click('[data-id=keypad]'); await w(300); ok(await op() and await pg.locator('#vkeys [data-id=keypad]').inner_text()=='FREQ','the key beside the dial is called FREQ'); await ev('HF.win.closeTop()'); await w(300); await ev("HF.settings.set('step',10)")
        ok(await ev("(()=>{const a=document.querySelector('#fent').getBoundingClientRect(),m=document.querySelector('#mainmode').getBoundingClientRect(),o=document.querySelector('#other').getBoundingClientRect(),l=[...document.querySelectorAll('#freq span')].pop().getBoundingClientRect();return a.left>l.right&&a.right<Math.min(m.left,o.left)})()"),'it covers neither digits nor VFO B')
        # meter
        z=await ev("(()=>{const c=HF.panel.meterCanvas,r=c.getBoundingClientRect();return [c.width/(r.width*286/304),c.height/(r.height*139/157)]})()"); ok(all(abs(q-1)<.02 for q in z),'needle meter drawn in the screen\'s own pixels',z); await w(600); await pg.locator('#meter').screenshot(path='/tmp/m1.png')
        await pg.click('#meter'); await w(1500); ok(await ev("HF.settings.get('meterStyle')")=='digital','a click on the meter changes to HI-RES'); await pg.locator('#meter').screenshot(path='/tmp/m2.png'); await pg.screenshot(path='/tmp/p417.png')
        # measured strength: feed a known band signal
        await ev("""(()=>{const A=HF,S=A.spectrum,L=8192;A.settings.patch('audio',{iq:true});A.audio.source='iq';A.updateIq();window.lev=-60;window.__on=S.onFrame;const F=S.onFrame.bind(S);S.onFrame=()=>{};A.radio.state.sDb=-30;window.__s=setInterval(()=>{A.radio.state.sDb=Math.round(lev+30)},50);
          window.__f=setInterval(()=>{const r=new Float32Array(L).fill(-130),p=A.audio.iqParams,k=Math.round(L/2+(p.offset+p.shift+(p.lo+p.hi)/2)/(48000/L));r[k]=lev;r[k+900]=-20;F({db:r,fs:48000,iq:true})},50)})()"""); await w(6500)
        a=await ev('[HF.meter.hi,HF.radio.state.sDb]'); ok(abs(a[0]+30)<.6,'measured in I/Q and matched to the radio; a strong neighbour does not count',a)
        await ev('lev=-47.3'); await w(900); c=await ev('HF.meter.hi'); ok(abs(c-a[0]-12.7)<.3,'12.7 dB more is shown as 12.7 dB more',(a[0],c)); await ev('lev=-15'); await w(700); await pg.locator('#meter').screenshot(path='/tmp/m3.png'); await ev('lev=-50'); await w(900); ok(await ev('HF.meter.hiPeak-HF.meter.hi')>25,'the peak is held'); await w(4500); ok(await ev('HF.meter.hiPeak-HF.meter.hi')<1,'and falls back')
        await ev("lev=-60;window.__q=setInterval(()=>{lev=-45+12*Math.sin(performance.now()/1300)+3*Math.random()},50)"); await w(16000); await pg.locator('#meter').screenshot(path='/tmp/m4.png')
        c=await ev("new Promise(r=>{const m=HF.meter,o=m.drawS.bind(m);let t=0,n=0;m.drawS=(...a)=>{const s=performance.now();o(...a);t+=performance.now()-s;n++};setTimeout(()=>{m.drawS=o;r([t/n,n/3])},3000)})"); print('    one meter picture takes %.2f ms, %.0f a second'%tuple(c)); ok(c[0]*c[1]<60,'costs little',c)
        await ev("clearInterval(__q);clearInterval(__f);clearInterval(__s);HF.spectrum.onFrame=__on;HF.settings.patch('audio',{iq:false});HF.audio.source='audio'"); await w(300)
        await pg.click('[data-id=meter]'); await w(500); ok(await ev("HF.settings.get('meterFn')")!='S','the METER key still changes the function'); await pg.locator('#meter').screenshot(path='/tmp/m5.png'); await ev("HF.settings.set('meterFn','S')"); await pg.click('#meter'); await w(400); ok(await ev("HF.settings.get('meterStyle')")=='analogue','and a click goes back to the needle')
        # voice, through the real path
        V=lambda t: ev(f"(()=>{{const v=HF.voice;v.quietUntil=0;const c=v.handleText({json.dumps(t)});return c&&c.type}})()")
        af=lambda: ev("HF.knobVals.af ?? HF.knobDef('af').get()"); await ev("HF.voice.setKnob('af',.5)"); await w(200); x=await af(); r=await V('radio turn down the volume'); await w(200); y=await af(); ok(r=='volume' and abs(x-y-.1)<.02,'"Radio, turn down the volume"',(r,x,y))
        await V('radio VFO B'); await w(500); ok(await ev('HF.radio.state.vfo')=='B','"Radio, VFO B"',await ev('HF.radio.state.vfo')); await V('radio vfo alpha'); await w(500); ok(await ev('HF.radio.state.vfo')=='A','"Radio, VFO alpha"'); r=await V('radio turn down VFO B'); ok(r=='subVolume','"Radio, turn down VFO B" is about its loudness',r); r=await V('radio what is that signal'); ok(r=='ask','"Radio, what is that signal?"',r); ok(await V('turn down the volume') is None,'without "Radio" nothing happens')
        await ev("HF.press('expand')"); await w(500); await pg.screenshot(path='/tmp/p417w.png')
        ok(not errs,'no errors',errs[:3]); await b.close(); print('\n%d passed, %d failed'%tuple(P))
import json
asyncio.run(main())
