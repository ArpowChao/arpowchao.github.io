# Makes apps/baseball-lab/pitcher.bin from the MakeHuman base mesh (CC0 1.0): cuts the body into skin and uniform,
# adds cap, belt, shoes and glove, and keeps each point's bone weights so pitcher.js can pose it.
# python3 bake.py <folder with the MakeHuman files> <output .bin>
from scipy.spatial import ConvexHull
import struct,sys,json
import numpy as np
D=sys.argv[1].rstrip('/')+'/';OUT=sys.argv[2]
def load():
    V=[];G={};g=None
    for l in open(D+'base.obj'):
        if l[:2]=='v ':V.append([float(x) for x in l.split()[1:4]])
        elif l[:2]=='g ':g=l.split()[1];G.setdefault(g,[])
        elif l[:2]=='f ':G[g].append([int(x.split('/')[0])-1 for x in l.split()[1:]])
    V=np.array(V)
    for f in('universal-male-young-averagemuscle-averageweight','asian-male-young'):
        for l in open(D+f+'.target'):
            if l[0]!='#' and l.strip():
                a=l.split();V[int(a[0])]+=[float(x) for x in a[1:4]]
    return V,G
V,G=load();K=1.88/16.29;Y0=-8.19
P=(V-[0,Y0,0])*K                       # metres, feet at 0, facing +z
BONES=['pelvis','belly','ribs','chest','neck','head','clavR','uarm1R','uarm2R','farm1R','farm2R','handR','thighR','shinR','footR','clavL','uarm1L','uarm2L','farm1L','farm2L','handL','thighL','shinL','footL']
def bone(n):
    s=n[-1] if n[-2:] in('.L','.R') else '';b=n[:-2] if s else n
    if b in('root','pelvis'):return 'pelvis'
    if b in('spine05','spine04'):return 'belly'
    if b in('spine03','spine02'):return 'ribs'
    if b in('spine01','breast'):return 'chest'
    if b.startswith('neck'):return 'neck'
    if b in('clavicle','shoulder01'):return 'clav'+s
    if b=='upperarm01':return 'uarm1'+s
    if b=='upperarm02':return 'uarm2'+s
    if b=='lowerarm01':return 'farm1'+s
    if b=='lowerarm02':return 'farm2'+s
    if b=='wrist' or b.startswith(('metacarpal','finger')):return 'hand'+s
    if b.startswith('upperleg'):return 'thigh'+s
    if b.startswith('lowerleg'):return 'shin'+s
    if b=='foot' or b.startswith('toe'):return 'foot'+s
    return 'head'
W=np.zeros((len(V),len(BONES)))
for n,l in json.load(open(D+'default_weights.mhw'))['weights'].items():
    j=BONES.index(bone(n))
    for i,w in l: W[i,j]+=w
s=W.sum(1);W[s>0]/=s[s>0,None]
def J(n): return P[np.unique(np.array(G['joint-'+n]))].mean(0)
JT={}
for S,c in(('L','l'),('R','r')):
    for a,b in(('shoulder','shoulder'),('elbow','elbow'),('wrist','hand'),('hip','upper-leg'),('knee','knee'),('ankle','ankle'),('clav','clavicle'),('knuckle','finger-3-1'),('index','finger-2-1'),('little','finger-5-1'),('ball','foot-1')): JT[a+S]=J(c+'-'+b)
for a,b in(('pelvis','pelvis'),('belly','spine-4'),('ribs','spine-2'),('chest','spine-1'),('neck','neck'),('head','head')): JT[a]=J(b)
rng=np.random.default_rng(4)
def curl(s,f,degs):
    global P
    base=['joint-%s-finger-%d-%d'%(s,f,k) for k in(1,2,3)];wt=json.load(open(D+'default_weights.mhw'))['weights'];S=s.upper();M=np.eye(4)
    ax=J(s+'-finger-2-1')-J(s+'-finger-5-1');ax/=np.linalg.norm(ax)
    if f==1: ax=J(s+'-finger-3-1')-J(s+'-hand');ax/=np.linalg.norm(ax)
    new=P.copy();T_=[];acc=np.eye(4)
    from scipy.spatial.transform import Rotation as Ro
    out=np.zeros_like(P);tot=np.zeros(len(P))
    for k in(1,2,3):
        p=J('%s-finger-%d-%d'%(s,f,k));R_=np.eye(4);q=Ro.from_rotvec(ax*np.radians(degs[k-1])).as_matrix();R_[:3,:3]=q;R_[:3,3]=p-q@p;acc=acc@R_
        for i,w in wt['finger%d-%d.%s'%(f,k,S)]: out[i]+=w*(acc[:3,:3]@P[i]+acc[:3,3]);tot[i]+=w
    k=tot>0;new[k]=out[k]+(1-np.minimum(tot[k],1))[:,None]*P[k];return new
