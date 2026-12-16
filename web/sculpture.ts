// Surface of revolution shared by the two signing rings and the launch token.
// The browser uploads a rectangular parameter grid once. The vertex shader builds
// the rounded profile and rotates the two objects about their common axis.
export const vertex = `#version 300 es
precision highp float;
layout(location=0) in vec2 grid;
uniform vec4 frame;
uniform vec2 settings;
out vec3 position;
out vec3 normal;
out vec3 tangent;
out vec3 model;
out vec3 local;
flat out float item;
const float PI = 3.14159265359;
mat2 rot(float a) { float c=cos(a), s=sin(a); return mat2(c,s,-s,c); }
void main(){
  int u = int(grid.x);
  int v = int(grid.y);
  float t = frame.x;
  float a = float(u)*PI/144.;
  float b = float(v)*PI/32.;
  bool coin = settings.x > .5;
  item = float(gl_InstanceID);
  float phase = item < .5 ? .36*t : -.28*t;
  a += phase;
  vec3 radial=vec3(cos(a),sin(a),0.);
  vec2 q=vec2(cos(b),sin(b));
  vec2 part=sign(q)*pow(abs(q),vec2(.56));
  vec2 size = item < .5 ? vec2(.26,.265) : vec2(.243,.26);
  vec2 section=vec2(1.,0.) + size*part;
  vec2 slope=sign(part)*pow(abs(part),vec2(2.57143))/size;
  if (coin) {
    // Flat hub, rolled rim and a knurled edge.
    float side = v <= 32 ? 1. : -1.;
    float f = abs(float(v-32)) / 32.;
    float cv = min(f*2.,1.)*PI*.5;
    section = vec2((.951+.049*cos(cv))*min(2.-2.*f,1.),side*(.085+.049*sin(cv)));
    slope = vec2(cos(cv),side*sin(cv));
    if(v==32){ section.y=0.; slope.y=0.; }
  }
  vec3 p=radial*section.x+vec3(0.,0.,section.y);
  vec3 n=normalize(radial*slope.x+vec3(0.,0.,slope.y));
  vec3 h=vec3(-sin(a),cos(a),0.);
  local=p;
  float tilt=-.82+item*PI*.5;
  if(!coin){
    p.x += mix(-.625,.625,item);
    p.yz=rot(tilt)*p.yz; n.yz=rot(tilt)*n.yz; h.yz=rot(tilt)*h.yz;
  }
  model=p;
  float rx=.11*sin(.56*t)+frame.y;
  float ry=-.34+.11*cos(.63*t)+frame.z;
  float rz=.25+.045*sin(.45*t);
  if(coin){
    rx=.28+.12*sin(t*.9)+frame.y;
    ry=.39+.37*cos(t*.67)+frame.z;
    rz=-.21+.09*sin(.61*t);
  }
  p.yz=rot(rx)*p.yz; n.yz=rot(rx)*n.yz; h.yz=rot(rx)*h.yz;
  p.xz=rot(ry)*p.xz; n.xz=rot(ry)*n.xz; h.xz=rot(ry)*h.xz;
  p.xy=rot(rz)*p.xy; n.xy=rot(rz)*n.xy; h.xy=rot(rz)*h.xy;
  p.y += .035*sin(t*1.1);
  position=p;
  normal=n;
  tangent=h;
  vec2 bounds = coin ? vec2(1.15) : vec2(2.36,1.48);
  gl_Position=vec4(p.xy/bounds,-p.z*.18,1.-p.z*.083);
}`

