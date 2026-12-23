// Light, weather and lens of the scene, on WebGL2. The 2D renderer paints flat layers (ground, standing things, things that only
// show in the light, smoke, emitters); this module lights them and returns one finished picture. It knows nothing about the rules.
import { MAP_W, MAP_H } from './data.js';

const HEAD = `#version 300 es
precision highp float; precision highp sampler2D;
uniform vec2 uRes; uniform vec3 uCam; uniform float uT;
const vec2 MAP = vec2(${MAP_W}., ${MAP_H}.);
vec2 world(vec2 uv) { return uCam.xy + (uv - .5) * uRes / uCam.z; }
vec2 view(vec2 w) { return (w - uCam.xy) * uCam.z / uRes + .5; }
float luma(vec3 c) { return dot(c, vec3(.2126, .7152, .0722)); }
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
`;
// Every buffer keeps its first row at the top of the screen, like the 2D canvases do. Only the last pass turns the picture over.
const VERT = `#version 300 es
in vec2 aP; out vec2 vUv; uniform float uFlip;
void main() { vUv = aP; vec2 c = aP * 2. - 1.; gl_Position = vec4(c.x, uFlip > .5 ? -c.y : c.y, 0., 1.); }`;

// Standing pictures rise above the ground they stand on. For each pixel: how far below it that ground lies, and whether something stands there.
const BASE = HEAD + `
in vec2 vUv; out vec4 o; uniform sampler2D uStand, uFoe, uFoot;
void main() {
  float a = max(texture(uStand, vUv).a, texture(uFoe, vUv).a); if (a < .3) { o = vec4(0.); return; }
  float drop = 0.; vec2 st = vec2(0., uCam.z / uRes.y * .22);
  for (int i = 0; i < 15; i++) { if (texture(uFoot, vUv + st * float(i)).r > .04) break; drop += .22; }
  o = vec4(drop > 3.2 ? .5 : drop, a, 0., 1.);
}`;

const SHADOWS = `
uniform sampler2D uSdf, uFoot;
// Soft shadow of the walls. A wall that is struck by the light is lit for about a tile.
float walls(vec2 L, vec2 P, float D, float k) {
  vec2 v = (P - L) / max(D, .001); float t = .12, res = 1., in_ = texture(uSdf, P / MAP).r;
  for (int i = 0; i < 30; i++) {
    if (t >= D) break; float h = texture(uSdf, (L + v * t) / MAP).r, left = D - t;
    if (h < .015) return res * smoothstep(1.3, .1, left);
    if (in_ > 0. || left > 1.5) res = min(res, .12 + k * h / max(left, .05));
    t += clamp(h * .9, .07, 1.6);
  }
  return clamp(res, 0., 1.);
}
// Things on the ground cast shadows whose length follows from their height and the height of the lamp.
float things(vec2 L, vec2 P, float D, float zl, float hp, float gap, float body) {
  vec2 v = (L - P) / max(D, .001); float far = min(D - gap, 6.5); if (far <= .05) return 1.;
  float own = texture(uFoot, view(P)).r > .04 ? 1. : 0., s = mix(1., .25, own * (1. - body)); own *= body;
  for (int i = 1; i <= 22; i++) {
    float q = float(i) / 22., t = far * q * sqrt(q), h = texture(uFoot, view(P + v * t)).r * 3.;
    if (h < .05) { own = 0.; continue; } if (own > .5) continue;
    float ray = hp + (zl - hp) * t / D; s = min(s, smoothstep(-.12, .22, ray - h));
  }
  return s;
}`;

