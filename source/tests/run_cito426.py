"""4.26: Cito inside. Sending (order of TX, sound and RX, TX ENABLE, STOP, ESC, PTT, time limit, SWR), sound source of the QMX, I/Q mode; then what was sent is played into a second copy, as audio and as I/Q."""
import asyncio,os,sys,wave
import numpy as np
from playwright.async_api import async_playwright
H=os.path.dirname(os.path.abspath(__file__)); FAKE=open(H+'/fakeserial.js').read(); P=[0,0]
MOCK=next(l for l in open(H+'/run_ssb425.py') if l.startswith('MOCK='))[8:-4]
REC="""(()=>{const s=AudioBufferSourceNode.prototype.start;window.AUD=[];AudioBufferSourceNode.prototype.start=function(w=0){if(this.buffer&&this.buffer.length>9000){const c=this.context;AUD.push({at:performance.now()+Math.max(0,w-c.currentTime)*1000,d:this.buffer.duration*1000,sink:c.sinkId,data:this.buffer.getChannelData(0).slice()})}return s.call(this,w)};
 window.LOG=[];let was=false;setInterval(()=>{const k=window.SIM&&SIM.port&&SIM.port.sim;},50)})();"""
def ok(c,t,x=''): P[0 if c else 1]+=1; print(('PASS ' if c else 'FAIL ')+t+('' if c else '   '+str(x)),flush=True)
def wav(fn,chs):
    w=wave.open(fn,'wb'); w.setnchannels(len(chs)); w.setsampwidth(2); w.setframerate(48000); w.writeframes((np.stack(chs,1)*32767).clip(-32767,32767).astype('<i2').tobytes()); w.close()
ARGS=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream','--autoplay-policy=no-user-gesture-required']
async def start(p,snd,errs,size=(1920,950)):
    b=await p.chromium.launch(executable_path=os.environ.get('CHROME','/usr/bin/google-chrome'),args=ARGS+['--use-file-for-fake-audio-capture='+snd]); cx=await b.new_context(viewport={'width':size[0],'height':size[1]}); pg=await cx.new_page(); pg.on('pageerror',lambda e:errs.append(str(e)[:300]))
    for s in (FAKE,MOCK,REC): await pg.add_init_script(s)
    await pg.goto('file://'+H+'/../dist/HF9000PH_flat.html'); await pg.wait_for_function('window.HF&&HF.panel',timeout=90000); await pg.wait_for_timeout(2500)
    await pg.evaluate("(async()=>{SIM.use('kw');HF.settings.patch('operator',{call:'DJ0CU'});HF.radio.selectProfile('qmxp');await HF.radio.connect();await HF.audio.start();HF.radio.setFreq(7078000)})()"); await pg.wait_for_timeout(1200); return b,pg
