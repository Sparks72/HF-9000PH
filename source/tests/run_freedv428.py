"""4.28: FreeDV. Needs FDV_WAV (freedv-gui v3.0.0, wav/all_radev2.wav) and SPEECH_WAV (rade_c, wav/all.wav). FreeDV 3.0's own V2 recording is received (audio and I/Q); our own over, with the callsign, is recorded and received by a second copy; V1 and V2, sideband, frequencies, tuning hint, QMX sound source, STOP"""
import asyncio,os,sys,wave
src=open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'run_cito426.py')).read().replace('asyncio.run(main())','').replace("async def main():","async def main0():"); exec(src)
OWN=os.environ.get('FDV_WAV','all_radev2.wav'); SP=os.environ.get('SPEECH_WAV','all.wav')
TAP="""(()=>{const A=AudioWorkletNode,o=A.prototype.constructor;window.MOD=[];const P=MessagePort.prototype.postMessage;MessagePort.prototype.postMessage=function(m,...r){try{if(m&&m.cmd==='push'&&m.buf&&HF.rade.outNode&&this===HF.rade.outNode.port)MOD.push(m.buf.slice())}catch(e){}return P.call(this,m,...r)}})()"""
def rd(p): w=wave.open(p); return np.frombuffer(w.readframes(10**9),'<i2').astype(float)/32768,w.getframerate()
def up(x,a,b):
    n=len(x)*a//b; X=np.fft.rfft(x); Y=np.zeros(n//2+1,complex); k=min(len(X),len(Y)); Y[:k]=X[:k]; return np.fft.irfft(Y,n)*n/len(x)
