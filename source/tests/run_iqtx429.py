"""4.29: I/Q BAND and sending. The QMX must be in normal audio mode for FREEDV and for SSB with the PC microphone, and back in I/Q afterwards; STOP, ESC and PTT again during the change"""
import asyncio,os
src=open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'run_cito426.py')).read().replace('asyncio.run(main())','').replace("async def main():","async def main0():"); exec(src)
async def main():
    async with async_playwright() as p:
        errs=[]; wav('/tmp/c_noise.wav',[np.random.default_rng(1).normal(0,.02,48000*4)]); b,pg=await start(p,'/tmp/c_noise.wav',errs); ev=pg.evaluate; W=pg.wait_for_timeout; S='SIM.port.sim'
        await ev("HF.settings.confirmCall&&HF.settings.confirmCall('DJ0CU');HF.settings.patch('audio',{txRoute:true})"); await ev("HF.quickSound()"); await W(900); await ev("HF.setIqMode(true)"); await W(1500)
        S=await ev("(()=>{const o=SIM.port;if(o&&o.sim)return 'SIM.port.sim';for(const k in SIM)if(SIM[k]&&typeof SIM[k]==='object'&&'freq'in SIM[k])return 'SIM.'+k;return 'SIM.port'})()")
        await ev(f"(()=>{{window.TL=[];let w='';setInterval(()=>{{if(!SIM.port)return;const t=({S}.tx?'TX':'RX')+({S}.iq?' iq':' audio');if(t!==w){{w=t;TL.push(t)}}}},3)}})()"); T=lambda: ev("TL.splice(0)")
        for name,setup in (('FREEDV',"HF.press('mode:RADE')"),('SSB',"HF.press('mode:CW');setTimeout(()=>HF.press('mode:USB'),300)")):
            await ev(setup); await W(4000); await ev("HF.tx.arm()"); await W(200); await T()
            await ev("HF.press('ptt')"); await W(1500); a=await T(); ok(a==['RX audio','TX audio'],f'{name}: out of I/Q first, then transmit',a)
            await ev("HF.press('ptt')"); await W(2200); a=await T(); ok(a==['RX audio','RX iq'],f'{name}: receive, then back to I/Q',a)
            await ev("HF.press('ptt')"); await W(1200); await T(); await pg.click('button#stop'); await W(700); a=await T(); ok(a==['RX audio','RX iq'],f'{name}: STOP, then back to I/Q',a)
            for how,js in (('STOP',"HF.press('stop')"),('PTT again',"HF.press('ptt')"),('ESC',"dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))")):
                await ev("HF.press('ptt')"); await W(60); await ev(js); await W(900); a=await T(); ok('TX audio' not in a and 'TX iq' not in a and await ev(S+'.iq') and await ev("HF.tx.phase")=='rx',f'{name}: {how} during the change: nothing is sent, I/Q stays',a)
            await ev("HF.tx.disarm()"); await W(200); await T(); await ev("HF.press('ptt')"); await W(700); a=await T(); ok(a==[],f'{name}: not armed: nothing changes at all',a)
        await ev("HF.settings.set('pttMode','hold');HF.tx.arm()"); await W(200); await T(); await ev("HF.pttPress();setTimeout(()=>HF.pttRelease(),50)"); await W(900); a=await T(); ok('TX audio' not in a and await ev(S+'.iq'),'hold, let go at once: nothing is sent',a); await ev("HF.pttPress()"); await W(900); await ev("HF.pttRelease()"); await W(900); a=await T(); ok(a==['RX audio','TX audio','RX audio','RX iq'],'hold and let go: a normal over',a)
        ok(not errs,'no errors',errs); await b.close()
    print('\n%d passed, %d failed'%tuple(P))
asyncio.run(main())
