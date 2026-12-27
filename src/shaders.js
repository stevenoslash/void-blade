const HEAD = `#version 300 es
precision highp float;
precision highp int;
`;

const NOISE = `
float hash(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec2 hash2(vec2 p){ vec3 q = fract(vec3(p.xyx) * vec3(.1031,.1030,.0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
float noise(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f*f*f*(f*(f*6.-15.)+10.);
  return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y);
}
float fbm(vec2 p, int oct){
  float a = .5, s = 0.; mat2 m = mat2(1.6,1.2,-1.2,1.6);
  for(int i=0;i<oct;i++){ s += a*noise(p); p = m*p + 7.3; a *= .5; }
  return s;
}
`;

// World space: the z = 0 plane is 6 units tall and fills the viewport.
const CAMERA = `
uniform vec3 uCam;    // distance, half height, aspect
uniform vec2 uShake;
vec4 toClip(vec3 w){
  w.xy += uShake;
  float d = uCam.x - w.z, n = 3., f = 24.;
  return vec4(w.x / (uCam.y*uCam.z) * uCam.x, w.y / uCam.y * uCam.x, ((f+n)*d - 2.*f*n)/(f-n), d);
}
`;

export const QUAD_VS = `${HEAD}
out vec2 vUv;
void main(){ vec2 p = vec2((gl_VertexID<<1)&2, gl_VertexID&2); vUv = p; gl_Position = vec4(p*2.-1., 0., 1.); }`;

/* ---------- smoke (rendered at low resolution) ---------- */
export const SMOKE_FS = `${HEAD}
in vec2 vUv; out vec4 o;
uniform vec3 uCam, uVoid, uObsidian, uDeep, uMetal, uFlashColor;
uniform vec4 uSeg;      // blade base.xy, tip.xy (world)
uniform vec4 uMouse;    // xy, presence, speed
uniform vec4 uFlash;    // xy, intensity, -
uniform float uTime, uEnergy, uReveal, uCharge;
${NOISE}
float seg(vec2 p, vec2 a, vec2 b){ vec2 d=b-a; return length(p-a-d*clamp(dot(p-a,d)/dot(d,d),0.,1.)); }
void main(){
  vec2 p = (vUv*2.-1.)*vec2(uCam.y*uCam.z, uCam.y);
  vec2 m = p - uMouse.xy;
  float near = exp(-dot(m,m)*.9)*uMouse.z;
  vec2 q = p*.34 + vec2(-uTime*.016, uTime*.007);
  q += normalize(m+1e-4)*near*.05*(1.+uMouse.w);
  vec2 w = vec2(fbm(q*1.3 + uTime*.012, 4), fbm(q*1.3 + 11.7 - uTime*.01, 4));
  float a = fbm(q*vec2(1.,1.9) + w*1.7, 5);
  float b = fbm(q*vec2(1.6,2.7) - w*1.3 + vec2(uTime*.02, 4.), 4);
  float smoke = smoothstep(.36,.86,a)*.75 + smoothstep(.42,.9,b)*.45;
  smoke *= .55 + .45*smoothstep(-3.,2.,-p.y);

  float d = seg(p, uSeg.xy, uSeg.zw);
  float axis = seg(p, uSeg.xy*1.35, uSeg.zw);
  vec3 c = uVoid*.62;
  // cold studio spill behind the sword separates the silhouette from the void
  float back = exp(-pow(axis/2.1, 2.));
  c += uObsidian*back*(.12 + smoke*1.45)*uReveal;
  c += uMetal*smoke*back*.0075*uReveal;
  // crimson light scattering in the smoke, falling off with distance
  float fall = 1./(1. + d*d*9.) * exp(-d*.75);
  c += uDeep*fall*(.012 + smoke*.24)*uEnergy;
  c += uDeep*smoke*uCharge*.05*exp(-d*.45);
  c += uDeep*near*(.004 + smoke*.035)*(.6 + uMouse.w);
  float fd = distance(p, uFlash.xy);
  c += uFlashColor*uFlash.z*(.012 + smoke*.3)/(1.+fd*fd*.9);
  o = vec4(c, 1.);
}`;

