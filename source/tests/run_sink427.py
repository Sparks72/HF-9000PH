"""4.27: a remembered sound card that no longer exists: Cito, RTTY, RADE and Winlink find the radio's card by its name; never the loudspeakers"""
import asyncio,os
src=open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'run_cito426.py')).read().replace('asyncio.run(main())','').replace("async def main():","async def main0():"); exec(src)
async def main():
    async with async_playwright() as p:
        errs=[]; wav('/tmp/c_noise.wav',[np.random.default_rng(1).normal(0,.003,48000*4)]); b,pg=await start(p,'/tmp/c_noise.wav',errs); ev=pg.evaluate; W=pg.wait_for_timeout; old='6229c20920e760456f297d459c49946dbdf07ff6f4945027ca3a477572eab727'
        await ev(f"HF.settings.confirmCall&&HF.settings.confirmCall('DJ0CU');HF.settings.patch('audio',{{txOutId:'{old}',micId:'{old}'}})"); await ev("HF.quickSound()"); await W(1000); await pg.click('button[data-id="mode:CITO"]'); await W(3000); f=next(x for x in pg.frames if x!=pg.main_frame); await ev("HF.tx.arm()"); await f.click('#t1'); await W(400); await f.click('#send'); await W(3500)
        q=await ev("(async()=>{const o=(await HF.audio.devices()).outputs.find(d=>/QMX/.test(d.label));return [AUD.length,AUD[0]&&AUD[0].sink===o.deviceId,HF.settings.get('audio').txOutId===o.deviceId,HF.rigOutName]})()"); ok(q[:3]==[1,True,True],'Cito: old number in the settings, the message goes to the QMX all the same',[q,await f.inner_text('#state')]); ok(await ev(f"(async()=>(await HF.rade.micDevice())!=='{old}')()"),'an old microphone number is not used either')
        await ev(f"HF.press('mode:RTTY');HF.settings.patch('audio',{{txOutId:'{old}'}})"); await W(1000); ok(await ev("(async()=>{await HF.rtty.ensureOut();return HF.rtty.outCtx.sinkId===HF.settings.get('audio').txOutId&&/QMX/.test(HF.rigOutName)})()"),'RTTY as well')
        await ev(f"HF.press('mode:CITO')"); await W(900); await ev("(()=>{const o=HF.audio.devices.bind(HF.audio);HF.audio.devices=async()=>{const d=await o();d.outputs=d.outputs.filter(x=>!/QMX/.test(x.label));return d}})()"); await ev("AUD=[];HF.tx.arm()"); await f.click('#send'); await W(2500); ok(await ev("AUD.length")==0 and not await ev("SIM.port.sim.tx") and 'not found' in await f.inner_text('#state'),'no card of the radio at all: nothing is sent, and never to the loudspeakers',await f.inner_text('#state'))
        ok(not errs,'no errors',errs); await b.close()
    print('\n%d passed, %d failed'%tuple(P))
asyncio.run(main())