const LAMP_V = HEAD + `
in vec2 aP; in vec4 iA, iB, iC, iD; out vec2 vUv; flat out vec4 A, B, C, D;
void main() { A = iA; B = iB; C = iC; D = iD; vec2 w = iA.xy + (aP * 2. - 1.) * iA.w + vec2(0., (aP.y - 1.) * 1.6); vUv = view(w); gl_Position = vec4(vUv * 2. - 1., 0., 1.); }`;
// A: x, y, height, reach. B: colour, falloff. C: direction, half angle, softness, shadows (1 walls, 2 things as well).
// D: share scattered by the air, lens pattern, hardness, how much it uncovers.
const LAMP = HEAD + SHADOWS + `
in vec2 vUv; flat in vec4 A, B, C, D; layout(location = 0) out vec4 oL; layout(location = 1) out vec4 oD; uniform sampler2D uBase, uNoise;
void main() {
  vec4 b = texture(uBase, vUv); vec2 P = world(vUv) + vec2(0., b.r), d = A.xy - P; float R = length(d); if (R > A.w) discard;
  float q = R / A.w, att = 1. - q * q; att *= att; att /= 1. + B.w * q * q; if (C.y < 3.1) att *= mix(.42, 1., smoothstep(.4, 3.6, R));
  float I = 1.;
  if (C.y < 3.1) {
    float a = atan(-d.y, -d.x) - C.x; a = abs(atan(sin(a), cos(a)));
    I = smoothstep(C.y, C.y - C.z, a) * smoothstep(.05, .5, R);
    if (D.y > 0.) { // rings and streaks of a worn reflector
      float u = a / C.y; float ring = .86 + .3 * smoothstep(.34, .0, u) + .16 * smoothstep(.12, .0, abs(u - .62));
      float streak = texture(uNoise, vec2((atan(-d.y, -d.x) - C.x) * .55 + 3.1, .37)).r; I *= mix(1., ring * (.82 + .36 * streak), D.y);
    }
  }
  if (I * att < .002) discard;
  if (C.w > .5) I *= walls(A.xy, P, R, D.z);
  if (C.w > 1.5 && I > .002) I *= mix(1., things(A.xy, P, R, A.z, b.r, C.y < 3.1 ? .75 : .5, step(.3, b.g)), .93);
  vec3 c = B.rgb * I * att; float l = luma(c); vec3 n = normalize(vec3(d, max(.2, A.z - b.r * .5)));
  oL = vec4(c, l * D.x); oD = vec4(n * l, l * D.w);
}`;
// Morning sun: low, warm, over thawed ground only. Long shadows of walls and machines.
const SUN = HEAD + `
in vec2 vUv; layout(location = 0) out vec4 oL; layout(location = 1) out vec4 oD;
uniform sampler2D uSdf, uFoot, uBase, uMem, uNoise; uniform vec3 uSun; uniform vec3 uSunDir;
void main() {
  vec4 b = texture(uBase, vUv); vec2 P = world(vUv) + vec2(0., b.r); vec4 m = texture(uMem, P / MAP); float k = m.b; if (k < .01 || P.x < 0. || P.y < 0. || P.x > MAP.x || P.y > MAP.y) discard;
  float body = step(.3, b.g); vec2 v = uSunDir.xy; float own = texture(uFoot, view(P)).r > .04 ? 1. : 0., s = mix(1., .3, own * (1. - body)), rock = texture(uSdf, P / MAP).r;
  own *= body;
  for (int i = 1; i <= 20; i++) {
    float q = float(i) / 20., t = 5.2 * q * sqrt(q), ray = b.r + t * uSunDir.z; vec2 w = P + v * t;
    if (rock > 0.) { float h = texture(uSdf, w / MAP).r; s = min(s, 1. - smoothstep(.10, -.12, h) * smoothstep(1.75, 1.1, ray)); }
    float h = texture(uFoot, view(w)).r * 3.; if (h < .05) { own = 0.; continue; } if (own < .5) s = min(s, smoothstep(-.1, .3, ray - h));
  }
  float cloud = texture(uNoise, P * .011 + vec2(uT * .004, uT * .0013)).r; s *= .55 + .55 * smoothstep(.36, .62, cloud);
  vec3 c = uSun * s * k; float l = luma(c); oL = vec4(c, l * .22); oD = vec4(normalize(vec3(v, uSunDir.z)) * l, 0.);
}`;

