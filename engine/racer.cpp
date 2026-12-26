// Nightshift's deterministic simulation kernel. Freestanding C++17, shared
// byte-for-byte between the browser and the authoritative Node process.
// No heap or WASI dependency. Each call runs synchronously to completion.
#define API(name) extern "C" __attribute__((export_name(#name)))
#define MATH(name) extern "C" __attribute__((import_module("math"), import_name(#name)))
MATH(sin) double sine(double);
MATH(cos) double cosine(double);
MATH(atan2) double angle(double,double);

namespace {
using Real = double;
constexpr Real step = 1.0/60.0;
constexpr Real edge = 9.45;
constexpr int gates = 4, laps = 3;
enum Key { throttle = 1, brake = 2, left = 4, right = 8, drift = 16 };
inline Real abs(Real x) { return __builtin_fabs(x); }
inline Real sign(Real x) { return (x>0)-(x<0); }
inline Real min(Real a,Real b) { return a<b?a:b; }
inline Real max(Real a,Real b) { return a>b?a:b; }
inline Real clamp(Real v,Real a,Real b) { return max(a,min(b,v)); }
inline Real mix(Real a,Real b,Real t) { return a+(b-a)*t; }
inline Real wrap(Real a,Real n) { return a-__builtin_floor(a/n)*n; }
inline Real delta(Real a,Real b) { return angle(sine(a-b),cosine(a-b)); }
inline double length(Real x,Real y) { return __builtin_sqrt(x*x+y*y); }

struct Point { Real x,y,z,yaw,slope,s,bend; };
constexpr Real knots[][3]={
  {0,0,0},{0,0,-126},{38,3,-215},{147,8,-249},{265,10,-216},
  {329,7,-126},{439,3,-95},{540,1,-156},{643,1,-136},
  {684,0,-44},{615,0,45},{510,2,76},{479,5,170},
  {552,9,262},{513,11,351},{378,8,375},{263,4,335},
  {213,0,229},{124,0,194},{36,0,153}
};
constexpr int count=sizeof(knots)/sizeof(knots[0]), splits=160, total=count*splits;
Point spline[total+1], samples[4096], output;
Real circuit, stride;
int points;

void interpolate(const Point& a,const Point& b,Real t,Point& p) {
  p.x=mix(a.x,b.x,t);p.y=mix(a.y,b.y,t);p.z=mix(a.z,b.z,t);
  p.yaw=a.yaw+delta(b.yaw,a.yaw)*t;
  p.slope=mix(a.slope,b.slope,t);
}

Real curvature(Real s) {
  int i=int(wrap(s,circuit)/stride);
  return samples[i%points].bend;
}
Real gap(Real a,Real b) { return wrap(a-b+circuit*.5,circuit)-circuit*.5; }
struct Car {
  Real s,x,v,lateral,steer,slip,charge,drifting,driftBoost,boost,spin,stun,wall;
  Real wreck,finish,disconnected,invincible,hp,shield,botTarget,index;
  Real checkpoint,lapStart,lastLap,best;
};
struct Shot {Real s,x,dir,v,angle,age,ttl,target;};
Car cars[8];
Shot shot;
Real cameraRig[12];
constexpr Real lanes[]={-8.05,-2.68,2.68,8.05};
bool intangible(const Car& c) {return c.wreck || c.finish || c.invincible || c.disconnected;}
}

API(buffer) Car* carBuffer() {return cars;}
API(shotBuffer) Shot* projectileBuffer() {return &shot;}
API(carStride) int carStride() {return sizeof(Car)/sizeof(Real);}
API(frameBuffer) Point* frameBuffer() {return &output;}
API(cameraBuffer) Real* cameraBuffer() {return cameraRig;}

