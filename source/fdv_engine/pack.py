"""The network tables of rade_c, packed for a web page: the int8 copies, which compute_linear() never reads when the float table is there, are left out;
float tables over 200 numbers are stored as 16-bit floats and unpacked once by rade_unpack(). Nothing else in the files changes."""
import re,os,sys,numpy as np
R='../rade_c/src/'; os.makedirs('packed',exist_ok=True); names=[]; worst=0; exact=len(sys.argv)>1
for f in ('rade_enc_data','rade_dec_data','rade_enc_v2_data','rade_dec_v2_data','rade_sync_data'):
    t=open(R+f+'.c').read(); un=[]
    for n in re.findall(r'^#define WEIGHTS_(\w+_weights_int8)_DEFINED\n',t,re.M):
        assert f'WEIGHTS_{n.replace("_int8","_float")}_DEFINED' in t
        t=re.sub(rf'#define WEIGHTS_{n}_DEFINED\n#define WEIGHTS_{n}_TYPE \w+\nstatic const opus_int8 {n}\[\d+\] = \{{[^}}]*\}};\n','',t); assert t.count(f'"{n}",W')==0; t=t.replace(f'"{n}","',f'NULL,"')
    def sub(m):
        global worst
        n,c=m.group(1),int(m.group(2)); a=np.array([float(x) for x in m.group(3).split(',') if x.strip()],np.float32); assert len(a)==c,(n,c,len(a))
        if c<=200 or exact: return m.group(0)
        h=a.astype(np.float16); assert np.isfinite(h).all(); worst=max(worst,float(np.abs(h.astype(np.float32)-a).max())); un.append((n,c)); return f'static const unsigned short {n}_h[{c}] = {{'+','.join(map(str,h.view(np.uint16)))+f'}};\nstatic float {n}[{c}];\n'
    t=re.sub(r'static const float (\w+)\[(\d+)\] = \{([^}]*)\};\n',sub,t)
    t+='\nvoid rade_h2f(float *o, const unsigned short *h, int n);\nvoid unpack_'+f+'(void)\n{\n'+''.join(f'    rade_h2f({n}, {n}_h, {c});\n' for n,c in un)+'}\n'; assert '_weights_int8",  W' not in re.sub(r'#ifdef WEIGHTS_\w+_int8_DEFINED\n.*\n#endif','',t)
    open(f'packed/{f}.c','w').write(t); names.append(f)
open('packed/unpack.c','w').write('/* 16-bit floats back to 32 bits */\n#include <stdint.h>\n#include <string.h>\nvoid rade_h2f(float *o, const unsigned short *h, int n)\n{\n    for (int i = 0; i < n; i++) {\n        uint32_t s = (uint32_t)(h[i] & 0x8000) << 16, e = (h[i] >> 10) & 31, m = h[i] & 1023, v; float f;\n        if (e) { v = s | ((e + 112) << 23) | (m << 13); memcpy(&f, &v, 4); } else { f = (float)m / 16777216.0f; if (s) f = -f; }\n        o[i] = f;\n    }\n}\n'+''.join(f'void unpack_{n}(void);\n' for n in names)+'void rade_unpack(void)\n{\n    static int done; if (done) return; done = 1;\n'+''.join(f'    unpack_{n}();\n' for n in names)+'}\n'); print('largest rounding of a weight',worst)
