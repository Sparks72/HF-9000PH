"""Winlink through the simulated PTC (Pactor) – by mouse."""
import asyncio
from playwright.async_api import async_playwright
H='/home/claude/hf9000/'
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path='/usr/bin/google-chrome',args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader'])
        pg=await b.new_page(viewport={'width':1600,'height':900}); errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)[:300])); await pg.add_init_script(open(H+'tests/fakeserial.js').read()); await pg.add_init_script(open(H+'tests/fakeptc.js').read())
        await pg.goto('file://'+H+'dist/HF9000PH_flat.html?test'); await pg.wait_for_function('window.HF&&HF.panel&&window.HFPTC'); ev=pg.evaluate; w=pg.wait_for_timeout
        await ev("HF.settings.set('operator',{call:'DJ0CU',locator:'JO54'});HF.settings.set('ptc',{password:'test-password',gateways:'DL0XYZ 14.1080 Hamburg'});HF.settings.set('wlVia','ptc');HF.settings.set('callOk','DJ0CU')")
        await ev("(async()=>{SIM.use('kw');HF.radio.selectProfile('qmxp');await HF.radio.connect();await new Promise(r=>setTimeout(r,1000));const f=makeFakePtc({});navigator.serial.requestPort=async()=>f.port||f})()")
        await ev("HF.press('pactor')"); await w(300); await pg.click('#pt_port')
        for i in range(20):
            await w(500)
            if await ev("HF.win.pactor.active"): break
        print('PTC',await ev("HF.win.pactor.st&&HF.win.pactor.st.status")); await pg.click('#wl_go')
        for i in range(40):
            await w(500)
            if await ev("HF.win.pactor.st&&HF.win.pactor.st.lastRun&&HF.win.pactor.st.pac.state==='free'"): break
        n=len(await ev("HF.mail.all('in')")); await pg.click('#pt_port'); await w(1500)
        print('mails received',n,'| freq',await ev("SIM.sim.freq"),'| released',await ev("!HF.win.pactor.active"),'| errors',errs,'|',await ev("HF.win.pactor.lines.slice(-6).map(l=>l.text).join(' / ')")); await b.close()
asyncio.run(main())
