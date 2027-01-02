/* test: speech.s16 -> modem.f32, or modem.s16 -> features.f32 + speech.f32, through rade2_web.c */
#include <stdio.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
int rx_open(int),rx_nin(void),rx_process(const float*,float*),rx_nfeat(void),tx_open(int,int),tx_speech(const int16_t*),tx_eoo(void),rx_sync(void);float*rx_features(void),*tx_out(void),rx_snr(void),rx_foff(void);
int main(int c,char**a){int v=atoi(a[2]);FILE*i=fopen(a[3],"rb"),*o=fopen(a[4],"wb");static int16_t s[8000];static float f[8000],p[8000];
 if(a[1][0]=='t'){tx_open(v,atoi(a[5]));while(fread(s,2,160,i)==160){int n=tx_speech(s);fwrite(tx_out(),4,n,o);}int n=tx_eoo();fwrite(tx_out(),4,n,o);}
 else{FILE*g=fopen(a[5],"wb");rx_open(v);int n,k=0;while(fread(s,2,n=rx_nin(),i)==(size_t)n){for(int j=0;j<n;j++)f[j]=s[j]/32768.f;int m=rx_process(f,p);fwrite(rx_features(),4,rx_nfeat(),o);fwrite(p,4,m,g);if(++k%100==0&&c>6)fprintf(stderr,"%d %.1f %.1f\n",rx_sync(),rx_snr(),rx_foff());}}
 return 0;}