async def main():
    async with async_playwright() as p:
        errs=[]; rng=np.random.default_rng(1); S="SIM.port.sim"; FIND="(()=>{const o=SIM.port;if(o&&o.sim)return 'SIM.port.sim';for(const k in SIM)if(SIM[k]&&typeof SIM[k]==='object'&&'freq'in SIM[k])return 'SIM.'+k;for(const k in o||{})if(o[k]&&typeof o[k]==='object'&&'freq'in o[k])return 'SIM.port.'+k;return 'SIM.port'})()"
        fdv,fs=rd(OWN); fdv=up(fdv[:fs*24],48000,fs); fdv=np.concatenate([np.zeros(48000*6),fdv*.5,np.zeros(48000*2)]); fdv+=rng.normal(0,.004,len(fdv)); wav('/tmp/f_a.wav',[fdv])
        X=np.fft.fft(fdv); X[len(fdv)//2:]=0; an=2*np.fft.ifft(X); k=np.arange(len(fdv)); z=an*np.exp(2j*np.pi*12000*k/48000)*.1; wav('/tmp/f_iq.wav',[z.real+rng.normal(0,.0008,len(k)),z.imag+rng.normal(0,.0008,len(k))])
        z=an*np.exp(2j*np.pi*12060*k/48000)*.1; wav('/tmp/f_off.wav',[z.real+rng.normal(0,.0008,len(k)),z.imag+rng.normal(0,.0008,len(k))])
        sp,fs=rd(SP); wav('/tmp/f_sp.wav',[up(sp[:fs*20],48000,fs)])
        async def go(snd,iq=False):
            b,pg=await start(p,snd,errs); ev=pg.evaluate; await ev("HF.settings.confirmCall&&HF.settings.confirmCall('DJ0CU')"); s=await ev(FIND)
            if iq: await ev("HF.setIqMode(true)"); await pg.wait_for_timeout(600)
            await ev("HF.quickSound()"); await pg.wait_for_timeout(900); return b,pg,ev,s
        # ---- receive FreeDV's own recording, audio then I/Q
        for name,fn,iq in (('audio','/tmp/f_a.wav',0),('I/Q','/tmp/f_iq.wav',1)):
            b,pg,ev,S=await go(fn,iq); ok(await pg.inner_text('button[data-id="mode:RADE"]')=='FREEDV','the button says FREEDV'); await pg.click('button[data-id="mode:RADE"]'); await pg.wait_for_timeout(3500); ok(await ev("HF.rade.loaded&&HF.rade.active"),f'{name}: FreeDV starts',await ev("[HF.rade.error,HF.rade.loadMs]"))
            if not iq: ok([await ev(S+'.mode'),await ev(S+'.ss')]==['USB',0],'upper sideband on 40 m, QMX takes its speech from USB',[await ev(S+'.mode'),await ev(S+'.ss')]); ok(await ev("document.getElementById('mainmode').textContent")=='A • FREEDV USB','display',await ev("document.getElementById('mainmode').textContent"))
            snr=0; good=0
            for i in range(40):
                await pg.wait_for_timeout(1000); q=await ev("[HF.rade.rx.sync,HF.rade.rx.snr,HF.rade.pcmOut||0,HF.rade.statusText,HF.rade.spkPlaying]")
                if q[0]: good+=1; snr=max(snr,q[1])
                if q[0] and good==4: await pg.screenshot(path=f'/tmp/f{iq}.png')
                if good>=15: break
            ok(good>=15 and q[2]>16000*10 and q[4],f"{name}: FreeDV 3.0's own recording is heard as speech",q); print('   ',q)
            if iq:
                # V1 cannot read it, and the dial moves so that the centre stays
                await ev("HF.radio.setFreq(7174000)"); await pg.wait_for_timeout(500); await ev("HF.rade.setVersion(1)"); await pg.wait_for_timeout(2500); ok([await ev("HF.radio.freq"),await ev(S+'.mode')]==[7177000,'LSB'],'V1: 7.177 LSB',[await ev("HF.radio.freq"),await ev(S+'.mode')]); await pg.screenshot(path='/tmp/fv1.png'); ok(await ev("document.getElementById('mainmode').textContent")=='A • FREEDV V1 LSB','display V1',await ev("document.getElementById('mainmode').textContent")); await ev("HF.rade.setVersion(2)"); await pg.wait_for_timeout(1200); ok([await ev("HF.radio.freq"),await ev(S+'.mode')]==[7174000,'USB'],'back to V2: 7.174 USB')
                for band,f in (('80',3622000),('20',14236000),('60',5363000)):
                    await ev(f"HF.press('band:{band}')"); await pg.wait_for_timeout(500); ok([await ev("HF.radio.freq"),await ev("HF.radio.state.mode")]==[f,'USB'],f'{band} m: {f/1e6:.3f} USB',await ev("[HF.radio.freq,HF.radio.state.mode]"))
                k=await ev("(()=>{HF.radio.setFreq(7174000);HF.spectrum.display=null;const s=HF.spectrum;return [s.dialFor(HF.radio,7175530),s.passband(HF.radio,7174000)]})()"); ok(k==[7174000,[7175070,7175930]],'scope: a click on the middle tunes exactly, shading as wide as the signal',k)
                await ev("HF.win.open('settings','rade')"); await pg.wait_for_timeout(500); await pg.screenshot(path='/tmp/fset.png'); await ev("HF.win.closeAll?HF.win.closeAll():HF.win.close('settings')")
                await ev("HF.press('mode:CW')"); await pg.wait_for_timeout(1200); ok([await ev("HF.rade.active"),await ev(S+'.ss'),await ev("HF.spectrum.rade")]==[False,2,None],'another mode: FreeDV off, sound source of the QMX as before',[await ev("HF.rade.active"),await ev(S+'.ss')])
            await b.close()
        # ---- 60 Hz beside: the tuning hint
        b,pg,ev,S=await go('/tmp/f_off.wav',True); await pg.click('button[data-id="mode:RADE"]'); seen=set()
        for i in range(24):
            await pg.wait_for_timeout(800); seen.add(await ev("HF.rade.statusText"))
        ok(any('TUNE UP' in s for s in seen) and not any('SYNC' in s for s in seen),'60 Hz too high: "TUNE UP", no garbled speech',seen); await ev("HF.radio.setFreq(HF.radio.freq)"); await b.close()
        # ---- transmit, V2 and V1
        out={}
        for v in (2,1):
            b,pg,ev,S=await go('/tmp/f_sp.wav'); await ev(TAP); await ev(f"HF.settings.patch('rade',{{v:{v}}})"); await pg.click('button[data-id="mode:RADE"]'); await pg.wait_for_timeout(3000)
            await ev("HF.press('ptt')"); await pg.wait_for_timeout(700); ok(not await ev(S+'.tx') and await ev("MOD.length")==0,f'V{v}: without TX ENABLE nothing goes out'); await ev("HF.tx.arm()"); await pg.wait_for_timeout(300); await ev("HF.press('ptt')"); await pg.wait_for_timeout(1500); ok(await ev(S+'.tx') and 'TRANSMITTING' in await ev("HF.rade.statusText"),f'V{v}: PTT sends',await ev("[HF.rade.statusText,HF.rade.micPeak]")); ok(await ev("HF.rade.outCtx.sinkId")==await ev("HF.rigOut()"),f'V{v}: into the sound card of the radio')
            await pg.wait_for_timeout(13000); un=await ev("HF.rade.txUnder"); t0=await ev("performance.now()"); await ev("HF.press('ptt')"); await pg.wait_for_timeout(300); still=await ev(S+'.tx')
            for i in range(40):
                await pg.wait_for_timeout(50)
                if not await ev(S+'.tx'): break
            ok(still and not await ev(S+'.tx'),f'V{v}: end-of-over, then receive',await ev("performance.now()")-t0); ok(un==0,f'V{v}: no gaps in the sound',un); out[v]=np.concatenate([np.array(x,dtype=float) for x in await ev("MOD.map(x=>Array.from(x))")]); print('    sent',len(out[v])/8000,'s, peak %.2f'%abs(out[v]).max())
            await ev("HF.press('ptt')"); await pg.wait_for_timeout(1500); a=await ev(S+'.tx'); await pg.click('button#stop'); await pg.wait_for_timeout(400); ok(a and not await ev(S+'.tx') and not await ev("HF.rade.tx.on"),f'V{v}: STOP ends it at once'); await b.close()
        for v in (2,1):
            x=up(out[v],48000,8000)*.5; x=np.concatenate([np.zeros(48000*7),x,np.zeros(48000*4)]); wav('/tmp/f_own.wav',[x+rng.normal(0,np.sqrt(np.mean(x**2))*.5,len(x))]); b,pg,ev,S=await go('/tmp/f_own.wav'); await ev(f"HF.settings.patch('rade',{{v:{v}}})"); await pg.click('button[data-id="mode:RADE"]'); n=0; seen=[]; eoo=False; call=''
            for i in range(60):
                await pg.wait_for_timeout(500); q=await ev("[HF.rade.rx.sync,HF.rade.statusText,HF.rade.rx.call,HF.rade.pcmOut||0]"); n+=q[0]; call=q[2] or call; eoo=eoo or 'END OF OVER' in q[1]; seen.append(q[1])
                if eoo and n>12: break
                if call and q[0]: await pg.screenshot(path='/tmp/fcall.png')
            ok(n>12 and q[3]>16000*8,f'V{v}: our own over is heard by a second copy',[n,q,seen[-5:]]); ok(eoo,f'V{v}: end-of-over recognised',seen[-6:])
            if v==2: ok(call=='DJ0CU','V2: the callsign DJ0CU arrives with the speech',call)
            await b.close()
        ok(not errs,'no errors',errs)
    print('\n%d passed, %d failed'%tuple(P))
asyncio.run(main())