SIMS="(SIM.port.sim||SIM.port)"
async def main():
    async with async_playwright() as p:
        errs=[]; rng=np.random.default_rng(1); wav('/tmp/c_noise.wav',[rng.normal(0,.003,48000*4)]); b,pg=await start(p,'/tmp/c_noise.wav',errs); ev=pg.evaluate; W=pg.wait_for_timeout
        global SIMS; SIMS=await ev("(()=>{const o=SIM.port;if(o&&o.sim)return 'SIM.port.sim';for(const k in SIM)if(SIM[k]&&typeof SIM[k]==='object'&&'freq'in SIM[k])return 'SIM.'+k;for(const k in o||{})if(o[k]&&typeof o[k]==='object'&&'freq'in o[k])return 'SIM.port.'+k;return 'SIM.port'})()"); sim=lambda k: ev(SIMS+'.'+k)
        await ev("HF.quickSound()"); await W(1200); await ev("HF.press('mode:CW')"); await W(500)
        await pg.click('button[data-id="mode:CITO"]'); await W(3500); f=next(x for x in pg.frames if x!=pg.main_frame); st=lambda: f.inner_text('#state'); await pg.screenshot(path='/tmp/h1.png')
        ok(await ev("HF.cito.active") and await pg.locator('.win.citowin:visible').count()==1,'CITO button opens the window'); ok(await st()=='Listening','it listens',await st()); ok('receiver of the HF-9000PH' in await f.inner_text('#ear'),'to the receiver of the console',await f.inner_text('#ear'))
        ok([await sim('mode'),await sim('ss')]==['USB',0],'QMX: upper sideband, sound from the PC',[await sim('mode'),await sim('ss')]); ok(await f.input_value('#call')=='DJ0CU','callsign taken over'); ok('OFF' in await f.inner_text('#auto'),'automatic R is off'); ok(await ev("document.getElementById('mainmode').textContent")=='A • CITO','display says CITO',await ev("document.getElementById('mainmode').textContent"))
        ok(all([not await f.is_visible(x) for x in ('#rig','#mic','#spk','#vol','#start','#check')]),'no second radio, microphone or loudspeaker control')
        await f.click('#t1'); await W(400); await f.click('#send'); await W(1200); ok(await sim('tx')==False and await ev("AUD.length")==0 and 'TX ENABLE' in await st(),'without TX ENABLE nothing goes out',await st())
        await ev("HF.settings.confirmCall&&HF.settings.confirmCall('DJ0CU')"); await f.click('#txen'); await W(500); ok(await pg.locator('.win[data-n="arm"]:visible').count()==1,'TX ENABLE in the window asks like the one on the panel'); await pg.screenshot(path='/tmp/h2.png')
        if await pg.locator('#arm_ok').count(): await pg.click('#arm_ok')
        await W(500); ok(await ev("HF.tx.armed") and 'ON' in await f.inner_text('#txen'),'TX ENABLE is on in both'); await ev(f"(()=>{{window.TL=[];let w=false;setInterval(()=>{{const t={SIMS}.tx;if(t!==w){{w=t;TL.push([performance.now(),t,{SIMS}.iq])}}}},5)}})()")
        async def over(ms=60000):
            for i in range(ms//100):
                await W(100)
                if await ev("AUD.length")>0 and not await sim('tx') and not await ev("HF.cito.sending"): return
        async def chk(name):
            A=await ev("AUD.map(x=>({at:x.at,d:x.d,sink:x.sink}))"); T=await ev("TL"); ok(len(T)==2 and T[0][0]<A[0]['at']-100 and T[1][0]>A[-1]['at']+A[-1]['d'] and T[1][0]<A[-1]['at']+A[-1]['d']+1200,name,[T,A]); return A,T
        await f.click('#send'); await W(1500); ok('TRANSMITTING' in await f.inner_text('#txen') and '4.8 W' in await f.inner_text('#txen'),'TRANSMITTING, with power',await f.inner_text('#txen')); await pg.screenshot(path='/tmp/h3.png'); await over(); A,T=await chk('message: TX before the sound, RX after it'); ok(A[0]['sink']==await ev("HF.rade.rigOutDevice()"),'the sound goes to the sound card of the radio',A); ok(await ev("HF.txAudio.gain?HF.txAudio.gain.gain.value:0")==0,'the microphone stays shut')
        msg=np.array(await ev("Array.from(AUD[0].data)"),dtype=np.float32)
        for name,how in (('STOP in the window',lambda: f.click('#send')),('STOP of the console',lambda: pg.click('button#stop')),('ESC in the window',lambda: f.press('#text','Escape')),('ESC on the console',lambda: ev("document.activeElement.blur(),dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))")),('PTT',lambda: ev("HF.press('ptt')")),('TX ENABLE off',lambda: f.click('#txen'))):
            await f.click('#t2'); await W(700); await f.click('#s1'); await ev("AUD=[];TL=[]"); await f.click('#send'); await W(1800); on=await sim('tx'); await how(); await W(350); g=await ev("HF.cito.gate.gain.value"); ok(on and not await sim('tx') and g==0 and not await ev("HF.cito.sending"),name+' ends it at once',[on,await sim('tx'),g,await st()]); await W(900)
            ok(await ev("[!!HF.cito.win,document.querySelector('.citowin').hidden]")==[False,False],'   and the window stays') if name.startswith('ESC') else None
        ok('OFF' in await f.inner_text('#txen'),'and TX ENABLE is off'); await ev("HF.tx.arm()"); await W(300)
        await ev("HF.settings.set('txTimeout',20);AUD=[];TL=[]"); await f.click('#mf'); await f.click('#z2'); await f.click('#tp'); await W(3500); await f.click('#s5'); await f.click('#send'); await W(1500); ok('longer than the transmit time limit' in await st() and not await ev("AUD.length") and not await ev("HF.cito.sending"),'too long for the time limit: said before, not sent',await st()); await ev("HF.settings.set('txTimeout',180)")
        # picture in I/Q mode
        await ev("HF.setIqMode(true)"); await W(1800); await f.click('#z0'); await W(3000); await f.click('#s0'); await ev("AUD=[];TL=[]"); await f.click('#send'); await over(120000); A,T=await chk('picture in I/Q mode: one TX for all blocks, one RX'); ok(len(A)>1 and T[0][2] is False,'the QMX was in normal audio mode for it',[len(A),T]); await W(400); ok(await sim('iq')==True,'and is back in I/Q mode')
        t0=A[0]['at']; pics=await ev("AUD.map(x=>Array.from(x.data))"); ok(await ev("[HF.audio.iqParams.lo,HF.audio.iqParams.hi]")==[100,3000],'I/Q receiver has the whole width'); await pg.screenshot(path='/tmp/h4.png')
        await ev(f"{SIMS}.tx=false"); await ev("HF.press('mode:CW')"); await W(900); ok([await ev("HF.cito.active"),await sim('ss'),await pg.locator('.win.citowin:visible').count()]==[False,2,0],'another mode: window shut, sound source of the QMX as before',[await ev("HF.cito.active"),await sim('ss')])
        await pg.click('button[data-id="mode:CITO"]'); await W(1500); ok(await sim('ss')==0 and await st()!='' and await ev("HF.cito.active"),'CITO again'); await ev("HF.radio.disconnect()"); await W(700); ok(await sim('ss')==2,'disconnect: sound source given back',await sim('ss')); await ev("HF.radio.connect()"); await W(2200); ok(await sim('ss')==0,'connect again: CITO sets the radio up again',await sim('ss'))
        await ev("HF.press('mode:RTTY')"); await W(1200); ok(await ev("[HF.cito.active,HF.rtty.active]")==[False,True],'RTTY takes over'); await pg.click('button[data-id="mode:CITO"]'); await W(1200); ok(await ev("[HF.cito.active,HF.rtty.active]")==[True,False],'and CITO from RTTY')
        k=await ev("(()=>{HF.radio.setFreq(7078000);HF.spectrum.display=null;const s=HF.spectrum;return [s.dialFor(HF.radio,7080000),s.passband(HF.radio,7078000)]})()"); ok(k==[7078500,[7078300,7080700]],'scope: a click puts the middle of the signal at 1500 Hz, shading 2400 Hz wide',k)
        ok(not errs,'no errors',errs); await b.close()
        # receive: message (250 Hz beside the dial, noise), then the picture; as audio and as I/Q
        n=48000; tot=int(n*(3+len(msg)/n+3)+sum(len(x) for x in pics)+n*.25*len(pics)+6*n); s=np.zeros(tot,dtype=np.float64); i=9*n; s[i:i+len(msg)]=msg; i+=len(msg)+3*n
        t=int(i)
        for x in pics:
            if t+len(x)<tot: s[t:t+len(x)]+=np.array(x); t+=len(x)+n//4
        X=np.fft.rfft(s); an=np.fft.ifft(np.concatenate([2*X,np.zeros(len(s)-len(X))])) if False else None
        F=np.fft.fft(s); F[len(s)//2:]=0; an=2*np.fft.ifft(F); k=np.arange(len(s)); rms=np.sqrt(np.mean(msg**2))
        aud=np.real(an*np.exp(2j*np.pi*120*k/n))*.25+rng.normal(0,rms*.25*.35,len(s)); wav('/tmp/c_aud.wav',[aud]); z=an*np.exp(2j*np.pi*12120*k/n)*.05; nz=rng.normal(0,rms*.05*1.2,(2,len(s))); wav('/tmp/c_iq.wav',[np.real(z)+nz[0],np.imag(z)+nz[1]])
        for name,fn,iq in (('audio','/tmp/c_aud.wav',0),('I/Q','/tmp/c_iq.wav',1)):
            b,pg=await start(p,fn,errs); ev=pg.evaluate
            if iq: await ev("HF.setIqMode(true)")
            await pg.click('button[data-id="mode:CITO"]'); await pg.wait_for_timeout(300)
            if await ev("HF.audio.source")=='none': await ev("HF.quickSound()")
            await pg.wait_for_timeout(1500); f=next(x for x in pg.frames if x!=pg.main_frame); src=await ev("HF.audio.source"); done=False
            for i in range(int(tot/n*2.4)):
                await pg.wait_for_timeout(1000); L=await f.inner_text('#log')
                if i==12: await pg.screenshot(path=f'/tmp/h5_{iq}.png')
                if 'my first Cito message' in L and 'complete and correct' in L: done=True; break
            ok('my first Cito message' in L and 'DJ0CU' in L,f'{name} ({src}): message received',L[:300]); ok(done,f'{name}: picture complete and correct',L[:300]); await pg.screenshot(path=f'/tmp/h6_{iq}.png')
            if iq:
                await pg.click('.citowin .x'); await pg.wait_for_timeout(300); ok(await ev("[HF.cito.active,document.querySelector('.citowin').hidden]")==[True,True],'window closed: goes on listening')
                await pg.click('button[data-id="mode:CITO"]'); await pg.wait_for_timeout(300); ok('my first Cito message' in await f.inner_text('#log') and await f.is_visible('#log'),'opened again: messages are still there')
            await b.close()
        ok(not errs,'no errors',errs)
    print('\n%d passed, %d failed'%tuple(P))
asyncio.run(main())