// Arc-length reparameterization gives the same travelled distance through
// hairpins and straights. The lookup table also drives the minimap and terrain.
API(initTrack) Real initTrack() {
  Real metres=0;
  for (int i=0;i<total;i++) {
    const int k=i/splits;
    const Real t=Real(i%splits)/splits;
    const auto coord=[&](int axis) {
      const Real a=knots[(k+count-1)%count][axis], b=knots[k][axis],
                 c=knots[(k+1)%count][axis], d=knots[(k+2)%count][axis];
      return b+.5*t*(c-a+t*(2*a-5*b+4*c-d+t*(3*b-a-3*c+d)));
    };
    auto& p=spline[i];
    p.x=coord(0);p.y=coord(1);p.z=coord(2);
    if (i) metres+=length(p.x-spline[i-1].x,p.z-spline[i-1].z);
    p.s=metres;
  }
  circuit=metres+length(spline[total-1].x,spline[total-1].z);
  for(int i=0;i<total;i++) {
    const auto &a=spline[(i+total-1)%total], &b=spline[(i+1)%total];
    spline[i].yaw=angle(b.x-a.x,a.z-b.z);
    spline[i].slope=angle(b.y-a.y,length(b.x-a.x,b.z-a.z));
  }
  spline[total]=spline[0];spline[total].s=circuit;
  points=int(__builtin_ceil(circuit));stride=circuit/points;
  for (int i=0,j=0;i<points;i++) {
    const Real s=i*stride;
    while (spline[j+1].s<s) j++;
    interpolate(spline[j],spline[j+1],(s-spline[j].s)/(spline[j+1].s-spline[j].s),samples[i]);
  }
  for (int i=0;i<points;i++) {
    samples[i].bend=delta(samples[(i+7)%points].yaw,samples[(i+points-7)%points].yaw)/(14*stride);
  }
  return circuit;
}
API(bend) Real bend(Real s) {return curvature(s);}
API(frame) void getFrame(Real s,Real offset) {
  const Real u=wrap(s,circuit)/stride;
  const int i=int(u);
  interpolate(samples[i%points],samples[(i+1)%points],u-i,output);
  output.x+=offset*cosine(output.yaw);output.z+=offset*sine(output.yaw);
}

// Frenet-space handling. Reduce rear grip during a drift, integrate lateral
// inertia independently of chassis yaw and release stored energy on exit.
API(drive) void drive(int key,Real dt) {
  Car& c=cars[0];
  c.wall=max(0,c.wall-dt);c.boost=max(0,c.boost-dt);c.driftBoost=max(0,c.driftBoost-dt);
  c.stun=max(0,c.stun-dt);c.spin=max(0,c.spin-dt);
  if (c.wreck || c.finish || c.disconnected) return;
  if (c.stun>0) key=0;
  const int turn=!!(key&right)-!!(key&left);
  c.steer=mix(c.steer,turn,min(1,dt*(turn?7.8:10.2)));
  const Real speed=abs(c.v),curve=curvature(c.s+4);
  const bool sliding=(key&drift) && speed>15 && (abs(c.steer)>.13 || (c.drifting && abs(curve)>.002));
  if (sliding) c.charge=min(2,c.charge+dt);
  else if(c.drifting) {
    if (c.charge>.32 && !c.stun) {
      c.driftBoost=.32+c.charge*.32;
      c.v+=min(6,c.charge*4);
    }
    c.charge=0;
  }
  c.drifting=sliding;
  const Real limit=c.boost?105:c.driftBoost?85:74;
  const Real drag=4.5+.00095*c.v*c.v;
  if (key&brake) c.v=max(-15,c.v-dt*(c.v>0?39:11));
  else if (c.boost || c.driftBoost || (key&throttle)) {
    if (c.v<limit) c.v=min(limit,c.v+dt*(c.boost?53:c.driftBoost?33:24-drag-(sliding?4:0)));
    else c.v=max(limit,c.v-dt*19);
  } else c.v=sign(c.v)*max(0,speed-drag*dt);
  if (c.v>0 && !c.boost) c.v-=min(c.v,dt*abs(c.steer)*(sliding?2:4));
  const Real outward=curve*c.v*c.v*(sliding?.29:.48);
  const Real grip=sliding?2.65:4.55;
  const Real authority=(sliding?17:15.5)*min(1,speed/23);
  const Real target=c.steer*authority*sign(c.v)-outward/grip;
  c.lateral=mix(c.lateral,target,min(1,grip*dt));
  const Real angle=c.steer*(sliding?.51:.16)*min(1,speed/16)+c.lateral*.006;
  c.slip=mix(c.slip,angle,min(1,dt*(sliding?6:9)));
  c.x+=c.lateral*dt;
  if(abs(c.x)>edge) {
    const Real side=sign(c.x);
    c.x=side*edge;
    if (!c.wall && speed>4) c.v*=.84;
    c.lateral=-side*(2.7+min(4,abs(c.lateral)*.28));
    c.wall=.23;c.v*=1-.55*dt;
  }
  c.s=max(-42,c.s+c.v*dt*(1-(sliding?.038:.021)*abs(c.steer))/(1-clamp(c.x*curve,-.16,.16)));
}