const SCENE = HEAD + `
in vec2 vUv; out vec4 o;
uniform sampler2D uGround, uStand, uFoe, uAir, uGlow, uBase, uL0, uL1, uSdf, uMelt, uZone, uMem, uNoise, uEcho;
uniform vec2 uPx; uniform vec4 uMeltR, uGrow; uniform vec3 uNight, uDay, uMoon, uFog, uSky; uniform vec4 uMe; uniform vec4 uBlink; uniform float uSnow;
vec3 lin(vec3 c) { return c * c * (c * .305306 + .682171) + c * .012523; }
float fbm(vec2 p) { return texture(uNoise, p).r * .55 + texture(uNoise, p * 2.13 + .37).g * .3 + texture(uNoise, p * 4.7 + .11).b * .15; }
float pick(vec4 v, float z) { return z < .5 ? v.x : z < 1.5 ? v.y : z < 2.5 ? v.z : v.w; }
// Falling snow in three depths. Nearer flakes are larger and move faster over the ground.
float flakes(vec2 w, float n, float size, vec2 wind) {
  vec2 p = w * n - wind * uT, id = floor(p), f = fract(p); float h = hash(id), g = hash(id + 17.3); if (h > uSnow) return 0.;
  vec2 c = vec2(.25 + .5 * g + .12 * sin(uT * (1. + g) + g * 40.), .25 + .5 * fract(h * 37.)); return smoothstep(size, size * .25, length((f - c) * vec2(1., .82)));
}
void main() {
  vec2 w = world(vUv); vec4 b = texture(uBase, vUv); vec2 P = w + vec2(0., b.r);
  float drift = fbm(w * .021 + vec2(uT * .006, uT * .002)), in_ = step(0., w.x) * step(0., w.y) * step(w.x, MAP.x) * step(w.y, MAP.y);
  vec2 wob = (vec2(texture(uNoise, w * .09).r, texture(uNoise, w * .09 + .5).g) - .5) * 1.5;
  float known = smoothstep(.12, .8, texture(uMem, (w + wob) / MAP).r) * in_; vec4 m = texture(uMem, P / MAP);
  float zone = floor(texture(uZone, w / MAP).r * 255. + .5), dn = texture(uMelt, w / MAP).r, d = zone < .5 ? -60. : dn - pick(uMeltR, zone), sdf = texture(uSdf, w / MAP).r;
  float frozen = smoothstep(-.05, .3, d), floor_ = smoothstep(-.02, .12, sdf);

  vec4 g = texture(uGround, vUv), s = texture(uStand, vUv), e = texture(uFoe, vUv), l0 = texture(uL0, vUv), l1 = texture(uL1, vUv);
  float seen = max(smoothstep(.012, .12, l1.w), m.g); e *= seen;
  float up = s.a, body = max(up, e.a);
  vec3 c = g.rgb * (1. - s.a) + s.rgb; c = c * (1. - e.a) + e.rgb;
  // Relief from the painted light and dark, rounded rims from the silhouettes.
  vec2 r = uPx * mix(1.6, 1.15, body); vec3 W = vec3(.3, .59, .11);
  #define H(q) dot(mix(texture(uGround, q).rgb, vec3(0.), texture(uStand, q).a) + texture(uStand, q).rgb, W)
  vec2 dx = vec2(r.x, 0.), dy = vec2(0., r.y);
  vec2 slope = vec2(H(vUv - dx) - H(vUv + dx), H(vUv - dy) - H(vUv + dy));
  vec2 R = uPx * 3.4; float rx = texture(uStand, vUv - vec2(R.x, 0.)).a + texture(uFoe, vUv - vec2(R.x, 0.)).a * seen - texture(uStand, vUv + vec2(R.x, 0.)).a - texture(uFoe, vUv + vec2(R.x, 0.)).a * seen;
  float ry = texture(uStand, vUv - vec2(0., R.y)).a + texture(uFoe, vUv - vec2(0., R.y)).a * seen - texture(uStand, vUv + vec2(0., R.y)).a - texture(uFoe, vUv + vec2(0., R.y)).a * seen;
  float deep = frozen * (1. - body);
  vec3 N = normalize(vec3(slope * mix(mix(1.5, 1.25, body), 3.4, deep) - vec2(rx, ry) * .55 * body + vec2(0., .28) * body, 1.));

  vec3 al = lin(c); float lu = luma(al);
  // Large, slow variation takes the repeat out of the floors.
  float big = fbm(w * .0135), mid = texture(uNoise, w * .047 + .2).g;
  al *= mix(1., .62 + .62 * big + .22 * mid, (1. - body) * floor_);
  al = mix(al, al * vec3(.90, 1.0, 1.16) * 1.10, deep * .6);
  float wall = 1. - floor_; al *= mix(1., mix(1., .16, smoothstep(.5, 2.7, -sdf)), wall * (1. - body));

  // Thawed ground is wet near the melting edge and keeps puddles where it dips.
  float thaw = (1. - frozen) * (1. - body) * floor_, dip = texture(uNoise, w * .024 + .37).r * .82 + texture(uNoise, w * .05 + .1).g * .18;
  float bay = dip - (1. - texture(uMem, w / MAP).a) * .30, puddle = smoothstep(.716, .734, bay) * thaw * (zone < .5 ? smoothstep(.25, .5, m.b) : 1.), edge = zone < .5 ? 0. : exp(min(0., d) * .55), wet = clamp(max(puddle, max(edge * .9, .28) * thaw), 0., 1.);
  al *= mix(vec3(1.), vec3(.60, .63, .66), wet * .75); al *= mix(1., .62, smoothstep(.668, .716, bay) * thaw) * mix(vec3(1.), vec3(.38, .45, .47), puddle);

  vec3 day = mix(uNight, uDay, m.b), amb = mix(uMoon, day, m.g);
  float ao = mix(mix(.42, 1., smoothstep(0., .85, sdf)), 1., max(body, wall)); amb *= ao;
  // Out of the light, the ground is only remembered: cold, pale and fading with distance.
  float gone = 1. - m.g, far = distance(w, uMe.xy); float ghost = gone * smoothstep(.10, .0, luma(l0.rgb));
  al = mix(al, vec3(lu) * vec3(.80, .95, 1.2), ghost * .72); amb *= mix(1., mix(1., .3, smoothstep(5., 19., far)), gone);
  vec3 Ld = normalize(vec3(l1.xyz) + vec3(0., 0., 1e-5)); float nl = max(0., dot(N, Ld)) / max(.35, Ld.z), relief = clamp(mix(1., nl, .85), .12, mix(2.4, 1.5, body)) * mix(1., .80, e.a);
  float ambN = 1. + N.y * .35 - N.x * .12; amb += vec3(.045, .064, .10) * e.a; // a machine keeps an outline even in the shade
  vec3 col = al * (amb * ambN + l0.rgb * relief);

  // Glints: wet stone, metal edges, snow crystals.
  float lum = luma(l0.rgb), spec = pow(max(0., dot(normalize(N * vec3(1., 1., 1.) + vec3(0.)), normalize(Ld + vec3(0., 0., 1.)))), mix(18., 60., wet));
  col += l0.rgb * spec * (wet * .20 + body * .05 + .012);
  vec2 cell = floor(w * 20.); float tw = hash(cell), tilt = fract(tw * 7. + dot(Ld.xy, vec2(1.7, 2.3)) + dot(uCam.xy, vec2(.31, .23)));
  col += (l0.rgb * 1.7 + amb * .5) * deep * floor_ * smoothstep(.30, .66, lu) * step(.982, tw) * smoothstep(.72, 1., tilt) * (1. - ghost * .8);
  // Puddles hold the sky and the lamps around them.
  // The bed shows through dark water; sky and lamps lie on it in bands that the wind breaks up.
  if (puddle > .001) {
    float r1 = texture(uNoise, w * vec2(.085, .30) + vec2(uT * .010, uT * .013)).r, r2 = texture(uNoise, w * vec2(.21, .62) - vec2(uT * .017, -uT * .009)).g, rip = r1 * .62 + r2 * .38 - .5, pool = smoothstep(.722, .80, bay);
    float band = smoothstep(-.03, .10, rip), cloud = smoothstep(.36, .66, texture(uNoise, w * .017 + uT * .0011).r);
    vec3 e1 = min(texture(uEcho, vUv + vec2(rip * .010, -.014 - rip * .012)).rgb, vec3(.9)), e2 = min(texture(uEcho, vUv + vec2(rip * .020, -.050 - rip * .030)).rgb, vec3(.9));
    vec3 sky = mix(amb * .10, uSky * (.010 + (.035 + .16 * cloud * pool) * band), m.b);
    col += (sky + (e1 * .16 + e2 * .20) * (.35 + .65 * band)) * puddle + l0.rgb * puddle * smoothstep(.115, .20, rip) * (.10 + .30 * pool);
    float shore = 1. - smoothstep(.724, .742, bay); vec2 bank = vec2(dFdx(bay), dFdy(bay)); bank /= max(length(bank), 1e-6); col += (l0.rgb * .10 + amb * .04) * shore * puddle * max(0., dot(bank, normalize(Ld.xy + 1e-4)));
  }
  // Meltwater line: a bright rim where the snow lets go.
  float rim = zone < .5 ? 0. : exp(-pow((d + .05) * 4.2, 2.)); col += (l0.rgb * .5 + amb) * rim * .35 * (1. - body) * floor_;
  // While a district thaws, warm light runs along with the front: a thin edge, and a glow on the ground just behind it.
  float run = pick(uBlink, zone); if (run > .001) { float lip = exp(-pow((d + .22) * 4.6, 2.)), glow = exp(-pow(max(0., -d) * .42, 2.)) * step(d, .4) * smoothstep(.4, -.3, d); col += run * (vec3(1., .66, .30) * lip * (.12 + .75 * mid * mid) + (al * 2.6 + .015) * vec3(1.30, .80, .38) * glow) * (1. - body * .45); }

  // Air: smoke takes the light of the place, frozen land is hazy, beams show in it.
  vec4 a = texture(uAir, vUv); col = col * (1. - a.a) + lin(a.a > .001 ? a.rgb / a.a : vec3(0.)) * a.a * (amb * 1.25 + l0.rgb * .85);
  float haze = mix(.035, .058, frozen) * (.25 + 2.6 * drift * drift); vec3 tone = l0.rgb / max(lum, .001);
  col += tone * l0.a * haze + (amb * .30 + uFog * .35 * gone) * frozen * smoothstep(.40, .78, drift) * .55;
  // Snow in the air.
  vec2 pc = uCam.xy, pw = w - pc; float near = frozen; vec3 fl = l0.rgb * 1.1 + amb * 1.5;
  float sn = flakes(pc * 1.05 + pw, 1.35, .050, vec2(-.7, 1.5)) * .9 + flakes(pc * 1.12 + pw + 31., .82, .044, vec2(-.75, 1.45)) + flakes(pc * 1.0 + pw + 7., 2.6, .070, vec2(-.8, 2.)) * .55;
  col += fl * sn * mix(.10 * (1. - m.b), .75, near);
  // Pollen in the sun.
  float mote = flakes(pc * 1.04 + pw + 13., .62, .030, vec2(.10, -.06) + vec2(sin(uT * .31), cos(uT * .23)) * .02); col += l0.rgb * vec3(1., .86, .56) * mote * .55 * m.b * (1. - frozen);

  col += lin(texture(uGlow, vUv).rgb) * 3.1;
  // Nobody has looked there yet.
  vec3 fog = uFog * (.32 + 1.15 * drift * drift + .22 * texture(uNoise, w * .06 + vec2(uT * .012, uT * .004)).g);
  col = mix(fog, col, known);
  o = vec4(col, 1.);
}`;

