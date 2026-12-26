"""4.11: the band stands still while the dial moves; the CW reader hears the station in I/Q mode and prints nothing from noise."""
import asyncio,os
from playwright.async_api import async_playwright
H=os.path.dirname(os.path.abspath(__file__)); FAKE=open(H+'/fakeserial.js').read(); P=[0,0]; SHOT=os.environ.get('SHOT')
def ok(c,t,x=''): P[0 if c else 1]+=1; print(('PASS ' if c else 'FAIL ')+t+('' if c else '   '+str(x)),flush=True)
FRAMES="""(()=>{const A=HF,S=A.spectrum,L=8192,F=S.onFrame.bind(S);window.__on=S.onFrame;S.onFrame=()=>{};const f0=A.radio.freq,log=[];window.st=[-21000,-9000,-3000,2500,7000,11000,16000,22000].map(d=>f0+d);
 window.__f=setInterval(()=>{const t=performance.now();log.push([t,A.radio.freq]);while(log.length>1&&log[1][0]<t-150)log.shift();const c=S.iqCentre(log[0][1]),r=new Float32Array(L).map(()=>-115+Math.random()*5);for(const s of st){const k=Math.round(L/2+(s-c)/48000*L);if(k>1&&k<L-2){r[k]=-62;r[k+1]=-68;r[k-1]=-68}}F({db:r,fs:48000,iq:true})},50)})()"""