API(contact) int contact() {
  Car &a=cars[0], &b=cars[1];
  if (intangible(a) || intangible(b)) return 0;
  const Real dz=gap(a.s,b.s),dx=a.x-b.x;
  if(abs(dz)>=4.55 || abs(dx)>=2.18) return 0;
  const Real side=dx?sign(dx):a.index>b.index?1:-1;
  const Real force=2.18-abs(dx);
  if(abs(dz)>3.4 && force>.6) {
    Car &front=dz>0?a:b, &rear=dz>0?b:a;
    const Real approach=max(0,rear.v-front.v);
    rear.v-=approach*.68;front.v+=approach*.43;
    rear.s-=.42*(4.55-abs(dz));front.s+=.42*(4.55-abs(dz));
    a.lateral+=side*.9;b.lateral-=side*.9;
  } else {
    const Real push=side*(force*.5+.005);
    a.x=clamp(a.x+push,-edge,edge);b.x=clamp(b.x-push,-edge,edge);
    const Real hit=max(0,-side*(a.lateral-b.lateral));
    a.lateral+=side*(hit*.55+1.4);b.lateral-=side*(hit*.55+1.4);
  }
  return 1;
}

API(chooseLane) void chooseLane(int i,int n,int row,int ready) {
  Car &c=cars[i];
  Real best=-1e9;
  for(int lane=0;lane<4;lane++) {
    const Real x=lanes[lane];
    Real score=sine(i*6.9+row*2.4+lane*2.1)*2-abs(c.x-x)*.16;
    if (ready&(1<<lane)) score+=2.6;
    for(int j=0;j<n;j++) {
      if(j==i) continue;
      const Real d=gap(cars[j].s,c.s);
      if(d>0 && d<23 && abs(cars[j].x-x)<2.6) score-=4;
    }
    if(score>best) {best=score;c.botTarget=x;}
  }
}
API(botInput) int botInput(int i,Real leader) {
  const Car& c=cars[i];
  const Real curve=curvature(c.s+12),future=abs(curvature(c.s+38));
  const Real aim=c.botTarget+curve*c.v*c.v*.09-c.x-c.lateral*.23-c.steer*1.3;
  const Real pace=58+(i*7)%11-min(12,future*500)+clamp((leader-c.s)*.024,-3,9);
  int keys=c.v<pace?throttle:0;
  if(abs(aim)>.64) keys|=aim>0?right:left;
  if(abs(curve)>.011 && abs(aim)>1.3) keys|=drift;
  return keys;
}

// Return 1 for a checkpoint, 2 for a lap, 3 for the finish.
API(checkpoint) int checkpoint(Real time) {
  Car& c=cars[0];
  const Real next=(c.checkpoint+1)*circuit/gates;
  if(c.s<next) return 0;
  c.checkpoint++;
  if(int(c.checkpoint)%gates) return 1;
  const Real crossing=time-clamp((c.s-next)/max(1,c.v),0,step);
  c.lastLap=crossing-c.lapStart;c.lapStart=crossing;
  if(!c.best || c.lastLap<c.best) c.best=c.lastLap;
  if(c.checkpoint<gates*laps) return 2;
  c.finish=crossing;
  c.v=c.lateral=c.slip=c.shield=c.boost=c.spin=0;
  return 3;
}

// Effect codes follow the order in powers.js. The host owns inventory and
// converts kernel result codes into sound, explosion and hit-feed events.
API(impact) int impact(int type,Real amount,Real side) {
  Car& c=cars[0];
  if(intangible(c)) return 0;
  if(c.shield) return 1;
  c.hp=max(0,c.hp-amount);
  const bool weak=type==2;
  c.v*=weak?.91:.64;c.boost=c.driftBoost=c.charge=0;
  c.stun=weak?.095:.39;c.spin=weak?.18:.61;
  c.lateral=side*(type==5?46:weak?5:14);
  if(c.hp) return 2;
  c.wreck=1.65;
  c.v=c.lateral=c.slip=c.spin=c.stun=c.drifting=0;
  return 3;
}
API(lockTarget) int lockTarget(int owner,int dir,int n) {
  Real nearest=260;int result=-1;
  for(int i=0;i<n;i++) {
    if(i==owner || intangible(cars[i])) continue;
    const Real dist=gap(cars[i].s,cars[owner].s)*dir;
    if(dist>1 && dist<nearest) {nearest=dist;result=i;}
  }
  return result;
}

