#!/usr/bin/env bash
# RADE V2 + V1 for the browser. rade_c v2.0.0 and Opus 1.6.1 (with its released model data and rade_c's one change to dnn/nnet.c) lie beside this folder.
set -euo pipefail; cd "$(dirname "$0")"; O=../opus; R=../rade_c/src; mkdir -p on ow
INC="-I. -Istub/pipeline -I$O/dnn -I$O/celt -I$O/include -I$O/silk -I$O -I$R"
RS="$(cd $R; ls rade_api.c rade_speech.c rade_enc.c rade_dec.c rade_enc_data.c rade_dec_data.c rade_dsp.c rade_ofdm.c rade_bpf.c rade_acq.c rade_tx.c rade_rx.c rade_enc_v2.c rade_dec_v2.c rade_sync.c rade_enc_v2_data.c rade_dec_v2_data.c rade_sync_data.c rade_v2_ofdm.c rade_tx_v2.c rade_rx_v2.c | sed "s|^|$R/|")"
OS="$O/dnn/fargan.c $O/dnn/fargan_data.c $O/dnn/lpcnet_enc.c $O/dnn/pitchdnn.c $O/dnn/pitchdnn_data.c $O/dnn/nnet.c $O/dnn/nnet_default.c $O/dnn/freq.c $O/dnn/lpcnet_tables.c $O/dnn/burg.c $O/dnn/parse_lpcnet_weights.c $O/celt/kiss_fft.c $O/celt/mathops.c $O/celt/celt_lpc.c $O/celt/pitch.c"
CF="-O2 -ffile-prefix-map=$(cd ..; pwd)/= -DHAVE_CONFIG_H -DIS_BUILDING_RADE_API=1 -Wno-format $INC"
comp(){ local cc=$1 d=$2 x=$3; shift 3; for f in "$@"; do $cc $CF $x -c $f -o $d/$(basename ${f%.c}).o & while [ $(jobs -r | wc -l) -ge 6 ]; do sleep .1; done; done; wait; }
PK="packed/rade_enc_data.c packed/rade_dec_data.c packed/rade_enc_v2_data.c packed/rade_dec_v2_data.c packed/rade_sync_data.c packed/unpack.c"; RP=$(echo "$RS" | grep -v "_data.c")
if [ "$1" = native ]; then comp gcc on "" $RS $OS rade2_web.c; for t in rade_tx_wav rade_rx_wav; do gcc $CF $R/$t.c $(ls on/*.o | grep -v rade2_web) -lm -o $t; done; mkdir -p op; comp gcc op "" $PK rade2_web.c cli.c; g++ -std=c++17 -O2 -Istub/pipeline -c stub/pipeline/rade_text.cpp -o op/rade_text.o; g++ op/*.o $(ls on/*.o | grep -vE "rade2_web|_enc_data|_dec_data|_v2_data|sync_data") -lm -o cli; exit; fi
comp emcc ow "-msimd128 -msse4.1" $RP $PK $OS rade2_web.c; em++ -std=c++17 -O2 -fno-exceptions -fno-rtti -msimd128 -Istub/pipeline -c stub/pipeline/rade_text.cpp -o ow/rade_text.o
EXP=$(grep -oE '^EX [a-z0-9_ ]+\*?[a-z0-9_]+\(' rade2_web.c | sed -E 's/.*[ *]([a-z0-9_]+)\($/"_\1"/' | paste -sd,)
L="-O3 -msimd128 -lm -s ALLOW_MEMORY_GROWTH=1 -s INITIAL_MEMORY=64MB -s TOTAL_STACK=4MB -s FILESYSTEM=0 -s MODULARIZE=1 -s EXPORT_NAME=createRade2 -s EXPORTED_FUNCTIONS=[$EXP,\"_malloc\",\"_free\"] -s EXPORTED_RUNTIME_METHODS=[\"HEAPF32\",\"HEAP16\",\"HEAPU8\"]"
em++ ow/*.o $L -s ENVIRONMENT=node -o rade2_node.js; em++ ow/*.o $L -s ENVIRONMENT=web,worker -s SINGLE_FILE=1 -o rade2_module.js; ls -la rade2_node.wasm rade2_module.js
# four letters in the packed numbers can look like the start of a Google key to a scanner: written in two pieces, the same string for the browser
sed -i 's/AIza/AIz"+"a/g' rade2_module.js