for f,dg in((2,(18,22,14)),(3,(18,22,14)),(4,(55,60,30)),(5,(60,60,30)),(1,(-12,12,10))): P=curl('r',f,dg)
def subdivide(F,X,Wt,uv=None):
    F=np.array(F);E={};X=list(X);Wt=list(Wt);out=[];nb={}
    n0=len(X);X0=np.array(X)
    cnt={}
    for f in F:
        for a,b in zip(f,np.roll(f,-1)):
            cnt[(min(a,b),max(a,b))]=cnt.get((min(a,b),max(a,b)),0)+1
    cen=[]
    for f in F: cen.append(len(X));X.append(X0[f].mean(0));Wt.append(np.mean([Wt[i] for i in f],0))
    ef={}
    for k,f in enumerate(F):
        for a,b in zip(f,np.roll(f,-1)): ef.setdefault((min(a,b),max(a,b)),[]).append(k)
    for (a,b),ks in ef.items():
        E[(a,b)]=len(X);m=(X0[a]+X0[b])/2
        if len(ks)==2: m=(X0[a]+X0[b]+X[cen[ks[0]]]+X[cen[ks[1]]])/4
        X.append(m);Wt.append((Wt[a]+Wt[b])/2)
    adj={};bd={}
    for (a,b),ks in ef.items():
        for u,v in((a,b),(b,a)):
            adj.setdefault(u,[]).append(((X0[a]+X0[b])/2,ks))
            if len(ks)==1: bd.setdefault(u,[]).append(X0[v])
    for v,l in adj.items():
        if v in bd: X[v]=.75*X0[v]+.25*np.mean(bd[v],0)
        else:
            n=len(l);R=np.mean([m for m,_ in l],0);Fc=np.mean([X[cen[k]] for k in {k for _,ks in l for k in ks}],0);X[v]=(Fc+2*R+(n-3)*X0[v])/n
    for k,f in enumerate(F):
        e=[E[(min(a,b),max(a,b))] for a,b in zip(f,np.roll(f,-1))]
        for i in range(4): out.append([f[i],e[i],cen[k],e[i-1]])
    return np.array(out),np.array(X),np.array(Wt)
def pick(F,keep):
    F=np.array([f for f in F if len(f)==4]);F=F[keep(F)];u,inv=np.unique(F,return_inverse=True);return inv.reshape(-1,4),u
def normals(F,X):
    n=np.zeros_like(X)
    c=np.cross(X[F[:,2]]-X[F[:,0]],X[F[:,3 if F.shape[1]>3 else 1]]-X[F[:,1 if F.shape[1]>3 else 0]]) if F.shape[1]>3 else np.cross(X[F[:,1]]-X[F[:,0]],X[F[:,2]]-X[F[:,0]])
    for i in range(F.shape[1]): np.add.at(n,F[:,i],c)
    return n/np.maximum(np.linalg.norm(n,axis=1),1e-12)[:,None]
def dom(F,names):
    j=[BONES.index(n) for n in names];return W[F].mean(1)[:,j].sum(1)
cenY=lambda F:P[F].mean(1)[:,1]
LEG=['thighR','thighL','shinR','shinL','footR','footL'];ARM=lambda s:['uarm1'+s,'uarm2'+s,'farm1'+s,'farm2'+s,'hand'+s]
waist=JT['belly'][1]-.005;kneeY=JT['kneeL'][1];ankY=JT['ankleL'][1]
def sleeve(F):   # how far along the upper arm (0 shoulder .. 1 elbow .. 2 wrist)
    c=P[F].mean(1);t=np.full(len(F),-1.)
    for s in'LR':
        a,b,d=JT['shoulder'+s],JT['elbow'+s],JT['wrist'+s];u=((c-a)@(b-a))/((b-a)@(b-a));v=1+((c-b)@(d-b))/((d-b)@(d-b));arm=dom(F,ARM(s))>.5
        fore=dom(F,['farm1'+s,'farm2'+s,'hand'+s])>.5
        t=np.where(arm,np.where(fore,np.maximum(v,.9),np.clip(u,0,1.05)),t)
    return t
T=G['helper-tights'];B=G['body'];parts=[]
def add(name,F,X,Wt): 
    F=np.array(F);tri=F if F.shape[1]==3 else np.concatenate([F[:,[0,1,2]],F[:,[0,2,3]]]);parts.append((name,tri,np.array(X),np.array(Wt)))
