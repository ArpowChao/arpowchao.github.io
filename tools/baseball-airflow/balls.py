# Every averaged 3D flow on the site: name shown, km/h, rpm, gyro angle, grip.
# The eight pitches are the league averages in apps/pitch-spin/pitch.js (gyro = acos(efficiency)).
# All flows are computed with the spin at 12 o'clock; the page turns the picture to any other clock time.
import math
BALLS = {
    'fourSeam': ('四縫線速球', 153, 2300, 41.4, 'four'), 'curveball': ('曲球', 129, 2605, 70.7, 'four'),
    'changeup': ('變速球', 138, 1750, 53.1, 'two'), 'slider': ('滑球', 139, 2450, 84.3, 'two'),
    'sweeper': ('橫掃球', 133, 2594, 69.5, 'two'), 'sinker': ('伸卡球', 151, 2150, 48.7, 'two'),
    'cutter': ('卡特球', 145, 2400, 78.5, 'four'), 'splitter': ('指叉球', 139, 1368, 58.7, 'two'),
    'smooth': ('沒有縫線的球', 150, 2300, 0, 'smooth'), 'spin_none': ('不轉的球', 150, 0, 0, 'four'),
    'spin_slow': ('每分鐘 1100 轉、全是下旋的球', 150, 1100, 0, 'four'), 'spin_mid': ('每分鐘 2300 轉、全是下旋的球', 150, 2300, 0, 'four'),
    'spin_fast': ('110 km/h、每分鐘 2800 轉的球', 110, 2800, 0, 'four'),
}


def flags(name):
    _, kph, rpm, gyro, grip = BALLS[name]
    S, g, Re = .0366 * rpm * 2 * math.pi / 60 / (kph / 3.6), math.radians(gyro), round(kph / 3.6 * .0732 / 1.5e-5)
    return f'-Re {Re} -wm {Re} -S {S:.4f} -wx {math.sin(g):.5f} -wy {math.cos(g):.5f} -wz 0 -seam {0 if grip == "smooth" else .025} -two {int(grip == "two")}'


if __name__ == '__main__':
    for n in BALLS:
        print('p_' + n, flags(n))
