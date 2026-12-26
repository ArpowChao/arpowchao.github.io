# mean velocity field -> snapshot json used by the 3D page (lengths in ball radii)
# python3 to_snapshot.py <name> <folder with p_<name>.mean and forces.txt> <cfd-presets folder>
import numpy as np,sys,json,re
from balls import BALLS
from scipy.ndimage import map_coordinates
name,src,outdir=sys.argv[1:4]
label,kph,rpm,gyro,grip=BALLS[name];tilt=12
th,gy=np.radians(tilt*30),np.radians(gyro)
omega=[float(np.sin(gy)),float(np.cos(th)*np.cos(gy)),float(-np.sin(th)*np.cos(gy))]
f=open(f'{src}/p_{name}.mean','rb');NX,NY,NZ,_=np.fromfile(f,np.int32,4);cx,cy,cz,R,u0=np.fromfile(f,np.float32,5)
U=[np.fromfile(f,np.float32,int(NX)*NY*NZ).reshape(NX,NY,NZ) for _ in range(3)]
mirror=gyro==0
if mirror: # pure backspin (or none): over many turns left and right are equivalent, so average them
    U=[.5*(U[0]+U[0][:,::-1]),.5*(U[1]-U[1][:,::-1]),.5*(U[2]+U[2][:,::-1])]
if rpm==0: # no spin: up and down are equivalent too
    U=[.5*(U[0]+U[0][:,:,::-1]),.5*(U[1]+U[1][:,:,::-1]),.5*(U[2]-U[2][:,:,::-1])]
def at(p):
    c=np.stack([p[...,0]*R+cx,p[...,1]*R+cy,p[...,2]*R+cz]);return np.stack([map_coordinates(u,c.reshape(3,-1),order=1,mode='nearest').reshape(c.shape[1:]) for u in U],-1)
planes=[]
XR=(-3.8,9.8);RR=(-3.3,3.3);nx,nr=136,66
for a in range(0,180,30):
    th_=np.radians(a);planes.append((a,np.array([0,np.sin(th_),np.cos(th_)])))
out=[]
for a,d in planes:
    r=np.linspace(-2.6,2.6,27);P=np.stack([np.full(27,-3.6),r*d[1],r*d[2]],-1);tr=[P.copy()];sp=[];h=.045
    alive=np.ones(27,bool);tracks=[[] for _ in r];s=np.linalg.norm(at(P),axis=1);q=P.copy()
    for k in range(27): tracks[k].append((*q[k],s[k]))
    for n in range(1,900):
        v1=at(q);v2=at(q+h*.5*v1);nq=q+h*v2;rr=np.linalg.norm(nq,axis=1);alive&=(rr>1.02)&(nq[:,0]<9.8)&(np.abs(nq[:,1:]).max(1)<4.2)&(np.linalg.norm(v2,axis=1)>.02)
        q=np.where(alive[:,None],nq,q)
        if n%4==0:
            s=np.linalg.norm(v2,axis=1)
            for k in np.flatnonzero(alive): tracks[k].append((*q[k],s[k]))
        if not alive.any(): break
    sl=[dict(pts=[[round(float(c),2) for c in p[:3]] for p in t],sp=[round(float(p[3]),2) for p in t]) for t in tracks if len(t)>5]
    X,G=np.meshgrid(np.linspace(*XR,nx),np.linspace(*RR,nr),indexing='ij');V=np.linalg.norm(at(np.stack([X,G*d[1],G*d[2]],-1)),axis=-1);V[X*X+G*G<1]=-1
    out.append(dict(angleDeg=a,streamlines=sl,slice=dict(xRange=XR,rRange=RR,values=[[round(float(v),2) for v in c] for c in V])))
line=[l for l in open(f'{src}/forces.txt') if l.startswith('p_'+name+' ')][-1];F={k:float(v) for k,v in re.findall(r'(C[DYZ]) (-?[\d.]+)',line)}
if mirror: F['CY']=0.
if rpm==0: F['CZ']=0.
ball=dict(id=name,name=label,speedKph=kph,rpm=rpm,tilt=tilt,gyro=gyro,grip=grip)
snap=dict(id=name,name=label,source='precomputed',solver='D3Q19 LBM, recursive regularised, Smagorinsky 0.06, wall model',reynolds=round(kph/3.6*.0732/1.5e-5),cellsPerDiameter=round(2*float(R)),averagedDiameters=14,grid=[int(NX),int(NY),int(NZ)],params=ball,grip=grip,omegaUnit=[round(v,4) for v in omega],forces={k:round(v,3) for k,v in F.items()},planes=out)
json.dump(snap,open(f'{outdir}/{name}.json','w'),ensure_ascii=False,separators=(',',':'))
# list the page reads to find the closest flow
try: have=json.load(open(f'{outdir}/index.json'))
except FileNotFoundError: have=[]
have=[b for b in have if b['id']!=name and b['id'] in BALLS]+[ball];have.sort(key=lambda b:list(BALLS).index(b['id']))
json.dump(have,open(f'{outdir}/index.json','w'),ensure_ascii=False,indent=1)
print(name,F,[len(o['streamlines']) for o in out])
