/*
 * rade2_web.c - RADE V2 and V1 for the browser: one module that sends and receives both.
 *
 * It calls FreeDV's rade_c v2.0.0 through its own API (rade_api.h, rade_speech.h) the way its rade_tx_wav.c and rade_rx_wav.c do.
 *   rx_open(v)  rx_nin()  rx_process(in, pcm)  rx_sync() rx_snr() rx_foff() rx_eoo() rx_mistune() rx_ppm() rx_bit()
 *   tx_open(v, bpf)  tx_speech(pcm160)  -> number of modem samples in tx_out() when a modem frame is complete, otherwise 0;  tx_eoo()
 * Received audio is real (an SSB receiver): int16 * 2 / RADE_INT16_SCALE, which is x * 4 for x in -1..1.
 */
#include <stdlib.h>
#include <string.h>
#include "rade_internal.h"
#include "rade_speech.h"
#include "rade_text.h"   /* FreeDV 3.0's own callsign channel, unchanged */
#ifdef __EMSCRIPTEN__
#include <emscripten.h>
#define EX EMSCRIPTEN_KEEPALIVE
#else
#define EX
#endif
static struct rade *rx, *tx; static rade_speech_dec *dec; static rade_speech_enc *enc;
static float *rxf, *txf; static RADE_COMP *rxin, *txiq; static float *txre, *feat_log; static int eoo, nfeat, fill, txn, bit_ok; static float bit; static rade_text_t rxt, txt; static char heard[40]; static int heard_n, have_text;
static void on_text(rade_text_t t, const char *s, int n, void *u) { (void)t; (void)u; if (n > 39) n = 39; memcpy(heard, s, n); heard[n] = 0; heard_n++; }

void rade_unpack(void);
EX int rx_open(int v)
{
    rade_unpack();
    if (rx) { rade_close(rx); free(rxf); free(rxin); }
    rx = rade_open("", RADE_VERBOSE_0 | (v == 2 ? RADE_MODE_V2 : 0)); if (!rx) return -1;
    if (!dec) dec = rade_speech_dec_open(); else rade_speech_dec_reset(dec);
    rxf = calloc(rade_n_features_in_out(rx), sizeof(float)); rxin = calloc(rade_nin_max(rx), sizeof(RADE_COMP)); eoo = nfeat = bit_ok = 0;
    if (!rxt) { rxt = rade_text_create(); rade_text_enable_stats_output(rxt, 0); rade_text_set_rx_callback(rxt, on_text, NULL); }
    rade_text_rx_reset(rxt); heard[0] = 0;
    return dec && rxf && rxin ? 0 : -2;
}
EX int rx_nin(void)        { return rade_nin(rx); }
EX int rx_nin_max(void)    { return rade_nin_max(rx); }
EX int rx_pcm_max(void)    { return rade_n_features_in_out(rx) / RADE_SPEECH_NB_FEATURES * RADE_SPEECH_FRAME_SAMPLES; }
EX int rx_sync(void)       { return rade_sync(rx) ? 1 : 0; }
EX float rx_snr(void)      { return rade_snrdB_3k_est(rx); }
EX float rx_foff(void)     { return rade_freq_offset(rx); }
EX float rx_ppm(void)      { return rade_clock_offset_ppm(rx); }
EX int rx_mistune(void)    { return rade_mistune(rx); }
EX int rx_eoo(void)        { return eoo; }
EX int rx_has_bit(void)    { return bit_ok; }
EX float rx_bit(void)      { return bit; }
EX int rx_nfeat(void)      { return nfeat; }
EX float *rx_features(void) { return rxf; }
EX int rx_process(const float *in, float *pcm)
{
    int nin = rade_nin(rx), n = 0, wassync = rade_sync(rx) != 0; float bits[1024];
    for (int i = 0; i < nin; i++) { rxin[i].real = in[i] * (32768.0f * 2.0f / RADE_INT16_SCALE); rxin[i].imag = 0.0f; }
    nfeat = rade_rx(rx, rxf, &eoo, rade_n_eoo_bits(rx) && rade_n_eoo_bits(rx) <= 1024 ? bits : NULL, rxin);
    bit_ok = nfeat && (rx->flags & RADE_MODE_V2); if (bit_ok) rade_text_rx_symbol(rxt, bit = rade_rx_get_data_symbol(rx));
    if (wassync && !rade_sync(rx)) rade_text_rx_reset(rxt);
    if (!wassync && rade_sync(rx)) rade_speech_dec_reset(dec);   /* a new over: the voice starts afresh */
    for (int f = 0; f < nfeat; f += RADE_SPEECH_NB_FEATURES) { rade_speech_dec_frame(dec, rxf + f, pcm + n); n += RADE_SPEECH_FRAME_SAMPLES; }
    return n;
}
EX int tx_open(int v, int bpf)
{
    rade_unpack();
    int flags = RADE_VERBOSE_0 | (v == 2 ? RADE_MODE_V2 | (bpf ? 0 : RADE_NO_TX_BPF) : 0);
    if (tx) { rade_close(tx); free(txf); free(txiq); free(txre); }
    tx = rade_open("", flags); if (!tx) return -1;
    if (v != 2 && bpf && rade_tx_init(&tx->tx, NULL, 3, 1, 1)) return -2;   /* V1's transmit filter: off in rade_open() */
    if (!enc) enc = rade_speech_enc_open(); else rade_speech_enc_reset(enc);
    int m = rade_n_tx_out(tx) > rade_n_tx_eoo_out(tx) ? rade_n_tx_out(tx) : rade_n_tx_eoo_out(tx);
    txf = calloc(rade_n_features_in_out(tx), sizeof(float)); txiq = calloc(m, sizeof(RADE_COMP)); txre = calloc(m, sizeof(float)); fill = 0;
    return enc && txf && txiq && txre ? 0 : -3;
}
/* the callsign that goes out with the speech (V2); "" = none */
EX int tx_call(const char *s)  { int n = (int)strlen(s); if (!txt) { txt = rade_text_create(); rade_text_enable_stats_output(txt, 0); } have_text = n > 0; if (n) rade_text_generate_tx_string(txt, s, n); return n; }
EX char *rx_text(void)     { return heard; }
EX int rx_text_n(void)     { return heard_n; }
EX int tx_n_out(void)      { return rade_n_tx_out(tx); }
EX float *tx_out(void)     { return txre; }
EX void tx_bit(float b)    { rade_tx_set_data_symbol(tx, b); }
static int real(int n)     { for (int i = 0; i < n; i++) txre[i] = txiq[i].real; return n; }
EX int tx_speech(const int16_t *pcm)
{
    rade_speech_enc_frame(enc, pcm, txf + fill); fill += RADE_SPEECH_NB_FEATURES;
    if (fill < rade_n_features_in_out(tx)) return 0;
    fill = 0; if (have_text && (tx->flags & RADE_MODE_V2)) rade_tx_set_data_symbol(tx, rade_text_tx_next_symbol(txt));
    return real(rade_tx(tx, txiq, txf));
}
EX int tx_eoo(void)        { return real(rade_tx_eoo(tx, txiq)); }