// Advance a pooled projectile. -2 = retire, -1 = flying, >=0 = victim index.
API(advanceShot) int advanceShot(int type,int owner,int n,Real dt) {
  Shot& p=shot;
  p.age+=dt;
  if(p.age>p.ttl) return -2;
  if(type==0 && p.target>=0 && p.target<n) {
    const Car& c=cars[int(p.target)];
    const Real d=gap(c.s,p.s);
    if(c.wreck || c.finish || c.disconnected || d*p.dir < -3) p.target=-1;
    else {
      const Real reach=dt*(12+24/(1+abs(d)*.08));
      p.x+=clamp(c.x-p.x,-reach,reach);
      if(p.age<.48 && d*p.dir<30) p.v=max(-85,p.dir*c.v+max(0,d*p.dir-6)*2);
      else p.v=p.dir==1?126:94;
    }
  }
  const Real dist=p.v*p.dir*dt;
  if(type==2) {p.angle-=curvature(p.s)*dist;p.x+=sine(p.angle)*dist;}
  p.s+=dist*cosine(p.angle);
  if(abs(p.x)>11) return -2;
  if((type==3 && p.age<.35) || (type==0 && p.target>=0 && p.age<.43)) return -1;
  for(int i=0;i<n;i++) {
    const Car& c=cars[i];
    if(i==owner || intangible(c)) continue;
    if(abs(gap(c.s,p.s))<=3.3 && abs(c.x-p.x)<=(type==2?1.58:2.55)) return i;
  }
  return -1;
}

// Chase rig and rigid-body render pose. Sample ahead of the car on the
// centreline to lead corners; keep the horizon stable during a wreck spin.
API(chase) void chase(Real time,Real speed,Real shake,Real randX,Real randY) {
  const Car& c=cars[0];
  const Real boost=c.boost?1:c.driftBoost?.46:0;
  const Real follow=7.08+speed*.42+boost*.25+(c.wreck?1.25:0);
  getFrame(c.s,c.x);
  const Real dx=cosine(output.yaw), dz=sine(output.yaw);
  const Real turn=c.steer*(c.drifting?.82:.31);
  const Real offset=-turn+shake*randX;
  const Real height=2.34+speed*.4+shake*randY+sine(time*32)*speed*.008;
  getFrame(c.s-follow,c.x*.957);
  cameraRig[0]=output.x+dx*offset;cameraRig[1]=output.y+height;cameraRig[2]=output.z+dz*offset;
  getFrame(c.s+12,c.x*.92);
  cameraRig[3]=output.x+turn*dx;cameraRig[4]=output.y+.045;cameraRig[5]=output.z+turn*dz;
  cameraRig[6]=c.steer*(c.drifting?.052:.017);
  cameraRig[7]=55+speed*7.4+boost*9.7;
}

API(chassis) void chassis(Real t,int keys) {
  const Car& c=cars[0];
  constexpr Real pi=3.141592653589793;
  const Real spin=c.spin>.18?2*pi*clamp((c.spin-.18)/.43,0,1):sine(c.spin/.18*pi)*.15;
  cameraRig[8]=-c.slip-spin;
  cameraRig[9]=c.steer*(c.drifting?.049:.024)+sine(t*16)*.0012;
  cameraRig[10]=((keys&brake)?-.021:c.boost?.017:0)+sine(t*10)*.0017;
  cameraRig[11]=-c.steer*(c.drifting?-.17:.265);
}

