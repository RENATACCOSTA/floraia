import sys,numpy as np
from PIL import Image
def fit(path):
    im=np.asarray(Image.open(path).convert('L')).astype(float)
    H,W=im.shape
    th=np.linspace(0,2*np.pi,360,endpoint=False)
    res=[]
    for ry,cy0 in enumerate([247,557,868]):
        for i in range(10):
            cx0=90+150.6*i
            best=None
            for r in range(66,84):
                for dy in range(-12,13,2):
                    for dx in range(-12,13,2):
                        xs=(cx0+dx+r*np.cos(th)).astype(int).clip(0,W-1); ys=(cy0+dy+r*np.sin(th)).astype(int).clip(0,H-1)
                        s=im[ys,xs].mean()
                        if best is None or s<best[0]: best=(s,cx0+dx,cy0+dy,r)
            # refine
            s,cx,cy,r=best
            for dy in range(-2,3):
                for dx in range(-2,3):
                    for dr in (-1,0,1):
                        xs=(cx+dx+(r+dr)*np.cos(th)).astype(int).clip(0,W-1); ys=(cy+dy+(r+dr)*np.sin(th)).astype(int).clip(0,H-1)
                        v=im[ys,xs].mean()
                        if v<best[0]: best=(v,cx+dx,cy+dy,r+dr)
            res.append(best)
    return res
for p in sys.argv[1:]:
    print(p);[print(ry, round(b[0]),round(b[1]),b[2],b[3]) for ry,b in enumerate(fit(p))]