def cloth(name,keep,off,sub=1,hem=()):
    F,u=pick(T,keep);X=P[u].copy();w=W[u]
    for h in hem: X=h(X)
    for _ in range(sub): F,X,w=subdivide(F,X,w)
    n=normals(F,X);X=X+n*off(X)[:,None];add(name,F,X,w)
sm=lambda a,b,x:np.clip((x-a)/(b-a),0,1)**2*(3-2*np.clip((x-a)/(b-a),0,1))
fold=lambda X,a:a*(np.sin(X[:,1]*52+3*np.sin(X[:,0]*17)+2*X[:,2]*21)+.6*np.sin(X[:,1]*31-X[:,0]*40+1.7))
armT=lambda X:np.maximum(*[((X-JT['shoulder'+s])@(JT['elbow'+s]-JT['shoulder'+s]))/((JT['elbow'+s]-JT['shoulder'+s])@(JT['elbow'+s]-JT['shoulder'+s])) for s in'LR'])
def low(y0): return lambda X:np.where((X[:,1]<y0)[:,None],np.c_[X[:,0],np.full(len(X),y0),X[:,2]],X)
def high(y0): return lambda X:np.where((X[:,1]>y0)[:,None],np.c_[X[:,0],np.full(len(X),y0),X[:,2]],X)
def cuff(t0):
    def f(X):
        X=X.copy()
        for s in'LR':
            a,b=JT['shoulder'+s],JT['elbow'+s];d=b-a;t=((X-a)@d)/(d@d);k=(t>t0)&(np.sign(X[:,0])==np.sign(a[0]))&(np.linalg.norm(X-a-t[:,None]*d,axis=1)<.16);X[k]-=((t[k]-t0)[:,None])*d
        return X
    return f
minY=lambda F:P[F][:,:,1].min(1);maxY=lambda F:P[F][:,:,1].max(1)
notleg=lambda F:cenY(F)>waist
jersey=lambda F:(maxY(F)>waist-.01)&(sleeve(F)<.8)&(cenY(F)<JT['neck'][1]-.0)&(dom(F,['head','neck'])<.6)
def joff(X):
    a=np.abs(X[:,0])>abs(JT['shoulderL'][0]);return np.where(a,.012+.016*sm(.2,.8,armT(X)),.012+.012*sm(waist+.35,waist+.05,X[:,1]))+fold(X,.0022)
cloth('jersey',jersey,joff,hem=[low(waist-.01),cuff(.8)])
cloth('under',lambda F:(sleeve(F)>=.68)&(sleeve(F)<1.02),lambda X:np.full(len(X),.006))
pants=lambda F:(cenY(F)<=waist+.0)&(maxY(F)>kneeY-.10)&(sleeve(F)<0)
def poff(X):
    y=X[:,1];return .009+.011*sm(waist,waist-.3,y)*sm(kneeY-.12,kneeY+.02,y)+.008*np.exp(-((y-kneeY)/.07)**2)+fold(X,.0018)*sm(waist,waist-.1,y)
cloth('pants',pants,poff,hem=[low(kneeY-.10)])
tb=P[np.unique(np.array(T))];tb=tb[(np.abs(tb[:,1]-waist)<.05)&(np.abs(tb[:,0])<.23)];cb=tb.mean(0);an=np.arctan2(tb[:,0]-cb[0],tb[:,2]-cb[2]);rd=np.hypot(tb[:,0]-cb[0],tb[:,2]-cb[2])
nb=56;X=[];F=[]
for k in range(nb):
    t=k/nb*2*np.pi;w_=np.exp(-((np.angle(np.exp(1j*(an-t))))/.16)**2);q=(w_*rd).sum()/w_.sum()
    for y,o in((-.022,.024),(-.018,.031),(.018,.031),(.022,.024)): X.append([cb[0]+(q+o)*np.sin(t),waist-.004+y,cb[2]+(q+o)*np.cos(t)])
for k in range(nb):
    for i in range(3): F.append([k*4+i,(k+1)%nb*4+i,(k+1)%nb*4+i+1,k*4+i+1])