async def main():
    async with async_playwright() as p:
        b=await p.chromium.launch(executable_path=os.environ.get('CHROME','/usr/bin/google-chrome'),args=['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader','--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream','--autoplay-policy=no-user-gesture-required'])
        pg=await b.new_page(viewport={'width':1600,'height':860}); errs=[]; pg.on('pageerror',lambda e:errs.append(str(e.stack or e)[:400])); await pg.add_init_script(FAKE)
        await pg.goto('file://'+os.path.abspath(H+'/../dist/HF9000PH_flat.html')); await pg.wait_for_function('window.HF&&HF.panel'); ev=pg.evaluate; w=pg.wait_for_timeout
        await ev("(async()=>{SIM.use('kw');HF.radio.selectProfile('qmxp');await HF.radio.connect();await HF.audio.start()})()"); await w(1200); await ev("HF.radio.setMode('CW');HF.radio.setFreq(7020000)"); await w(600)
        await ev("HF.settings.patch('audio',{iq:true});HF.settings.patch('spectrum',{centreDial:false,zoom:2,pan:0});HF.audio.source='iq';HF.audio.routeIq(true)"); await ev(FRAMES); await w(1200)
        view=lambda: ev("(()=>{const v=HF.spectrum.view(HF.radio,HF.settings.get('spectrum'));return [v.fLo,v.fHi,HF.radio.freq,HF.spectrum.peaks.map(p=>p.f)]})()")
        a=await view(); f0=a[2]
        for i in range(30): await ev(f"HF.radio.setFreq({f0}+{(i+1)*100})"); await w(40)
        await w(1300); z=await view(); ok(z[0]==a[0] and z[1]==a[1],'tuning 3 kHz: the band stands still',(a[:3],z[:3])); ok(z[2]==f0+3000,'and the dial has moved over it',z[2])
        S=await ev('st'); near=await ev("st.filter(s=>HF.spectrum.peaks.some(p=>Math.abs(p.f-s)<60)).length"); ok(near>=2 and all(min(abs(q-s) for s in S)<60 for q in z[3]),'stations are where they belong',(near,z[3]))
        if SHOT: await pg.locator('#lcd').screenshot(path=SHOT+'still.png')
        # a station's line in the waterfall is straight although the dial was moving
        x=await ev("""(()=>{const t=HF.tft,v=t.view,c=t.wf,w=c.width,g=c.getContext('2d'),s=st.find(s=>s>v.fLo+1500&&s<v.fHi-1500&&Math.abs(s-HF.radio.freq)>1500&&Math.abs(s-HF.spectrum.iqCentre(HF.radio.freq))>4500),x0=(s-v.fLo)/(v.fHi-v.fLo)*w,o=[];for(let y=1;y<Math.min(30,c.height);y+=2){const d=g.getImageData(0,y,w,1).data;let b=-1,bx=0;for(let x=Math.max(0,Math.round(x0)-25);x<Math.min(w,x0+25);x++){const q=d[x*4]+d[x*4+1]+d[x*4+2];if(q>b){b=q;bx=x}}o.push(Math.round(bx-x0))}return o})()"""); ok(sum(abs(q)<=3 for q in x)>=len(x)-2,'its line in the waterfall is straight',x)
        # click a signal: the triangle goes there, the picture stays
        s=await ev("(()=>{const v=HF.tft.view,s=st.filter(s=>s>v.fLo+800&&s<v.fHi-800).sort((a,b)=>Math.abs(b-HF.radio.freq)-Math.abs(a-HF.radio.freq))[0],b=document.getElementById('scope').getBoundingClientRect();return [s,b.left+(s-v.fLo)/(v.fHi-v.fLo)*b.width,b.top+b.height*.75]})()"); u=await view(); await pg.mouse.click(s[1],s[2]); await w(700); t=await view(); ok(abs(t[2]-s[0])<60,'a click takes the dial to the signal',(t[2],s[0])); ok(t[0]==u[0],'and the picture stays',(u[0],t[0]))
        # all the way across, up and down, at several zooms: never lost, pages turn, never mostly dark
        for zoom in (1,2,4,8,32):
            await ev(f"HF.settings.patch('spectrum',{{zoom:{zoom}}})"); await w(150); r=await ev("""(()=>{const S=HF.spectrum,s=HF.settings.get('spectrum'),R=HF.radio,half=24000/s.zoom;let pages=0,last=null,worst=1,bad=0,moved=0,n=0;const real=R.state;for(const dir of [1,-1])for(let i=0;i<900;i++){R.state.freqA+=dir*half/60;const f=R.freq,v=S.view(R,s),p=(f-v.fLo)/(v.fHi-v.fLo),c=S.iqCentre(f),seen=(Math.min(v.fHi,c+24000)-Math.max(v.fLo,c-24000))/(v.fHi-v.fLo);if(p<.02||p>.98)bad++;worst=Math.min(worst,seen);if(last!==null&&v.fLo!==last)pages++;last=v.fLo;n++}return {pages,worst:+worst.toFixed(2),bad,n}})()""")
            ok(r['bad']==0 and r['worst']>=.7 and r['pages']<.35*r['n']*(3 if zoom==1 else 1)/3,f'zoom {zoom}: the dial never leaves the picture, pages turn now and then',r)
        await ev(f"HF.radio.setFreq({f0});HF.settings.patch('spectrum',{{zoom:2}})"); await w(400); a=await view(); await ev("HF.settings.patch('spectrum',{zoom:4})"); await w(200); z=await view(); p=lambda v:(v[2]-v[0])/(v[1]-v[0]); ok(abs(p(a)-p(z))<.02,'zooming keeps the dial at its place on the screen',(p(a),p(z)))
        await ev("HF.radio.setFreq(14020000)"); await w(400); z=await view(); ok(z[0]<14020000<z[1],'band change: the picture goes along')
        await ev("HF.settings.patch('spectrum',{centreDial:true})"); await w(200); a=await view(); await ev("HF.radio.setFreq(14020500)"); await w(300); z=await view(); ok(abs((a[0]+a[1])/2-a[2])<2 and abs((z[0]+z[1])/2-z[2])<2,'centre setting on: as before, the dial stays in the middle',(a[:3],z[:3]))
        await ev("clearInterval(__f);HF.spectrum.onFrame=__on;HF.settings.patch('spectrum',{centreDial:false})")
        # ---------- CW reader through the real I/Q chain
        await ev("""(()=>{const A=HF.audio,c=A.ctx;A.tap.port.postMessage({stereo:true});window.cwplay=(text,off,snr,secs)=>{const M={A:'.-',B:'-...',C:'-.-.',D:'-..',E:'.',F:'..-.',G:'--.',J:'.---',K:'-.-',L:'.-..',M:'--',N:'-.',O:'---',P:'.--.',Q:'--.-',R:'.-.',S:'...',T:'-',U:'..-',V:'...-',0:'-----',4:'....-'},dit=.06,k=[];let t=window.LEAD||4;for(const h of text){if(h===' '){t+=4*dit;continue}for(const e of M[h]){const d=(e==='.'?1:3)*dit;k.push([t,t+d]);t+=d+dit}t+=2*dit}const n=Math.round(48000*Math.max(secs||0,t+2)),b=c.createBuffer(2,n,48000),I=b.getChannelData(0),Q=b.getChannelData(1),g=()=>Math.sqrt(-2*Math.log(1-Math.random()))*Math.cos(2*Math.PI*Math.random()),sd=.02*Math.pow(10,-snr/20)*Math.sqrt(48000/500/2);let e=0,j=0;for(let i=0;i<n;i++){const s=i/48000;while(j<k.length&&k[j][1]<s)j++;e+=((j<k.length&&k[j][0]<=s?1:0)-e)*.004;const p=2*Math.PI*off*i/48000;I[i]=.02*e*Math.cos(p)+sd*g();Q[i]=.02*e*Math.sin(p)+sd*g()}HF.win.cwText='';const s=c.createBufferSource();s.buffer=b;s.connect(A.inGain);s.start();return new Promise(r=>s.onended=()=>{s.disconnect();setTimeout(()=>r(HF.win.cwText.trim()),900)})}})()""")
        note=await ev("HF.radio.state.cwPitch ?? HF.settings.get('cw').pitch"); off=await ev("HF.iqDialOffset()"); T='CQ CQ DE DJ0CU DJ0CU K'
        if os.environ.get('CWN'):
            for i in range(int(os.environ['CWN'])): L=(2,3,4,6)[i%4]; await ev(f'window.LEAD={L}'); print('lead',L,await ev(f"cwplay('{T}',{off},12)"),flush=True)
        g=await ev(f"cwplay('{T}',{off},12)"); ok(g==T,'I/Q mode: the station on the dial is read',(g,note,off))
        await ev("HF.radio.state.cwPitch=600"); await w(700); off=await ev("HF.iqDialOffset()"); g=await ev(f"cwplay('{T}',{off},12)"); ok(g==T,'also when the radio uses another CW note (600 Hz)',(g,await ev('HF.audio.cwNote')))
        g=await ev(f"cwplay('',{off},0,25)"); ok(g=='','25 seconds of noise: not one letter',g)
        ok(not errs,'no errors',errs[:3]); await b.close(); print('\n%d passed, %d failed'%tuple(P))
asyncio.run(main())