export const BACKDROP_FS = `${HEAD}
in vec2 vUv; out vec4 o; uniform sampler2D uTex;
void main(){ o = vec4(texture(uTex, vUv).rgb, 0.); }`;

/* ---------- katana ---------- */
export const KATANA_VS = `${HEAD}
layout(location=0) in vec3 aPos; layout(location=1) in vec3 aNrm; layout(location=2) in vec3 aTan;
layout(location=3) in vec2 aUv; layout(location=4) in float aMat;
uniform mat3 uRot; uniform vec3 uPos; uniform float uScale;
${CAMERA}
centroid out vec3 vW, vL, vN, vT, vB; centroid out vec2 vUv; flat out int vMat;
void main(){
  vec3 b = normalize(cross(aNrm, aTan));
  if (b.y < 0. && aMat < .5) b = -b;
  vW = uRot*aPos*uScale + uPos; vL = aPos; vUv = aUv; vMat = int(aMat + .5);
  vN = uRot*aNrm; vT = uRot*aTan; vB = uRot*b;
  gl_Position = toClip(vW);
}`;

export const KATANA_FS = `${HEAD}
centroid in vec3 vW, vL, vN, vT, vB; centroid in vec2 vUv; flat in int vMat; out vec4 o;
uniform vec3 uCam, uDeep, uEnergyCol, uMetal, uHighlight, uFlashColor;
uniform vec4 uMouse, uFlash;
uniform float uTime, uEnergy, uReveal, uCharge, uPx, uLen;
${NOISE}
float sat(float x){ return clamp(x,0.,1.); }

// Procedural studio: strip softboxes in an otherwise black room.
float panel(vec3 d, vec3 axis, vec3 right, vec2 half_, float soft){
  float z = dot(d, axis); if (z <= 0.02) return 0.;
  vec3 up = cross(axis, right);
  vec2 q = abs(vec2(dot(d,right), dot(d,up))/z) - half_;
  return smoothstep(soft, -soft, q.x)*smoothstep(soft, -soft, q.y);
}
vec3 studio(vec3 d, float rough){
  float s = .05 + rough*.95;
  float drift = sin(uTime*.23)*.05;
  vec2 m = uMouse.xy*.045*uMouse.z;
  vec3 c = mix(vec3(.0035,.0038,.006), vec3(.017,.019,.027), sat(d.y*.5+.5));
  vec3 key = normalize(vec3(-.30+drift+m.x, .62+m.y, .72));
  vec3 kr = normalize(cross(vec3(.35,1.,0.), key));
  c += uHighlight*2.6*panel(d, key, kr, vec2(.62,.10), s*.42);
  vec3 top = normalize(vec3(.35-drift, .95, .12));
  c += uMetal*2.2*panel(d, top, normalize(cross(vec3(0,0,1), top)), vec2(1.5,.26), s*.5);
  // tall diagonal cards in front: these draw the long gradients on the flats
  vec3 front = normalize(vec3(-.16+m.x*1.6+drift, .22+m.y, .9));
  vec3 fr = normalize(cross(vec3(.55,1,0), front));
  c += uHighlight*1.5*panel(d, front, fr, vec2(.055,1.2), s*.30);
  c += uMetal*.24*panel(d, front, fr, vec2(.30,1.2), s*.9+.12);
  vec3 side = normalize(vec3(-.72+m.x*1.2, .30, .7));
  c += uMetal*.85*panel(d, side, normalize(cross(vec3(.4,1,0), side)), vec2(.10,1.), s*.5);
  // rim light from behind, only caught at grazing angles
  vec3 rim = normalize(vec3(-.25, .85, -.5));
  c += uHighlight*1.6*panel(d, rim, normalize(cross(vec3(0,0,1), rim)), vec2(1.6,.4), s*.5);
  vec3 low = normalize(vec3(.25, -.85, .45));
  c += uDeep*(.42 + uEnergy*.5)*panel(d, low, normalize(cross(vec3(0,0,1), low)), vec2(1.3,.35), s*.6+.1);
  return c;
}
float ggx(float nh, float a){ float a2=a*a, d=nh*nh*(a2-1.)+1.; return a2/(3.1416*d*d); }

float sdBox(vec2 p, vec2 b){ vec2 q=abs(p)-b; return length(max(q,0.))+min(max(q.x,q.y),0.); }
// recessed energy channel: a long slot with slanted ends, broken into three cells
float channel(vec2 p){
  float x = p.x - p.y*.9;
  float d = sdBox(vec2(x-1.62, p.y), vec2(.66,.0));
  d = min(d, sdBox(vec2(x-3.10, p.y), vec2(.66,.0)));
  d = min(d, sdBox(vec2(x-4.42, p.y), vec2(.48,.0)));
  return d - .021;
}
float line(float d, float w){ float f = fwidth(d)+1e-5; return 1.-smoothstep(w-f, w+f, abs(d)); }

// Fractures: distance to elongated, warped voronoi borders.
float cracks(vec2 p, out float id){
  p += (vec2(noise(p*3.1), noise(p*3.1+9.))-.5)*.55;
  vec2 n = floor(p), f = fract(p), mr, mg; float md = 8.;
  for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){
    vec2 g = vec2(i,j), r = g + hash2(n+g) - f; float d = dot(r,r);
    if(d<md){ md=d; mr=r; mg=g; }
  }
  id = hash(n+mg); md = 8.;
  for(int j=-2;j<=2;j++) for(int i=-2;i<=2;i++){
    vec2 g = mg+vec2(i,j), r = g + hash2(n+g) - f;
    if(dot(mr-r,mr-r)>1e-5) md = min(md, dot(.5*(mr+r), normalize(r-mr)));
  }
  return md;
}

void main(){
  vec3 N = normalize(vN), T = normalize(vT), B = normalize(vB);
  vec3 V = normalize(vec3(0,0,uCam.x) - vW);
  vec3 F0 = uMetal*.30; float rough = .3, ao = 1.; vec3 emit = vec3(0.);

  float mouse = length(vW.xy - uMouse.xy);
  float local = exp(-mouse*mouse*1.15)*uMouse.z;
  float wake = smoothstep(0., 1., uReveal*1.35 - (vL.x+4.6)/9.2*.35);
  float energy = uEnergy*(1. + local*2.4) + uCharge*1.1;

  if (vMat == 0) {
    float s = vUv.x, u = vUv.y, w = mix(.48,.335, s/uLen);
    vec2 p = vec2(s, (u-.79)*w);                       // physical coordinates
    float px = uPx;                                    // one pixel, in sword units
    // brushed titanium: fine lengthwise grain that fades before it can alias
    float grainFade = sat(1.35 - px*75.);
    float g1 = noise(vec2(s*5., u*230.)), g2 = noise(vec2(s*1.7, u*90.+40.));
    float hada = fbm(vec2(s*2.2, u*7.) + fbm(vec2(s*3.,u*9.),3)*1.6, 4);
    N = normalize(N + B*((g1-.5)*.05*grainFade + (g2-.5)*.035));
    float facet = u;
    F0 = uMetal*mix(.17,.34,hada); rough = .27 + .16*hada + (g1-.5)*.12*grainFade;

    // hamon: frosted temper line dissolving into the polished cutting edge
    float wave = .27 + .035*sin(s*7.3+sin(s*3.1)*1.7) + .05*(noise(vec2(s*6.,3.))-.5) + .05*(noise(vec2(s*23.,8.))-.5);
    float ha = smoothstep(wave+.05, wave-.03, facet);
    F0 = mix(F0, uMetal*.78, ha*.75); rough = mix(rough, .20 + .12*g2, ha);
    float nioi = exp(-pow((facet-wave)/.022,2.)); F0 += uMetal*.22*nioi; rough += .1*nioi;

    // upper facet: darker armour plate with panel seams
    float plate = smoothstep(.615,.625,u);
    F0 = mix(F0, uMetal*.13, plate*.8); rough = mix(rough, .36+.1*hada, plate);
    float seam = min(abs(s-.86-p.y*.9), min(abs(s-2.36-p.y*.9), min(abs(s-3.85-p.y*.9), abs(s-5.05-p.y*.9))));
    float cut = line(seam, .005)*plate;
    float rw = max(.0045, px*.9), ridge = exp(-pow((u-.62)*w/rw,2.))*.0045/rw; F0 += uMetal*.35*ridge;

    float ch = channel(p);
    float e = .006;
    vec2 gch = vec2(channel(p+vec2(e,0))-ch, channel(p+vec2(0,e))-ch)/e;
    float bevel = smoothstep(.016,.010,ch)*smoothstep(-.004,.002,ch);
    float inside = smoothstep(.002,-.003,ch);
    vec3 Ng = normalize(vN);                           // no grain on the machined bevel: it would sparkle
    N = normalize(mix(N, Ng, bevel) + (T*gch.x + B*gch.y)*bevel*.45);
    rough = mix(rough, .30, bevel);
    F0 = mix(F0, uMetal*.42, bevel); ao *= mix(1.,.12,inside)*(1.-cut*.85);

    // energy
    float id; vec2 vp = vec2(s*3.1, u*3.4+1.7);
    float cr = cracks(vp, id);
    float fw = fwidth(vp.y)*.9;
    float zone = fbm(vec2(s*.85+3.2, u*1.4), 3);
    float mask = smoothstep(.43,.60, zone + local*.16 + uCharge*.14)*smoothstep(.62,.50,u)*smoothstep(.35,.9,s)*smoothstep(.02,.12,u);
    float vw = (.004 + .016*noise(vec2(s*4.1,u*5.)))*(1.+.5*sat(energy*.5));
    float vein = smoothstep(vw+fw, vw*.25, cr)*mask*sat(vw/(fw*.6)+.25);
    float veinGlow = exp(-cr*13.)*mask;
    float flow = .45 + .75*pow(noise(vec2(s*1.6 - uTime*.55, id*4.)),1.5) + .25*sin(uTime*.9 + s*1.3);
    F0 *= 1. - vein*.8;
    emit += (uEnergyCol*vein*2.6 + uDeep*veinGlow*.26)*flow*energy;

    float pulse = .55 + .45*pow(.5+.5*sin(s*2.1 - uTime*1.25),3.);
    float core = smoothstep(-.009,-.020,ch);
    emit += (uEnergyCol*(core*core*3.) + uDeep*inside*.35)*pulse*energy;
    emit += uDeep*exp(-max(ch,0.)*42.)*.12*energy*(1.-inside);

    // the cutting edge carries a hair-thin line of heat
    float ew = .0035 + .004*sat(energy), pe = px*1.2;
    float edge = exp(-max(u,0.)*w/max(ew,pe))*sat(ew/pe);
    emit += mix(uEnergyCol, uHighlight, .18*sat(energy-1.))*edge*(.55+.45*flow)*2.1*energy;
    emit += uDeep*exp(-u*w/.05)*.22*energy;
    // contact shadow from the collar
    ao *= smoothstep(.46,.78,s+.25);
  } else if (vMat == 1) {
    float n = fbm(vL.xy*vec2(2.2,3.)+vL.z*5., 4);
    float gr = noise(vL.xy*vec2(14.,210.)) - .5;
    F0 = uMetal*mix(.13,.24,n); rough = .20 + .16*n + gr*.06;
    N = normalize(N + B*gr*.022 + (T+B)*(n-.5)*.10);
  } else if (vMat == 2) {
    float a = vUv.x+vUv.y, b = vUv.x-vUv.y;
    float da = abs(fract(a)-.5), db = abs(fract(b)-.5);
    float ba = 1.-smoothstep(.27,.36,da), bb = 1.-smoothstep(.27,.36,db);
    float band = max(ba,bb);
    bool over = da < db;
    float along = over ? b : a, across = over ? a : b;
    float weave = sin(across*150.)*.5+.5, cross_ = sin(along*62. + across*40.)*.5+.5;
    float fade = sat(1.3 - fwidth(across)*42.);
    N = normalize(N + (T*(weave-.5) + B*(cross_-.5))*.24*fade*band);
    F0 = mix(uMetal*.05, uMetal*(.10+.06*weave*fade), band);
    rough = mix(.35,.56,band);
    ao = mix(.22, 1., smoothstep(0.,.9,band)) * mix(.55,1.,smoothstep(.02,.16,abs(da-db)+(1.-min(ba,bb))*.3));
    float gem = (1.-smoothstep(.0,.35,band));
    emit += uDeep*gem*.10*energy;
  } else {
    F0 = uMetal*.05; rough = .4;
    float flow = .7 + .3*sin(uTime*1.1 + vL.y*3.);
    emit += uEnergyCol*1.15*flow*energy;
  }

  vec3 R = reflect(-V, N);
  float nv = sat(dot(N,V)); rough = clamp(rough,.08,1.);
  vec3 F = F0 + (max(vec3(1.-rough),F0)-F0)*pow(1.-nv,5.);
  vec3 c = studio(R, rough)*F*(1.-rough*.25);

  // light that follows the cursor
  vec3 Lp = vec3(uMouse.xy, 1.5) - vW; float ld = dot(Lp,Lp); vec3 L = Lp/sqrt(ld);
  vec3 H = normalize(L+V); float nl = sat(dot(N,L));
  c += F*mix(uHighlight,uEnergyCol,.35)*min(ggx(sat(dot(N,H)), rough*rough+.03),14.)*nl*uMouse.z*1.5/(1.+ld);
  // slash flash
  Lp = vec3(uFlash.xy, 1.2) - vW; ld = dot(Lp,Lp); L = Lp/sqrt(ld); H = normalize(L+V);
  c += F*uFlashColor*(min(ggx(sat(dot(N,H)), rough*rough+.05),10.)+.4)*sat(dot(N,L)+.2)*uFlash.z*9./(1.+ld*.6);

  c *= ao;
  // the blade surfaces from darkness: a light sweep travels from grip to tip
  float x = (vL.x+4.6)/9.2;
  float shown = smoothstep(x*.62, x*.62+.38, uReveal);
  c *= shown*(1. + 2.2*shown*(1.-shown)*4.*.35);
  o = vec4(c + emit*wake, 0.);
}`;

