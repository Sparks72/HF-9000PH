"""4.25: SSB window: steep filter in the PC, I/Q passband, NB and LED filter in I/Q mode, PC microphone connected by itself, silent until transmit."""
import asyncio,os,struct,wave,math
from playwright.async_api import async_playwright
H=os.path.dirname(os.path.abspath(__file__)); FAKE=open(H+'/fakeserial.js').read(); P=[0,0]
MOCK="""(()=>{const md=navigator.mediaDevices,o=md.enumerateDevices.bind(md);md.enumerateDevices=async()=>{let k=0,z=0;return (await o()).map(d=>{const v=!/^(default|communications)$/.test(d.deviceId),l=d.kind==='audioinput'&&v?(k++?'Headset (USB)':'Mikrofon (QMX Transceiver)'):d.kind==='audiooutput'&&v?(z++?'Lautsprecher (QMX Transceiver)':'Lautsprecher (Realtek)'):d.label;return {deviceId:d.deviceId,kind:d.kind,label:l,groupId:d.groupId}})}})();"""
def ok(c,t,x=''): P[0 if c else 1]+=1; print(('PASS ' if c else 'FAIL ')+t+('' if c else '   '+str(x)),flush=True)
# 150, 1000, 2000, 2550 Hz and 3100 Hz tones, equal
fs=48000; w=wave.open('/tmp/ssb.wav','wb'); w.setnchannels(1); w.setsampwidth(2); w.setframerate(fs); T=(150,1000,2000,2550,3100)
w.writeframes(b''.join(struct.pack('<h',int(sum(3000*math.sin(2*math.pi*f*n/fs) for f in T))) for n in range(fs*4))); w.close()
LEV="""(async()=>{const a=HF.audio,c=a.ctx,an=c.createAnalyser();an.fftSize=16384;an.smoothingTimeConstant=0;a.notch.connect(an);await new Promise(r=>setTimeout(r,900));const b=new Float32Array(8192);an.getFloatFrequencyData(b);a.notch.disconnect(an);return [150,1000,2000,2550,3100].map(f=>Math.round(Math.max(...b.slice(Math.round(f*16384/48000)-3,Math.round(f*16384/48000)+4))))})()"""
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path=os.environ.get('CHROME','/usr/bin/google-chrome'),args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream','--use-file-for-fake-audio-capture=/tmp/ssb.wav','--autoplay-policy=no-user-gesture-required'])
        cx=await b.new_context(viewport={'width':1600,'height':860}); errs=[]
        async def page():
            pg=await cx.new_page(); pg.on('pageerror',lambda e:errs.append(str(e)[:300])); await pg.add_init_script(FAKE); await pg.add_init_script(MOCK); await pg.goto('file://'+H+'/../dist/HF9000PH_flat.html'); await pg.wait_for_function('window.HF&&HF.panel',timeout=90000); await pg.wait_for_timeout(2500); return pg
        pg=await page(); ev=pg.evaluate; W=pg.wait_for_timeout
        await ev("(async()=>{SIM.use('kw');HF.radio.selectProfile('qmxp');await HF.radio.connect();await HF.audio.start()})()"); await W(1200); await ev("HF.press('mode:USB')"); await W(500)
        await ev("HF.quickSound()"); await W(1500); ok(await ev("HF.audio.source")=='audio','radio sound runs',await ev("HF.audio.source+HF.audio.deviceLabel"))
        l0=await ev(LEV); ok(l0[0]>l0[1]-15 and l0[4]>l0[1]-12,'without the filter: everything comes through',l0)
        await pg.click('button[data-id="ssb"]'); await W(500); ok(await pg.locator('.win[data-n="ssb"]').count()==1,'SSB button opens the window'); await pg.screenshot(path='/tmp/s1.png')
        await pg.click('.win[data-n="ssb"] [data-w="2100"]'); await W(600); l=await ev(LEV); ok(l[1]>l0[1]-3 and l[2]>l0[2]-3 and l[0]<l0[0]-45 and l[3]<l0[3]-35 and l[4]<l0[4]-50,'2.1 kHz: 150, 2550 and 3100 Hz gone, 1000 and 2000 Hz stay',[l0,l])
        await pg.click('.win[data-n="ssb"] [data-w="3000"]'); await W(600); l=await ev(LEV); ok(l[3]>l0[3]-4 and l[4]>l0[4]-6,'3.0 kHz: 3100 Hz is back',[l0,l])
        ok('3000' in await ev("document.getElementById('filter').textContent"),'the display names the width'); k=await ev("[HF.knobVals.width,HF.spectrum.passband(HF.radio)[1]-HF.radio.freq]"); ok(k==[3000,3180],'WIDTH knob and shading follow',k)
        await ev("HF.knobDelta('width',-75)"); await W(300); k=await ev("HF.settings.get('ssb')"); ok(k['hi']-k['lo']==2400 and k['lo']==300,'WIDTH knob turns the SSB filter',k)
        await ev("HF.audio.setIfShift(200)"); await W(300); ok(await ev("[HF.ssbFilter().lo,HF.ssbFilter().hi]")==[500,2900],'IF SHIFT moves it'); await ev("HF.audio.setIfShift(0)")
        await ev("HF.press('mode:CW')"); await W(700); ok(await ev("[HF.audio.voice,!!HF.audio.vfIn]")==[None,False],'CW: SSB filter out'); s0=await ev("[HF.settings.get('audio').bp,HF.settings.get('ssb').on]"); await ev("HF.press('nar')"); await W(300); s1=await ev("[HF.settings.get('audio').bp,HF.settings.get('ssb').on]"); ok(s1[0]!=s0[0] and s1[1]==s0[1],'NAR in CW: the Morse filter, SSB untouched',[s0,s1]); await ev("HF.press('nar')"); await ev("HF.press('mode:LSB')"); await W(700); ok(await ev("HF.audio.vfIn")==True,'LSB: in again')
        await pg.click('button[data-id="nar"]'); await W(400); ok(await ev("[HF.settings.get('ssb').on,!!HF.audio.vfIn]")==[False,False],'NAR switches it off'); await pg.click('button[data-id="nar"]'); await W(300)
        # I/Q
        await ev("HF.setIqMode(true)"); await W(1800); q=await ev("[HF.audio.source,HF.audio.iqParams.lo,HF.audio.iqParams.hi,!!HF.audio.vfIn]"); ok(q==['iq',-2700,-300,False],'I/Q, LSB: the PC receiver takes the width',q)
        await pg.click('.win[data-n="ssb"] [data-w="1800"]'); await W(300); q=await ev("[HF.audio.iqParams.lo,HF.audio.iqParams.hi]"); ok(q==[-2100,-300],'1.8 kHz in I/Q',q)
        await pg.click('#sb_led'); await pg.click('.win[data-n="ssb"] [data-b="nb"]'); await W(3000); q=await ev("[HF.audio.cleanIn,HF.audio.cleanKey,!!HF.audio.cleanStat,HF.audio.dsp.nb,HF.audio.levels.outPeak>1e-4]"); ok(q==[True,'true|6.75',True,False,True],'LED filter and pulse blanker in the I/Q path, sound goes on',q); await pg.screenshot(path='/tmp/s2.png')
        await ev("HF.press('dual')"); await W(800); ok(await ev("HF.audio.levels.outPeak>1e-4"),'with DUAL RX as well'); await ev("HF.press('dual')")
        await ev("HF.setIqMode(false)"); await W(1500); q=await ev("[HF.audio.source,HF.audio.cleanIn,HF.audio.dsp.nb,HF.audio.levels.outPeak>1e-4,HF.audio.vfIn]"); ok(q==['audio',False,True,True,True],'back from I/Q',q); await ev("HF.press('nb')")
        # microphone
        await ev("HF.press('mode:USB')"); await pg.click('[data-mic="pc"]'); await W(1500); q=await ev("[HF.txAudio.ready,HF.rigOutName,HF.settings.get('audio').txRoute]"); ok(q==[True,'Lautsprecher (QMX Transceiver)',True],'PC microphone: found, connected, goes to the radio\'s sound card',q)
        q=await ev("[HF.txAudio.level(),HF.txAudio.gain.gain.value,document.getElementById('sb_ready').textContent]"); ok(q[0]>.05 and q[1]==0 and q[2].startswith('Ready'),'level bar moves, nothing goes to the radio while receiving',q); await pg.screenshot(path='/tmp/s3.png')
        ok(await ev("HF.settings.get('audio').txOutId!==HF.settings.get('audio').outId"),'not the loudspeakers')
        await pg.close(); pg=await page(); ev=pg.evaluate; W=pg.wait_for_timeout   # a new start
        await ev("(async()=>{SIM.use('kw');HF.radio.selectProfile('qmxp');await HF.radio.connect()})()"); await W(2500); q=await ev("[HF.txAudio.ready,HF.txAudio.gain&&HF.txAudio.gain.gain.value]"); ok(q==[True,0],'after a new start: microphone connected by itself, still silent',q)
        await ev("HF.press('mode:USB')"); await W(300); await ev("HF.settings.confirmCall&&HF.settings.confirmCall('DJ0CU');HF.tx.armed=true"); await ev("HF.press('ptt')"); await W(1200); q=await ev("[HF.tx.phase,HF.txAudio.gain.gain.value]"); ok(q[0]=='tx' and q[1]>.9,'PTT: the microphone opens',q)
        await ev("HF.press('stop')"); await W(600); q=await ev("[HF.tx.phase,HF.txAudio.gain.gain.value]"); ok(q[0]=='rx' and q[1]<.001,'STOP: closed again',q)
        await ev("HF.press('ssb')"); await W(400); await pg.click('[data-mic="radio"]'); await W(400); ok(await ev("[HF.txAudio.ready,HF.settings.get('audio').txRoute]")==[False,False],'microphone on the radio: PC microphone released')
        ok(not errs,'no errors',errs); await b.close()
    print('\n%d passed, %d failed'%tuple(P))
asyncio.run(main())