// Structure-of-arrays pool shared directly with WebGL BufferAttributes. No
// per-frame heap allocation or bridge copies for exhaust, sparks or shrapnel.
namespace {
constexpr int maxParticles=2600;
struct ParticlePool {
  float position[maxParticles*3],velocity[maxParticles*3],color[maxParticles*3];
  float size[maxParticles],life[maxParticles],gravity[maxParticles];
} particles;
}
API(particlePool) float* particlePool() {return particles.position;}
API(particleCapacity) int particleCapacity() {return maxParticles;}
API(stepParticles) int stepParticles(int live,float dt) {
  if(live<0 || live>maxParticles) return 0;
  ParticlePool& pool=particles;
  for(int i=0;i<live;i++) {
    const int j=i*3;
    pool.life[i]-=dt;
    if(pool.life[i]<=0) {
      const int tail=--live;
      for(int axis=0;axis<3;axis++) {
        pool.position[j+axis]=pool.position[tail*3+axis];
        pool.velocity[j+axis]=pool.velocity[tail*3+axis];
        pool.color[j+axis]=pool.color[tail*3+axis];
      }
      pool.size[i]=pool.size[tail];pool.life[i]=pool.life[tail];pool.gravity[i]=pool.gravity[tail];
      --i;
      continue;
    }
    for(int axis=0;axis<3;axis++) pool.position[j+axis]+=pool.velocity[j+axis]*dt;
    pool.velocity[j+1]-=pool.gravity[i]*dt;
  }
  return live;
}

// Wheels throw a low fan of water behind the contact patch. Distribute new
// droplets along the swept arc on long frames and tint them with the colored
// barriers. Spawning and integration use one fixed GPU-visible allocation.
namespace {
unsigned noise=0x9e3779b9u;
Real sample01() {
  noise^=noise<<13;
  noise^=noise>>17;
  noise^=noise<<5;
  return noise*(1.0/4294967296.0);
}
}
API(spray) int spray(int live,int budget,Real dt,Real density) {
  if(live<0 || live>=maxParticles || budget<=live || density<=0) return live;
  const Car& c=cars[0];
  if (c.wreck || c.finish || c.v<26) return live;
  const Real speed=clamp((c.v-26)/54,0,1);
  const Real rate=density*speed*(c.drifting?165:94);
  const int count=int(rate*clamp(dt,0,.045)+sample01());
  if(!count) return live;
  getFrame(c.s,c.x);
  const Real yaw=output.yaw+c.slip;
  const Real sn=sine(yaw),cs=cosine(yaw);
  const Real blend=clamp(c.x/22+.5,0,1);
  ParticlePool& pool=particles;
  for(int i=0;i<count && live<budget && live<maxParticles;i++) {
    const int j=live*3;
    const Real side=sample01()<.5?-1:1;
    const Real offset=side*(.916+sample01()*.24);
    const Real depth=1.53+sample01()*(.83+c.v*clamp(dt,0,.028));
    pool.position[j]=output.x+cs*offset-sn*depth;
    pool.position[j+1]=output.y+.14-output.slope*depth;
    pool.position[j+2]=output.z+sn*offset+cs*depth;
    const Real spread=side*(1.1+sample01()*(c.drifting?5:2.1));
    const Real tailSpeed=3.7+sample01()*7.6;
    pool.velocity[j]=cs*spread-sn*tailSpeed;
    pool.velocity[j+1]=sample01()*2.5+.53;
    pool.velocity[j+2]=sn*spread+cs*tailSpeed;
    const bool drop=sample01()<.42;
    const Real light=(drop?.46:.029)*(.54+.63*sample01());
    pool.color[j]=light*(.33+.61*blend);
    pool.color[j+1]=light*(.76-.25*blend);
    pool.color[j+2]=light;
    pool.size[live]=drop?.022+.043*sample01():.57+sample01()*.88;
    pool.life[live]=.14+sample01()*.19;
    pool.gravity[live]=drop?15:4;
    live++;
  }
  return live;
}

API(updateProtection) int updateProtection(Real dt) {
  Car& c=cars[0];
  c.invincible=max(0,c.invincible-dt);
  c.shield=max(0,c.shield-dt);
  if(!c.wreck) return 0;
  c.wreck=max(0,c.wreck-dt);
  if (c.wreck) return 1;
  c.hp=100;c.invincible=2.1;c.x=clamp(c.x*.4,-edge,edge);
  c.v=24;c.steer=0;
  return 2;
}
API(activate) void activate(int type) {
  Car& c=cars[0];
  if(type==1) c.boost=2.6;
  if(type==4) c.shield=5;
  if(type==6) c.hp=min(100,c.hp+55);
}
API(bargeTargets) int bargeTargets(int owner,int n) {
  const Car& c=cars[owner];
  int mask=0;
  for(int i=0;i<n;i++) {
    if(i==owner || intangible(cars[i])) continue;
    const Real dx=cars[i].x-c.x,ds=gap(cars[i].s,c.s);
    if(dx*dx+ds*ds<17*17) mask|=1<<i;
  }
  return mask;
}
