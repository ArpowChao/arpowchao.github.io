# smoke frames -> looped mp4 with the ball drawn at its computed rotation
import numpy as np,sys,subprocess,math
from scipy.ndimage import gaussian_filter
n,out=sys.argv[1],sys.argv[2];W,H=960,540;fs=16+W*H
d=np.memmap(n+'.smoke',np.uint8);K=len(d)//fs
hd=np.array([np.frombuffer(d[i*fs:i*fs+16].tobytes(),np.float32) for i in range(K)])
def smoke(i):
    a=np.asarray(d[i*fs+16:(i+1)*fs]).reshape(H,W).astype(np.float32);return gaussian_filter(a,.75)
SC=2;sc=W/5.0*SC;cx,cy=(2.2-1.0+.37/48)*sc,H/2*SC;R=.5*sc
yy,xx=np.mgrid[0:H*SC,0:W*SC];X=(xx-cx)/R;Z=(cy-yy)/R;r2=X*X+Z*Z;m=r2<1
x0,x1,y0,y1=int(cx-R-3),int(cx+R+4),int(cy-R-3),int(cy+R+4)
X=X[y0:y1,x0:x1];Z=Z[y0:y1,x0:x1];r2=X*X+Z*Z;Y=-np.sqrt(np.clip(1-r2,0,1)) # camera looks along +y
t=np.linspace(0,2*np.pi,1440,endpoint=False);a,b=.75,.25
S=np.stack([a*np.cos(t)+b*np.cos(3*t),a*np.sin(t)-b*np.sin(3*t),2*math.sqrt(a*b)*np.sin(2*t)],1);S/=np.linalg.norm(S,axis=1)[:,None]
T=np.roll(S,-1,0)-np.roll(S,1,0);T/=np.linalg.norm(T,axis=1)[:,None]
from scipy.spatial import cKDTree
tree=cKDTree(S)
# same frame as lbm.c for wy=1: e3=y, e1=ref x e3, e2=e3 x e1
e3=np.array([0,1.,0]);e1=np.cross([1.,0,0],e3);e2=np.cross(e3,e1)
L=np.array([-.45,-.89,0]);L/=np.linalg.norm(L)
def ball(ph):
    P=np.stack([X,Y,Z],-1);p=P@e1;q=P@e2;w=P@e3;c,s=math.cos(ph),math.sin(ph);B=np.stack([p*c+q*s,-p*s+q*c,w],-1)
    dist,k=tree.query(B.reshape(-1,3));dist=dist.reshape(X.shape);k=k.reshape(X.shape)
    lam=np.clip(P@L,0,1);sh=(.20+.80*lam**.85)[...,None]
    col=np.array([238,233,222.])*np.ones(X.shape+(3,))
    col*=(1-.22*np.exp(-(dist/.035)**2))[...,None]
    side=np.einsum('...i,...i',np.cross(S[k],T[k]),B);u=(k/1440*108)%1
    st=(np.abs(side)>.018)&(np.abs(side)<.085)&(np.abs(((u-np.abs(side)*5)%1)-.5)<.24)
    col[st]=[186,40,44]
    col=col*sh;al=np.clip((1-np.sqrt(r2))*R/1.2,0,1)[...,None];return col,al
bg=np.array([12,20,30.]);fg=np.array([232,240,246.])
def frame(i,ph):
    f=1-np.exp(-i/70.);f=np.repeat(np.repeat(f,SC,0),SC,1);im=bg+(fg-bg)*f[...,None]
    c,al=ball(ph);s=im[y0:y1,x0:x1];im[y0:y1,x0:x1]=s*(1-al)+c*al
    return im.reshape(H,SC,W,SC,3).mean((1,3)).clip(0,255).astype(np.uint8)
if __name__=='__main__':
    F=12; dph=hd[1,0]-hd[0,0]; N=K-F
    if dph>1e-6: q=round((K-F)*dph/(math.pi/2));N=min(K-F,round(q*math.pi/2/dph)); print('quarter turns',q)
    print(n,'frames',K,'loop',N,'mean CD %.3f CZ %.3f'%(hd[:,2].mean(),hd[:,3].mean()))
    p=subprocess.Popen(['ffmpeg','-v','error','-y','-f','rawvideo','-pix_fmt','rgb24','-s',f'{W}x{H}','-r','24','-i','-','-c:v','libx264','-preset','slow','-crf',sys.argv[3] if len(sys.argv)>3 else '25','-pix_fmt','yuv420p','-movflags','+faststart',out],stdin=subprocess.PIPE)
    ps=0
    for i in range(N):
        g=smoke(i)
        if i<F: t=(i+.5)/F;g=g*t+smoke(N+i)*(1-t)
        p.stdin.write(frame(g,hd[i,0]).tobytes())
    p.stdin.close();p.wait()