X=np.array(X);near=np.array([np.argmin(((P[np.unique(np.array(T))]-x)**2).sum(1)) for x in X]);add('belt',F,X,W[np.unique(np.array(T))][near]*0+np.eye(len(BONES))[BONES.index('pelvis')]*.75+np.eye(len(BONES))[BONES.index('belly')]*.25)
cloth('socks',lambda F:(cenY(F)<=kneeY-.03)&(cenY(F)>ankY-.02)&(sleeve(F)<0),lambda X:np.full(len(X),.005))
# shoes: a smooth shell round each foot
for s in'LR':
    F,u=pick(B,lambda F:(dom(F,['foot'+s])>.5)|((cenY(F)<ankY+.02)&(np.sign(P[F].mean(1)[:,0])==(1 if s=='L' else -1))));X=P[u];X=X[X[:,1]<ankY+.03]
    c=X.mean(0);X=c+(X-c)*[1.14,1.0,1.07];X[:,1]=np.maximum(X[:,1]-.012,-.012)
    h=ConvexHull(X);f=h.simplices.copy()
    for k,(t,e) in enumerate(zip(f,h.equations)):
        if np.dot(np.cross(X[t[1]]-X[t[0]],X[t[2]]-X[t[0]]),e[:3])<0:f[k]=t[::-1]
    u,inv=np.unique(f,return_inverse=True);w=np.zeros((len(u),len(BONES)));w[:,BONES.index('foot'+s)]=1;add('shoes',inv.reshape(-1,3),X[u],w)
# skin
headY=JT['head'][1];hb=P[np.unique(np.array(B))];hb=hb[hb[:,1]>headY];top=hb[:,1].max()
brow=J('l-eye')[1]+.035
hair=lambda F:(dom(F,['head','neck'])>.7)&(cenY(F)>headY-.012)&(P[F].mean(1)[:,2]<J('l-eye')[2]-.108)&(np.abs(P[F].mean(1)[:,0])<.078)
skin=lambda F:((dom(F,['head','neck'])>.35)&(cenY(F)>JT['neck'][1]-.07)|(sleeve(F)>.95))&~((cenY(F)>brow+.03))&~((dom(F,['handL'])>.9)&(((P[F].mean(1)-JT['wristL'])@(JT['knuckleL']-JT['wristL']))>.0022))
F,u=pick(B,lambda F:skin(F)&~hair(F));add('skin',F,P[u],W[u])
F,u=pick(B,lambda F:hair(F)&~(cenY(F)>brow+.03));X=P[u];add('hair',F,X+normals(F,X)*.006,W[u])
for s in'lr':
    F,u=pick(G[f'helper-{s}-eye'],lambda F:np.ones(len(F),bool));z=P[u][:,2];iris=lambda F:P[u][F].mean(1)[:,2]>z.max()-.0028
    for nm,k in(('white',~iris(F)),('iris',iris(F))):
        f=F[k];q,inv=np.unique(f,return_inverse=True);add(nm,inv.reshape(-1,4),P[u][q],W[u][q])
# cap: dome fitted round the skull, brim with a gentle curve
sk=hb[hb[:,1]>brow-.01];sk=sk[np.abs(sk[:,0])<.083];cx=np.array([0,brow,(sk[:,2].max()+sk[:,2].min())/2]);ax=np.array([np.abs(sk[:,0]).max()+.007,top-brow+.009,(sk[:,2].max()-sk[:,2].min())/2+.009])
hd=lambda n:np.eye(len(BONES))[[BONES.index('head')]*n]
nu,nv=36,12;X=[];F=[]
for i in range(nv+1):
    t=i/nv*np.pi/2
    for j in range(nu):
        a=j/nu*2*np.pi;r=np.cos(t)**.8;y=np.sin(t)**.92;X.append(cx+ax*[r*np.sin(a),y,r*np.cos(a)])
for i in range(nv):
    for j in range(nu): F.append([i*nu+j,i*nu+(j+1)%nu,(i+1)*nu+(j+1)%nu,(i+1)*nu+j])
X=np.array(X);X[:,1]-=.012*((X[:,2]<cx[2])*np.clip((cx[2]-X[:,2])/ax[2],0,1))*(X[:,1]<brow+.03);add('cap',F,X,hd(len(X)))
X=[];F=[];m,k=20,7
for side in(0,1):
    for i in range(k+1):
        for j in range(m+1):
            a=(j/m-.5)*2*1.12;q=i/k;base=cx+ax*[np.sin(a)*1.0,0,np.cos(a)*1.0];L=.078*np.cos(a/1.12*np.pi/2)**.55
            X.append(base+[np.sin(a)*.012*q,.006-.2*q*.078-1.9*base[0]**2*(.35+.65*q)-side*.004,L*q])
o=(k+1)*(m+1)
for side in(0,1):
    for i in range(k):
        for j in range(m):
            f=[side*o+i*(m+1)+j,side*o+(i+1)*(m+1)+j,side*o+(i+1)*(m+1)+j+1,side*o+i*(m+1)+j+1];F.append(f if side==0 else f[::-1])