/* ---------- particles ---------- */
export const PARTICLE_VS = `${HEAD}
layout(location=0) in vec4 aPos;   // xyz, size
layout(location=1) in vec4 aVel;   // xy velocity, brightness, heat
${CAMERA}
uniform float uPx;
out vec2 vQ; out vec2 vI; out float vK;
void main(){
  vec2 q = vec2(gl_VertexID&1, gl_VertexID>>1)*2.-1.;
  float sp = length(aVel.xy); vec2 d = sp>1e-4 ? aVel.xy/sp : vec2(1,0);
  float blur = abs(aPos.z)*.016;                          // depth of field
  float size = aPos.w + blur, minSize = uPx*1.3;
  float k = aPos.w/size; k *= mix(1., k, .6);
  float keep = min(1., size/minSize); size = max(size, minSize);
  float len = size + min(sp*.028, .45);
  vec3 w = aPos.xyz; w.xy += d*q.x*len + vec2(-d.y,d.x)*q.y*size;
  vQ = q; vI = vec2(aVel.z*k*keep*keep*mix(1.,size/len,.5), aVel.w); vK = blur/(aPos.w+blur);
  gl_Position = toClip(w);
}`;
export const PARTICLE_FS = `${HEAD}
in vec2 vQ; in vec2 vI; in float vK; out vec4 o; uniform vec3 uDeep, uEnergyCol, uHighlight;
void main(){
  float r = dot(vQ,vQ); if(r>1.) discard;
  float soft = exp(-r*4.5)*(1.-r), disc = smoothstep(1.,.55,r)*.5;
  float a = mix(soft, disc, vK*.7);
  vec3 c = mix(uDeep*1.2, uEnergyCol*2.4, smoothstep(0.,.6,vI.y));
  c = mix(c, uHighlight*3.6, smoothstep(.65,1.,vI.y)*exp(-r*7.));
  o = vec4(c*a*vI.x, 0.);
}`;