const DOWN = HEAD + `
in vec2 vUv; out vec4 o; uniform sampler2D uSrc; uniform vec2 uPx; uniform float uCut;
vec3 s(vec2 d) { return min(texture(uSrc, vUv + d * uPx).rgb, vec3(24.)); }
void main() {
  vec3 c = s(vec2(0.)) * .125 + (s(vec2(-1., -1.)) + s(vec2(1., -1.)) + s(vec2(-1., 1.)) + s(vec2(1., 1.))) * .125
    + (s(vec2(-2., 0.)) + s(vec2(2., 0.)) + s(vec2(0., -2.)) + s(vec2(0., 2.))) * .0625 + (s(vec2(-2., -2.)) + s(vec2(2., -2.)) + s(vec2(-2., 2.)) + s(vec2(2., 2.))) * .03125;
  if (uCut > 0.) { float l = max(c.r, max(c.g, c.b)), k = max(0., l - uCut); c *= k / (l + .0001) * smoothstep(0., .5, k + .1); }
  o = vec4(c, 1.);
}`;
const UP = HEAD + `
in vec2 vUv; out vec4 o; uniform sampler2D uSrc; uniform vec2 uPx; uniform float uCut;
void main() {
  vec4 d = vec4(uPx, -uPx.x, 0.); vec3 c = texture(uSrc, vUv).rgb * 4.;
  c += (texture(uSrc, vUv + vec2(d.x, 0.)).rgb + texture(uSrc, vUv - vec2(d.x, 0.)).rgb + texture(uSrc, vUv + vec2(0., d.y)).rgb + texture(uSrc, vUv - vec2(0., d.y)).rgb) * 2.;
  c += texture(uSrc, vUv + d.xy).rgb + texture(uSrc, vUv - d.xy).rgb + texture(uSrc, vUv + d.zy).rgb + texture(uSrc, vUv - d.zy).rgb; o = vec4(c / 16. * uCut, 1.);
}`;
const LENS = HEAD + `
in vec2 vUv; out vec4 o; uniform sampler2D uSrc, uBloom, uWide, uNoise; uniform vec4 uWave[3]; uniform vec4 uMood; uniform vec3 uLift, uGain; uniform vec2 uPx;
vec3 film(vec3 x) { x *= .86; return clamp((x * (2.51 * x + .03)) / (x * (2.43 * x + .59) + .14), 0., 1.); }
void main() {
  vec2 uv = vUv, asp = vec2(uRes.x / uRes.y, 1.), q = (uv - .5) * asp; float edge = dot(q, q);
  // Pressure waves bend the picture as they pass; hot air over furnaces shimmers.
  for (int i = 0; i < 3; i++) { vec4 W = uWave[i]; if (W.w <= 0.) continue; vec2 v = (uv - W.xy) * asp; float r = length(v), k = exp(-pow((r - W.z) * 26., 2.)) * W.w; uv -= v / max(r, .001) / asp * k * .022; }
  vec3 heat = texture(uWide, uv).rgb; float hot = clamp((heat.r - heat.b * 1.4) * .9, 0., 1.);
  vec2 sh = vec2(texture(uNoise, uv * asp * 2.1 + vec2(0., uT * .22)).r - .5, texture(uNoise, uv * asp * 2.1 + vec2(.4, uT * .19)).g - .5); uv += sh * hot * .0022;
  // Frost creeps in from the rim while the filter runs out.
  float ice = 0.; if (uMood.x > 0.) { float n = texture(uNoise, vUv * asp * .9).r * .6 + texture(uNoise, vUv * asp * 3.1).g * .4, f = abs(texture(uNoise, vUv * asp * 5.3).b - .5) * 2.; ice = smoothstep(.62 - uMood.x * .42, .98 - uMood.x * .3, edge * 1.35 + n * .42) * uMood.x; uv += (vec2(n, f) - .5) * ice * .018; }
  float ca = (.0006 + uMood.y * .006) * (edge * 2.); vec2 cd = normalize(q + 1e-5) / asp * ca;
  vec3 c = vec3(texture(uSrc, uv - cd).r, texture(uSrc, uv).g, texture(uSrc, uv + cd).b);
  c += texture(uBloom, uv).rgb * .16 + heat * .02;
  c = mix(c, vec3(.55, .72, .9) * (.18 + luma(c) * .8) + .012, ice * .8);
  c *= 1. - smoothstep(.28, 1.25, edge) * .52;
  c = film(c * uMood.w);
  c = pow(c, vec3(1. / 2.2)); float l = luma(c); c = mix(vec3(l), c, 1.02);
  c = c * uGain + uLift * (1. - c) * (1. - c);
  c = mix(c, vec3(l * .72, l * .16, l * .12) + vec3(.10, .0, .0), uMood.y * .55 * smoothstep(.02, .8, edge));
  c = mix(c, vec3(l) * vec3(.62, .72, .84), uMood.z);
  float n = hash(floor(vUv / uPx) + fract(uT) * 61.7) - .5; c += n * .020 * (1. - l * .6);
  o = vec4(c, 1.);
}`;

