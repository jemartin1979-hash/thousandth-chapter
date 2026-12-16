"""Render the scan tones in original/app.js, lines 2953–2969."""
import math, pathlib, struct, wave
root = pathlib.Path(__file__).parent
rate = 44100
for name, parts in [('success',[(880,0,.22,.17),(1318.51,.085,.29,.13)]), ('invalid',[(125,0,.24,.14)])]:
    def sample(t):
        value = 0
        for hz, start, length, level in parts:
            x = t-start
            if x<0 or x>length: continue
            envelope = level*x/.01 if x<.01 else level*(.0001/level)**((x-.01)/(length-.01))
            phase = x*hz
            value += envelope*(math.sin(2*math.pi*phase) if name=='success' else 2*((phase+.5)%1)-1)
        return int(value*32767)
    frames = b''.join(struct.pack('<h',sample(i/rate)) for i in range(round(rate*max(p[1]+p[2] for p in parts))))
    for folder in ('ios','android/src/main/res/raw'):
        with wave.open(str(root/folder/('ttc_'+name+'.wav')), 'wb') as out:
            out.setparams((1,2,rate,0,'NONE','not compressed'))
            out.writeframes(frames)
