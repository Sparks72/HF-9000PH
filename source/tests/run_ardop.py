"""Winlink over ARDOP: a whole mail exchange with a simulated gateway (second modem, noisy band), by mouse; then the real sound path."""
import asyncio,os
from playwright.async_api import async_playwright
SRC=os.environ.get('HF_SRC','file:///home/claude/hf9000/dist/HF9000PH_flat.html?test'); FAKE=open('/home/claude/hf9000/tests/fakeserial.js').read()
R=[]
def ok(c,n,e=''): R.append(bool(c)); print(('PASS ' if c else 'FAIL ')+n+('' if c else '   '+str(e)),flush=True)
BAND="""async()=>{ // the air: both modems hear the sum of both signals and noise
 const {Tnc,wakeModems}=HFARDOP,{WL,B2F}=HFPTC; const air={a:[],b:[],noise:1800}; window.air=air; const g=()=>{let u=0;while(!u)u=Math.random();return Math.sqrt(-2*Math.log(u))*Math.cos(6.283*Math.random())};
 const gw=window.gw=new Tnc('GW'); gw.txPending=()=>air.b.length; gw.on('txdata',()=>{const s=gw.pull();if(s)for(const v of s)air.b.push(v)});
 gw.mail=[{mid:WL.makeMid('SMTP'),subject:'Gruss',from:'anna@example.org'}]; gw.got=[];
 gw.on('cmd',s=>{ if(/^CONNECTED/.test(s)){ const call=s.split(' ')[1]; gw.link=call; const m=gw.mail[0]; gw.wl=new B2F({master:true,mycall:'DA5UDI',target:call,locator:'JO30',password:'',version:'5.0',name:'RMS Trimode',
   outbound:async()=>gw.mail.filter(x=>!x.done).map(x=>({mid:x.mid,subject:x.subject,data:WL.buildMessage({mid:x.mid,from:x.from,to:[call],subject:x.subject,body:'Hallo Paul,\\nMail ueber ARDOP und USB.',date:new Date()})})),
   hasMid:async()=>false,received:async(b,mid)=>gw.got.push(WL.parseMessage(b)),sent:async mid=>{const x=gw.mail.find(q=>q.mid===mid);if(x)x.done=true},write:t=>gw.send(Uint8Array.from(t,c=>c.charCodeAt(0))),log(){},progress(){}}); gw.wl.run().catch(e=>gw.err=String(e)).finally(()=>gw.wl=null);}
   if(/^DISCONNECTED/.test(s)){gw.link=null;if(gw.wl)gw.wl.close();} });
 gw.on('data',(t,b)=>{if(gw.wl&&t==='ARQ')gw.wl.feed(String.fromCharCode(...b))}); await gw.start(); gw.cmd('MYCALL DA5UDI');gw.cmd('LISTEN TRUE');gw.cmd('ARQBW 2000MAX');
 HF.win.pactor.testSound={get queued(){return air.a.length},send(s){for(const v of s)air.a.push(v)},flush(){air.a.length=0},tail(){return 0},async stop(){clearInterval(this.t)},
  async start(rx){let last=performance.now(),c=0;this.t=setInterval(()=>{const now=performance.now();let n=(now-last)*12+c;last=now;c=n%1;n=Math.min(4000,Math.floor(n));if(n<=0)return;HF.ardop&&HF.ardop.pump();
   const a=air.a.splice(0,n),b=air.b.splice(0,n),h=new Int16Array(n);for(let i=0;i<n;i++)h[i]=Math.max(-32768,Math.min(32767,((air.cut?0:a[i]||0)+(b[i]||0))*.5+g()*air.noise));gw.rx(h);rx(h,.3);wakeModems()},10)}};
}"""
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream','--autoplay-policy=no-user-gesture-required'])
        pg=await b.new_page(viewport={'width':1600,'height':900}); errs=[]; pg.on('pageerror',lambda e:errs.append(str(e.stack or e)[:400])); await pg.add_init_script(FAKE); await pg.goto(SRC); await pg.wait_for_function('window.HF&&HF.panel&&window.HFARDOP'); ev=pg.evaluate; w=pg.wait_for_timeout
        await ev("HF.settings.set('operator',{call:'DJ0CU',locator:'JO54'});HF.settings.set('callOk','DJ0CU');HF.settings.set('ptc',{password:'test-password'});indexedDB.deleteDatabase('hf9000ph-winlink')")
        await ev("(async()=>{SIM.use('kw');HF.radio.selectProfile('qmxp');await HF.radio.connect();await new Promise(r=>setTimeout(r,1200))})()"); await ev('('+BAND+')()')
        await ev("HF.press('pactor')"); await w(300); ok(await pg.is_visible('#wl_go') and 'on' in await pg.get_attribute('.wlvia [data-v="ardop"]','class'),'the Winlink window opens at the mail, set to this radio over USB')
        await pg.click('#wl_new'); await pg.fill('#wn_to','test@example.org'); await pg.fill('#wn_subj','Erste Mail'); await pg.fill('#wn_body','Moin von Fehmarn '*12); await pg.click('#wn_save'); await w(500)
        ok(not await ev("HF.tx.armed"),'transmitter not enabled yet'); await pg.click('#wl_go'); await w(300); ok(await pg.is_visible('.gwlist'),'no gateway yet: the list opens')
        await pg.click('.gwlist button[data-c="DA5UDI"][data-k="7051.8"]'); await w(900); ok(await ev("SIM.sim.freq")==7051800 and await ev("SIM.sim.mode")=='USB','clicking a gateway tunes the radio (7051.8 kHz USB)',await ev("[SIM.sim.freq,SIM.sim.mode]"))
        await pg.screenshot(path='/tmp/vt/w1.png'); await pg.click('#gw_mail'); await pg.click('#wl_go'); await w(300)
        ok(await pg.is_visible('#arm_ok') and not await ev("SIM.sim.tx"),'Check mail asks for TX ENABLE first, nothing is sent'); await ev("window.__tx=[];setInterval(()=>{const l=__tx[__tx.length-1];if(l!==SIM.sim.tx)__tx.push(SIM.sim.tx)},15)"); await pg.click('#arm_ok')
        for i in range(120):
            await w(1000)
            if i==9: await pg.screenshot(path='/tmp/vt/w2.png')
            if await ev("(HF.ardop&&HF.ardop.lastRun&&HF.ardop.link.state==='free')"): break
        print('  took',i+1,'s; log:',await ev("HF.win.pactor.lines.map(l=>l.text).join(' | ')"))
        ok(await ev("gw.got.length")==1 and 'Moin von Fehmarn' in await ev("gw.got[0].body"),'the gateway got the mail from the outbox',await ev("[gw.got.length,gw.err]"))
        inn=await ev("HF.mail.all('in')"); ok(len(inn)==1 and 'ARDOP und USB' in inn[0]['body'],'the mail from the gateway is in the inbox',len(inn)); ok(len(await ev("HF.mail.all('sent')"))==1,'the sent mail moved to Sent')
        await w(9000); tx=await ev("__tx"); print('  modem state',await ev('HF.ardop.info.state')); ok(tx.count(True)>3 and not await ev("SIM.sim.tx") and await ev("HF.tx.phase")=='rx','the radio was keyed over CAT for every burst and is back on receive',(len(tx),await ev("HF.tx.phase")))
        ok(not await ev("gw.link"),'disconnected cleanly'); await w(400); ok(await pg.is_visible('.mlist button.new'),'the window shows the new mail in the Inbox'); await pg.screenshot(path='/tmp/vt/w3.png')
        # STOP in the middle of a call
        await pg.click('#wl_go'); 
        for i in range(60):
            await w(100)
            if await ev("SIM.sim.tx"): break
        ok(await ev("SIM.sim.tx"),'second call transmits'); await ev("HF.press('stop')"); await w(700); ok(not await ev("SIM.sim.tx") and await ev("HF.ardop.link.state")=='free' and not await ev("HF.ardop.keyed"),'STOP: silent and free at once',await ev("[SIM.sim.tx,HF.ardop.link.state]"))
        await w(300); await ev("__tx.length=0"); await w(12000); ok(True not in await ev("__tx") and await ev("HF.ardop.link.state")=='free','and it stays silent',await ev("__tx"))
        for d in (300,1500,2300,3000,3600,4200):   # STOP at different moments, also while the gateway is answering
            await pg.click('#wl_go'); 
            for i in range(80):
                await w(100)
                if await ev("HF.ardop.link.state")!='free': break
            await w(d); await ev("HF.press('stop')"); await w(500); await ev("__tx.length=0"); await w(5000); ok(True not in await ev("__tx") and await ev("HF.ardop.link.state")=='free' and await ev("HF.tx.phase")=='rx',f'STOP {d} ms after calling: silent',await ev("[__tx,HF.ardop.link.state,HF.ardop.info.state]"))
        # no answer
        await ev("air.cut=true;HF.settings.set('txBands',null)"); await pg.click('#wl_go')
        for i in range(60):
            await w(1000)
            if await ev("HF.ardop.link.state")=='free' and i>2: break
        ok('No answer' in await ev("HF.win.pactor.lines.map(l=>l.text).join(' ')"),'a gateway that does not answer: gives up and says so',await ev("HF.win.pactor.lines.slice(-4).map(l=>l.text)"))
        # not allowed
        await ev("HF.tx.disarm('test')"); r=await ev("HF.ardop.connect('DA5UDI',{}).then(()=>'called',e=>e.message)"); ok('TX ENABLE' in r,'without TX ENABLE no call',r)
        await ev("HF.press('mode:CW')"); await w(900); ok(await ev("HF.ardop===null") and await ev("SIM.sim.mode")=='CW','choosing another mode ends ARDOP'); await ev("clearInterval(HF.win.pactor.testSound.t);HF.win.pactor.testSound=undefined")
        # other makes: tuning, sideband / data mode and keying over their own CAT
        for kind,pid in (('civ','ic7300'),('yaesu','ft710')):
            r=await ev("(async([k,p])=>{await HF.radio.disconnect();SIM.use(k);HF.radio.selectProfile(p);await HF.radio.connect();const W=ms=>new Promise(r=>setTimeout(r,ms));await W(1500);await HF.win.pactor.tuneTo({call:'DA5UDI',khz:7051.8,bw:2000});await W(900);const a=[HF.radio.connected,SIM.sim.freq,HF.radio.state.mode];HF.tx.arm();const {ArdopStation}=HFARDOP;const q={queued:0,async start(){},send(s){this.n=(this.n||0)+s.length},flush(){},tail(){return 0},async stop(){}};const st=HF.win.pactor.ar=new ArdopStation(HF,q);await st.open();const pm=setInterval(()=>{st.pump();HFARDOP.wakeModems()},10);let e='';await st.connect('DA5UDI',{},2).catch(x=>e=x.message);let t=false;for(let i=0;i<40;i++){await W(50);t=t||SIM.sim.tx}HF.press('stop');await W(900);const off=!SIM.sim.tx;clearInterval(pm);await HF.win.pactor.stopArdop();return [...a,t,off,q.n>1000,e]})",[kind,pid])
            ok(r[0] and r[1]==7051800 and r[2] in('USB-D','DATA','USB') and r[3] and r[4] and r[5],pid+': tunes, chooses the mode, keys over CAT, STOP works',r)
        await ev("(async()=>{await HF.radio.disconnect();SIM.use('kw');HF.radio.selectProfile('qmxp');await HF.radio.connect();await new Promise(r=>setTimeout(r,1000))})()")
        # the real sound path with Chrome's test sound card
        await ev("(async()=>{HF.rade.rigOutDevice=async()=>'default';HF.audio.start&&await HF.audio.start();const d=(await navigator.mediaDevices.enumerateDevices()).find(x=>x.kind==='audioinput');await HF.audio.useDevice(d.deviceId,false);HF.settings.patch('audio',{iq:true})})()")
        r=await ev("(async()=>{const st=await HF.win.pactor.startArdop();await new Promise(r=>setTimeout(r,2500));return [st.status,st.info.level,st.sound.ctx.sampleRate,HF.settings.get('audio').iq]})()"); ok('ready' in r[0] and r[1]>0 and r[2]==12000 and r[3] is False,'real sound cards: the modem hears the radio, I/Q mode is switched off meanwhile',r)
        await ev("HF.tx.arm();HF.ardop.connect('DA5UDI',{},2).catch(e=>window.__e=e.message)"); q=0
        for i in range(40):
            await w(100); q=max(q,await ev("HF.ardop.sound.queued"))
        ok(q>1000,'modem sound goes out to the radio\'s sound card',(q,await ev("window.__e||''"))); 
        for i in range(30):
            await w(500)
            if await ev("HF.ardop.link.state")=='free': break
        ok(await ev("HF.ardop.link.state")=='free' and not await ev("SIM.sim.tx"),'call over, receiving',await ev("[HF.ardop.link.state,SIM.sim.tx]"))
        await ev("HF.win.pactor.stopArdop()"); await w(600); ok(await ev("HF.settings.get('audio').iq") is True,'I/Q mode comes back afterwards'); ok(await ev("document.documentElement.textContent.length")<120000,'page still small')
        ok(not errs,'no page errors',errs[:3]); await b.close(); print('passed',sum(R),'failed',len(R)-sum(R))
asyncio.run(main())
