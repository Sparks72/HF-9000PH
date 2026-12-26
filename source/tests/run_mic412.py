"""4.12: a microphone as receive input: loudspeakers muted by themselves, Morse at 600/700/800 Hz read, runs of E and I not printed."""
import asyncio,os,subprocess
from playwright.async_api import async_playwright
H=os.path.dirname(os.path.abspath(__file__)); FAKE=open(H+'/fakeserial.js').read(); P=[0,0]
MOCK="(()=>{const o=navigator.mediaDevices.enumerateDevices.bind(navigator.mediaDevices);navigator.mediaDevices.enumerateDevices=async()=>{let k=0;return (await o()).map(d=>{const l=d.kind==='audioinput'&&!/^(default|communications)$/.test(d.deviceId)?(k++?'Mikrofon (External)':'Mikrofon (QMX Transceiver)'):d.label;return {deviceId:d.deviceId,kind:d.kind,groupId:d.groupId,label:l}})}})()"
def ok(c,t,x=''): P[0 if c else 1]+=1; print(('PASS ' if c else 'FAIL ')+t+('' if c else '   '+str(x)),flush=True)
async def run(f):
    subprocess.run(['python3',H+'/mkmorse.py',str(f),'/tmp/m.wav'],check=True)
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path=os.environ.get('CHROME','/usr/bin/google-chrome'),args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream','--use-file-for-fake-audio-capture=/tmp/m.wav','--autoplay-policy=no-user-gesture-required'])
        pg=await b.new_page(viewport={'width':1600,'height':860}); errs=[]; pg.on('pageerror',lambda e:errs.append(str(e)[:300])); await pg.add_init_script(FAKE); await pg.add_init_script(MOCK); await pg.goto('file://'+H+'/../dist/HF9000PH_flat.html'); await pg.wait_for_function('window.HF&&HF.panel'); ev=pg.evaluate; w=pg.wait_for_timeout
        await ev("(async()=>{SIM.use('kw');HF.radio.selectProfile('qmxp');await HF.radio.connect();await HF.audio.start()})()"); await w(1000); await ev("HF.press('audio')"); await w(900)
        await pg.click('button.aud:has-text("External")'); await w(900); m=await ev('[HF.audio.muted,HF.local.mute,HF.audio.source]')
        if f==700: ok(m==[True,True,'audio'],'microphone chosen: loudspeakers muted by themselves',m); await w(4500); o=await ev('HF.audio.levels.outPeak'); ok(o<1e-4,'nothing comes out',o)
        await ev("HF.press('cw')"); await w(200); await pg.click('#cw_clr'); await w(26000); t=await pg.locator('#cw_text').inner_text(); ok('CQ TEST DE DJ0CU DJ0CU K' in t,f'Morse at {f} Hz read with the pitch at 700',t)
        if f==700:
            for i in range(120):
                q=await ev("[HF.win.cwStat.conf,document.getElementById('cw_conf').style.background]")
                if q[0]>.8: break
                await w(250)
            ok(q[0]>.8 and '47, 174, 90' in q[1],'clean Morse: confidence bar long and green',q)
            await ev("HF.audio.inGain.gain.cancelScheduledValues(0);HF.audio.inGain.gain.setValueAtTime(0,HF.audio.ctx.currentTime)"); await w(9000); q=await ev("HF.win.cwStat.conf"); ok(q==0,'Morse stops: the bar goes back to zero',[q,await ev('HF.audio.levels.inPeak')])
            await ev("HF.press('audio')"); await w(700); await pg.click('button.aud:has-text("QMX")'); await w(900); m=await ev('[HF.audio.muted,HF.local.mute]'); ok(m==[False,False],'back to the QMX: sound on again',m)
        ok(not errs,'no errors',errs); await b.close()
async def main():
    for f in (700,600,800): await run(f)
    print('\n%d passed, %d failed'%tuple(P))
asyncio.run(main())
