# Loudness helpers shared by build.py and measure.py: ITU-R BS.1770-4 integrated loudness (LUFS, with the absolute
# -70 and relative -10 LU gates), true peak (dBTP, 4x oversampled) and a look-ahead peak limiter. numpy + scipy.
import numpy as np
from scipy import signal
from scipy.ndimage import minimum_filter1d, uniform_filter1d

def _kfilter(sr):
    # The two K-weighting stages, designed for any sample rate (the 48 kHz coefficients of BS.1770 re-derived).
    f0, G, Q = 1681.974450955533, 3.999843853973347, 0.7071752369554196
    K = np.tan(np.pi * f0 / sr); Vh = 10 ** (G / 20); Vb = Vh ** 0.4996667741545416
    a0 = 1 + K / Q + K * K
    b1 = [(Vh + Vb * K / Q + K * K) / a0, 2 * (K * K - Vh) / a0, (Vh - Vb * K / Q + K * K) / a0]
    a1 = [1, 2 * (K * K - 1) / a0, (1 - K / Q + K * K) / a0]
    f0, Q = 38.13547087602444, 0.5003270373238773
    K = np.tan(np.pi * f0 / sr)
    b2 = [1, -2, 1]; a2 = [1, 2 * (K * K - 1) / (1 + K / Q + K * K), (1 - K / Q + K * K) / (1 + K / Q + K * K)]
    return b1, a1, b2, a2

def lufs(x, sr):
    b1, a1, b2, a2 = _kfilter(sr)
    y = signal.lfilter(b2, a2, signal.lfilter(b1, a1, x))
    n, h = int(0.4 * sr), int(0.1 * sr)
    if len(y) < n: y = np.pad(y, (0, n - len(y)))
    c = np.concatenate([[0], np.cumsum(y * y)])
    st = np.arange(0, len(y) - n + 1, h)
    ms = (c[st + n] - c[st]) / n
    lk = -0.691 + 10 * np.log10(ms + 1e-12)
    g = ms[lk > -70]
    if not len(g): return -70.0
    rel = -0.691 + 10 * np.log10(g.mean()) - 10
    g2 = ms[(lk > -70) & (lk > rel)]
    return float(-0.691 + 10 * np.log10(g2.mean()))

def true_peak(x): return float(20 * np.log10(np.abs(signal.resample_poly(x, 4, 1)).max() + 1e-9))

def limit(x, sr, ceiling_db):
    """Look-ahead limiter: gain never lets the 4x-oversampled peak pass ceiling_db."""
    lim = 10 ** (ceiling_db / 20)
    up = np.abs(signal.resample_poly(x, 4, 1))[: len(x) * 4]
    up = np.pad(up, (0, len(x) * 4 - len(up))).reshape(len(x), 4).max(axis=1)
    g = np.minimum(1.0, lim / (up + 1e-9))
    g = minimum_filter1d(g, size=int(0.02 * sr) | 1)
    g = uniform_filter1d(g, size=int(0.01 * sr) | 1)
    return (x * g).astype(np.float32)

def level(x, sr, target=-16.0, ceiling=-2.0):
    """Integrated loudness to target LUFS with the true peak under ceiling dBTP."""
    for _ in range(4):
        x = (x * 10 ** ((target - lufs(x, sr)) / 20)).astype(np.float32)
        x = limit(x, sr, ceiling)
        if abs(lufs(x, sr) - target) < 0.2: break
    return x
