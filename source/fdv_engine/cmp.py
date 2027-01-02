import subprocess,wave,numpy as np
rd=lambda p:np.frombuffer(wave.open(p).readframes(10**9),'<i2')
np.maximum(rd('../rade_c/wav/all.wav'),-32767).astype('<i2').tofile('/tmp/sp.s16'); F=36
def loss(a,b):   # difference of the 20 features that carry the voice, at the best delay
    a=a.reshape(-1,F)[:,:20]; b=b.reshape(-1,F)[:,:20]; best=(9,0)
    for d in range(-10,400):
        x=a[200+d-d%1:200+d+3000] if d>=0 else a[200+d:3200+d]; y=b[200:3200]; n=min(len(x),len(y),3000)
        if n<2500: continue
        e=float(np.mean((x[:n,:18]-y[:n,:18])**2)); best=min(best,(e,d))
    return best
rel=lambda a,b:10*np.log10(np.sum((a[:min(len(a),len(b))]-b[:min(len(a),len(b))])**2)/np.sum(a**2)+1e-30)
for v,o in ((1,''),(2,'--v2')):
    R=[x for x in ('./rade_tx_wav',o,'../rade_c/wav/all.wav',f'/tmp/r{v}.wav') if x]; subprocess.run(R,capture_output=True)
    subprocess.run(['./cli','t',str(v),'/tmp/sp.s16',f'/tmp/w{v}.f32','0' if v==1 else '1'],capture_output=True); w=np.fromfile(f'/tmp/w{v}.f32','<f4')*16384; r=rd(f'/tmp/r{v}.wav').astype(float); print(f'V{v} send: ours against official, difference {rel(r,w):.1f} dB, lengths',len(r),len(w))
    r.astype('<i2').tofile(f'/tmp/r{v}.s16'); subprocess.run([x for x in ('./rade_rx_wav',o,'-v','0','-f',f'/tmp/fo{v}.f32',f'/tmp/r{v}.wav',f'/tmp/so{v}.wav') if x],capture_output=True); subprocess.run(['./cli','r',str(v),f'/tmp/r{v}.s16',f'/tmp/fw{v}.f32',f'/tmp/sw{v}.f32'],capture_output=True)
    a=np.fromfile(f'/tmp/fo{v}.f32','<f4'); b=np.fromfile(f'/tmp/fw{v}.f32','<f4'); print(f'V{v} receive: difference of the decoded voice data {rel(a,b):.1f} dB',len(a),len(b))
