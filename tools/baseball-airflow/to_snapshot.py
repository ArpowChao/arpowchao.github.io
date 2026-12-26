# mean velocity field -> snapshot json used by the 3D page (lengths in ball radii)
import numpy as np,sys,json,re
from scipy.ndimage import map_coordinates
name,outdir,olddir=sys.argv[1:4]
f=open('p_'+name+'.mean','rb');NX,NY,NZ,_=np.fromfile(f,np.int32,4);cx,cy,cz,R,u0=np.fromfile(f,np.float32,5)
U=[np.fromfile(f,np.float32,int(NX)*NY*NZ).reshape(NX,NY,NZ) for _ in range(3)]
spec=json.load(open(f'{olddir}/{name}.json'))
mirror=abs(spec['omegaUnit'][0])<1e-6 and abs(spec['omegaUnit'][2])<1e-6
if mirror: # pure back/topspin: over many turns left and right are equivalent, so average them
    U=[.5*(U[0]+U[0][:,::-1]),.5*(U[1]-U[1][:,::-1]),.5*(U[2]+U[2][:,::-1])]
def at(p):
    c=np.stack([p[...,0]*R+cx,p[...,1]*R+cy,p[...,2]*R+cz]);return np.stack([map_coordinates(u,c.reshape(3,-1),order=1,mode='nearest').reshape(c.shape[1:]) for u in U],-1)
planes=[]
XR=(-3.8,9.8);RR=(-3.3,3.3);nx,nr=136,66
for a in range(0,180,30):
    t=np.radians(a);d=np.array([0,np.sin(t),np.cos(t)])  # fixed below to match the old files
    planes.append((a,d))
old=spec
# recover the plane direction convention from the old file
for i,p in enumerate(old['planes']):
    pts=np.array([q for l in p['streamlines'] for q in l['pts'][:1]]);v=pts[np.argmax(np.hypot(pts[:,1],pts[:,2]))][1:];v=v/np.hypot(*v)
    planes[i]=(p['angleDeg'],planes[i][1] if abs(v@planes[i][1][1:])>.99 else np.array([0,*v]));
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
g=lambda u,ax:np.gradient(u,1/R,axis=ax)
w=np.sqrt((g(U[2],1)-g(U[1],2))**2+(g(U[0],2)-g(U[2],0))**2+(g(U[1],0)-g(U[0],1))**2)
I=np.indices(w.shape).astype(np.float32);x=(I[0]-cx)/R;y=(I[1]-cy)/R;z=(I[2]-cz)/R;m=(x>.4)&(x<9.6)&(x*x+y*y+z*z>1.35)&(y*y+z*z<9)
wt=np.where(m,np.clip(w,0,1.6),0)**2;p=(wt/wt.sum()).ravel();rng=np.random.default_rng(3);c=rng.choice(p.size,1100,replace=False,p=p)
top=np.percentile(w[m],99.5)
vc=[[round(float(x.flat[i]),2),round(float(y.flat[i]),2),round(float(z.flat[i]),2),round(float(min(1,w.flat[i]/top)),2)] for i in c]
line=[l for l in open('q4.out') if l.startswith('p_'+name+' ')][-1];F=dict(re.findall(r'(C[DYZ]) (-?[\d.]+)',line))
if mirror: F['CY']=0
snap=dict(id=old['id'],name=old['name'],source='precomputed',solver='D3Q19 LBM, recursive regularised, Smagorinsky 0.06',reynolds=10000,cellsPerDiameter=40,averagedDiameters=24,grid=[int(NX),int(NY),int(NZ)],params=old['params'],grip=old['grip'],sEff=old['sEff'],omegaUnit=old['omegaUnit'],forces={k:round(float(v),3) for k,v in F.items()},planes=out,vortexCloud=vc)
json.dump(snap,open(f'{outdir}/{name}.json','w'),ensure_ascii=False,separators=(',',':'))
print(name,F,'old',old['forces'],old['omegaUnit'],[len(o['streamlines']) for o in out])
