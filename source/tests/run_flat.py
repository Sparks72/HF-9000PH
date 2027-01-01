"""Mouse and keyboard tests of the flat front panel (4.x) with a simulated QMX+."""
import asyncio
from playwright.async_api import async_playwright
SRC='file:///home/claude/hf9000/dist/HF9000PH_flat.html'
FAKE=open('/home/claude/hf9000/tests/fakeserial.js').read()
R=[]
def ok(c,n,e=''): print('  ',n,e) if not c else None; R.append(('PASS ' if c else 'FAIL ')+n+('' if c else '   '+str(e)))
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream'])
        pg=await b.new_page(viewport={'width':1600,'height':860}); errs=[]
        pg.on('pageerror',lambda e:errs.append(str(e.stack or e)[:400]))
        await pg.add_init_script(FAKE)
        await pg.add_init_script("if(!localStorage.getItem('hf9000ph-settings-v4')&&!localStorage.getItem('g4adf-hf9000-settings-v1'))localStorage.setItem('g4adf-hf9000-settings-v1',JSON.stringify({theme:'amber',operator:{call:'G0TST'}}))")
        await pg.goto(SRC); await pg.wait_for_function('window.HF && window.HF.panel',timeout=60000); await pg.wait_for_timeout(1000)
        ev=pg.evaluate; w=lambda ms=250: pg.wait_for_timeout(ms)
        async def btn(id,ms=250): await pg.click(f'#rig button[data-id="{id}"]',force=True); await w(ms)
        async def top():
            await ev("while(HF.win.stack.length)HF.win.closeTop()")
        ok(await ev("HF.settings.get('operator').call")=='G0TST' and await ev("HF.settings.get('theme')")=='icy','first start copies the 3.x settings, takes the ice colours')
        ok(await ev("JSON.parse(localStorage.getItem('g4adf-hf9000-settings-v1')).theme")=='amber','the 3.x settings are left alone')
        await pg.click('#state'); await w(); ok(await ev("HF.win.stack.length")==1,'click on NOT CONNECTED opens CONNECT'); await top()
        await ev("(async()=>{SIM.use('kw');HF.radio.selectProfile('qmxp');await HF.radio.connect();await new Promise(r=>setTimeout(r,1500))})()")
        ok(await pg.inner_text('#state')=='RX','status shows RX when connected',await pg.inner_text('#state'))
        ok((await pg.inner_text('#freq')).replace('\n','')=='07.074.000','frequency shown',await pg.inner_text('#freq'))
        sim=lambda: ev("SIM.sim.freq")
        await btn('band:20',1200); f=await sim(); ok(14e6<=f<14.35e6 and 'on' in await pg.get_attribute('[data-id="band:20"]','class'),'20m button changes band on the radio and lights',f)
        for m,e in (('CW','CW'),('USB','USB'),('DATA',None)):
            await btn('mode:'+m,900); md=await ev("SIM.sim.mode"); ok(md==e if e else md in('DATA','USB-D'),'mode button '+m,md)
        await pg.click('#modes [data-mode="AM"]'); await w(900); ok(await ev("SIM.sim.mode")=='AM','mode list: one click selects AM')
        await btn('modes'); n=await pg.locator('.bigmodes button').count(); ok(n==11,'MODE opens the large mode buttons',n)
        ok(await pg.locator('.bigmodes [data-m="FM"]').is_disabled(),'FM is greyed for the QMX+'); await pg.click('.bigmodes [data-m="USB"]'); await w(900); ok(await ev("SIM.sim.mode")=='USB' and await ev("HF.win.stack.length")==0,'choosing there changes mode and closes it')
        await ev("HF.radio.setFreq(14074000)"); await w(900)
        await pg.click('#freq [data-pow="3"]'); await w(); ok(await ev("HF.settings.get('step')")==1000,'click on a digit sets the step'); ok('1 kHz' in await pg.inner_text('#step'),'step shown',await pg.inner_text('#step'))
        await pg.hover('#freq [data-pow="2"]'); await w(); await pg.keyboard.press('ArrowUp'); await w(); ok(await ev("HF.radio.freq")==14074100,'pointer on a digit + arrow key',await ev("HF.radio.freq"))
        await pg.mouse.wheel(0,100); await w(); ok(await ev("HF.radio.freq")==14074000,'wheel on a digit',await ev("HF.radio.freq"))
        await ev("HF.settings.set('step',10)")
        bx=await pg.locator('#vfo').bounding_box(); cx,cy,rr=bx['x']+bx['width']/2,bx['y']+bx['height']/2,bx['width']*.4
        import math
        await pg.mouse.move(cx+rr,cy); await pg.mouse.down()
        seq=[]
        for i in range(1,91): await pg.mouse.move(cx+rr*math.cos(i*4*math.pi/180),cy+rr*math.sin(i*4*math.pi/180)); await pg.wait_for_timeout(12); seq.append(await ev("HF.radio.freq"))
        await pg.mouse.up(); d=seq[-1]-14074000; ok(d>=950 and all(y>=x for x,y in zip(seq,seq[1:])),'one turn of the main dial: about 100 clicks, never backwards',d)
        tr={}
        for c in ('true','false'):   # CLICKS on / off: the same hand movement, the same result; the dial stays under the pointer, also when spun fast
            await ev(f"HF.settings.set('encoderClicks',{c});HF.radio.setFreq(14074000)"); await w(400); await pg.mouse.move(cx+rr,cy); await pg.mouse.down(); a0=await ev("HF.panel.knobs.vfo.target"); off=0
            for i in range(1,31): await pg.mouse.move(cx+rr*math.cos(i*70*math.pi/180),cy+rr*math.sin(i*70*math.pi/180)); await pg.wait_for_timeout(16); off=max(off,abs(a0-await ev("HF.panel.knobs.vfo.target")-i*70*math.pi/180))
            await pg.mouse.up(); tr[c]=(await ev("HF.radio.freq")-14074000,round(math.degrees(off),2))
        ok(abs(tr['true'][0]-tr['false'][0])<=tr['true'][0]*.25 and tr['true'][1]<.5 and tr['false'][1]<.5,'dial stays under the pointer in a fast spin, clicks on or off',tr); print('  fast spin (Hz moved, degrees off):',tr)
        await ev("HF.radio.setFreq(14074000)"); await w(300); await pg.mouse.move(cx+rr*.5,cy+3); await pg.mouse.down()
        for x in (.3,.1,-.1,-.3,-.5): await pg.mouse.move(cx+rr*x,cy+3); await w(16)
        await pg.mouse.up(); ok(abs(await ev("HF.radio.freq")-14074000)<=150,'straight across the hub: no jump',await ev("HF.radio.freq")-14074000)
        await ev("HF.settings.set('encoderClicks',true)")
        await pg.mouse.move(cx,cy+rr*.8); f0=await ev("HF.radio.freq"); await pg.mouse.wheel(0,-100); await w(); ok(await ev("HF.radio.freq")-f0==10,'wheel on the dial = one step')
        for k,sl in (('width','width'),('af','af')):
            v0=await ev(f"HF.knobVals['{k}']??0"); kb=await pg.locator(f'[data-knob="{k}"]').bounding_box(); await pg.mouse.move(kb['x']+kb['width']/2,kb['y']+kb['height']/2); await pg.mouse.wheel(0,-100); await w(); ok(await ev(f"HF.knobVals['{k}']")>v0,'wheel on '+k+' knob')
            v0=await ev(f"HF.knobVals['{k}']"); await pg.mouse.down(); await pg.mouse.move(kb['x']+kb['width']/2,kb['y']+kb['height']/2+40,steps=6); await pg.mouse.up(); await w(); ok(await ev(f"HF.knobVals['{k}']")<v0,'drag down on '+k+' knob')
        for id,js in (('lock',"HF.radio.state.lock||HF.local.lock"),('mute',"HF.local.mute"),('nar',"/^(LSB|USB)$/.test(HF.radio.state.mode)?HF.settings.get('ssb').on:HF.settings.get('audio').bp"),('rit',"HF.radio.state.rit"),('split',"HF.radio.state.split"),('clicks',"HF.settings.get('encoderClicks')"),('notch',"HF.local.notch||HF.radio.state.notch"),('nb',"HF.local.nb||HF.radio.state.nb")):
            a=bool(await ev(js)); await btn(id,900); x=bool(await ev(js)); lit='on' in (await pg.get_attribute(f'[data-id="{id}"]','class')).split(); await btn(id,900); y=bool(await ev(js)); ok(x!=a and y==a and lit==x,id.upper()+' switches on and off, lamp follows',(a,x,lit,y))
        await btn('agc',700); l1=await pg.inner_text('[data-id="agc"]'); await btn('agc',700); l2=await pg.inner_text('[data-id="agc"]'); ok(l1!=l2 and {l1,l2}<={'FAST','MID','SLOW','AGC'},'AGC steps through its speeds',(l1,l2))
        v=await ev("HF.radio.state.vfo"); await pg.click('#other'); await w(900); ok(await ev("HF.radio.state.vfo")!=v,'click on the small VFO selects it'); await btn('vfoAB',900)
        for id in ('scope','cw','digi','pactor','mrcl','log','diag','keypad','gen','step','setup','cat','audio'):
            await btn(id); ok(await ev("HF.win.stack.length")>=1,id+' opens its window'); await pg.keyboard.press('Escape'); await w(80); await top()
        await btn('setup'); await pg.mouse.click(4,430); await w(); ok(await ev("HF.win.stack.length")==0,'click beside the panel closes the window')
        await ev("HF.settings.set('helpTips',true)"); await pg.hover('[data-id="nar"]'); await w(); ok('NAR' in await pg.inner_text('#tip'),'help tip on a new button'); await pg.hover('[data-id="nb"]'); await w(); ok('NOISE BLANKER' in await pg.inner_text('#tip'),'help tip on a shared button')
        await btn('tips'); await pg.hover('[data-id="nr"]'); await w(); ok(not await pg.is_visible('#tip'),'TIPS switches the tips off'); await btn('tips')
        # key speed down to 0 = straight key (QMX)
        await w(1500); kb=await pg.locator('[data-knob="cwSpeed"]').bounding_box(); await pg.mouse.move(kb['x']+kb['width']/2,kb['y']+kb['height']/2)
        for i in range(30): await pg.mouse.wheel(0,100); await w(120)
        await w(2500); t=await pg.inner_text('#rig'); ok(await ev("SIM.sim.ks")=='00' and await ev("HF.radio.state.cwSpeed")==0 and 'STRAIGHT' in t,'KEY SPEED turns down to 0: the radio gets KS00, STRAIGHT is shown',await ev("[SIM.sim.ks,HF.radio.state.cwSpeed]"))
        await ev("HF.radio.setMode('CW')"); await w(800); n=await ev("SIM.sim.log.length"); await ev("HF.win.cwSend('TEST')"); await w(500); ok(not await ev("SIM.sim.log.slice(%d).some(x=>(typeof x==='string'?x:new TextDecoder().decode(new Uint8Array(x))).startsWith('KY'))"%n) and 'straight key' in await pg.inner_text('body'),'at speed 0 no text is sent, with an explanation')
        await pg.screenshot(path='/tmp/vt/ks0.png')
        for i in range(17): await pg.mouse.wheel(0,-100); await w(120)
        await w(2500); v=await ev("HF.radio.state.cwSpeed"); ok(15<=v<=25 and int(await ev("SIM.sim.ks"))==v,'turned up again: normal speed',v); await ev("HF.radio.setMode('USB')"); await w(700)
        # settings boxes: text boxes only while they are being edited
        nt="[...document.querySelectorAll('#windows input[data-tx]')].filter(e=>e.type!=='button').length"
        await btn('setup'); await pg.click('.tabs button[data-t="radio"]'); await w(); ok(await ev(nt)==0 and await pg.locator('#s_call').input_value()=='G0TST','Radio & operator: values shown, no text box yet')
        await pg.click('#s_name'); await w(); ok(await ev(nt)==1,'click makes one text box'); await pg.keyboard.press('Control+a'); await pg.keyboard.type('Fred'); await pg.keyboard.press('Tab'); await w(150)
        ok(await ev("document.activeElement.id")=='s_country' and await ev(nt)==1 and await pg.locator('#s_name').input_value()=='Fred','Tab goes to the next box, text kept',await ev("document.activeElement.id"))
        await pg.keyboard.press('Control+a'); await pg.keyboard.press('Delete'); await pg.click('#s_itu'); await w(80); ok(await pg.locator('#s_country').input_value()=='','an emptied box stays empty')
        await pg.keyboard.press('Control+a'); await pg.keyboard.type('2'); await pg.click('label.fld:has(#s_qth) span'); await w(80); await pg.keyboard.type('X'); await pg.click('#s_save_radio'); await w()
        o=await ev("HF.settings.get('operator')"); ok(o['name']=='Fred' and o['country']=='' and o['itu']==2 and o['qth'].endswith('X') and o['call']=='G0TST','Save stores what was typed',o)
        await pg.click('.tabs button[data-t="bandplan"]'); await pg.click('#b_lo_20'); await pg.keyboard.press('Control+a'); await pg.keyboard.type('14001000'); await pg.click('#b_save'); await w(); ok((await ev("HF.settings.get('bandPlan')"))['20']['lo']==14001000,'band plan edge typed and saved')
        await pg.click('.tabs button[data-t="cwset"]'); await pg.click('#w_m1'); await pg.keyboard.type(' TEST'); await pg.click('#w_save'); await w(); ok((await ev("HF.settings.get('cw').mem"))[1].endswith(' TEST'),'CW memory typed and saved'); await top()
        ok(await ev("document.documentElement.textContent.length")<100000,'the page holds little text',await ev("document.documentElement.textContent.length"))
        lic=await ev("(HF.win.open('settings','rade'),document.getElementById('rd_lic').click(),document.getElementById('rd_lictext').textContent.length)"); ok(lic>5000,'RADE licences still shown',lic); await top()
        # band scope
        await ev("""(()=>{HF.audio.source='iq';const S=HF.spectrum,L=8192;const F=S.onFrame.bind(S);S.onFrame=()=>{};HF.radio.setMode('CW');window.__f=setInterval(()=>{const r=new Float32Array(L).fill(-115).map(v=>v+Math.random()*4);r[6500]=-60;r[6501]=-62;F({db:r,fs:48000,iq:true})},50)})()"""); await w(1500)
        await pg.wait_for_function('HF.spectrum.peaks.length>0',timeout=8000)
        #print('scope state',await ev("[HF.audio.source,HF.spectrum.source,!!HF.spectrum.display,HF.spectrum.peaks.length,HF.spectrum.frozen,HF.spectrum.message]"))
        px=await ev("(()=>{const v=HF.tft.view,S=HF.spectrum,pk=S.peaks.slice().sort((a,b)=>b.db-a.db)[0],b=document.getElementById('scope').getBoundingClientRect();return {x:b.left+(pk.f-v.fLo)/(v.fHi-v.fLo)*b.width,y:b.top+b.height*.7,f:pk.f}})()")
        await pg.mouse.click(px['x']+3,px['y']); await w(700); ok(abs(await ev("HF.radio.freq")-px['f'])<30,'click on a signal in the scope tunes to it (snaps)',(await ev("HF.radio.freq"),px['f']))
        z=await ev("HF.settings.get('spectrum').zoom||1"); await pg.mouse.wheel(0,-100); await w(); ok(await ev("HF.settings.get('spectrum').zoom")>z,'wheel zooms the scope'); await ev("HF.settings.patch('spectrum',{zoom:1})")
        await btn('expand',500); wd=await ev("[HF.tft.W,document.getElementById('scope').getBoundingClientRect().width]"); ok(wd[0]==2320 and wd[1]>1000,'EXPAND widens the scope',wd); await btn('expand',400); ok(await ev("HF.tft.W")==1454,'COMPACT brings it back')
        # transmit protection
        await ev("HF.radio.setFreq(14074000)"); await w(700)
        await btn('ptt',600); ok(not await ev("SIM.sim.tx"),'PTT does nothing until TX ENABLE'); await btn('txen'); ok(await pg.is_visible('#oc_ok') and await pg.input_value('#oc_call')=='G0TST','first TX ENABLE asks whose callsign this is'); await pg.click('#oc_ok'); await w(); ok(await pg.is_visible('#arm_ok') and await ev("HF.settings.callConfirmed"),'then the usual confirmation'); await top(); await btn('txen'); ok(await pg.is_visible('#arm_ok') and not await pg.is_visible('#oc_ok'),'asked only once'); ok(await ev("HF.win.stack.length")==1 and not await ev("HF.tx.armed"),'TX ENABLE asks first'); await top()
        await ev("HF.tx.arm()"); await btn('ptt',1300); ok(await ev("SIM.sim.tx") and await pg.inner_text('#state')=='TX','PTT transmits when enabled, display shows TX',await pg.inner_text('#state'))
        await btn('stop',1000); ok(not await ev("SIM.sim.tx"),'STOP / RX returns to receive')
        v=await ev("[document.getElementById('ver').textContent,HF.version||'']"); ok(v[0].startswith('VERSION 4.'),'the version stands on the front panel',v)
        # RTTY, power, digits, meter
        await btn('mode:RTTY',1200); await ev("HF.win.stack.slice().forEach(()=>HF.win.closeTop())"); vis="[...document.querySelectorAll('#rtune,#rtext')].map(e=>e.offsetHeight>0).join()"
        ok(await ev("HF.rtty.active") and not await ev("HF.win.isOpen('rtty')") and await ev(vis)=='true,true','RTTY shows tuning cross and text in the display'); ok(await ev("HF.tft.H")==303,'scope makes room for the RTTY text')
        # a signal 40 Hz off tune: said so, and one click on the cross puts the radio on it
        await ev("HF.rtty.tap&&(HF.rtty.tap.port.onmessage=null)"); f0=await ev("HF.radio.freq")
        await ev("(()=>{let ph=0,n=0,m=1,s=7;for(let k=0;k<120;k++){const b=new Float32Array(256);for(let i=0;i<256;i++){if(n--<=0){n=176;s=(s*1103515245+12345)&0x7fffffff;m=s>>16&1}ph+=6.2831853*((m?1585:1415)+40)/8000;b[i]=.3*Math.sin(ph)}HF.rtty.onAudio(b,8000)}})()"); await w(400)
        ok(abs((await ev("HF.rtty.offTune") or 0)-40)<=3 and '▲' in await ev("document.getElementById('rt_tuned').textContent"),'tuning cross says how far off the signal is')
        await pg.click('#rtune'); await w(300); ok(abs(await ev("HF.radio.freq")-f0-40)<=3,'a click on the cross puts the dial on the station'); await ev(f"HF.radio.setFreq({f0})")
        await pg.click('#rtext'); await w(300); ok(await ev("HF.win.isOpen('rtty')"),'a click on the text opens the RTTY window'); await ev("HF.win.close('rtty')"); await btn('mode:RTTY',400); ok(await ev("HF.win.isOpen('rtty')"),'RTTY pressed again opens the window')
        sz=[]
        for snr,lvl,tx,q,h in ((0,0,'','',''),(0,1,'','',''),(48,1,'','',''),(9,1,'on','A'*1200,'OZ1XYZ/P'),(9,1,'ending','','G0ABC'),(9,1,'tune','','')):
            await ev(f"(()=>{{const R=HF.rtty;R.snr={snr};R.level={lvl};R.tx.on={'true' if tx in('on','ending') else 'false'};R.tx.ending={'true' if tx=='ending' else 'false'};R.tx.tune={'true' if tx=='tune' else 'false'};R._q=R._q||R.queue;R.queue='{q}';R.heard='{h}';R.change()}})()"); sz.append(await ev("(()=>{const w=document.querySelector('.rttywin');return [w.offsetWidth,w.offsetHeight,...[...w.querySelectorAll('.rtbar')].map(e=>e.offsetHeight),...[...w.querySelectorAll('.rtbar')].map(e=>e.scrollWidth<=e.clientWidth)].join()})()")); await pg.screenshot(path=f'/tmp/vt/w{len(sz)}.png')
        await ev("(()=>{const R=HF.rtty;R.tx.on=R.tx.ending=R.tx.tune=false;R.queue=R._q;R.heard='';R.change()})()"); print(sz[0]); ok(len(set(sz))==1 and 'false' not in sz[0],'RTTY window keeps its size whatever it shows')
        await ev("HF.win.close('rtty')")
        await btn('mode:USB',900); ok(not await ev("HF.rtty.active"),'another mode leaves RTTY'); ok(await ev(vis)=='false,false' and await ev("HF.tft.H")==440,'the display is as before after RTTY')
        for st in ('dot','seg','font'): await ev(f"HF.settings.set('digitStyle','{st}')"); await w(120)
        ok((await pg.inner_text('#freq')).replace('\n','')[-4:]=='.000','digit styles switch without errors')
        await ev("HF.settings.set('lowDigits','hide')"); await w(); ok('hide' in await pg.get_attribute('#freq [data-pow="1"]','class'),'last two digits can be hidden'); await ev("HF.settings.set('lowDigits','normal')")
        m=await ev("HF.settings.get('meterFn')"); await btn('meter'); ok(await ev("HF.settings.get('meterFn')")!=m,'the METER key changes its function')
        await pg.click('#meter'); await w(); ok(await ev("HF.settings.get('meterStyle')")=='digital','click: high-resolution meter'); await pg.click('#meter')
        await btn('power'); ok(await pg.inner_text('#state')=='STANDBY','POWER puts the panel in standby'); await btn('power')
        rd=await ev("(async()=>{await HF.rade.load();const n=document.documentElement.textContent.length;return [HF.rade.loaded,n]})()"); ok(rd[0] and rd[1]<100000,'RADE engines start and leave no text behind',rd); await ev("HF.rade.stop&&HF.rade.stop()")
        # idle cost
        await ev("clearInterval(window.__f)"); await w(500)
        q=await ev("""new Promise(r=>{const d0=HF.panel.dialDraws;let m=0;const o=new MutationObserver(x=>m+=x.length);o.observe(document.getElementById('rig'),{subtree:true,childList:true,characterData:true,attributes:true});const b0=__hfBusy;setTimeout(()=>{o.disconnect();r({dial:HF.panel.dialDraws-d0,changes:m,busyPct:(__hfBusy-b0)/50})},5000)})""")
        ok(q['dial']==0 and q['changes']<60,'idle: dial not redrawn, page hardly touched',q); print('idle 5 s:',q)
        # a new user, and a tester who still has the designer's callsign from an earlier version
        OLDMEM="['CQ CQ CQ DE DJ0CU DJ0CU K','DE DJ0CU','UR RST 599 599','QTH NORTH GERMANY','NAME PAUL','RIG QRP','TNX FER QSO','MY OWN TEXT']"
        for name,store in (('new',None),('old',"{operator:{call:'DJ0CU',call2:'G4ADF',name:'Paul',country:'Germany',itu:1,locator:'JO54',qth:'Fehmarn'},cw:{mem:%s}}"%OLDMEM)):
            cx2=await b.new_context(viewport={'width':1600,'height':860}); q=await cx2.new_page(); q.on('pageerror',lambda e:errs.append(name+' '+str(e.stack or e)[:300])); await q.add_init_script(FAKE)
            if store: await q.add_init_script("if(!localStorage.getItem('hf9000ph-settings-v4'))localStorage.setItem('g4adf-hf9000-settings-v1',JSON.stringify(%s))"%store)
            await q.goto(SRC); await q.wait_for_function('window.HF && window.HF.panel'); await q.wait_for_timeout(800)
            await q.evaluate("(async()=>{SIM.use('kw');HF.radio.selectProfile('qmxp');await HF.radio.connect();await new Promise(r=>setTimeout(r,1000))})()")
            if name=='new': ok('DJ0CU' not in await q.inner_text('#utc') and 'DJ0CU' not in str(await q.evaluate("JSON.stringify(HF.settings.s)")),'new user: no callsign built in')
            await q.click('#rig [data-id="txen"]',force=True); await q.wait_for_timeout(200); await q.fill('#oc_call',''); await q.click('#oc_ok'); ok(await q.is_visible('#oc_ok'),name+': no callsign, no transmitting'); await q.fill('#oc_call','oz1abc'); await q.click('#oc_ok'); await q.wait_for_timeout(200)
            r=await q.evaluate("[HF.settings.get('operator'),HF.settings.get('cw').mem,HF.rtty.expand(HF.settings.get('cw').mem[0])]"); ok(r[0]['call']=='OZ1ABC' and not r[0]['name'] and not r[0]['locator'] and r[2]=='CQ CQ CQ DE OZ1ABC OZ1ABC K' and 'DJ0CU' not in str(r) and (name=='new' or r[1][7]=='MY OWN TEXT'),name+': own callsign everywhere, own texts kept',r)
            await cx2.close()
        ok(not errs,'no page errors',errs[:3]); await b.close()
    print('\n'.join(x for x in R if x.startswith('FAIL'))); print('passed',sum(x.startswith('PASS') for x in R),'failed',sum(x.startswith('FAIL') for x in R))
asyncio.run(main())
