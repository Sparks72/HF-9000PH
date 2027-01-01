"""4.26: Cito inside, part 2: automatic R (waits in receive, STOP while waiting), high SWR, lost cable, firmware without SSB, Icom, Yaesu and K3"""
import asyncio,os
src=open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'run_cito426.py')).read().replace('asyncio.run(main())','').replace("async def main():","async def main0():"); exec(src)
async def main():
    async with async_playwright() as p:
        errs=[]; wav('/tmp/c_noise.wav',[np.random.default_rng(1).normal(0,.003,48000*4)]); b,pg=await start(p,'/tmp/c_noise.wav',errs); ev=pg.evaluate; W=pg.wait_for_timeout
        find="(()=>{const o=SIM.port;if(o&&o.sim)return 'SIM.port.sim';for(const k in SIM)if(SIM[k]&&typeof SIM[k]==='object'&&'freq'in SIM[k])return 'SIM.'+k;for(const k in o||{})if(o[k]&&typeof o[k]==='object'&&'freq'in o[k])return 'SIM.port.'+k;return 'SIM.port'})()"
        S=await ev(find); sim=lambda k: ev(S+'.'+k); await ev("HF.settings.confirmCall&&HF.settings.confirmCall('DJ0CU')"); await ev("HF.quickSound()"); await W(1000); await ev("HF.setIqMode(true)"); await W(1500)
        await pg.click('button[data-id="mode:CITO"]'); await W(3000); f=next(x for x in pg.frames if x!=pg.main_frame); st=lambda: f.inner_text('#state'); await ev("HF.tx.arm()"); await f.click('#t1'); await W(400)
        await ev(f"(()=>{{window.TL=[];let w=false;setInterval(()=>{{if(!SIM.port)return;const t={S}.tx;if(t!==w){{w=t;TL.push([performance.now(),t,!!{S}.iq])}}}},5)}})()")
        await f.click('#auto'); await f.click('#t2'); await W(900); await f.click('#s0'); await f.click('#send'); await W(1500)
        for i in range(300):
            await W(100)
            if 'Waiting for the R' in await st(): break
        await W(700); ok('Waiting for the R' in await st() and not await sim('tx') and await sim('iq'),'automatic R: the radio receives, in I/Q, while it waits',[await st(),await sim('tx'),await sim('iq')]); n=await ev("TL.length")
        await W(6500); T=await ev("TL"); ok(len(T)>n and T[2][1] and not T[2][2],'no answer: it asks again, in normal audio mode',T)
        for i in range(60):
            await W(100)
            if 'Waiting for the R' in await st() and not await sim('tx'): break
        await pg.click('button#stop'); await W(300); n=await ev("TL.length"); await W(8000); ok(await ev("TL.length")==n and not await ev("HF.cito.sending"),'STOP of the console while it waits: nothing goes out any more',await st()); await f.click('#auto')
        await f.click('#t2'); await W(900); await ev(S+'.badSwr=true'); await f.click('#s1'); await f.click('#send'); await W(3500); ok(not await sim('tx') and not await ev("HF.cito.sending"),'high SWR stops it',await st()); await ev(S+'.badSwr=false')
        await ev("HF.press('mode:CW')"); await W(700); await ev(f"{S}.noSsb=true;HF.radio.state.ssbSource=null"); await pg.click('button[data-id="mode:CITO"]'); await W(2000); await ev("HF.tx.arm()"); await f.click('#t1'); await W(300); await f.click('#send'); await W(3500); ok('1_02' in await st() and not await sim('tx'),'QMX firmware without SSB: refused, reason said',await st()); await ev("HF.radio.disconnect()"); await W(500)
        for kind,prof,mode in (('civ','ic7300','USB-D'),('yaesu','yaesu','USB-D'),('k3','k3','USB-D')):
            pr=await ev(f"(()=>{{const k='{prof}';try{{HF.radio.selectProfile(k);return HF.radio.profileId}}catch(e){{return String(e)}}}})()")
            await ev(f"(async()=>{{SIM.use('{kind}');HF.settings.patch('audio',{{iq:false,txOutId:(await HF.audio.devices()).outputs.find(d=>/QMX/.test(d.label)).deviceId}});await HF.radio.connect();HF.radio.setFreq(14078000)}})()"); await W(2500); S=await ev(find); await ev("HF.tx.arm()"); await W(300)
            await ev("AUD=[]"); await f.click('#t1'); await W(400); await f.click('#send'); tx=False
            for i in range(25):
                await W(100); tx=tx or await sim('tx')
            await W(2500); ok(tx and not await sim('tx') and await ev("AUD.length")==1 and await sim('mode')==mode,f'{kind} ({pr}): message goes out in {mode}, back to receive',[tx,await sim('tx'),await sim('mode'),await ev("AUD.length"),await st(),await ev("HF.radio.status")]); await ev("HF.radio.disconnect()"); await W(500)
        ok(not errs,'no errors',errs); await b.close()
    print('\n%d passed, %d failed'%tuple(P))
asyncio.run(main())
