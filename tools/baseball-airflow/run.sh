#!/usr/bin/env bash
# Runs every case used on the site. Prints one line of mean coefficients per case (to_snapshot.py reads them from q4.out).
T=19.6; for a in "fast -S 0.5" "pitch -S 0.21" "none -S 0"; do set -- $a; n=$1; shift; ./lbm -D 48 -Re 10000 -seam .025 -T0 7 -T1 $T -shift .8 -cs .06 -lines 30 -per 14 -o $n "$@" 2>$n.err | tail -1; done
python3 -c "
import math
for n,v,rpm,tilt,gy,g in [('four_seam',150,2300,12,0,'four'),('sinker',150,2150,2,25,'two'),('slider',138,2450,9.5,62,'two'),('curveball',128,2550,6.5,25,'four'),('smooth',150,2300,12,0,'smooth')]:
    S=.0366*rpm*2*math.pi/60/(v/3.6);t=math.radians(tilt*30);e=math.cos(math.radians(gy))
    print('p_'+n,'-S',round(S,4),'-wx',round(math.sin(math.radians(gy)),5),'-wy',round(math.cos(t)*e,5),'-wz',round(-math.sin(t)*e,5),'-seam',0 if g=='smooth' else .025,'-two',int(g=='two'))
" | while read n rest; do ./lbm -D 40 -Re 10000 -T0 7 -T1 31 -shift .8 -cs .06 -mean 1 -o $n $rest 2>$n.err | tail -1; done