/* ---------- cursor trail ---------- */
export const TRAIL_VS = `${HEAD}
layout(location=0) in vec4 aP;     // xy, side, strength
${CAMERA}
out vec2 vS;
void main(){ vS = aP.zw; gl_Position = toClip(vec3(aP.xy, .35)); }`;
export const TRAIL_FS = `${HEAD}
in vec2 vS; out vec4 o; uniform vec3 uDeep, uEnergyCol, uHighlight;
void main(){
  float v = vS.x*vS.x, k = vS.y;
  float core = exp(-v*260.), body = exp(-v*38.), halo = exp(-v*4.5)*(1.-v);
  vec3 c = uHighlight*core*k*k*1.5 + uEnergyCol*body*k*1.15 + uDeep*halo*k*.75;
  o = vec4(c, halo*k*.35);
}`;

/* ---------- slash ---------- */
export const SLASH_FS = `${HEAD}
in vec2 vUv; out vec4 o;
uniform vec3 uCam, uDeep, uEnergyCol, uHighlight; uniform vec2 uShake;
uniform vec4 uArc;   // centre.xy, radius, half span
uniform vec4 uDir;   // cos, sin of the arc's middle, travel sign, seed
uniform vec4 uState; // head (-1..1+), age 0..1, width, power
${NOISE}
void main(){
  vec2 p = (vUv*2.-1.)*vec2(uCam.y*uCam.z, uCam.y) - uShake - uArc.xy;
  p = vec2(p.x*uDir.x + p.y*uDir.y, -p.x*uDir.y + p.y*uDir.x);
  float r = length(p), u = atan(p.y,p.x)/uArc.w*uDir.z;
  float x = uArc.z - r;                                 // > 0 inside the arc
  if (abs(u) > 1.02 || x < -1.6 || x > 2.4) { o = vec4(0); return; }
  float head = uState.x, age = uState.y, pw = uState.w;
  float taper = pow(max(1.-u*u,0.), .8)*smoothstep(-1.,-.2,u+.35);
  float since = head - u;                               // arc length since the edge passed
  float lit = smoothstep(0.,.035,since);
  float decay = exp(-max(since-.25,0.)*1.15)*pow(1.-age,1.7);
  float W = uState.z*taper*(.35+.65*(1.-age)) + 1e-4;

  float streak = .35 + .65*noise(vec2(x*26./uState.z*.42 + uDir.w*31., u*2.6 - age*1.5));
  streak *= .5 + .7*noise(vec2(x*70. + uDir.w*7., u*1.2));
  float core = exp(-pow(x/(.013+.030*taper*(1.-age)),2.));
  float inner = x>0. ? exp(-x/(W*.42)) : exp(x/.022);
  float veil  = x>0. ? exp(-x/(W*1.25)) : exp(x/.10);
  float halo  = exp(-abs(x)/(.38+.25*pw))*taper;
  // afterimage: a thinner echo of the edge, drifting inwards
  float xe = x - W*(.55+.9*age); float echo = exp(-pow(xe/.016,2.))*.30*(1.-age);
  float tip = exp(-pow(since/.075,2.))*step(0.,since);

  vec3 c = mix(uHighlight, uEnergyCol, smoothstep(.12,.6,age))*core*(2.6+2.4*tip)*taper;
  c += uEnergyCol*inner*streak*2.1*taper;
  c += uDeep*veil*streak*1.3*taper + uDeep*halo*.32;
  c += uEnergyCol*echo*taper;
  c *= lit*decay*(.8+.35*pw);
  // heat for the refraction pass lives in alpha
  o = vec4(c, lit*exp(-abs(x-.05)/.34)*taper*pow(1.-age,1.4)*(.55+.45*pw));
}`;