// Distance to the nearest set cell, exact, in cells (Felzenszwalb and Huttenlocher).
function edt(on, w, h) {
  const INF = 1e9, f = new Float64Array(w * h), n = Math.max(w, h), v = new Int32Array(n), z = new Float64Array(n + 1), a = new Float64Array(n);
  for (let i = 0; i < f.length; i++) f[i] = on[i] ? 0 : INF;
  const pass = (at, step, len) => {
    for (let i = 0; i < len; i++) a[i] = f[at + i * step]; let k = 0; v[0] = 0; z[0] = -INF; z[1] = INF;
    for (let q = 1; q < len; q++) { let s; do { const r = v[k]; s = (a[q] + q * q - a[r] - r * r) / (2 * q - 2 * r); } while (s <= z[k] && --k > -1); k++; v[k] = q; z[k] = s; z[k + 1] = INF; }
    k = 0; for (let q = 0; q < len; q++) { while (z[k + 1] < q) k++; f[at + q * step] = (q - v[k]) * (q - v[k]) + a[v[k]]; }
  };
  for (let x = 0; x < w; x++) pass(x, w, h); for (let y = 0; y < h; y++) pass(y * w, 1, w); return f;
}
const SDF = 4; // samples per tile
export function rockField(rock) {
  const w = MAP_W * SDF, h = MAP_H * SDF, a = new Uint8Array(w * h), b = new Uint8Array(w * h), out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const r = rock[(y / SDF | 0) * MAP_W + (x / SDF | 0)] ? 1 : 0; a[y * w + x] = r; b[y * w + x] = 1 - r; }
  const p = edt(a, w, h), q = edt(b, w, h); for (let i = 0; i < out.length; i++) out[i] = Math.max(-8, Math.min(12, (Math.sqrt(p[i]) - Math.sqrt(q[i]) + (a[i] ? 0.5 : -0.5)) / SDF)); return out;
}
// Tiling value noise in three independent channels.
function noise(n = 256) {
  const d = new Uint8Array(n * n * 4); let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  for (let c = 0; c < 4; c++) {
    const sum = new Float32Array(n * n); let amp = 1, all = 0;
    for (let k = 8; k <= 128; k *= 2, amp *= 0.55) {
      const g = Float32Array.from({ length: k * k }, rnd); all += amp;
      for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const u = x / n * k, v = y / n * k, i = u | 0, j = v | 0, a = u - i, b = v - j, s = a * a * (3 - 2 * a), t = b * b * (3 - 2 * b), p = (i + 1) % k, q = (j + 1) % k; sum[y * n + x] += amp * ((g[j * k + i] * (1 - s) + g[j * k + p] * s) * (1 - t) + (g[q * k + i] * (1 - s) + g[q * k + p] * s) * t); }
    }
    for (let i = 0; i < n * n; i++) d[i * 4 + c] = Math.max(0, Math.min(255, ((sum[i] / all - 0.5) * 1.5 + 0.5) * 255));
  }
  return d;
}

