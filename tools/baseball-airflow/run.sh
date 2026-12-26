#!/usr/bin/env bash
# Runs every case used on the site.
# smoke: three smoke-line clips, Re = 10000 (instant frames; prints to screen)
# flows: the averaged 3D flows at the real Reynolds number with the wall model
#        -> p_<name>.mean and forces.txt, which to_snapshot.py reads
set -e
if [ "${1:-flows}" = smoke ]; then
  for a in "fast -S 0.5" "pitch -S 0.21" "none -S 0"; do set -- $a; n=$1; shift; ./lbm -D 48 -Re 10000 -seam .025 -T0 7 -T1 19.6 -shift .8 -cs .06 -lines 30 -per 14 -o $n "$@" 2>$n.err | tail -1; done
  exit
fi
python3 balls.py | while read n rest; do ./lbm -D 40 -T0 6 -T1 20 -shift .8 -cs .06 -mean 1 -o $n $rest 2>$n.err </dev/null | tail -1; done | tee forces.txt
