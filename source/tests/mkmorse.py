import numpy as np,wave,sys
M={'A':'.-','C':'-.-.','D':'-..','E':'.','J':'.---','K':'-.-','Q':'--.-','U':'..-','0':'-----','T':'-','S':'...'}
f=float(sys.argv[1]); d=.06; seq=[(0,4)]
for h in 'CQ CQ TEST DE DJ0CU DJ0CU K':
    if h==' ': seq.append((0,4*d)); continue
    for e in M[h]: seq+= [(1,d if e=='.' else 3*d),(0,d)]
    seq.append((0,2*d))
seq.append((0,3)); k=np.concatenate([np.full(int(48000*t),v,float) for v,t in seq]); k=np.convolve(k,np.ones(240)/240,'same')
x=.1*k*np.sin(2*np.pi*f*np.arange(len(k))/48000)+.008*np.random.randn(len(k))
w=wave.open(sys.argv[2],'wb'); w.setnchannels(1); w.setsampwidth(2); w.setframerate(48000); w.writeframes((x*32767).astype('<i2').tobytes())
