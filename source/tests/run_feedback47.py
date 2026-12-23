"""4.7: dial always in the scope, TUNE carrier on the QMX, DUAL RX (simulated radio, real audio chain)."""
import asyncio,os,sys
from playwright.async_api import async_playwright
H=os.path.dirname(os.path.abspath(__file__)); FAKE=open(H+'/fakeserial.js').read(); P=[0,0]; SHOT=os.environ.get('SHOT')
def ok(c,t,x=''):
    P[0 if c else 1]+=1; print(('PASS ' if c else 'FAIL ')+t+('' if c else '   '+str(x)))
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path=os.environ.get('CHROME','/usr/bin/google-chrome'),args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream','--autoplay-policy=no-user-gesture-required'])
        pg=await b.new_page(viewport={'width':1600,'height':860}); errs=[]; pg.on('pageerror',lambda e:errs.append(str(e.stack or e)[:400])); await pg.add_init_script(FAKE)
        await pg.goto('file://'+os.path.abspath(H+'/../dist/HF9000PH_flat.html')); await pg.wait_for_function('window.HF&&HF.panel'); ev=pg.evaluate; w=pg.wait_for_timeout; btn=lambda i: pg.click(f'#rig [data-id="{i}"]',force=True)
        sent=lambda: ev("SIM.sim.log.map(b=>String.fromCharCode(...b)).join('')")
        await ev("(async()=>{SIM.use('kw');HF.radio.selectProfile('qmxp');await HF.radio.connect();await HF.audio.start();window.T=[];const o=HF.toast.bind(HF);HF.toast=(...a)=>{T.push(a[0]);o(...a)};const n=HF.tx.notify;HF.tx.notify=(...a)=>{T.push(a[0]);n(...a)}})()"); await w(1200)
        # ---------- TUNE
        ok(await pg.inner_text('#rig [data-id="tuner"]')=='TUNE','the TUNER button is TUNE on a QMX'); await btn('tuner'); await w(400)
        ok('KD1' not in await sent() and not await ev("SIM.sim.tx"),'no carrier without TX ENABLE'); await ev("HF.settings.callConfirmed=true;HF.tx.arm()"); await w(300)
        await btn('tuner'); await w(1500); s=await ev("[SIM.sim.tx,SIM.sim.key,SIM.sim.mode,HF.tx.phase]"); ok(s==[True,True,'CW','tx'],'TUNE: changes to CW and keys down',s)
        ok('SWR 1.35' in await pg.inner_text('#offset') and (await pg.inner_text('#rig [data-id="tuner"]')).startswith('TUNE '),'SWR and seconds shown',[await pg.inner_text('#offset'),await pg.inner_text('#rig [data-id="tuner"]')])
        if SHOT: await pg.screenshot(path=SHOT+'tune.png')
        await btn('tuner'); await w(1200); s=await ev("[SIM.sim.tx,!!SIM.sim.key,SIM.sim.mode,HF.tx.phase,!!HF.tx.tuning]"); ok(s==[False,False,'USB-D','rx',False],'pressed again: key up, receive, the mode as before',s)
        await btn('tuner'); await w(1000); a=await ev("SIM.sim.tx"); await btn('stop'); await w(1000); s=await ev("[SIM.sim.tx,!!SIM.sim.key,HF.tx.phase,SIM.sim.mode]"); ok(a and s==[False,False,'rx','USB-D'],'STOP ends it',s)
        await btn('tuner'); await w(1000); await pg.keyboard.press('Escape'); await w(1000); s=await ev("[SIM.sim.tx,!!SIM.sim.key,HF.tx.phase]"); ok(s==[False,False,'rx'],'ESC ends it',s)
        for d in (30,120,300,450,600,900):
            await btn('tuner'); await w(d); await btn('stop'); await w(1300); s=await ev("[SIM.sim.tx,!!SIM.sim.key,HF.tx.phase,SIM.sim.mode,!!HF.tx.tuning]"); ok(s==[False,False,'rx','USB-D',False],f'STOP {d} ms after TUNE: silent',s)
        await btn('tuner'); await w(9500); a=await ev("SIM.sim.tx"); await w(2600); s=await ev("[SIM.sim.tx,!!SIM.sim.key,HF.tx.phase]"); ok(a and s==[False,False,'rx'],'ends by itself after 10 seconds',(a,s))
        l=await sent(); ok('QC12;' in l and l.rstrip().rfind('QC180;')>l.rfind('QC12;'),'the radio\'s own timeout guards the carrier and is put back')
        # the radio ends the carrier itself (SWR protection)
        await btn('tuner'); await w(1200); await ev("SIM.sim.tx=false;SIM.sim.key=false"); await w(2600); ok(not await ev("!!HF.tx.tuning") and not await ev("SIM.sim.tx"),'ended by the radio: not keyed again')
        await ev("SIM.sim.oldFw=true;T.length=0"); await btn('tuner'); await w(2000); ok(not await ev("SIM.sim.tx") and 'KEY SPEED' in str(await ev("T")) and not await ev("!!HF.tx.tuning"),'older firmware: explains the other way',await ev("T")); await ev("SIM.sim.oldFw=false")
        await btn('mode:CW'); await w(600); await ev("T.length=0"); await btn('ptt'); await w(700); ok('TUNE' in str(await ev("T")) and await ev("SIM.sim.tx") and not await ev("!!SIM.sim.key"),'PTT in CW says where the carrier is'); await btn('ptt'); await w(900); ok(not await ev("SIM.sim.tx"),'and PTT goes back to receive'); await ev("HF.tx.disarm('test')")
        # ---------- scope: dial always visible
        await btn('mode:USB'); await w(700)
        await ev("""(()=>{HF.settings.patch('audio',{iq:true});HF.audio.source='iq';HF.audio.routeIq(true);const S=HF.spectrum,L=8192,F=S.onFrame.bind(S);S.onFrame=()=>{};window.__f=setInterval(()=>{const r=new Float32Array(L).map(()=>-115+Math.random()*5);for(const o of [12000+1000,12000+5000+1500,-6000,3000]){const k=Math.round(L/2+o/48000*L);r[k]=-66;r[k+1]=-70;r[k-1]=-72}F({db:r,fs:48000,iq:true})},60)})()""")
        bad=[]
        for c in ('false','true'):
            for m in ('USB','CW','LSB','AM'):
                await ev(f"HF.radio.setMode('{m}')")
                for z in (1,1.5,2,2.5,4,8,16,32):
                    for pan in (-1,-.5,0,.5,1):
                        r=await ev(f"(()=>{{const v=HF.spectrum.view(HF.radio,Object.assign({{}},HF.settings.get('spectrum'),{{zoom:{z},pan:{pan},centreDial:{c}}}));return (HF.radio.freq-v.fLo)/(v.fHi-v.fLo)}})()")
                        if not .02<r<.98: bad.append((c,m,z,pan,r))
        ok(not bad,'the dial is inside the picture at every zoom, pan and mode',bad[:4]); await ev("HF.radio.setMode('USB')"); await w(600)
        await ev("HF.settings.patch('spectrum',{zoom:4})"); await w(700)
        if SHOT: await pg.locator('#lcd').screenshot(path=SHOT+'zoom.png')
        col=await ev("""(()=>{const t=HF.tft,v=t.view,r=t.specRect,x=Math.round(r.x+(HF.radio.freq-v.fLo)/(v.fHi-v.fLo)*r.w),d=t.c.getContext('2d').getImageData(x,Math.round(r.y+r.hSpec),1,1).data;return [...d]})()"""); ok(col[0]>220 and 180<col[1]<230 and col[2]<110,'yellow triangle at the dial',col)
        f=await ev("HF.radio.freq"); px=await ev("(()=>{const v=HF.tft.view,b=document.getElementById('scope').getBoundingClientRect();return [b.left+(HF.radio.freq+1000-v.fLo)/(v.fHi-v.fLo)*b.width,b.top+b.height*.75]})()"); await pg.mouse.click(*px); await w(400); ok(abs(await ev("HF.radio.freq")-f)<60,'zoomed in: a click still lands on the signal',await ev("HF.radio.freq")-f); await ev("HF.settings.patch('spectrum',{zoom:1})")
        # ---------- DUAL RX: two test stations, one in each ear
        await ev(f"HF.radio.setFreq({f});HF.radio.setFreq({f}+5000,'B')"); await w(500)
        await ev("""(()=>{const A=HF.audio,c=A.ctx,n=48000,b=c.createBuffer(2,n,48000),I=b.getChannelData(0),Q=b.getChannelData(1);for(let i=0;i<n;i++)for(const o of [13000,18500]){const p=2*Math.PI*o*i/48000;I[i]+=.1*Math.cos(p);Q[i]+=.1*Math.sin(p)}
          const s=window.__s=c.createBufferSource();s.buffer=b;s.loop=true;s.connect(A.inGain);s.start();const sp=c.createChannelSplitter(2);A.limiter.connect(sp);window.an=[0,1].map(k=>{const a=c.createAnalyser();a.fftSize=8192;sp.connect(a,k);return a});
          window.ears=()=>an.map(a=>{const d=new Float32Array(8192);a.getFloatTimeDomainData(d);const g=f=>{let x=0,y=0;for(let i=0;i<8192;i++){const h=.5-.5*Math.cos(2*Math.PI*i/8192);x+=d[i]*h*Math.cos(2*Math.PI*f*i/48000);y+=d[i]*h*Math.sin(2*Math.PI*f*i/48000)}return Math.round(Math.hypot(x,y)/2048*1000)/1000};return [g(1000),g(1500)]})})()""")
        await w(1500); e=await ev("ears()"); ok(e[0][0]>.02 and abs(e[0][0]-e[1][0])<.01 and e[0][1]<.004,'one receiver: the main station in both ears',e); base=e[0][0]
        await btn('dual'); await w(1800); e=await ev("ears()"); ok(e[0][0]>.02 and e[0][1]<.004 and e[1][1]>.02 and e[1][0]<.004,'DUAL RX: main station left, second station right',e)
        ok('DUAL RX: B' in await pg.inner_text('#source'),'shown in the display',await pg.inner_text('#source'))
        if SHOT: await pg.screenshot(path=SHOT+'dual.png')
        await ev("HF.settings.patch('audio',{dualTo:'mix'})"); await w(900); e=await ev("ears()"); ok(min(e[0]+e[1])>.015,'both in both ears',e)
        await ev("HF.settings.patch('audio',{dualTo:'b'})"); await w(900); e=await ev("ears()"); ok(max(e[0][0],e[1][0])<.004 and e[0][1]>.02 and e[1][1]>.02,'only the second',e); await ev("HF.settings.patch('audio',{dualTo:'split'})")
        px=await ev("(()=>{const v=HF.tft.view,b=document.getElementById('scope').getBoundingClientRect();return [b.left+(HF.radio.freq-6000-12000-v.fLo)/(v.fHi-v.fLo)*b.width,b.top+b.height*.75]})()"); fa=await ev("HF.radio.freq"); await pg.mouse.click(*px,button='right'); await w(600); s=await ev("[HF.radio.freq,HF.radio.state.freqB,SIM.sim.freqB]"); ok(s[0]==fa and abs(s[1]-(fa-19000))<60 and s[2]==s[1],'right click puts VFO B on the signal, the main dial stays',(fa,s))
        await ev("HF.radio.setFreq(14100000,'B')"); await w(700); e=await ev("ears()"); ok('OUTSIDE' in await pg.inner_text('#source') and abs(e[0][0]-e[1][0])<.01 and e[0][0]>.02,'VFO B on another band: says so, the main station in both ears',e)
        if SHOT: await pg.locator('#lcd').screenshot(path=SHOT+'outside.png')
        await ev(f"HF.radio.setFreq({fa}+5000,'B')"); await w(500); await btn('dual'); await w(1200); e=await ev("ears()"); ok(abs(e[0][0]-base)<.01 and abs(e[1][0]-base)<.01 and max(e[0][1],e[1][1])<.004,'DUAL RX off: exactly as before',(base,e))
        await btn('dual'); await w(500); await ev("clearInterval(__f);HF.audio.source='audio';HF.audio.routeIq(false)"); await w(400); ok(await ev("HF.audio.subWay")=='off' and await ev("HF.subInfo()") is None,'leaving I/Q mode switches the second receiver off')
        ok(not errs,'no page errors',errs); await b.close(); print('passed',P[0],'failed',P[1])
asyncio.run(main())
