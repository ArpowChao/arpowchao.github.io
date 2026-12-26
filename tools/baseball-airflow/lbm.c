// D3Q19 lattice Boltzmann, regularised collision + Smagorinsky, ball as a partially saturated moving solid (Noble-Torczynski, B = solid fraction).
// Flow +x, up +z. Ball centre fixed. Smoke = massless particles released upstream in the vertical mid-plane.
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>
#include <omp.h>
#define Q 19
static const int C[Q][3]={{0,0,0},{1,0,0},{-1,0,0},{0,1,0},{0,-1,0},{0,0,1},{0,0,-1},{1,1,0},{-1,-1,0},{1,-1,0},{-1,1,0},{1,0,1},{-1,0,-1},{1,0,-1},{-1,0,1},{0,1,1},{0,-1,-1},{0,1,-1},{0,-1,1}};
static const int O[Q]={0,2,1,4,3,6,5,8,7,10,9,12,11,14,13,16,15,18,17};
static float W[Q];
static int NX,NY,NZ,PY,PZ; static size_t SX,SY,N;
#define ID(x,y,z) ((size_t)(x)*SX+(size_t)((y)+1)*SY+(size_t)((z)+1))
static float *F[2],*U[3],*R_;
static double arg(int c,char**v,const char*k,double d){for(int i=1;i<c-1;i++)if(!strcmp(v[i],k))return atof(v[i+1]);return d;}
static const char* sarg(int c,char**v,const char*k,const char*d){for(int i=1;i<c-1;i++)if(!strcmp(v[i],k))return v[i+1];return d;}
static inline float feq(int q,float r,float x,float y,float z){float cu=C[q][0]*x+C[q][1]*y+C[q][2]*z;return W[q]*r*(1+3*cu+4.5f*cu*cu-1.5f*(x*x+y*y+z*z));}
typedef struct{int x,y,z;float r,px,py,pz;}Shell;
#define NS 720
static float seam[NS][3];
int main(int c,char**v){
  double D=arg(c,v,"-D",40),Re=arg(c,v,"-Re",10000),S=arg(c,v,"-S",0),u0=arg(c,v,"-u",0.1),wy=arg(c,v,"-wy",1),wz=arg(c,v,"-wz",0),wx=arg(c,v,"-wx",0);
  double Ld=arg(c,v,"-L",7.5),Hd=arg(c,v,"-H",4.4),hs=arg(c,v,"-seam",0),cs=arg(c,v,"-cs",0.1),T0=arg(c,v,"-T0",8),T1=arg(c,v,"-T1",16);int two=(int)arg(c,v,"-two",0);
  double fps=arg(c,v,"-fpd",12);double Rew=arg(c,v,"-wm",0),hsm=arg(c,v,"-hs",2.5),dep=2.5,ksd=arg(c,v,"-ks",0),band=arg(c,v,"-band",3);float shf=arg(c,v,"-shift",0.5); const char*out=sarg(c,v,"-o","out");
  W[0]=1/3.f;for(int q=1;q<Q;q++)W[q]=q<7?1/18.f:1/36.f;
  NX=(int)(Ld*D);NY=NZ=((int)(Hd*D)+15)/16*16;SY=NZ+2;SX=(size_t)(NY+2)*SY;N=(size_t)NX*SX;
  for(int k=0;k<2;k++)F[k]=aligned_alloc(64,((N*Q*4)+63)/64*64);for(int k=0;k<3;k++)U[k]=aligned_alloc(64,(N*4+63)/64*64);R_=aligned_alloc(64,(N*4+63)/64*64);
  float rad=D/2,cx=2.2*D+.37f,cy=(NY-1)*.5f,cz=(NZ-1)*.5f;
  double nu=u0*D/Re,nuw=Rew>0?u0*D/Rew:0,z0r=ksd*D/30;float tau0=3*nu+.5;double om=2*S*u0/D;double wn=sqrt(wx*wx+wy*wy+wz*wz);if(wn>0){wx/=wn;wy/=wn;wz/=wn;}
  // seam curve in the body frame. axis e3 = spin axis
  double e3[3]={wx,wy,wz},ref[3]={1,0,0};if(fabs(wx)>.9){ref[0]=0;ref[1]=1;}
  double e1[3]={ref[1]*e3[2]-ref[2]*e3[1],ref[2]*e3[0]-ref[0]*e3[2],ref[0]*e3[1]-ref[1]*e3[0]};double n1=sqrt(e1[0]*e1[0]+e1[1]*e1[1]+e1[2]*e1[2]);for(int i=0;i<3;i++)e1[i]/=n1;
  double e2[3]={e3[1]*e1[2]-e3[2]*e1[1],e3[2]*e1[0]-e3[0]*e1[2],e3[0]*e1[1]-e3[1]*e1[0]};
  // seam: x=a cos t+b cos3t, y=a sin t-b sin3t, z=c sin2t (a+b=1), four-seam: z axis = spin axis? choose axis so that 4 seams pass per turn
  for(int i=0;i<NS;i++){double t=2*M_PI*i/NS,b=.25,a=.75,x=a*cos(t)+b*cos(3*t),y=a*sin(t)-b*sin(3*t),z=2*sqrt(a*b)*sin(2*t),m=sqrt(x*x+y*y+z*z);x/=m;y/=m;z/=m;
    double p,q,r;if(two){p=y;q=z;r=x;}else{p=x;q=y;r=z;} seam[i][0]=p;seam[i][1]=q;seam[i][2]=r;}
  // distance-to-seam map over the unit sphere (longitude about spin axis, cos latitude)
  enum{NA=720,NB=361};static float sd[NB][NA];
  #pragma omp parallel for
  for(int j=0;j<NB;j++)for(int i=0;i<NA;i++){double z=-1+2.0*j/(NB-1),s=sqrt(fmax(0,1-z*z)),a=2*M_PI*i/NA,x=s*cos(a),y=s*sin(a),b=-2;for(int k=0;k<NS;k++){double d=x*seam[k][0]+y*seam[k][1]+z*seam[k][2];if(d>b)b=d;}sd[j][i]=acos(fmin(1,b))*rad;}
  int mx=(int)(rad*(1+hs)+3+(Rew>0?band:0));Shell*sh=malloc(sizeof(Shell)*8*(mx+1)*(mx+1)*(mx+1));int ns=0;
  for(int x=(int)cx-mx;x<=(int)cx+mx+1;x++)for(int y=(int)cy-mx;y<=(int)cy+mx+1;y++)for(int z=(int)cz-mx;z<=(int)cz+mx+1;z++){float a=x-cx,b=y-cy,d=z-cz,r=sqrtf(a*a+b*b+d*d);if(r<rad*(1+hs)+1.0f+(Rew>0?band:0))sh[ns++]=(Shell){x,y,z,r,a,b,d};}
  float*sv=calloc(ns,12);char*hit=calloc(ns,1);float*NT=calloc(N,4);
  #pragma omp parallel for
  for(int x=0;x<NX;x++)for(size_t i=x*SX;i<(x+1)*SX;i++){float p=1e-3f*u0*sinf(i*12.9898f);for(int q=0;q<Q;q++)F[0][q*N+i]=F[1][q*N+i]=feq(q,1,u0,p,-p);U[0][i]=u0;U[1][i]=U[2][i]=0;R_[i]=1;}
  double Tstep=D/u0;int nst=(int)(T1*Tstep),every=(int)(Tstep/fps);
  fprintf(stderr,"grid %dx%dx%d = %.1fM cells, D=%.0f, blockage %.1f%%, tau0=%.5f, steps %d, S=%.3f\n",NX,NY,NZ,N/1e6,D,100*M_PI*rad*rad/((double)NY*NZ),tau0,nst,S);
  // smoke
  int NL=(int)arg(c,v,"-lines",0),per=(int)arg(c,v,"-per",2);size_t cap=NL?(size_t)NL*per*(size_t)(1.6*NX/u0/2+10):0,np=0;float*P=malloc(cap*16+16);unsigned rs=7;
  int IW=960,IH=540;float*img=malloc(IW*IH*4);char fn[300];FILE*fv=NULL;if(NL){sprintf(fn,"%s.smoke",out);fv=fopen(fn,"wb");}
  double*M[4];for(int k=0;k<4;k++)M[k]=calloc(N,8);long nm=0;
  double sF[3]={0,0,0};long nF=0;sprintf(fn,"%s.csv",out);FILE*fc=fopen(fn,"w");double t0=omp_get_wtime();
  float cs18=18*cs*cs*1.41421356f;
  for(int s=1;s<=nst;s++){
    float*f=F[(s+1)&1],*g=F[s&1];double ph=om*s,cp=cos(ph),sp=sin(ph);
    // periodic ghosts in y,z
    #pragma omp parallel for
    for(int x=0;x<NX;x++)for(int q=1;q<Q;q++){float*h=f+q*N+x*SX;
      for(int y=0;y<NY+2;y++){h[y*SY]=h[y*SY+NZ];h[y*SY+NZ+1]=h[y*SY+1];}
      memcpy(h,h+NY*SY,SY*4);memcpy(h+(NY+1)*SY,h+SY,SY*4);}
    #pragma omp parallel for schedule(static)
    for(int x=1;x<NX-1;x++){
      float spg=x>NX*.88f?(x-NX*.88f)/(NX*.12f):0;float tb=tau0+.12f*spg*spg;
      for(int y=0;y<NY;y++){size_t b=ID(x,y,0);const float*fp[Q];float*gp[Q];
        for(int q=0;q<Q;q++){fp[q]=f+q*N+b-(long)(C[q][0]*(long)SX+C[q][1]*(long)SY+C[q][2]);gp[q]=g+q*N+b;}
        float*rx=R_+b,*ux=U[0]+b,*uy=U[1]+b,*uz=U[2]+b,*nt=NT+b;
        #pragma omp simd
        for(int z=0;z<NZ;z++){
          float f0=fp[0][z],f1=fp[1][z],f2=fp[2][z],f3=fp[3][z],f4=fp[4][z],f5=fp[5][z],f6=fp[6][z],f7=fp[7][z],f8=fp[8][z],f9=fp[9][z],f10=fp[10][z],f11=fp[11][z],f12=fp[12][z],f13=fp[13][z],f14=fp[14][z],f15=fp[15][z],f16=fp[16][z],f17=fp[17][z],f18=fp[18][z];
          float r=f0+f1+f2+f3+f4+f5+f6+f7+f8+f9+f10+f11+f12+f13+f14+f15+f16+f17+f18,ir=1/r;
          float X=(f1-f2+f7-f8+f9-f10+f11-f12+f13-f14)*ir,Y=(f3-f4+f7-f8-f9+f10+f15-f16+f17-f18)*ir,Z=(f5-f6+f11-f12-f13+f14+f15-f16-f17+f18)*ir;
          rx[z]=r;ux[z]=X;uy[z]=Y;uz[z]=Z;
          float xx=f1+f2+f7+f8+f9+f10+f11+f12+f13+f14-r*(X*X+1/3.f),yy=f3+f4+f7+f8+f9+f10+f15+f16+f17+f18-r*(Y*Y+1/3.f),zz=f5+f6+f11+f12+f13+f14+f15+f16+f17+f18-r*(Z*Z+1/3.f);
          float xy=f7+f8-f9-f10-r*X*Y,xz=f11+f12-f13-f14-r*X*Z,yz=f15+f16-f17-f18-r*Y*Z;
          float qm=sqrtf(xx*xx+yy*yy+zz*zz+2*(xy*xy+xz*xz+yz*yz));
          float u2x=X*X+Y*Y+Z*Z-.048f,te=.5f*(tb+sqrtf(tb*tb+cs18*qm*ir))+(u2x>0?6*u2x:0)+3*nt[z],k=(1-1/te)*4.5f,tr=(xx+yy+zz)/3,u2=1-1.5f*(X*X+Y*Y+Z*Z);
          gp[0][z]=r*u2/3-k*tr/3;
          // third-order terms (recursive regularisation; D3Q19 form of Jacob, Malaspinas & Sagaut 2018)
          float k1=1-1/te,Axxy=r*X*X*Y+k1*(2*X*xy+Y*xx),Axyy=r*X*Y*Y+k1*(2*Y*xy+X*yy),Axxz=r*X*X*Z+k1*(2*X*xz+Z*xx),Axzz=r*X*Z*Z+k1*(2*Z*xz+X*zz),Ayyz=r*Y*Y*Z+k1*(2*Y*yz+Z*yy),Ayzz=r*Y*Z*Z+k1*(2*Z*yz+Y*zz);
          #define P2(a,b,cu,pi,w,t3) {float e=w*r*(u2+4.5f*(cu)*(cu)),o=w*(r*3*(cu)+9*(t3)),n=w*k*((pi)-tr);gp[a][z]=e+o+n;gp[b][z]=e-o+n;}
          P2(1,2,X,xx,(1/18.f),-(Axyy+Axzz)) P2(3,4,Y,yy,(1/18.f),-(Axxy+Ayzz)) P2(5,6,Z,zz,(1/18.f),-(Axxz+Ayyz))
          P2(7,8,X+Y,xx+yy+2*xy,(1/36.f),Axxy+Axyy) P2(9,10,X-Y,xx+yy-2*xy,(1/36.f),Axyy-Axxy) P2(11,12,X+Z,xx+zz+2*xz,(1/36.f),Axzz+Axxz) P2(13,14,X-Z,xx+zz-2*xz,(1/36.f),Axzz-Axxz) P2(15,16,Y+Z,yy+zz+2*yz,(1/36.f),Ayzz+Ayyz) P2(17,18,Y-Z,yy+zz-2*yz,(1/36.f),Ayzz-Ayyz)
        }}}
    // ball
    double fx=0,fy=0,fz=0;
    #pragma omp parallel for reduction(+:fx,fy,fz) schedule(static,256)
    for(int i=0;i<ns;i++){Shell*h=sh+i;float rr=h->r,top=rad;
      if(hs>0&&rr>rad-1.5f){double a=h->px/rr,b=h->py/rr,d=h->pz/rr,p=a*e1[0]+b*e1[1]+d*e1[2],q=a*e2[0]+b*e2[1]+d*e2[2],w=a*e3[0]+b*e3[1]+d*e3[2];
        double p2=p*cp+q*sp,q2=-p*sp+q*cp,an=atan2(q2,p2);if(an<0)an+=2*M_PI;float ds=sd[(int)((w+1)*.5*(NB-1)+.5)][((int)(an/(2*M_PI)*NA+.5))%NA];float wd=.09f*rad;top=rad*(1+hs*expf(-ds*ds/(2*wd*wd)));}
      hit[i]=0;size_t id=ID(h->x,h->y,h->z);float e=top-rr+.5f-shf;if(e<=0&&!(Rew>0))continue;/* fully solid cells carry no stress: otherwise a hidden oscillation grows inside the ball */
      float vx=om*(wy*h->pz-wz*h->py),vy=om*(wz*h->px-wx*h->pz),vz=om*(wx*h->py-wy*h->px);
      if(Rew>0&&top-rr<dep){float a=h->px/rr,b=h->py/rr,d=h->pz/rr,R1=top+hsm,qx=cx+a*R1,qy=cy+b*R1,qz=cz+d*R1;int i0=(int)qx,j0=(int)qy,k0=(int)qz;float t=qx-i0,uu=qy-j0,w=qz-k0,ve[3];size_t jd=ID(i0,j0,k0);
        for(int k=0;k<3;k++){float*V=U[k];ve[k]=(1-t)*((1-uu)*((1-w)*V[jd]+w*V[jd+1])+uu*((1-w)*V[jd+SY]+w*V[jd+SY+1]))+t*((1-uu)*((1-w)*V[jd+SX]+w*V[jd+SX+1])+uu*((1-w)*V[jd+SX+SY]+w*V[jd+SX+SY+1]));}
        float R0=top/rr;float bx=vx*R0,by=vy*R0,bz=vz*R0,dx=ve[0]-bx,dy=ve[1]-by,dz=ve[2]-bz,dn=dx*a+dy*b+dz*d;dx-=dn*a;dy-=dn*b;dz-=dn*d;float ut=sqrtf(dx*dx+dy*dy+dz*dz)+1e-9f,us=.05f*ut;
        for(int it=0;it<12;it++){float zz=nuw/(8.1f*us)+z0r;us=.5f*(us+ut/(2.44f*logf(1+hsm/zz)));}
        float y=rr-top,tp=1-y/band;NT[id]=tp>0?.41f*us*(y>.5f?y:.5f)*(tp<1?tp:1):0;
        float ug=y>.5f?ut-2.44f*us*logf(hsm/y):ut-2.44f*us*logf(hsm/.5f)+(y-.5f)*4.88f*us;if(ug<0)ug=0;
        vx+=dx*ug/ut;vy+=dy*ug/ut;vz+=dz*ug/ut;}
      if(e<=0)continue;if(e>1)e=1;
      float in[Q];for(int q=0;q<Q;q++)in[q]=f[q*N+id-(long)(C[q][0]*(long)SX+C[q][1]*(long)SY+C[q][2])];
      float X=U[0][id],Y=U[1][id],Z=U[2][id],r=R_[id];
      for(int q=0;q<Q;q++){float so=feq(q,r,vx,vy,vz)+(e<1?in[O[q]]-feq(O[q],r,X,Y,Z):0),d=e*(so-in[q]);g[q*N+id]=(1-e)*g[q*N+id]+e*so;fx-=d*C[q][0];fy-=d*C[q][1];fz-=d*C[q][2];}
      if(e>.5f){sv[3*i]=vx;sv[3*i+1]=vy;sv[3*i+2]=vz;hit[i]=1;}
    }
    for(int i=0;i<ns;i++)if(hit[i]){size_t id=ID(sh[i].x,sh[i].y,sh[i].z);for(int k=0;k<3;k++)U[k][id]=sv[3*i+k];}
    for(int q=0;q<Q;q++){float w=feq(q,1,u0,0,0);float*a=g+q*N;for(size_t i=0;i<SX;i++)a[i]=w;memcpy(a+(size_t)(NX-1)*SX,a+(size_t)(NX-2)*SX,SX*4);}
    double dp=.5*u0*u0*M_PI*rad*rad,T=s/Tstep;fx/=dp;fy/=dp;fz/=dp;
    if(s%20==0)fprintf(fc,"%.4f,%.5f,%.5f,%.5f\n",T,fx,fy,fz);
    if(s>50&&!(fx<100&&fx>-100)){fprintf(stderr,"diverged at %d\n",s);return 1;}
    if(T>T0){sF[0]+=fx;sF[1]+=fy;sF[2]+=fz;nF++;if(s%16==0){nm++;
      #pragma omp parallel for
      for(size_t i=0;i<N;i++){M[0][i]+=U[0][i];M[1][i]+=U[1][i];M[2][i]+=U[2][i];}}}
    if(NL&&T>T0-6&&s%2==0){ // particles, step 2
      for(int l=0;l<NL;l++)for(int k=0;k<per&&np<cap;k++){rs=rs*1664525u+1013904223u;float j1=(rs>>8)/16777216.f-.5f;rs=rs*1664525u+1013904223u;float j2=(rs>>8)/16777216.f-.5f;rs=rs*1664525u+1013904223u;float j3=(rs>>8)/16777216.f;
        float*p=P+4*np++;p[0]=.55f*D+2*u0*j3;p[1]=cy+j1*.05f*D;p[2]=cz+((l+.5f)/NL-.5f)*2.5f*D+j2*.012f*D;p[3]=l;}
      #pragma omp parallel for
      for(size_t i=0;i<np;i++){float*p=P+4*i,q[3]={p[0],p[1],p[2]},ve[3];
        for(int it=0;it<2;it++){int a=(int)q[0],b=(int)q[1],d=(int)q[2];if(a<0||a>NX-3||b<0||b>NY-2||d<0||d>NZ-2){p[0]=1e9;break;}float t=q[0]-a,uu=q[1]-b,w=q[2]-d;size_t id=ID(a,b,d);
          for(int k=0;k<3;k++){float*V=U[k];
            ve[k]=(1-t)*((1-uu)*((1-w)*V[id]+w*V[id+1])+uu*((1-w)*V[id+SY]+w*V[id+SY+1]))+t*((1-uu)*((1-w)*V[id+SX]+w*V[id+SX+1])+uu*((1-w)*V[id+SX+SY]+w*V[id+SX+SY+1]));}
          float m=it?2:1;for(int k=0;k<3;k++)q[k]=p[k]+m*ve[k];}
        if(p[0]<1e8){p[0]=q[0];p[1]=q[1];p[2]=q[2];}}
      if(s%64==0){size_t j=0;for(size_t i=0;i<np;i++)if(P[4*i]<6.6f*D){if(i!=j)memcpy(P+4*j,P+4*i,16);j++;}np=j;}
    }
    if(NL&&T>T0&&s%every==0){memset(img,0,IW*IH*4);float sc=IW/(5.0f*D),x0=1.0f*D;
      for(size_t i=0;i<np;i++){float a=(P[4*i]-x0)*sc,b=IH*.5f-(P[4*i+2]-cz)*sc;int ia=(int)floorf(a),ib=(int)floorf(b);if(ia<0||ia>IW-2||ib<0||ib>IH-2)continue;float t=a-ia,w=b-ib;img[ib*IW+ia]+=(1-t)*(1-w);img[ib*IW+ia+1]+=t*(1-w);img[(ib+1)*IW+ia]+=(1-t)*w;img[(ib+1)*IW+ia+1]+=t*w;}
      float hd[4]={(float)ph,(float)T,(float)fx,(float)fz};fwrite(hd,4,4,fv);static unsigned char o8[960*540];for(int i=0;i<IW*IH;i++){float a=img[i]*32;o8[i]=a>255?255:a;}fwrite(o8,1,IW*IH,fv);}
    if(s%500==0){for(int k=0;k<4;k++){int x=(int)((.3+.35*k)*D);double a=0,b=0,m=0;for(int y=0;y<NY;y++)for(int z=0;z<NZ;z++){size_t i=ID(x,y,z);a+=(U[0][i]-u0)*(U[0][i]-u0);b+=U[1][i]*U[1][i]+U[2][i]*U[2][i];m+=R_[i]-1;}double n=(double)NY*NZ;fprintf(stderr,"  x=%.2fD rms u' %.4f vw %.4f drho %.5f",x/D,sqrt(a/n)/u0,sqrt(b/n)/u0,m/n);}fprintf(stderr,"\n");}
    if(s%1000==0||s==nst){fprintf(stderr,"%d T=%.1f CD %.3f CY %.3f CZ %.3f np %zu %.0f MLUPS\n",s,T,fx,fy,fz,np,(double)N*s/(omp_get_wtime()-t0)/1e6);fflush(fc);}
  }
  printf("%s D=%.0f Re=%.0f S=%.2f seam=%.3f cs=%.2f: CD %.3f CY %.3f CZ %.3f\n",out,D,Re,S,hs,cs,sF[0]/nF,sF[1]/nF,sF[2]/nF);
  if(arg(c,v,"-mean",0)>0){sprintf(fn,"%s.mean",out);FILE*fm=fopen(fn,"wb");int hh[4]={NX,NY,NZ,0};float h2[5]={cx,cy,cz,rad,u0};fwrite(hh,4,4,fm);fwrite(h2,4,5,fm);
    for(int k=0;k<3;k++)for(int x=0;x<NX;x++)for(int y=0;y<NY;y++)for(int z=0;z<NZ;z++){float a=M[k][ID(x,y,z)]/nm/u0;fwrite(&a,4,1,fm);}fclose(fm);}
  return 0;}