export const fragment = `#version 300 es
precision highp float;
uniform vec4 frame;
uniform vec2 settings;
in vec3 position;
in vec3 normal;
in vec3 tangent;
in vec3 model;
in vec3 local;
flat in float item;
out vec4 color;
const float PI = 3.14159265359;
float sat(float x) { return clamp(x,0.,1.); }
float bell(float x, float w) { return exp(-x*x/(w*w)); }
float panel(float x,float l,float r,float blur) {
  return smoothstep(l-blur,l+blur,x)*(1.-smoothstep(r-blur,r+blur,x));
}
float noise(vec2 p) {return fract(52.982 * fract(dot(p,vec2(.06711,.005838))));}
vec3 studio(vec3 d,float blur){
  float top=d.y + d.x*.35;
  float strip=d.x - .24*d.z + .18*d.y;
  float side=d.z+.35*d.x;
  vec3 sky=vec3(.028,.036,.041)+vec3(.15,.17,.18)*pow(sat(d.y+.3),2.);
  sky += vec3(.77,.83,.85)*panel(top,.43,.92,.09+blur);
  sky += vec3(.48,.59,.64)*bell(top-.37,.047+blur);
  sky += vec3(1.3)*panel(strip,-.76,-.56,.043+blur)*smoothstep(-.8,.7,d.z);
  sky += vec3(.45,.51,.52)*panel(side,-.52,-.09,.103+blur)*sat(.5-top);
  sky += vec3(.8,.94,.9)*bell(side-.25,.046+blur)*smoothstep(.4,.95,d.x);
  sky += vec3(.47,.54,.58)*bell(top+.86,.08+blur);
  sky += vec3(1.4)*bell(top+.49,.023+blur*.5)*sat(d.z+.15);
  return sky;
}
float line(float dist,float width) {
  float aa=max(.0001,fwidth(dist)*.6);
  return 1.-smoothstep(width-aa,width+aa,abs(dist));
}
float mark(vec2 p) {
  p.y=-p.y;
  vec2 a=p;
  a.x+=a.y*.51;
  float left=max(abs(a.x+.41)-.224,abs(a.y+.28)-.55);
  float right=max(abs(a.x-.24)-.224,abs(a.y+.28)-.55);
  float base=max(abs(p.x-.02+(p.y-.51)*.5)-.74,abs(p.y-.51)-.26);
  return min(base,min(left,right));
}
void main() {
  float t=frame.x, pulse=frame.w;
  bool coin = settings.x>.5;
  vec3 n=normalize(normal);
  vec3 view=normalize(vec3(0.,0.,12.)-position);
  if(dot(n,view)<0.) n=-n;
  vec3 tanX=normalize(tangent);
  float radius=length(local.xy);
  float a=atan(local.y,local.x);
  float phase=item<.5?.36*t:-.28*t;
  float along=a-phase;
  float side=abs(local.z);
  vec3 other=model;
  other.x-=mix(.625,-.625,item);
  float angle=.82-(1.-item)*PI*.5;
  other.yz=mat2(cos(angle),sin(angle),-sin(angle),cos(angle))*other.yz;
  vec2 diff=vec2(length(other.xy)-1.,other.z);
  float gap=length(diff)-.32;
  float ao=coin?1.:.34+.66*smoothstep(-.06,.44,gap);
  float edge=abs(radius-1.);
  float rib=(coin?1.-smoothstep(.083,.111,side):item*smoothstep(.803,.93,radius)*(1.-smoothstep(.175,.235,side)));
  float teeth=coin?120.:156.;
  float groove=(1.-cos(along*teeth))*.5;
  float fine=1.-smoothstep(.014,.05,fwidth(a));
  n=normalize(n+tanX*(rib*.26*sin(along*teeth)*fine));
  vec3 r=reflect(-view,n);
  float fr=pow(1.-sat(dot(n,view)),3.);
  float glass=coin?1.:1.-item;
  float ray=dot(n,normalize(vec3(-.66,.73,.29)));
  float sheen=dot(r,normalize(vec3(-.25,.65,.55)));
  vec3 light=studio(r,.007+rib*.038);
  vec3 mint=vec3(.145,.895,.606);
  float sky=sat(.44+ray*.45+.19*n.z);
  float glow=bell(sin(along*1.5+.1),.44);
  vec3 steel=vec3(.017,.027,.028) + light*(.52+fr*.74) + sky*vec3(.064,.072,.075);
  steel=mix(steel,steel*(.56+.43*groove),rib*fine);
  steel += vec3(.75,.84,.86)*line(side-.197,.0042)*smoothstep(.14,.21,edge);
  steel += vec3(.22,.33,.3)*bell(side-.205,.025)*smoothstep(.14,.21,edge);
  steel += mint*(.15+.7*fr)*exp(-abs(gap)*2.6);
  float depth=sin(11.*radius+side*12.+.1*cos(6.*a));
  vec3 green=mint*(.13+.62*sky+.22*depth+.115*glow);
  green+=light*(vec3(.33,.44,.39)+fr*.47);
  green+=vec3(.61,1.,.86)*fr*.51;
  green+=vec3(.41,.84,.68)*pow(sat(sheen),28.);
  green+=mint*(line(side-.12,.005)+line(side-.151,.003))*.55*smoothstep(.17,.238,edge);
  green+=vec3(.45,1.,.87)*line(edge-.17,.005)*smoothstep(.186,.24,side)*.45;
  green+=mint*bell(side-.045,.044)*.23;
  green*=.38+.62*smoothstep(-.74,.27,local.y-.4*local.x);
  green+=vec3(.11,.44,.28)*(.28+.72*fr)*exp(-abs(gap)*4.);
  green+=vec3(.9,1.,.98)*.70*bell(dot(r,normalize(vec3(-.67,.15,.7)))-.97,.012);
  green+=mint*.45*line(edge-.225,.008)*smoothstep(.115,.183,side);
  green+=mint*.36*bell(side-.221,.011)*smoothstep(.125,.193,edge);
  green+=vec3(.15,.75,.58)*.064*sin(a*110.+t*1.5)*fine;
  vec3 c=mix(steel,green,glass);
  if (coin){
    float logo=mark(local.xy*1.48);
    float raised=1.-smoothstep(-.009,.009,logo);
    float rim=bell(radius-.892,.007)+.65*bell(radius-.85,.004);
    float stamp=bell(logo,.025);
    vec3 inside=mix(mint*.37,mint*.90+vec3(.16),sky);
    inside*=.94+.04*cos(radius*400.)+.12*local.y;
    vec3 face=mix(inside,vec3(.02,.105,.085),raised)+stamp*.24+rim*.43;
    c=mix(face+light*.15,green*(1.-rib*.46*groove),smoothstep(.93,.96,radius));
  }
  c*=ao;
  c+=vec3(1.)*pow(sat(sheen),360.)*.54;
  c+=mint*max(pulse,0.)*(.21+1.35*bell(cos(a-t*4.),.42));
  if(pulse<0. && item>.5) c=mix(c,vec3(.98,.51,.48),-pulse*.7);
  c+=settings.y*vec3(.05,.06,.064)*(.4+fr);
  c+=vec3((noise(gl_FragCoord.xy)-.5)*.016);
  color=vec4(c,1.);
}`
