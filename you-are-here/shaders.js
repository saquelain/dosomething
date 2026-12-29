// The picture. One shader describes the room; a ray that reaches the model on
// the table carries on inside it, and a ray that leaves the room carries on in
// the bigger room outside. Nothing is ever drawn twice: there is only one room.
(function () {
  'use strict';

  const W = globalThis.YouAreHere;
  const f = (v) => (Number.isInteger(v) ? `${v}.` : `${v}`);
  const v3 = (a) => `vec3(${a.map(f).join(',')})`;

  const head = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
#define K ${f(W.K)}
#define AT ${v3(W.AT)}
#define LOW ${v3(W.LOW)}
#define HIGH ${v3(W.HIGH)}
#define CT ${f(Math.cos(W.TURN))}
#define ST ${f(Math.sin(W.TURN))}
#define PI 3.14159265
`;

  // Light collected on a coarse grid of points, each looking six ways.
  const GRID = [14, 9, 12];
  const PROBES = { width: GRID[0] * 6, height: GRID[1] * GRID[2] };

  const scene = `
uniform float uLamp[11];   // how lit the lamp is in rooms -5..5, this one being 0
uniform vec4 uEye[18];     // two per room -4..4: where an eye is, and its size
uniform vec4 uGaze[18];    // where it looks, and its pupil (negative: it is you)
uniform vec4 uBall[27];    // three per room: marble, boulder, the last boulder
uniform float uNight;
uniform sampler2D uNoise;
uniform sampler2D uOwn, uAbove, uGlow; // light from this lamp, the one above, the lantern

const vec3 LAMP = ${v3(W.LAMP)};
const vec3 AIM = normalize(vec3(-.50, -.70, -.14));
const vec3 GLOBE = vec3(-1.42, 1.62, -1.42);
const vec3 LAMP_COLOUR = vec3(1., .83, .62) * 7.6;
const vec3 GLOBE_COLOUR = vec3(1., .56, .27) * 1.8;

vec3 spin(vec3 p){ return vec3(CT*p.x + ST*p.z, p.y, -ST*p.x + CT*p.z); }
vec3 unspin(vec3 p){ return vec3(CT*p.x - ST*p.z, p.y, ST*p.x + CT*p.z); }
vec3 shrink(vec3 p){ return spin(p)*K + AT; }
vec3 grow(vec3 p){ return unspin((p - AT)/K); }

float box(vec3 p, vec3 b){ vec3 q = abs(p) - b; return length(max(q, 0.)) + min(max(q.x, max(q.y, q.z)), 0.); }
float box2(vec2 p, vec2 b){ vec2 q = abs(p) - b; return length(max(q, 0.)) + min(max(q.x, q.y), 0.); }
float rod(vec3 p, vec3 a, vec3 b, float r){ vec3 pa = p-a, ba = b-a; return length(pa - ba*clamp(dot(pa,ba)/dot(ba,ba), 0., 1.)) - r; }
float tube(vec3 p, float r, float h){ vec2 q = vec2(length(p.xz) - r, abs(p.y) - h); return length(max(q, 0.)) + min(max(q.x, q.y), 0.); }
float seg(vec2 p, vec2 a, vec2 b){ vec2 pa = p-a, ba = b-a; return length(pa - ba*clamp(dot(pa,ba)/dot(ba,ba), 0., 1.)); }
float smin(float a, float b, float k){ float h = max(k - abs(a-b), 0.)/k; return min(a, b) - h*h*k*.25; }
vec2 turn(vec2 p, float a){ float c = cos(a), s = sin(a); return vec2(c*p.x - s*p.y, s*p.x + c*p.y); }
float hash1(float n){ return fract(sin(n*127.1)*43758.5453); }

const int WALL=1, FLOOR=2, OAK=3, RUG=4, BRASS=5, SHADE=6, BULB=7, MUG=8, BOOK=9, SHELF=10, SPINE=11,
  CLOTH=12, MIRROR=13, PAPER=14, SKIRT=15, FRAME=16, ART=17, MARBLE=18, EYE=19, VASE=20, PENCIL=21, COFFEE=22, CUSHION=23;

// Which room we are in, and what is moving in it.
int gL; vec4 gE0, gE1, gG0, gG1, gB0, gB1, gB2; bool gBlind;
void enter(int L){
  gL = L;
  int i = clamp(L, -4, 4) + 4;
  gE0 = uEye[i*2]; gE1 = uEye[i*2+1]; gG0 = uGaze[i*2]; gG1 = uGaze[i*2+1];
  gB0 = uBall[i*3]; gB1 = uBall[i*3+1]; gB2 = uBall[i*3+2];
  if (gBlind) { if (gG0.w < 0.) gE0.w = 0.; if (gG1.w < 0.) gE1.w = 0.; }
}

// Flat walls and floor are met exactly by rays, so stepping can leave them out:
// 0 leaves out walls and floor, 1 only the floor, 2 nothing.
int gShell = 2;
// Things are skipped by a rough bound unless closer than this. In a shadow it
// grows with the soft edge, or the bounds themselves would cast shade.
float gNear = .06;
float gD; int gM;
void U(float d, int m){ if (d < gD) { gD = d; gM = m; } }

float eyeShape(vec3 p, vec4 e, vec3 g){
  vec3 q = p - e.xyz; float far = length(q) - e.w*1.3;
  if (far > max(gNear, e.w*.3)) return far;
  return smin(length(q) - e.w, length(q - g*e.w*.40) - e.w*.70, e.w*.12);
}

float map(vec3 p){
  gD = 1e3; gM = 0;
  // Hollows are cut by shapes that carry on well past the opening. Stop them at
  // the opening and far-off rays, which are less exact, would catch on a lid.
  // The shell: a back, two sides and a floor. No ceiling and no front.
  float in_ = min(2.1 - abs(p.x), p.z + 1.7);
  vec3 w = p - vec3(-2.15, 1.42, .30);
  if (gShell > 0) {
    float wall = max(box(p - vec3(0., 1.2, -.05), vec3(2.2, 1.3, 1.75)), in_);
    U(max(wall, -box(w, vec3(.3, .52, .62))), WALL);
    if (gShell > 1) U(box(p - vec3(0., -.05, -.05), vec3(2.2, .05, 1.75)), FLOOR);
  }
  U(max(max(p.y - .12, in_ - .016), p.z - 1.7), SKIRT);
  if (p.x < -1.97 + max(.3, gNear)) {
    // Window frame, bars and sill.
    float fr = max(box(w, vec3(.045, .52, .62)), -box2(w.yz, vec2(.475, .575)));
    fr = min(fr, box(w, vec3(.014, .012, .60)));
    fr = min(fr, box(w, vec3(.014, .50, .012)));
    fr = min(fr, box(w - vec3(.06, -.54, 0.), vec3(.10, .018, .70)) - .004);
    U(fr, SKIRT);
  } else U(p.x + 1.97, SKIRT);
  U(max(length(p.xz - vec2(0., .02)) - 1.38, abs(p.y - .004) - .010) - .003, RUG);

  // The table.
  vec3 t = p - vec3(0., 0., -.1);
  float tb = box(t - vec3(0., .37, 0.), vec3(.84, .38, .54));
  if (tb > max(.12, gNear)) U(tb, OAK);
  else {
    U(box(t - vec3(0., .722, 0.), vec3(.80, .012, .50)) - .006, OAK);
    vec3 a = vec3(abs(t.x), t.y, abs(t.z));
    float lean = .018 + .014*clamp(t.y/.7, 0., 1.);
    U(box(a - vec3(.72, .35, .42), vec3(lean, .35, lean))*.95 - .003, OAK);
    U(box(a - vec3(0., .665, .40), vec3(.70, .038, .012)), OAK);
    U(box(a - vec3(.70, .665, 0.), vec3(.012, .038, .40)), OAK);
  }

  // Things on the table.
  float on = box(p - vec3(.02, 1.21, -.1), vec3(.84, .55, .5));
  if (on > max(.12, gNear)) U(on, OAK);
  else {
    vec3 q;
    // Desk lamp: base, two arms, a hollow shade and its bulb.
    float near = min(rod(p, vec3(.62, .76, -.40), vec3(.76, 1.24, -.38), .10), rod(p, vec3(.76, 1.24, -.38), LAMP, .135));
    if (near > gNear) U(near, BRASS);
    else {
    U(tube(p - vec3(.62, .752, -.40), .085, .009) - .004, BRASS);
    U(rod(p, vec3(.62, .76, -.40), vec3(.76, 1.24, -.38), .0075), BRASS);
    U(rod(p, vec3(.76, 1.24, -.38), LAMP - AIM*.085, .0075), BRASS);
    U(length(p - vec3(.76, 1.24, -.38)) - .016, BRASS);
    q = p - LAMP;
    float h = dot(q, AIM), r = length(q - AIM*h);
    U(min(seg(vec2(r, h), vec2(.034, -.075), vec2(.105, .065)), seg(vec2(r, h), vec2(0., -.078), vec2(.034, -.075))) - .0028, SHADE);
    U(length(q) - .030, BULB);
    }
    // Mug.
    q = p - vec3(.345, .798, -.40);
    near = length(q) - .10;
    if (near > gNear) U(near, MUG);
    else {
    float cup = max(tube(q, .043, .056) - .003, -tube(q - vec3(0., .062, 0.), .039, .106));
    vec3 hq = q - vec3(-.050, 0., .012);
    hq.xz = turn(hq.xz, -.25);
    float handle = max(length(vec2(length(hq.xy) - .028, hq.z)) - .0062, hq.x - .008);
    U(smin(cup, handle, .006), MUG);
    U(tube(q - vec3(0., .036, 0.), .040, .002), COFFEE);
    }
    // A short pile of books and a pencil.
    q = p - vec3(-.665, .74, -.30);
    near = length(q - vec3(0., .05, 0.)) - .175;
    if (near > gNear) U(near, BOOK);
    else for (int i = 0; i < 3; i++) {
      vec3 b = q - vec3(0., .017 + float(i)*.034, 0.);
      b.xz = turn(b.xz, float(i)*.23 - .2);
      vec3 s = vec3(.085 - float(i)*.007, .0165, .125 - float(i)*.012);
      float cover = max(box(b, s), -box(b - vec3(.108, 0., 0.), vec3(s.x + .10, .0135, s.z + .10)));
      U(min(cover, 1e3), BOOK + 100*i);
      U(box(b - vec3(-.002, 0., 0.), s - vec3(.005, .003, .005)), PAPER);
    }
    q = p - vec3(.56, .7455, .25);
    q.xz = turn(q.xz, .5);
    near = rod(q, vec3(-.09, 0., 0.), vec3(.10, 0., 0.), .01);
    U(near > gNear ? near : max(length(q.yz) - .0052, abs(q.x) - .085), PENCIL);
    if (near <= gNear) U(max(rod(q, vec3(.085, 0., 0.), vec3(.100, 0., 0.), .0052 - .0048*clamp((q.x - .085)/.018, 0., 1.)), .085 - q.x), PENCIL);
  }

  // Bookcase on the right.
  vec3 s = vec3(p.z + .72, p.y - .98, 1.94 - p.x);
  float sb = box(s, vec3(.88, .98, .16));
  if (sb > max(.12, gNear)) U(sb, SHELF);
  else {
    float cell = clamp(floor(s.y/.39 + .5), -2., 2.);
    vec3 c = vec3(s.x, s.y - cell*.39, s.z - .18);
    U(max(sb, -box(c, vec3(.85, .178, .30))), SHELF);
    float n = clamp(floor(s.x/.047 + .5), -17., 17.);
    float h = hash1(n + cell*41.);
    float gap = step(.90, hash1(floor(n/4.) + cell*17.));
    float tall = .100 + .055*h - gap*.2;
    if (tall > 0.) U(box(vec3(s.x - n*.047, c.y + .178 - tall, s.z + .035 - .03*hash1(h*91.)), vec3(.0215, tall, .10))*.75 - .001, SPINE);
  }

  // Armchair, turned towards the table.
  vec3 q = p - vec3(-1.42, 0., .62);
  q.xz = turn(q.xz, -.75);
  float ab = box(q - vec3(0., .45, 0.), vec3(.46, .47, .46));
  if (ab > max(.12, gNear)) U(ab, CLOTH);
  else {
    float d = box(q - vec3(0., .25, .02), vec3(.36, .09, .35)) - .035;
    vec3 a = vec3(abs(q.x), q.y, q.z);
    d = smin(d, box(a - vec3(.36, .36, .03), vec3(.030, .19, .33)) - .050, .03);
    vec3 b = q - vec3(0., .55, -.33);
    b.yz = turn(b.yz, -.16);
    d = smin(d, box(b, vec3(.34, .29, .028)) - .058, .04);
    U(d*.9, CLOTH);
    U(box(q - vec3(0., .405, .05), vec3(.262, .035, .285)) - .038, CUSHION);
    U(tube(a - vec3(.33, .07, sign(q.z)*0. + (q.z > 0. ? .32 : -.27)), .016, .07), OAK);
  }

  // Along the back wall: a low cabinet, a vase, a lantern, a mirror, a picture.
  float bz = p.z + 1.20;
  if (bz > max(.12, gNear)) U(bz, OAK);
  else {
    q = p - vec3(-1.36, .33, -1.47);
    U(box(q, vec3(.56, .27, .205)) - .008, OAK);
    U(box(vec3(abs(q.x) - .275, q.y, q.z - .215), vec3(.262, .245, .006)) - .003, OAK);
    U(length(vec3(abs(q.x) - .05, q.y - .02, q.z - .236)) - .013, BRASS);
    U(box(vec3(abs(q.x) - .5, q.y + .30, abs(q.z) - .16), vec3(.018, .04, .018)), OAK);
    q = p - vec3(-1.02, .61, -1.47);
    float body = length(q*vec3(1., .82, 1.) - vec3(0., .105, 0.)) - .092;
    float neck = tube(q - vec3(0., .235, 0.), .026 + .02*smoothstep(.24, .31, q.y), .07) - .003;
    U(max(smin(body, neck, .07), -tube(q - vec3(0., .30, 0.), .022, .08))*.8, VASE);
    U(length(p - GLOBE) - .135, PAPER + 100);
    U(rod(p, GLOBE - vec3(0., .02, .12), GLOBE - vec3(0., .02, .30), .010), BRASS);
    U(tube((p - vec3(GLOBE.x, GLOBE.y - .02, -1.69)).xzy, .05, .008), BRASS);
    q = p - vec3(-.10, 1.70, -1.685);
    float rr = length(q.xy);
    U(max(rr - .40, abs(q.z) - .010), MIRROR);
    U(length(vec2(rr - .405, q.z - .004)) - .017, BRASS);
    q = p - vec3(1.08, 1.60, -1.688);
    U(max(box(q, vec3(.30, .38, .020)), -box(q - vec3(0., 0., .204), vec3(.275, .355, .200))) - .002, FRAME);
    U(box(q, vec3(.278, .358, .009)), ART);
  }

  if (gB0.w > .001) U(length(p - gB0.xyz) - gB0.w, MARBLE);
  if (gB1.w > .001) U(length(p - gB1.xyz) - gB1.w, MARBLE + 100);
  if (gB2.w > .001) U(length(p - gB2.xyz) - gB2.w, MARBLE + 200);
  if (gE0.w > 0.) U(eyeShape(p, gE0, gG0.xyz), EYE);
  if (gE1.w > 0.) U(eyeShape(p, gE1, gG1.xyz), EYE + 100);
  return gD;
}

vec2 slab(vec3 o, vec3 d){
  vec3 i = 1./(d + vec3(equal(d, vec3(0.)))*1e-9);
  vec3 a = (LOW - o)*i, b = (HIGH - o)*i;
  vec3 n = min(a, b), x = max(a, b);
  return vec2(max(n.x, max(n.y, n.z)), min(x.x, min(x.y, x.z)));
}

// Where a ray meets the walls or the floor: boxes, with a gap left for the window.
float block(vec3 o, vec3 i, vec3 c, vec3 b){
  vec3 m = i*(o - c), k = abs(i)*b, n = -m - k, x = -m + k;
  float a = max(n.x, max(n.y, n.z)), z = min(x.x, min(x.y, x.z));
  return a < z && a > 1e-4 ? a : 1e3;
}
float shell(vec3 o, vec3 d){
  vec3 i = 1./(d + vec3(equal(d, vec3(0.)))*1e-9);
  float t = block(o, i, vec3(0., -.05, -.05), vec3(2.2, .05, 1.75));
  t = min(t, block(o, i, vec3(0., 1.25, -1.75), vec3(2.2, 1.25, .05)));
  t = min(t, block(o, i, vec3(2.15, 1.25, -.05), vec3(.05, 1.25, 1.75)));
  if (d.x < 0. || o.x < -2.) {
    t = min(t, block(o, i, vec3(-2.15, .45, -.05), vec3(.05, .45, 1.75)));
    t = min(t, block(o, i, vec3(-2.15, 2.22, -.05), vec3(.05, .28, 1.75)));
    t = min(t, block(o, i, vec3(-2.15, 1.42, -1.06), vec3(.05, .52, .74)));
    t = min(t, block(o, i, vec3(-2.15, 1.42, 1.31), vec3(.05, .52, .39)));
  }
  return t;
}

// How far a ray may go before it has to change rooms, and which way (1 is in).
float edge(vec3 o, vec3 d, out int way){
  float t = slab(o, d).y;
  way = -1;
  vec2 m = slab(grow(o), unspin(d));
  // A ray may start right on the threshold; one that has just left points away.
  if (m.x > -2e-3 && m.x < m.y && m.y > 2e-3 && m.x*K < t) { t = max(m.x, 0.)*K; way = 1; }
  return max(t, 0.);
}
void cross_(inout vec3 p, inout vec3 d, inout float size, int way){
  if (way > 0) { p = grow(p); d = unspin(d); size /= K; enter(gL + 1); }
  else { p = shrink(p); d = spin(d); size *= K; enter(gL - 1); }
}
void settle(inout vec3 p, inout vec3 d, inout float size){
  vec3 g = grow(p);
  if (all(greaterThan(g, LOW)) && all(lessThan(g, HIGH))) cross_(p, d, size, 1);
}

// Follow a ray to the first thing it meets, through as many rooms as it takes.
// 'far' is the distance gone, always in the units of the room we are now in.
bool march(inout vec3 o, inout vec3 d, inout float far, float cone, int steps){
  int way; float t = 0., lim = edge(o, d, way), flat_ = shell(o, d);
  if (flat_ < lim) { lim = flat_; way = 0; }
  gShell = 0;
  for (int i = 0; i < steps; i++) {
    vec3 p = o + d*t;
    float h = map(p);
    if (h < max(1.5e-4, far*cone) && t < lim) { o = p; gShell = 2; return true; }
    h = max(h, 4e-4);
    t += h; far += h;
    if (t >= lim) {
      far -= t - lim;
      if (way == 0) { o += d*lim; gShell = 2; return true; }
      o += d*(lim + 2e-4);
      if (gL <= -4 && way < 0 || gL >= 4 && way > 0) { gShell = 2; return false; }
      cross_(o, d, far, way);
      t = 0.; lim = edge(o, d, way); flat_ = shell(o, d);
      if (flat_ < lim) { lim = flat_; way = 0; }
    }
  }
  o += d*t; gShell = 2;
  return gL > -3;
}

// How much of a round light of size 'wide' can be seen from p.
float shadow(vec3 p, vec3 to, float wide, float stop, int steps){
  int keep = gL;
  vec3 d = to - p; float left = length(d); d /= left;
  float spread = wide/left, gone = .004, see = 1., t = .004;
  left -= stop;
  int way; float lim = edge(p, d, way);
  gShell = 1;
  for (int i = 0; i < steps; i++) {
    if (gone > left) break; // or the last step would land in the lamp
    gNear = max(.06, spread*gone*1.1);
    float h = map(p + d*t);
    see = min(see, h/(spread*gone));
    if (see < -.6) break;
    h = clamp(h, gone*.035 + .0015, .6);
    t += h; gone += h;
    if (t >= lim) {
      gone -= t - lim;
      p += d*(lim + 2e-4);
      if (abs(gL) >= 4) break;
      float unit = 1.;
      cross_(p, d, unit, way);
      gone *= unit; left *= unit;
      t = 0.; lim = edge(p, d, way);
    }
  }
  enter(keep); gShell = 2; gNear = .06;
  see = clamp(see*.5 + .5, 0., 1.);
  see = clamp(see*2. - 1., 0., 1.);
  return see*see*(3. - 2.*see);
}

float cone(vec3 l, vec3 aim){ return smoothstep(.50, .74, dot(-l, aim)); }

// The grid of collected light.
vec3 fetch(sampler2D s, vec3 g, int face){
  vec2 size = vec2(${PROBES.width}., ${PROBES.height}.);
  float z = clamp(g.z, 0., ${GRID[2] - 1}.), z0 = min(floor(z), ${GRID[2] - 2}.);
  vec2 uv = vec2(float(face)*${GRID[0]}. + clamp(g.x, 0., ${GRID[0] - 1}.) + .5, clamp(g.y, 0., ${GRID[1] - 1}.) + .5);
  vec4 a = textureLod(s, (uv + vec2(0., z0*${GRID[1]}.))/size, 0.), b = textureLod(s, (uv + vec2(0., (z0 + 1.)*${GRID[1]}.))/size, 0.);
  vec4 m = mix(a, b, z - z0);
  return m.rgb/max(m.a, .02);
}
vec3 gridOf(vec3 p){ return (p - vec3(-2.0, .06, -1.6))/vec3(4.0, 2.34, 3.2)*vec3(${GRID.map((n) => `${n - 1}.`).join(',')}); }
vec3 around(sampler2D s, vec3 p, vec3 n){
  vec3 g = gridOf(p + n*.10), w = n*n;
  return w.x*fetch(s, g, n.x > 0. ? 0 : 1) + w.y*fetch(s, g, n.y > 0. ? 2 : 3) + w.z*fetch(s, g, n.z > 0. ? 4 : 5);
}
float lamp(int L){ return uLamp[clamp(L, -5, 5) + 5]; }

// Outside faces of the walls belong to the room around them, for lighting.
bool outer(vec3 p, vec3 n){
  return (abs(p.x) > 2.17 && n.x*p.x > 0. && abs(n.x) > .5) || p.z < -1.77 || (p.z > 1.66 && n.z > .5) || (p.y > 2.46 && n.y > .5);
}
`;

  // ---- What things are made of ---------------------------------------------

  const matter = `
struct Stuff { vec3 colour; float rough; vec3 shine; vec3 glow; };

// 'grain' has 256 specks to the unit; 'cloud' starts at 16 and adds finer ones.
float grain(vec2 p){ return textureLod(uNoise, p, 0.).r; }
float cloud(vec2 p){ p *= .0625; return textureLod(uNoise, p, 0.).r*.5 + textureLod(uNoise, p*2.03, 0.).g*.25 + textureLod(uNoise, p*4.1, 0.).b*.15 + textureLod(uNoise, p*8.3, 0.).r*.1; }

vec3 wood(vec2 p, float seed, vec3 light, vec3 dark){
  // p.x runs along the grain.
  float n = cloud(vec2(p.x*.035, p.y*.30) + seed*.37);
  float rings = sin((n*5. + p.y*9.)*6.28)*.5 + .5;
  float pore = cloud(vec2(p.x*.30, p.y*9.) + seed), fine = cloud(vec2(p.x*.9, p.y*30.) + seed);
  float m = clamp(.10 + .34*rings*rings + .9*(n - .35) + .55*(pore - .5) + .35*(fine - .5), 0., 1.);
  return mix(light, dark, m);
}
vec2 flat_(vec3 p, vec3 n){ vec3 a = abs(n); return a.y > a.x && a.y > a.z ? p.xz : a.x > a.z ? p.zy : p.xy; }

vec3 marble(vec3 p, vec3 n, vec3 v, vec4 ball, float seed){
  // Look a little way into the glass: a twisted ribbon of colour.
  vec3 q = (p - ball.xyz)/ball.w, r = refract(v, n, .66);
  float roll = ball.x/ball.w, roll2 = ball.z/ball.w;
  vec3 col = vec3(0.); float left = 1.;
  for (int i = 0; i < 9; i++) {
    vec3 u = q + r*(.10 + .19*float(i));
    if (dot(u, u) > 1.) break;
    u.xy = turn(u.xy, roll); u.zy = turn(u.zy, roll2);
    u.xz = turn(u.xz, u.y*2.4 + seed);
    float band = smoothstep(.17, .02, abs(u.x + .16*sin(u.z*5. + seed)))*smoothstep(.86, .70, length(u));
    float fine = smoothstep(.05, .0, abs(abs(u.x) - .24))*smoothstep(.86, .7, length(u));
    vec3 c = mix(seed > 1. ? vec3(.04, .22, .75) : vec3(.86, .07, .03), vec3(1., .72, .12), smoothstep(.0, .5, u.z));
    col += left*band*.75*c; left *= 1. - band*.75;
    col += left*fine*.8*vec3(.92); left *= 1. - fine*.8;
  }
  return col + left*vec3(.10, .24, .20);
}

vec3 eyeball(vec3 p, vec3 v, vec4 e, vec4 g, inout float rough, inout vec3 shine){
  vec3 f = g.xyz, q = (p - e.xyz)/e.w;
  vec3 a = normalize(cross(vec3(.02, 1., .01), f)), b = cross(f, a);
  float c = dot(normalize(q), f);
  // White, going pink and veined towards the back.
  float back = acos(clamp(c, -1., 1.));
  vec2 vuv = normalize(vec2(dot(q, a), dot(q, b)) + 1e-5)*.36 + vec2(back*.11, back*.07);
  float warp = cloud(vuv*1.4);
  float vein = abs(cloud(vuv*2.1 + warp*.30) - .5);
  float fine = abs(cloud(vuv*4.6 + warp*.5 + .3) - .5);
  float red = smoothstep(.028, .0, vein)*.75 + smoothstep(.020, .0, fine)*.40;
  red *= smoothstep(.62, 1.5, back);
  vec3 col = mix(vec3(.80, .77, .70), vec3(.74, .45, .36), smoothstep(1.0, 2.7, back)*.75);
  col = mix(col, vec3(.55, .045, .03), clamp(red, 0., .9));
  rough = .16; shine = vec3(.035);
  // Iris, seen through the bulge in front of it.
  float edge_ = .62;
  if (back < edge_ + .1) {
    vec3 n = normalize(q - f*.40), r = refract(v, n, .74);
    float t = (.80 - dot(q, f))/min(dot(r, f), -.12);
    vec3 h = q + r*max(t, 0.);
    vec2 u = vec2(dot(h, a), dot(h, b));
    float R = length(u)/.56; vec2 w = u/max(length(u), 1e-4);
    float pupil = abs(g.w);
    float fib = cloud(w*1.15 + R*vec2(.10, .07));
    float fib2 = cloud(w*3.1 + R*vec2(.16, .22) + .4);
    vec3 iris = mix(vec3(.035, .16, .17), vec3(.22, .50, .44), smoothstep(.30, .72, fib));
    iris = mix(iris, vec3(.62, .36, .08), smoothstep(pupil + .30, pupil + .02, R)*(.55 + .5*fib2));
    iris *= .55 + 1.0*fib2;
    iris *= mix(1., .12, smoothstep(.80, 1.0, R));
    iris *= smoothstep(pupil - .015, pupil + .045, R);
    float in_ = smoothstep(1.07, .97, R)*smoothstep(edge_ + .1, edge_, back);
    col = mix(col, iris, in_);
    rough = mix(rough, .03, in_); shine = vec3(mix(.035, .045, in_));
  }
  return col;
}

vec3 art(vec2 p){
  // Squares inside squares, of course.
  vec2 q = p/vec2(.275, .355);
  if (max(abs(q.x), abs(q.y)) > .80) return vec3(.74, .71, .65);
  q /= .80; vec3 c = vec3(.80, .30, .12);
  for (int i = 0; i < 6; i++) {
    q = turn(q - vec2(.08, -.06), .16)/.70;
    if (max(abs(q.x), abs(q.y)) > 1.) break;
    int k = i % 4;
    c = k == 0 ? vec3(.86, .66, .30) : k == 1 ? vec3(.07, .24, .28) : k == 2 ? vec3(.78, .74, .66) : vec3(.70, .22, .10);
  }
  return c*(.9 + .2*cloud(p*2.));
}

Stuff stuff(int m, vec3 p, inout vec3 n, vec3 v, float blur){
  int which = m/100; m = m%100;
  Stuff s = Stuff(vec3(.5), .8, vec3(.04), vec3(0.));
  vec2 uv = flat_(p, n);
  float detail = clamp(1. - blur*60., 0., 1.);
  if (m == WALL) {
    bool rim = p.y > 2.49 && n.y > .5 || p.z > 1.69 && n.z > .5;
    float in_ = min(2.1 - abs(p.x), p.z + 1.7);
    if (rim || in_ < -.03) {
      // Sawn edges and bare outsides: this is a model, after all.
      float ply = rim ? sin((n.y > .5 ? (p.z < -1.7 ? p.z : p.x) : p.x)*230.) : 0.;
      s.colour = wood(uv.yx*1.2, 3., vec3(.70, .52, .33), vec3(.50, .34, .19))*(1. - .28*step(.1, ply)*detail);
      s.rough = .6;
    } else {
      // Painted plaster above a rail, boards below it.
      float c = cloud(uv*.35);
      s.colour = mix(vec3(.055, .135, .125), vec3(.075, .175, .16), c);
      if (p.y < .92) {
        s.colour = mix(vec3(.060, .125, .118), vec3(.075, .150, .140), c);
        float g = abs(fract(uv.x/.115) - .5)*.115;
        s.colour *= mix(1., .45, smoothstep(.0045, .0015, g)*detail);
        n = normalize(n + (abs(n.x) > .5 ? vec3(0., 0., 1.) : vec3(1., 0., 0.))*(smoothstep(.009, .0, g)*.35*sign(fract(uv.x/.115) - .5)*detail));
      } else {
        vec3 bump = vec3(grain(uv*1.7) - .5, grain(uv*1.7 + .3) - .5, grain(uv*1.7 + .6) - .5);
        n = normalize(n + bump*.10*detail);
      }
      s.rough = .52;
    }
  } else if (m == FLOOR) {
    if (n.y < .5) { s.colour = wood(uv, 5., vec3(.70, .52, .33), vec3(.50, .34, .19)); return s; }
    // Boards with staggered ends.
    float w = .135, row = floor(p.x/w), x = p.x/w - row, z = p.z + hash1(row)*1.7, b = floor(z/1.55);
    float id = hash1(row*7.3 + b*3.1);
    s.colour = wood(vec2(p.z, p.x) + id*vec2(3., 9.), id, vec3(.50, .27, .12), vec3(.20, .085, .035))*(.75 + .5*id);
    float gap = min(min(x, 1. - x)*w, min(fract(z/1.55), 1. - fract(z/1.55))*1.55);
    s.colour *= mix(1., .22, smoothstep(.0028, .0008, gap)*detail);
    float worn = cloud(p.xz*.23);
    s.rough = .20 + .22*worn;
    n = normalize(n + vec3((id - .5)*.012 + (cloud(vec2(p.x*2.2, p.z*.25)) - .5)*.035*detail, 0., (hash1(id*9.) - .5)*.012));
  } else if (m == SKIRT) { s.colour = vec3(.60, .56, .48); s.rough = .38; }
  else if (m == OAK || m == SHELF) {
    vec2 q = m == SHELF ? (abs(n.y) > .5 ? p.zx : p.yz) : abs(n.y) > .5 ? p.xz : p.y < .70 && abs(p.x) < .9 ? (p.y > .62 ? vec2(p.x + p.z, p.y) : vec2(p.y, p.x + p.z)) : vec2(p.x + p.z, p.y);
    s.colour = m == SHELF ? wood(q, 2., vec3(.36, .19, .085), vec3(.17, .075, .03)) : wood(q*1.1, 1., vec3(.47, .245, .098), vec3(.23, .098, .036));
    s.rough = m == SHELF ? .42 : .26 + .12*cloud(q*.9);
  } else if (m == RUG) {
    float r = length(p.xz - vec2(0., .02)), a = atan(p.z - .02, p.x);
    vec3 red = vec3(.36, .055, .035), ink = vec3(.035, .06, .10), wool = vec3(.62, .50, .34);
    s.colour = red;
    if (r > 1.30) s.colour = ink;
    else if (r > 1.26) s.colour = wool;
    else if (r > 1.05) { float k = fract(a/6.2832*36.) - .5; s.colour = abs(k) + abs(r - 1.155)*3.6 < .36 ? wool : ink; }
    else if (r > 1.01) s.colour = wool;
    else { float k = abs(fract(a/6.2832*16.) - .5), y = fract(r*4.2); s.colour = y < k*1.5 ? red*.55 : red; if (abs(r - .52) < .02) s.colour = wool; }
    float th = grain(p.xz*5.3)*.6 + grain(p.zx*9.1)*.4;
    s.colour *= .55 + .9*mix(.5, th, detail);
    n = normalize(n + vec3(grain(p.xz*7.) - .5, 0., grain(p.zx*7.) - .5)*.8*detail);
    s.rough = 1.; s.shine = vec3(.01);
  } else if (m == BRASS) { s.colour = vec3(.03); s.shine = vec3(.88, .60, .27); s.rough = .20 + .10*grain(uv*2.); }
  else if (m == SHADE) {
    float in_ = dot(n, AIM);
    vec3 q = p - LAMP; vec3 rad = q - AIM*dot(q, AIM);
    if (dot(n, rad) < 0.) { s.colour = vec3(.85, .80, .70); s.glow = vec3(1., .74, .44)*2.6; }
    else { s.colour = vec3(.035, .10, .085); s.rough = .22; }
  } else if (m == BULB) { s.colour = vec3(.9); s.glow = vec3(1., .80, .55)*26.; }
  else if (m == MUG) {
    s.colour = vec3(.66, .63, .57); s.rough = .14;
    if (p.y > .815 && p.y < .824) s.colour = vec3(.05, .14, .28);
  } else if (m == COFFEE) { s.colour = vec3(.045, .018, .008); s.rough = .05; }
  else if (m == BOOK) {
    s.colour = which == 0 ? vec3(.055, .11, .20) : which == 1 ? vec3(.50, .15, .06) : vec3(.70, .50, .16);
    s.colour *= .75 + .5*grain(uv*6.); s.rough = .7;
  } else if (m == SPINE) {
    float cell = clamp(floor((p.y - .98)/.39 + .5), -2., 2.), id = clamp(floor((p.z + .72)/.047 + .5), -17., 17.);
    float h = hash1(id*3.7 + cell*11.), k = hash1(id*1.3 + cell*5.);
    s.colour = h < .2 ? vec3(.34, .07, .045) : h < .38 ? vec3(.05, .12, .16) : h < .55 ? vec3(.50, .37, .19) : h < .7 ? vec3(.08, .13, .07) : h < .85 ? vec3(.56, .51, .42) : vec3(.42, .20, .06);
    s.colour *= .65 + .6*k;
    float y = fract((p.y - .98)/.39 + .5);
    if (n.y > .5) s.colour = vec3(.62, .56, .45);
    else if (k > .45 && (abs(y - .30) < .012 || abs(y - .20) < .012)) { s.colour = vec3(.62, .44, .16); s.shine = vec3(.3, .2, .08); }
    s.rough = .55;
  } else if (m == CLOTH || m == CUSHION) {
    s.colour = vec3(.46, .20, .055)*(.75 + .5*cloud(uv*1.1));
    vec2 t = uv*3.4; float th = grain(t)*.5 + grain(t.yx*1.9)*.5;
    s.colour *= mix(1., .62 + .76*th, detail);
    float rim = pow(1. - max(dot(-v, n), 0.), 3.);
    s.colour += vec3(.30, .15, .05)*rim;
    s.rough = .95; s.shine = vec3(.02);
  } else if (m == MIRROR) { s.colour = vec3(.01); s.shine = vec3(.90, .91, .89); s.rough = .0; }
  else if (m == PAPER) {
    if (which == 1) {
      float rib = abs(fract((p.y - GLOBE.y)/.030) - .5);
      s.colour = vec3(.8, .7, .55); s.glow = vec3(1., .50, .19)*(1.5 + .9*max(dot(-v, n), 0.))*(1. - .30*smoothstep(.42, .5, rib)*detail); s.rough = .9;
    } else { s.colour = vec3(.72, .66, .54)*(.82 + .18*sin(p.y*2600.)*detail); s.rough = .9; }
  } else if (m == FRAME) { s.colour = vec3(.03, .025, .02); s.rough = .3; }
  else if (m == ART) { s.colour = art(p.xy - vec2(1.08, 1.60)); s.rough = .6; }
  else if (m == MARBLE) {
    s.colour = marble(p, n, v, which == 0 ? gB0 : which == 1 ? gB1 : gB2, 0.);
    s.rough = .02; s.shine = vec3(.05);
  } else if (m == EYE) s.colour = eyeball(p, v, which == 0 ? gE0 : gE1, which == 0 ? gG0 : gG1, s.rough, s.shine);
  else if (m == VASE) { float y = p.y - .61; s.colour = mix(vec3(.05, .16, .24), vec3(.42, .40, .33), smoothstep(.13, .19, y + .03*cloud(vec2(atan(p.z + 1.47, p.x + 1.02)*.3, y)))); s.rough = .16; }
  else if (m == PENCIL) { s.colour = vec3(.80, .46, .05); s.rough = .35; vec2 q = turn(p.xz - vec2(.56, .25), .5); if (q.x > .085) s.colour = q.x > .096 ? vec3(.03) : vec3(.70, .50, .30); if (q.x < -.070) s.colour = vec3(.62, .20, .17); }
  return s;
}
`;

  // ---- Light ----------------------------------------------------------------

  const light = `
// Light straight from one lamp, given in the units of the room we are in.
vec3 fromLamp(vec3 p, vec3 n, vec3 v, Stuff s, vec3 at, vec3 aim, float unit, float on, int steps, bool gloss){
  vec3 l = at - p; float d2 = dot(l, l); l /= sqrt(d2);
  float c = cone(l, aim), nl = dot(n, l);
  if (on*c < .002 || nl <= 0.) return vec3(0.);
  float see = shadow(p + n*.0015, at, .036*unit, .10*unit, steps);
  if (see <= 0.) return vec3(0.);
  vec3 e = LAMP_COLOUR*(on*c*see*nl*unit*unit/max(d2, .02*unit*unit));
  vec3 col = e*s.colour/PI;
  if (gloss) {
    float a = max(s.rough*s.rough, .012); a = min(1., a + .036*unit/sqrt(d2)*.5);
    vec3 h = normalize(l - v); float nh = max(dot(n, h), 0.), nv = max(dot(n, -v), .05), a2 = a*a;
    float D = a2/(PI*pow(nh*nh*(a2 - 1.) + 1., 2.));
    float k = a*.5, G = 1./((nl*(1. - k) + k)*(nv*(1. - k) + k)*4.);
    col += e*min(D*G, 40.)*(s.shine + (1. - s.shine)*pow(1. - max(dot(h, l), 0.), 5.));
  }
  return col;
}
`;

  // ---- Collecting light on the grid ------------------------------------------

  const probes = `${head}
layout(location=0) out vec4 o0; layout(location=1) out vec4 o1; layout(location=2) out vec4 o2;
uniform float uFrame, uBlend;
${scene}${matter}${light}
uint seed;
float rnd(){ seed = seed*747796405u + 2891336453u; uint w = ((seed >> ((seed >> 28u) + 4u)) ^ seed)*277803737u; return float((w >> 22u) ^ w)/4294967296.; }
vec3 tame(vec3 c){ return c*min(1., 3./max(max(c.r, max(c.g, c.b)), 1e-4)); } // dimmer, but the same hue
void main(){
  ivec2 t = ivec2(gl_FragCoord.xy);
  int face = t.x/${GRID[0]}, ix = t.x%${GRID[0]}, iy = t.y%${GRID[1]}, iz = t.y/${GRID[1]};
  seed = uint(t.x + t.y*${PROBES.width} + int(uFrame)*${PROBES.width * PROBES.height}); rnd();
  vec4 was0 = texelFetch(uOwn, t, 0), was1 = texelFetch(uAbove, t, 0), was2 = texelFetch(uGlow, t, 0);
  vec3 p = vec3(-2.0, .06, -1.6) + vec3(ix, iy, iz)/vec3(${GRID.map((n) => `${n - 1}.`).join(',')})*vec3(4.0, 2.34, 3.2);
  vec3 axis = vec3(0.); axis[face/2] = face%2 == 0 ? 1. : -1.;
  gBlind = true; enter(0);
  if (map(p) < .015) { o0 = o1 = o2 = vec4(0.); return; }
  vec3 own = vec3(0.), above = vec3(0.), glow = vec3(0.);
  // The lantern is small, so it is asked directly instead of by luck.
  vec3 l = GLOBE - p; float d2 = dot(l, l); l /= sqrt(d2);
  float nl = max(dot(axis, l), 0.);
  if (nl > 0.) glow += GLOBE_COLOUR*nl/max(d2, .05)*shadow(p, GLOBE, .13, .16, 40);
  float a = 6.2832*rnd(), r2 = rnd(), r = sqrt(r2);
  vec3 u = abs(axis.y) < .5 ? vec3(0., 1., 0.) : vec3(1., 0., 0.); u = normalize(cross(u, axis));
  vec3 d = normalize(u*cos(a)*r + cross(axis, u)*sin(a)*r + axis*sqrt(1. - r2));
  vec3 o = p; float far = .02;
  settle(o, d, far);
  if (march(o, d, far, .002, 70)) {
    map(o); int m = gM; vec3 n = vec3(0.);
    for (int i = 0; i < 4; i++) { vec3 k = .5773*(2.*vec3((((i + 3) >> 1)&1), ((i >> 1)&1), (i&1)) - 1.); n += k*map(o + k*.0015); }
    n = normalize(n);
    Stuff s = stuff(m, o, n, d, .2);
    if (s.shine.r > .3) s.colour = s.shine*.7;
    if (outer(o, n) && gL > -4) { o = shrink(o); n = spin(n); d = spin(d); enter(gL - 1); }
    int L = gL;
    vec3 fromOwn = fromLamp(o, n, d, s, LAMP, AIM, 1., 1., 36, false);
    vec3 fromAbove = fromLamp(o, n, d, s, grow(LAMP), unspin(AIM), 1./K, 1., 40, false);
    vec3 iOwn = s.colour*around(uOwn, o, n), iAbove = s.colour*around(uAbove, o, n);
    glow += s.colour*around(uGlow, o, n);
    if (L == 0) { own += fromOwn + iOwn; above += fromAbove + iAbove; }
    else if (L < 0) { above += fromOwn + iOwn; }
    else { own += fromAbove + iAbove + fromOwn + iOwn; }
  }
  own = tame(own); above = tame(above); glow = tame(glow);
  o0 = mix(was0, vec4(own, 1.), uBlend);
  o1 = mix(was1, vec4(above, 1.), uBlend);
  o2 = mix(was2, vec4(glow, 1.), uBlend);
}`;

  // ---- The view ---------------------------------------------------------------

  const view = `${head}
out vec4 colour;
uniform vec3 uAt; uniform mat3 uLook; uniform vec2 uSize; uniform float uZoom, uCount, uBlend, uLens, uFocus;
uniform int uBounces, uSteps;
uniform sampler2D uPast;
${scene}${matter}${light}
uint seed;
float rnd(){ seed = seed*747796405u + 2891336453u; uint w = ((seed >> ((seed >> 28u) + 4u)) ^ seed)*277803737u; return float((w >> 22u) ^ w)/4294967296.; }
void main(){
  seed = uint(gl_FragCoord.x) + uint(gl_FragCoord.y)*4096u + uint(uCount)*16777259u; rnd();
  bool first = uCount < .5;
  vec2 jit = first ? vec2(0.) : vec2(rnd(), rnd()) - .5;
  vec2 uv = (gl_FragCoord.xy + jit - .5*uSize)*uZoom;
  vec3 d = normalize(uLook*vec3(uv, 1.));
  vec3 o = uAt;
  if (!first && uLens > 0.) {
    float a = 6.2832*rnd(), r = sqrt(rnd())*uLens;
    vec3 aim = o + d*uFocus;
    o += uLook*vec3(cos(a)*r, sin(a)*r, 0.);
    d = normalize(aim - o);
  }
  float px = uZoom*.6, far = 0.;
  vec3 sum = vec3(0.), pass = vec3(1.);
  gBlind = true; enter(0);
  for (int b = 0; b < uBounces; b++) {
    if (!march(o, d, far, px, b == 0 ? uSteps : uSteps*2/3)) { sum += pass*vec3(.030, .018, .011); break; }
    float e = max(6e-4, far*px*.8);
    map(o); int m = gM;
    vec3 n = vec3(0.);
    for (int i = 0; i < 4; i++) { vec3 k = .5773*(2.*vec3((((i + 3) >> 1)&1), ((i >> 1)&1), (i&1)) - 1.); n += k*map(o + k*e); }
    n = normalize(n);
    if (dot(n, d) > 0.) n = normalize(n - d*dot(n, d)*1.02);
    vec3 face = n;
    Stuff s = stuff(m, o, n, d, far*px*2.);
    sum += pass*s.glow*((m == SHADE || m == BULB) ? lamp(gL) : 1.);
    if (m == BULB) break;
    vec3 v = d, ro = o;
    int home = gL;
    // How closed-in the spot is, near and wide.
    float open = 1., k = 1.;
    for (int i = 0; i < 4; i++) { float h = .012 + .075*float(i*i); vec3 q = o + face*h; float dd = min(map(q), max(box(grow(q) - vec3(0., 1.21, -.05), vec3(2.22, 1.31, 1.77))*K, 0.)); open -= k*max(h - dd, 0.)/h*.30; k *= .72; }
    open = clamp(open, .08, 1.);
    if (outer(o, face) && gL > -4) { o = shrink(o); n = spin(n); v = spin(v); enter(gL - 1); }
    int L = gL;
    vec3 c = vec3(0.);
    c += fromLamp(o, n, v, s, LAMP, AIM, 1., lamp(L), 44, true);
    c += fromLamp(o, n, v, s, grow(LAMP), unspin(AIM), 1./K, lamp(L - 1), 48, true);
    vec3 soft = around(uOwn, o, n)*lamp(L) + around(uAbove, o, n)*lamp(L - 1) + around(uGlow, o, n);
    c += s.colour*soft*open*1.5;
    vec3 fres = s.shine + (max(vec3(1. - s.rough), s.shine) - s.shine)*pow(1. - max(dot(n, -v), 0.), 5.);
    sum += pass*c;
    float gloss = 1. - smoothstep(.30, .55, s.rough);
    vec3 next = pass*fres*gloss;
    bool more = b + 1 < uBounces && max(next.r, max(next.g, next.b)) > .012;
    // Whatever is not followed is guessed from the light around.
    vec3 bounce = reflect(v, n);
    vec3 guess = around(uOwn, o, bounce)*lamp(L) + around(uAbove, o, bounce)*lamp(L - 1) + around(uGlow, o, bounce);
    sum += pass*fres*(more ? 1. - gloss : 1.)*guess*open;
    if (!more) break;
    pass = next;
    enter(home);
    vec3 nn = home == L ? n : unspin(n);
    vec3 rd = reflect(d, nn);
    if (!first) { float a = 6.2832*rnd(), z = s.rough*s.rough*sqrt(rnd()/(1.02 - rnd()*.9)); vec3 u = normalize(cross(rd, vec3(.31, .8, .51))); rd = normalize(rd + (u*cos(a) + cross(rd, u)*sin(a))*min(z, .6)); }
    if (dot(rd, face) < .01) rd = normalize(rd + face*(.02 - dot(rd, face)));
    d = rd; o = ro + face*max(8e-4, e*2.);
    gBlind = false; enter(home);
  }
  sum *= min(1., 30./max(max(sum.r, max(sum.g, sum.b)), 1e-4));
  colour = vec4(mix(texelFetch(uPast, ivec2(gl_FragCoord.xy), 0).rgb, sum, uBlend), 1.);
}`;

  // ---- To the screen -----------------------------------------------------------

  const print = `${head}
out vec4 colour;
uniform sampler2D uPicture; uniform vec2 uSize, uOut; uniform float uFade, uSmooth, uTime;
vec3 film(vec3 x){ x *= .56; return clamp((x*(2.51*x + .03))/(x*(2.43*x + .59) + .14), 0., 1.); }
vec3 at(vec2 p){ return film(texture(uPicture, p).rgb); }
float luma(vec3 c){ return dot(sqrt(c), vec3(.3, .59, .11)); }
void main(){
  vec2 p = gl_FragCoord.xy/uOut, e = 1./uSize;
  vec3 c = texture(uPicture, p).rgb;
  // A soft halo round bright things, borrowed from the smaller copies.
  vec3 halo = vec3(0.);
  for (int i = 0; i < 8; i++) {
    float a = float(i)*.785 + .3; vec2 r = vec2(cos(a), sin(a))*e;
    halo += min(textureLod(uPicture, p + r*5., 3.).rgb, 6.)*.5 + min(textureLod(uPicture, p + r*14., 4.).rgb, 6.)*.3 + min(textureLod(uPicture, p + r*34., 5.).rgb, 6.)*.2;
  }
  halo /= 8.;
  c = film(c);
  if (uSmooth > .01) {
    // Edges only: average along them until the still picture takes over.
    float n = luma(at(p + vec2(0., e.y))), s = luma(at(p - vec2(0., e.y))), w = luma(at(p - vec2(e.x, 0.))), q = luma(at(p + vec2(e.x, 0.))), m = luma(c);
    float hi = max(m, max(max(n, s), max(w, q))), lo = min(m, min(min(n, s), min(w, q)));
    if (hi - lo > max(.03, hi*.10)) {
      vec2 dir = normalize(vec2(s - n, q - w) + 1e-6)*e;
      vec3 f = .5*(at(p + dir*.5) + at(p - dir*.5)); f = .5*f + .25*(at(p + dir*1.4) + at(p - dir*1.4));
      c = mix(c, f, uSmooth);
    }
  }
  vec3 soft = film(halo);
  c = 1. - (1. - c)*(1. - soft*.10);
  vec2 q = p - .5; c *= 1. - dot(q, q)*.55;
  c = pow(c, vec3(1./2.2));
  c = mix(c, c*c*(3. - 2.*c), .18);
  c += (fract(sin(dot(gl_FragCoord.xy + uTime, vec2(12.9898, 78.233)))*43758.5453) - .5)*.014;
  colour = vec4(c*uFade, 1.);
}`;

  const corner = `#version 300 es
void main(){ vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p*2. - 1., 0., 1.); }`;

  globalThis.YouAreHere.shaders = { corner, probes, view, print, PROBES };
})();
