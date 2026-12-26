"""4.9: SCS modem as delivered (Pactor on host-mode channel 4), Elecraft K3, radio control through the modem. OLD=file: show the fault of an older version."""
import asyncio,os
from playwright.async_api import async_playwright
H=os.path.dirname(os.path.abspath(__file__)); P=[0,0]; SHOT=os.environ.get('SHOT')
def ok(c,t,x=''): P[0 if c else 1]+=1; print(('PASS ' if c else 'FAIL ')+t+('' if c else '   '+str(x)))
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path=os.environ.get('CHROME','/usr/bin/google-chrome'),args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream'])
        async def page(path,radio='kw',prof='qmxp',ptc='',extra='',connect=True):
            pg=await b.new_page(viewport={'width':1600,'height':900}); pg.errs=[]; pg.on('pageerror',lambda e:pg.errs.append(str(e.stack or e)[:300]))
            for f in ('fakeserial.js','fakeptc.js'): await pg.add_init_script(open(H+'/'+f).read())
            await pg.goto('file://'+path+'?test'); await pg.wait_for_function('window.HF&&HF.panel&&window.HFPTC')
            await pg.evaluate("(x)=>{HF.settings.set('operator',{call:'DJ0CU',locator:'JO54'});HF.settings.set('ptc',Object.assign({password:'test-password',baud:'115200',gateways:'OE9XRK 28.310 test'},x));HF.settings.set('wlVia','ptc');HF.settings.set('callOk','DJ0CU')}",eval('dict('+extra+')'))
            await pg.evaluate("async([radio,prof,ptc,go])=>{SIM.use(radio);HF.radio.selectProfile(prof);if(go){await HF.radio.connect();window.R=SIM.sim}else{window.R=SIM.newSim(radio)}const o=ptc?eval('('+ptc+')'):{};if(!go)o.radio=R;window.F=makeFakePtc(o);navigator.serial.requestPort=async()=>F;HF.press('pactor')}",[radio,prof,ptc,connect]); await pg.wait_for_timeout(1200)
            return pg
        async def until(pg,js,n=60):
            for _ in range(n):
                if await pg.evaluate(js): return True
                await pg.wait_for_timeout(250)
            return False
        lines=lambda pg: pg.evaluate("HF.win.pactor.lines.map(l=>l.text).join(' | ')")
        async def ptc_on(pg): await pg.click('#pt_port'); return await until(pg,"HF.win.pactor.active&&!!HF.win.pactor.st&&HF.win.pactor.st.polling")
        new=os.path.abspath(H+'/../dist/HF9000PH_flat.html'); old=os.environ.get('OLD')
        if old:
            pg=await page(old); await ptc_on(pg); await pg.check('#wl_rob') if not await pg.is_checked('#wl_rob') else None; await pg.click('#wl_go'); await pg.wait_for_timeout(2500); print('OLD robust :',(await lines(pg))[-170:])
            await pg.uncheck('#wl_rob'); await pg.click('#wl_go'); await pg.wait_for_timeout(4000); print('OLD normal :',(await lines(pg))[-170:],'| packet calls',await pg.evaluate("window.__packetCalls")); await pg.close()
        # as delivered, robust and normal
        for rob in (True,False):
            pg=await page(new); ok(await ptc_on(pg),'modem as delivered: host mode reached'); ok(await pg.evaluate("F.ptch")==31,'the Pactor channel is set in the modem')
            if await pg.is_checked('#wl_rob')!=rob: await pg.click('#wl_rob')
            await pg.click('#wl_go'); done=await until(pg,"HF.win.pactor.st&&HF.win.pactor.st.lastRun&&HF.win.pactor.st.pac.state==='free'",80); n=await pg.evaluate("HF.mail.all('in').then(a=>a.length)")
            ok(done and n==1 and not await pg.evaluate("window.__packetCalls"),('robust' if rob else 'normal')+' connect: Winlink mail over Pactor',(n,await lines(pg))); ok((await pg.evaluate("window.__lastConnect"))==('C %OE9XRK' if rob else 'C OE9XRK'),'the call goes out on the Pactor channel')
            await pg.click('#pt_port'); await pg.wait_for_timeout(2500); ok(await pg.evaluate("F.ptch")==4 and not await pg.evaluate("F.host") and not await pg.evaluate("HF.win.pactor.active"),'released: terminal mode, the modem\'s own channel 4 is back',await pg.evaluate("F.ptch")); ok(not pg.errs,'no page errors',pg.errs); await pg.close()
        # a modem that does not take the channel in terminal mode (a user's SCS modem), and Winlink's refusal of unregistered programs
        pg=await page(new,ptc='{deaf:true,refuse:true}',extra="trace=True"); await ptc_on(pg); l=await lines(pg); ok(await pg.evaluate("F.ptch")==31 and 'confirmed by the modem' in l and '#PTC 31' in l,'channel set in host mode when terminal mode does not take it; shown in the log',l)
        await pg.click('#wl_go'); await until(pg,"HF.win.pactor.lines.some(l=>/Winlink stopped/.test(l.text))"); await pg.wait_for_timeout(300); l=await lines(pg); ok('not registered yet' in l and (await pg.evaluate("window.__sid")).startswith('[HF9000PH-4.15-'),'Winlink refusal explained, own name announced',l[-400:])
        if SHOT: await pg.screenshot(path=SHOT+'refuse.png')
        await until(pg,"HF.win.pactor.st.pac.state==='free'"); await pg.click('#pt_port'); await pg.wait_for_timeout(2500); ok(await pg.evaluate("F.ptch")==4,'released: channel 4 is back',await pg.evaluate("F.ptch")); ok(not pg.errs,'no page errors',pg.errs); await pg.close()
        # terminal modes 4 and 5: a decorated prompt
        for tm in (1,4,5):
            pg=await page(new,ptc=f'{{term:{tm},hostAtStart:false}}'); await ptc_on(pg); l=await lines(pg); ok(await pg.evaluate("F.ptch")==31 and await pg.evaluate("HF.win.pactor.st.setUp") and 'could not' not in l,f'modem in TERM {tm}: set up at the first try',l)
            await pg.click('#wl_go'); d=await until(pg,"HF.win.pactor.st&&HF.win.pactor.st.lastRun",80); ok(d and not await pg.evaluate("window.__packetCalls"),f'TERM {tm}: mail over Pactor'); await until(pg,"HF.win.pactor.st.pac.state==='free'"); await pg.click('#pt_port'); await pg.wait_for_timeout(4500); ok(await pg.evaluate("[F.term,F.ptch,F.host]")==[tm,4,False],f'released: TERM {tm} and channel 4 as before',await pg.evaluate("[F.term,F.ptch,F.host]")); ok(not pg.errs,'no page errors',pg.errs); await pg.close()
        # normal operation through the modem, without Winlink: CONNECT page
        pg=await page(new,'k3','k3',connect=False); ev=pg.evaluate; await ev("HF.win.close('pactor');HF.win.open('settings','connect')"); await pg.wait_for_timeout(400); await pg.click('.viamodem summary'); await pg.select_option('#cm_trxb','38400'); await pg.wait_for_timeout(200)
        if SHOT: await pg.screenshot(path=SHOT+'viamodem.png')
        await pg.click('#cm_go'); ok(await until(pg,"HF.radio.status==='CONNECTED'&&HF.radio.serial.port.viaPtc"),'CONNECT page: radio through the modem without Winlink',await lines(pg)); await pg.wait_for_timeout(600)
        await ev("HF.radio.setFreq(3650000);HF.press('mode:LSB')"); await pg.wait_for_timeout(1500); ok(await ev("[R.freq,R.mode]")==[3650000,'LSB'] and await ev("window.__trxTy")=='K 38400 A V','frequency and mode in normal operation',await ev("[R.freq,R.mode]"))
        await ev("HF.settings.callConfirmed=true;HF.tx.arm()"); await pg.wait_for_timeout(500); await ev("HF.press('ptt')"); await pg.wait_for_timeout(1200); a=await ev("R.tx"); await ev("HF.press('ptt')"); await pg.wait_for_timeout(1200); ok(a and not await ev("R.tx"),'PTT on and off through the modem'); await ev("HF.tx.disarm('test')")
        await ev("HF.win.open('settings','connect')"); await pg.wait_for_timeout(400)
        await pg.click('#cd_rel',timeout=5000); await pg.wait_for_timeout(5000); ok(not await ev("HF.radio.connected") and not await ev("HF.win.pactor.active") and not await ev("F.host"),'Release port: radio and modem both free'); 
        await ev("navigator.serial.getPorts=async()=>[F];HF.autoConnect()"); ok(await until(pg,"HF.radio.status==='CONNECTED'&&HF.radio.serial.port&&HF.radio.serial.port.viaPtc"),'next start: connects through the modem by itself',await ev("JSON.stringify([HF.settings.get('ptcPort'),HF.settings.get('ptc').trx,F.getInfo(),HF.radio.status,HF.win.pactor.active,HF.win.pactor.lines.slice(-4).map(l=>l.text)])")); await ev("HF.radio.disconnect()"); await pg.wait_for_timeout(5000)
        ok(not pg.errs,'no page errors',pg.errs); await pg.close()
        # left in host mode by another program
        pg=await page(new,ptc='{hostAtStart:true}'); ok(await ptc_on(pg) and await pg.evaluate("F.ptch")==31,'modem left in host mode by another program: set up all the same',await lines(pg)); await pg.close()
        # a false "CONNECTED" is not believed
        pg=await page(new); await ptc_on(pg); await pg.evaluate("HF.win.pactor.st.linkStatus('(31) CONNECTED to OE9XRK')"); await pg.wait_for_timeout(2500); ok(await pg.evaluate("HF.win.pactor.st.pac.state")!='conn','CONNECTED alone is not believed while the link status says no'); await pg.close()
        # Elecraft K3 with its own cable
        pg=await page(new,'k3','k3'); ev=pg.evaluate; ok(await ev("HF.radio.status")=='CONNECTED' and await ev("HF.radio.state.identity")=='ID017','K3 connected',await ev("HF.radio.status")); so=await ev("SIM.port.opened"); ok(so['baudRate']==38400 and so['stopBits']==2,'38400 baud, 2 stop bits',so)
        for m,want in (('USB-D',['USB-D',0]),('LSB-D',['LSB-D',0]),('CW',['CW',None]),('USB',['USB',None]),('DATA',['USB-D',0])):
            await ev(f"HF.press('mode:{m}')"); await pg.wait_for_timeout(700); s=await ev("[SIM.sim.mode,SIM.sim.dt,HF.radio.state.mode]"); ok(s[0]==want[0] and (want[1] is None or s[1]==0),f'K3 mode {m}',s)
        await ev("HF.radio.setFreq(14110000)"); await pg.wait_for_timeout(500); ok(await ev("SIM.sim.freq")==14110000,'K3 frequency'); await ev("HF.press('split')"); await pg.wait_for_timeout(2500); a=await ev("[SIM.sim.split,HF.radio.state.split]"); await ev("HF.press('split')"); await pg.wait_for_timeout(2500); ok(a==[True,True] and await ev("[!!SIM.sim.split,HF.radio.state.split]")==[False,False],'K3 split on and off',a)
        await ev("HF.radio.setRit('rit',true,-150);HF.radio.setControl('af',.5);HF.radio.sendCW('CQ CQ CQ DE DJ0CU DJ0CU DJ0CU PSE K')"); await pg.wait_for_timeout(1200); l=await ev("SIM.sim.setLog"); ok(await ev("SIM.sim.ro")=='-0150' and 'AG128;' in l and all(len(x)<=28 for x in l.split(';') if x.startswith('KY')),'K3 RIT, volume, CW text',l); ok(abs(await ev("HF.radio.state.sDb"))<.1,'K3 S-meter: S9'); ok(not await ev("SIM.sim.bad"),'the K3 understands every command',await ev("SIM.sim.bad")); ok(not pg.errs,'no page errors',pg.errs); await pg.close()
        # the radio on the modem's control socket
        pg=await page(new,'k3','k3',connect=False,extra="trx='ptc',trxBaud='38400',trxLevel='V'"); ev=pg.evaluate; ok(await ptc_on(pg) and await until(pg,"HF.radio.status==='CONNECTED'"),'radio through the modem: connected with the PTC',await lines(pg)); ok(await ev("window.__trxTy")=='K 38400 A V','speed and level told to the modem',await ev("window.__trxTy"))
        await ev("HF.radio.setFreq(7050000)"); await pg.wait_for_timeout(1200); ok(await ev("R.freq")==7050000,'dial turns the radio through the modem'); await ev("R.dial(7051000)"); await pg.wait_for_timeout(1500); ok(await ev("HF.radio.freq")==7051000,'the radio\'s own dial is followed',await ev("HF.radio.freq")); 
        if SHOT: await ev("HF.win.open('settings','ptc')"); await pg.wait_for_timeout(400); await pg.screenshot(path=SHOT+'ptcset.png'); await ev("HF.win.close('settings')")
        await pg.click('#wl_go'); await until(pg,"HF.win.pactor.st&&HF.win.pactor.st.lastRun&&HF.win.pactor.st.pac.state==='free'",100); ok(await ev("HF.mail.all('in').then(a=>a.length)")==1 and await ev("R.freq")==28310000 and await ev("R.mode")=='USB-D' and await ev("R.dt")==0,'check mail: tunes the K3 to DATA A through the modem and fetches the mail',await ev("[R.freq,R.mode,R.dt]"))
        ok(await ev("HF.radio.queue.misses")==0 and not await ev("R.bad"),'no lost answers'); await pg.click('#pt_port'); await pg.wait_for_timeout(2500); ok(not await ev("HF.radio.connected") and not await ev("F.host"),'released: the radio with it'); ok(not pg.errs,'no page errors',pg.errs); await pg.close()
        await b.close(); print('passed',P[0],'failed',P[1])
asyncio.run(main())