const FLOATS = 16; // per lamp
export class Stage {
  constructor() {
    this.canvas = document.createElement('canvas'); this.ok = false; this.w = this.h = 0; this.data = new Float32Array(FLOATS * 96);
    const gl = this.gl = this.canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    if (!gl || !(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'))) return;
    this.canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); this.ok = false; });
    this.canvas.addEventListener('webglcontextrestored', () => { this.build(); this.of = null; });
    this.build();
  }
  build() {
    const gl = this.gl; this.prog = {}; this.tex = {}; this.fb = {}; this.w = this.h = 0;
    try {
      for (const [k, v, f] of [['base', VERT, BASE], ['lamp', LAMP_V, LAMP], ['sun', VERT, SUN], ['scene', VERT, SCENE], ['down', VERT, DOWN], ['up', VERT, UP], ['lens', VERT, LENS]]) this.prog[k] = this.link(k, v, f);
    } catch (e) { console.warn('stage: ' + e.message); this.error = e.message; return; }
    const quad = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    this.flat = gl.createVertexArray(); gl.bindVertexArray(this.flat); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.many = gl.createVertexArray(); gl.bindVertexArray(this.many); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.inst = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.inst); gl.bufferData(gl.ARRAY_BUFFER, this.data.byteLength, gl.DYNAMIC_DRAW);
    for (let i = 0; i < 4; i++) { gl.enableVertexAttribArray(1 + i); gl.vertexAttribPointer(1 + i, 4, gl.FLOAT, false, FLOATS * 4, i * 16); gl.vertexAttribDivisor(1 + i, 1); }
    gl.bindVertexArray(null); gl.disable(gl.DITHER); this.ok = true;
    this.put('noise', gl.RGBA8, 256, 256, gl.RGBA, gl.UNSIGNED_BYTE, noise(), gl.LINEAR, gl.REPEAT);
  }
  link(name, v, f) {
    const gl = this.gl, p = gl.createProgram(); for (const [t, s] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]]) { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(name + ': ' + gl.getShaderInfoLog(o)); gl.attachShader(p, o); }
    ['aP', 'iA', 'iB', 'iC', 'iD'].forEach((n, i) => gl.bindAttribLocation(p, i, n)); gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(name + ': ' + gl.getProgramInfoLog(p));
    const u = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); let unit = 0; gl.useProgram(p);
    for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i), k = a.name.replace('[0]', ''), at = gl.getUniformLocation(p, a.name); u[k] = { at, type: a.type }; if (a.type === gl.SAMPLER_2D) { u[k].unit = unit; gl.uniform1i(at, unit++); } }
    return { p, u };
  }
  // Creates or refills a data texture.
  put(k, inner, w, h, fmt, type, data, filter = this.gl.LINEAR, wrap = this.gl.CLAMP_TO_EDGE) {
    const gl = this.gl; let t = this.tex[k]; gl.activeTexture(gl.TEXTURE0); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    if (!t || t.w !== w || t.h !== h) { if (t) gl.deleteTexture(t.t); t = this.tex[k] = { t: gl.createTexture(), w, h }; gl.bindTexture(gl.TEXTURE_2D, t.t); gl.texImage2D(gl.TEXTURE_2D, 0, inner, w, h, 0, fmt, type, data); for (const [a, b] of [[gl.TEXTURE_MIN_FILTER, filter], [gl.TEXTURE_MAG_FILTER, filter], [gl.TEXTURE_WRAP_S, wrap], [gl.TEXTURE_WRAP_T, wrap]]) gl.texParameteri(gl.TEXTURE_2D, a, b); } else { gl.bindTexture(gl.TEXTURE_2D, t.t); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, fmt, type, data); }
  }
  // Takes over a 2D canvas as it is.
  take(k, c) {
    const gl = this.gl; let t = this.tex[k]; gl.activeTexture(gl.TEXTURE0); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    if (!t) { t = this.tex[k] = { t: gl.createTexture() }; gl.bindTexture(gl.TEXTURE_2D, t.t); for (const [a, b] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, a, b); } else gl.bindTexture(gl.TEXTURE_2D, t.t);
    if (t.w === c.width && t.h === c.height) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, c); else { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, c); t.w = c.width; t.h = c.height; }
  }
  target(k, w, h, n = 1) {
    const gl = this.gl; let f = this.fb[k]; if (f && f.w === w && f.h === h) return f; if (f) { for (const t of f.t) gl.deleteTexture(t); gl.deleteFramebuffer(f.f); }
    f = this.fb[k] = { f: gl.createFramebuffer(), t: [], w, h }; gl.bindFramebuffer(gl.FRAMEBUFFER, f.f);
    for (let i = 0; i < n; i++) { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null); for (const [a, b] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, a, b); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0); f.t.push(t); }
    gl.drawBuffers(f.t.map((_, i) => gl.COLOR_ATTACHMENT0 + i)); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); return f;
  }
  run(name, to, u, count = 0) {
    const gl = this.gl, { p, u: U } = this.prog[name]; gl.bindFramebuffer(gl.FRAMEBUFFER, to ? to.f : null); gl.viewport(0, 0, to ? to.w : this.canvas.width, to ? to.h : this.canvas.height); gl.useProgram(p);
    for (const src of [this.common, u]) for (const k in src) {
      const q = U[k], v = src[k]; if (!q) continue;
      if (q.unit !== undefined) { gl.activeTexture(gl.TEXTURE0 + q.unit); gl.bindTexture(gl.TEXTURE_2D, typeof v === 'string' ? this.tex[v].t : v); }
      else if (q.type === gl.FLOAT) gl.uniform1f(q.at, v); else if (q.type === gl.FLOAT_VEC2) gl.uniform2fv(q.at, v); else if (q.type === gl.FLOAT_VEC3) gl.uniform3fv(q.at, v); else gl.uniform4fv(q.at, v);
    }
    if (count) { gl.bindVertexArray(this.many); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count); } else { gl.bindVertexArray(this.flat); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }
  }
  // The unchanging shape of a map: walls, and how far every point lies from the relay that thaws it.
  survey(rock, ground) {
    const gl = this.gl; this.put('sdf', gl.R16F, MAP_W * SDF, MAP_H * SDF, gl.RED, gl.FLOAT, rockField(rock));
    this.put('melt', gl.R16F, ground.w, ground.h, gl.RED, gl.FLOAT, ground.dn); this.put('zone', gl.R8, ground.w, ground.h, gl.RED, gl.UNSIGNED_BYTE, ground.zn, gl.NEAREST);
  }
  // Per tile: known, lit, morning.
  tiles(d) { this.put('mem', this.gl.RGBA8, MAP_W, MAP_H, this.gl.RGBA, this.gl.UNSIGNED_BYTE, d); }
  // L: canvases of the layers. lamps: [{ x, y, z, r, c: [r, g, b], fall, a, half, soft, cast, haze, lens, hard, seen }]. v: view and mood.
  render(L, lamps, v) {
    const gl = this.gl, W = L.ground.width, H = L.ground.height, k = v.half || 0.5, lw = Math.max(1, Math.round(W * k)), lh = Math.max(1, Math.round(H * k));
    if (this.canvas.width !== W || this.canvas.height !== H) { this.canvas.width = W; this.canvas.height = H; }
    for (const n of ['ground', 'stand', 'foe', 'air', 'glow', 'foot']) this.take(n, L[n]);
    this.common = { uRes: v.res, uCam: v.cam, uT: v.t, uFlip: 0 }; gl.disable(gl.BLEND);
    const base = this.target('base', lw, lh), light = this.target('light', lw, lh, 2), hdr = this.target('hdr', W, H);
    this.run('base', base, { uStand: 'stand', uFoe: 'foe', uFoot: 'foot' });
    gl.bindFramebuffer(gl.FRAMEBUFFER, light.f); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    const n = Math.min(96, lamps.length), d = this.data;
    for (let i = 0, o = 0; i < n; i++) { const q = lamps[i]; for (const x of [q.x, q.y, q.z ?? 1, q.r, ...q.c, q.fall ?? 3, q.a || 0, q.half ?? 3.2, q.soft ?? 0.1, q.cast ?? 1, q.haze ?? 0.6, q.lens || 0, q.hard ?? 5, q.seen ?? 1]) d[o++] = x; }
    if (n) { gl.bindBuffer(gl.ARRAY_BUFFER, this.inst); gl.bufferSubData(gl.ARRAY_BUFFER, 0, d, 0, n * FLOATS); this.run('lamp', light, { uBase: base.t[0], uSdf: 'sdf', uFoot: 'foot', uNoise: 'noise' }, n); }
    if (v.sun[0] > 0.001) this.run('sun', light, { uBase: base.t[0], uSdf: 'sdf', uFoot: 'foot', uMem: 'mem', uNoise: 'noise', uSun: v.sun, uSunDir: v.sunDir });
    gl.disable(gl.BLEND);
    // The echo of the last picture lies in the puddles.
    const sizes = []; for (let i = 0, a = W >> 1, b = H >> 1; i < 6 && a > 8 && b > 8; i++, a >>= 1, b >>= 1) sizes.push([a, b]); const mips = sizes.map(([a, b], i) => this.target('b' + i, a, b)), wide = mips[Math.min(3, mips.length - 1)];
    this.run('scene', hdr, { uGround: 'ground', uStand: 'stand', uFoe: 'foe', uAir: 'air', uGlow: 'glow', uBase: base.t[0], uL0: light.t[0], uL1: light.t[1], uSdf: 'sdf', uMelt: 'melt', uZone: 'zone', uMem: 'mem', uNoise: 'noise', uEcho: mips[Math.min(2, mips.length - 1)].t[0], uPx: [1 / W, 1 / H], ...v.scene });
    let src = hdr; mips.forEach((m, i) => { this.run('down', m, { uSrc: src.t[0], uPx: [1 / src.w, 1 / src.h], uCut: i ? 0 : v.cut ?? 0.85 }); src = m; });
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); for (let i = mips.length - 1; i > 0; i--) this.run('up', mips[i - 1], { uSrc: mips[i].t[0], uPx: [1 / mips[i].w, 1 / mips[i].h], uCut: 0.85 }); gl.disable(gl.BLEND);
    this.run('lens', null, { uFlip: 1, uSrc: hdr.t[0], uBloom: mips[0].t[0], uWide: wide.t[0], uNoise: 'noise', uPx: [1 / W, 1 / H], ...v.lens });
    return this.canvas;
  }
}