/* ---------- bloom + final composite ---------- */
export const DOWN_FS = `${HEAD}
in vec2 vUv; out vec4 o; uniform sampler2D uTex; uniform vec2 uTexel; uniform float uFirst;
vec4 s(vec2 d){
  vec4 c = texture(uTex, vUv + d*uTexel);
  if(uFirst>.5){ float l = max(c.r,max(c.g,c.b)); c.rgb = min(c.rgb,vec3(14.))*smoothstep(.10,.85,l)/(1.+l*.06); }
  return c;
}
void main(){
  o = s(vec2(0))*.25 + (s(vec2(-1,-1))+s(vec2(1,-1))+s(vec2(-1,1))+s(vec2(1,1)))*.125
    + (s(vec2(-2,0))+s(vec2(2,0))+s(vec2(0,-2))+s(vec2(0,2)))*.0625;
}`;
export const UP_FS = `${HEAD}
in vec2 vUv; out vec4 o; uniform sampler2D uTex; uniform vec2 uTexel; uniform float uWeight;
void main(){
  vec4 c = texture(uTex,vUv)*4.;
  c += (texture(uTex,vUv+vec2(uTexel.x,0))+texture(uTex,vUv-vec2(uTexel.x,0))+texture(uTex,vUv+vec2(0,uTexel.y))+texture(uTex,vUv-vec2(0,uTexel.y)))*2.;
  c += texture(uTex,vUv+uTexel)+texture(uTex,vUv-uTexel)+texture(uTex,vUv+uTexel*vec2(1,-1))+texture(uTex,vUv+uTexel*vec2(-1,1));
  o = c/16.*uWeight;
}`;
export const COMPOSITE_FS = `${HEAD}
in vec2 vUv; out vec4 o;
uniform sampler2D uScene, uBloom; uniform vec2 uRes; uniform vec4 uPost; // exposure, bloom, grain, distortion
uniform float uTime, uFade;
${NOISE}
void main(){
  vec2 e = vec2(uRes.y/uRes.x,1.)*.012;
  float h = texture(uBloom,vUv).a;
  vec2 g = vec2(texture(uBloom,vUv+vec2(e.x,0)).a - texture(uBloom,vUv-vec2(e.x,0)).a,
                texture(uBloom,vUv+vec2(0,e.y)).a - texture(uBloom,vUv-vec2(0,e.y)).a);
  g = clamp(g, -1., 1.);
  float ripple = 1. + .5*sin(h*22. - uTime*9.);
  vec2 off = g*uPost.w*ripple*vec2(uRes.y/uRes.x,1.);
  vec2 uv = vUv - off;
  vec3 c = texture(uScene, uv).rgb;
  float split = dot(off,off);
  if (split > 1e-8) { c.r = texture(uScene, uv-off*.35).r; c.b = texture(uScene, uv+off*.35).b; }
  c += texture(uBloom, uv).rgb*uPost.y;
  vec2 v = vUv*2.-1.;
  c *= mix(1., .52, smoothstep(.45, 1.75, dot(v*vec2(.95,1.), v)));
  // film curve: half per-channel, half hue-preserving, so energy stays crimson instead of pink
  c *= uPost.x;
  float m = max(max(c.r,c.g),max(c.b,1e-5));
  c = mix(1.-exp(-c), c*(1.-exp(-m))/m, .62*(1.-smoothstep(2.5,7.,m)));
  c = mix(c*12.92, 1.055*pow(max(c,1e-5),vec3(1./2.4))-.055, step(.0031308,c));
  float n = hash(gl_FragCoord.xy + fract(uTime*7.13)*317.) + hash(gl_FragCoord.xy*1.37 + fract(uTime*3.7)*191.) - 1.;
  c += n*(uPost.z*(.35+sqrt(max(c.g,0.))) + .5/255.);
  o = vec4(c*uFade, 1.);
}`;