for j in range(m): F.append([k*(m+1)+j,o+k*(m+1)+j,o+k*(m+1)+j+1,k*(m+1)+j+1])
add('brim',F,X,hd(len(X)))
# glove: a padded leather mitt on the left hand, built round the hand's own directions
s='L';wr=JT['wristL'];d=JT['knuckleL']-wr;d/=np.linalg.norm(d);acr=JT['indexL']-JT['littleL'];acr-=d*(acr@d);acr/=np.linalg.norm(acr);pal=np.cross(d,acr);hand=P[np.unique(np.array(B))];hW=W[np.unique(np.array(B))];hh=hand[hW[:,BONES.index('handL')]>.9]
thumb=hh[np.argmax(hh@acr)];pal*=-np.sign(pal@(J('l-finger-3-4')-JT['knuckleL'])) or 1
pal=-pal
def blob(c,a1,a2,a3,r,n=16,mm=10):
    X=[];F=[]
    for i in range(mm+1):
        t=i/mm*np.pi
        for j in range(n):
            a=j/n*2*np.pi;X.append(c+a1*np.cos(t)*r[0]+(a2*np.cos(a)*r[1]+a3*np.sin(a)*r[2])*np.sin(t)**.75)
    for i in range(mm):
        for j in range(n): F.append([i*n+j,i*n+(j+1)%n,(i+1)*n+(j+1)%n,(i+1)*n+j])
    F=np.array(F);X=np.array(X);q=normals(F,X);
    if ((X-c)*q).sum()<0:F=F[:,::-1]
    w=np.eye(len(BONES))[[BONES.index('handL')]*len(X)];add('glove',F,X,w)
palm=wr+d*.085;blob(palm,d,acr,pal,(.095,.085,.034))
for k,(a,l) in enumerate(((.062,.075),(.024,.09),(-.016,.088),(-.055,.074))):
    di=d+acr*a*2.2+pal*.55;di/=np.linalg.norm(di);a2=acr-di*(acr@di);a2/=np.linalg.norm(a2);blob(wr+d*.165+acr*a+pal*.022,di,a2,np.cross(di,a2),(l,.025,.021),12,8)
di=acr*.75+d*.62+pal*.55;di/=np.linalg.norm(di);a2=d-di*(d@di);a2/=np.linalg.norm(a2);blob(wr+d*.075+acr*.092+pal*.03,di,a2,np.cross(di,a2),(.085,.03,.024),12,8)
di=acr*.45+d*.9+pal*.5;di/=np.linalg.norm(di);a2=acr-di*(acr@di);a2/=np.linalg.norm(a2);blob(wr+d*.15+acr*.108+pal*.045,di,a2,np.cross(di,a2),(.062,.034,.010),12,8)
JT['palmL']=pal;q=np.cross(JT['knuckleR']-JT['wristR'],JT['indexR']-JT['littleR']);JT['palmR']=pal*[-1,1,1]
# pack
cnt=0;pos=[];bi=[];bw=[];idx=[];groups=[];start=0;order=[]
for nm in dict.fromkeys(p[0] for p in parts):
    st=start
    for n,F,X,w in parts:
        if n!=nm: continue
        o=np.argsort(-w,1)[:,:4];ww=np.take_along_axis(w,o,1);ww/=ww.sum(1)[:,None];q=np.round(ww*255).astype(int);q[:,0]+=255-q.sum(1)
        pos.append(X);bi.append(o);bw.append(q);idx.append(F.reshape(-1)+cnt);cnt+=len(X);start+=F.size
    groups.append([nm,st,start-st])
pos=np.concatenate(pos);bi=np.concatenate(bi).astype('u1');bw=np.concatenate(bw).astype('u1');idx=np.concatenate(idx);assert cnt<65536
# weights are applied to body-space positions, stored in 0.1 mm
head=json.dumps(dict(vertices=cnt,indices=len(idx),bones=BONES,groups=groups,joints={k:[round(float(c),4) for c in v] for k,v in JT.items()}),separators=(',',':')).encode();head+=b' '*(-len(head)%4)
open(OUT,'wb').write(struct.pack('<I',len(head))+head+np.round(pos*1e4).astype('<i2').tobytes()+(b'\0\0' if cnt%2 else b'')+bi.tobytes()+bw.tobytes()+idx.astype('<u2').tobytes())
import os;print(cnt,len(idx)//3,os.path.getsize(OUT),groups)
