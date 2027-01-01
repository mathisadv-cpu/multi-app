// Améliore les images d'une vidéo sur la carte graphique : nettoyage, agrandissement, réduction, images intermédiaires.
// EASU (contours) et RCAS (netteté) viennent de FidelityFX Super Resolution 1.0.
// Copyright (c) 2021 Advanced Micro Devices, Inc., licence MIT. Le réseau de neurones est décrit dans networks.js.
// Utilisé par l'interface (test de la carte) et, via main.rs, par src-tauri/src/upscale.js.
const createUpscaler = (canvas) => {
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false, powerPreference: "high-performance" });
  if (!gl?.getExtension("EXT_color_buffer_float")) return null;

  const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform sampler2D image;
uniform vec2 size; // taille de sortie
uniform float sharp;
uniform float strength;
out vec4 color;
ivec2 edge;
vec3 at(ivec2 p) { return texelFetch(image, clamp(p, ivec2(0), edge), 0).rgb; }
float luma(vec3 c) { return .5 * c.r + c.g + .5 * c.b; }
`;
  const EASU = `${HEAD}
void tap(inout vec3 sum, inout float total, vec2 off, vec2 dir, vec2 len, float lobe, float clip, vec3 c) {
  vec2 v = vec2(dot(off, dir), dot(off, vec2(-dir.y, dir.x))) * len;
  float d = min(dot(v, v), clip);
  float b = .4 * d - 1.;
  float a = lobe * d - 1.;
  float w = (1.5625 * b * b - .5625) * a * a;
  sum += c * w;
  total += w;
}
void edges(inout vec2 dir, inout float len, float w, float a, float b, float c, float d, float e) {
  vec2 delta = vec2(d - b, e - a);
  vec2 peak = max(vec2(abs(d - c), abs(e - c)), vec2(abs(c - b), abs(c - a)));
  vec2 l = clamp(abs(delta) / max(peak, 1e-5), 0., 1.);
  dir += delta * w;
  len += dot(l * l, vec2(w));
}
void main() {
  ivec2 source = textureSize(image, 0);
  edge = source - 1;
  vec2 p = gl_FragCoord.xy * vec2(source) / size - .5;
  ivec2 o = ivec2(floor(p));
  p -= vec2(o);
  vec3 b = at(o + ivec2(0, -1)), c = at(o + ivec2(1, -1));
  vec3 e = at(o + ivec2(-1, 0)), f = at(o), g = at(o + ivec2(1, 0)), h = at(o + ivec2(2, 0));
  vec3 i = at(o + ivec2(-1, 1)), j = at(o + ivec2(0, 1)), k = at(o + ivec2(1, 1)), l = at(o + ivec2(2, 1));
  vec3 n = at(o + ivec2(0, 2)), q = at(o + ivec2(1, 2));
  float bL = luma(b), cL = luma(c), eL = luma(e), fL = luma(f), gL = luma(g), hL = luma(h);
  float iL = luma(i), jL = luma(j), kL = luma(k), lL = luma(l), nL = luma(n), qL = luma(q);
  vec2 dir = vec2(0);
  float len = 0.;
  edges(dir, len, (1. - p.x) * (1. - p.y), bL, eL, fL, gL, jL);
  edges(dir, len, p.x * (1. - p.y), cL, fL, gL, hL, kL);
  edges(dir, len, (1. - p.x) * p.y, fL, iL, jL, kL, nL);
  edges(dir, len, p.x * p.y, gL, jL, kL, lL, qL);
  float strength = dot(dir, dir);
  dir = strength < 1. / 32768. ? vec2(1, 0) : dir * inversesqrt(strength);
  len = len * .5;
  len *= len;
  float stretch = 1. / max(abs(dir.x), abs(dir.y));
  vec2 len2 = vec2(1. + (stretch - 1.) * len, 1. - .5 * len);
  float lobe = .5 - .29 * len;
  float clip = 1. / lobe;
  vec3 sum = vec3(0);
  float total = 0.;
  tap(sum, total, vec2(0, -1) - p, dir, len2, lobe, clip, b);
  tap(sum, total, vec2(1, -1) - p, dir, len2, lobe, clip, c);
  tap(sum, total, vec2(-1, 1) - p, dir, len2, lobe, clip, i);
  tap(sum, total, vec2(0, 1) - p, dir, len2, lobe, clip, j);
  tap(sum, total, vec2(0, 0) - p, dir, len2, lobe, clip, f);
  tap(sum, total, vec2(-1, 0) - p, dir, len2, lobe, clip, e);
  tap(sum, total, vec2(1, 1) - p, dir, len2, lobe, clip, k);
  tap(sum, total, vec2(2, 1) - p, dir, len2, lobe, clip, l);
  tap(sum, total, vec2(2, 0) - p, dir, len2, lobe, clip, h);
  tap(sum, total, vec2(1, 0) - p, dir, len2, lobe, clip, g);
  tap(sum, total, vec2(1, 2) - p, dir, len2, lobe, clip, q);
  tap(sum, total, vec2(0, 2) - p, dir, len2, lobe, clip, n);
  color = vec4(clamp(sum / total, min(min(f, g), min(j, k)), max(max(f, g), max(j, k))), 1);
}`;
  const RCAS = `${HEAD}
void main() {
  edge = textureSize(image, 0) - 1;
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec3 b = at(p + ivec2(0, -1)), d = at(p + ivec2(-1, 0)), e = at(p), f = at(p + ivec2(1, 0)), h = at(p + ivec2(0, 1));
  vec3 low = min(min(b, d), min(f, h)), high = max(max(b, d), max(f, h));
  vec3 under = min(low, e) / max(4. * high, 1e-4);
  vec3 over = (1. - max(high, e)) / min(4. * low - 4., -1e-4);
  vec3 lobes = max(-under, over);
  float lobe = clamp(max(lobes.r, max(lobes.g, lobes.b)), -.1875, 0.) * sharp;
  // Un point isolé est sans doute du bruit de compression : on l'accentue moins.
  float bL = luma(b), dL = luma(d), eL = luma(e), fL = luma(f), hL = luma(h);
  float range = max(max(max(bL, dL), max(fL, hL)), eL) - min(min(min(bL, dL), min(fL, hL)), eL);
  lobe *= 1. - .5 * clamp(abs(.25 * (bL + dL + fL + hL) - eL) / max(range, 1e-4), 0., 1.);
  color = vec4((lobe * (b + d + f + h) + e) / (4. * lobe + 1.), 1);
}`;


  // Nettoyage : lisse les petits écarts (blocs, bruit) sans toucher aux contours, puis efface les bandes des dégradés.
  const CLEAN = `${HEAD}
float noise(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
void main() {
  edge = textureSize(image, 0) - 1;
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec3 middle = at(p), sum = vec3(0);
  float total = 0.;
  for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
    vec3 c = at(p + ivec2(x, y)), gap = c - middle;
    float w = exp(-float(x * x + y * y) / 4.5 - dot(gap, gap) / (strength * strength));
    sum += c * w;
    total += w;
  }
  vec3 smoothed = sum / total;
  float angle = 6.2831853 * noise(gl_FragCoord.xy), reach = 4. + 12. * noise(gl_FragCoord.yx + 17.);
  ivec2 a = ivec2(round(vec2(cos(angle), sin(angle)) * reach)), b = ivec2(-a.y, a.x);
  vec3 c0 = at(p + a), c1 = at(p - a), c2 = at(p + b), c3 = at(p - b);
  vec3 far = max(max(abs(c0 - smoothed), abs(c1 - smoothed)), max(abs(c2 - smoothed), abs(c3 - smoothed)));
  float even = 1. - smoothstep(.5, 1., max(far.r, max(far.g, far.b)) / (strength * .3));
  color = vec4(mix(smoothed, (c0 + c1 + c2 + c3) * .25, even), 1);
}`;

  // Réduction soignée : chaque pixel de l'écran résume tous ceux qu'il recouvre, en lumière linéaire.
  const SHRINK = `${HEAD}
uniform bool vertical;
float weight(float x) { x = abs(x); return x < 1. ? (1.5 * x - 2.5) * x * x + 1. : x < 2. ? ((-.5 * x + 2.5) * x - 4.) * x + 2. : 0.; }
void main() {
  ivec2 source = textureSize(image, 0);
  edge = source - 1;
  float ratio = max(vertical ? float(source.y) / size.y : float(source.x) / size.x, 1.);
  float middle = vertical ? gl_FragCoord.y * float(source.y) / size.y : gl_FragCoord.x * float(source.x) / size.x;
  int first = int(floor(middle - 2. * ratio)), last = int(ceil(middle + 2. * ratio));
  vec3 sum = vec3(0);
  float total = 0.;
  for (int i = first; i <= last; i++) {
    float w = weight((float(i) + .5 - middle) / ratio);
    vec3 c = vertical ? at(ivec2(gl_FragCoord.x, i)) : at(ivec2(i, gl_FragCoord.y));
    sum += w * (vertical ? c : c * c);
    total += w;
  }
  sum /= total;
  color = vec4(vertical ? sqrt(max(sum, 0.)) : sum, 1);
}`;

  // Réseau : la luminance redessinée remplace celle d'un agrandissement ordinaire, qui garde les couleurs.
  const ASSEMBLE = `${HEAD}
uniform sampler2D detail;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec3 base = texture(image, gl_FragCoord.xy / size).rgb;
  float light = clamp(texelFetch(detail, p / 2, 0)[(p.y & 1) * 2 + (p.x & 1)], 0., 1.);
  color = vec4(clamp(base + light - dot(base, vec3(.2126, .7152, .0722)), 0., 1.), 1);
}`;

  const LUMA = `${HEAD}
uniform bool first;
void main() {
  vec3 c = texture(image, gl_FragCoord.xy / size).rgb;
  color = vec4(first ? dot(c, vec3(.2126, .7152, .0722)) : c.r);
}`;
  // Mouvement de chaque point entre deux images, affiné d'une petite taille vers la grande.
  // Les comparaisons se font en damier : un point sur deux suffit.
  const FLOW = `${HEAD}
uniform sampler2D other;
uniform sampler2D coarse;
uniform bool start;
uniform float wide; // premier pas de recherche, puis moitié à chaque tour
uniform float fine; // dernier pas
vec2 texel;
float base[25];
float cost(vec2 uv, vec2 v) {
  float sum = 0.;
  for (int i = 0; i < 25; i += 2) sum += abs(base[i] - texture(other, uv + (v + vec2(i % 5 - 2, i / 5 - 2)) * texel).r);
  return sum / 13.;
}
void main() {
  texel = 1. / size;
  vec2 uv = gl_FragCoord.xy * texel;
  for (int i = 0; i < 25; i += 2) base[i] = texture(image, uv + vec2(i % 5 - 2, i / 5 - 2) * texel).r;
  vec2 best = vec2(0);
  float least = cost(uv, best) - .002;
  if (!start) {
    vec2 cell = 1. / vec2(textureSize(coarse, 0));
    vec2 guess = 2. * texture(coarse, uv).xy;
    for (int i = 0; i < 9; i += 2) {
      vec2 v = 2. * texture(coarse, uv + vec2(i % 3 - 1, i / 3 - 1) * cell * 1.5).xy;
      float c = cost(uv, v) + .0006 * min(length(v - guess), 8.);
      if (c < least) { least = c; best = v; }
    }
  }
  for (float reach = wide; reach > fine * .9; reach *= .5) {
    vec2 middle = best;
    for (int i = 0; i < 9; i++) {
      if (i == 4) continue;
      vec2 v = middle + vec2(i % 3 - 1, i / 3 - 1) * reach;
      float c = cost(uv, v) + .0002;
      if (c < least) { least = c; best = v; }
    }
  }
  color = vec4(best, least, 1);
}`;
  // Vecteur médian, puis moyenne de ses semblables : écarte les mouvements isolés, presque toujours faux.
  const SETTLE = `${HEAD}
void main() {
  edge = textureSize(image, 0) - 1;
  ivec2 p = ivec2(gl_FragCoord.xy);
  vec3 all[9];
  for (int i = 0; i < 9; i++) all[i] = at(p + ivec2(i % 3 - 1, i / 3 - 1));
  float least = 1e9;
  for (int i = 0; i < 9; i++) {
    float sum = 0.;
    for (int j = 0; j < 9; j++) sum += distance(all[i].xy, all[j].xy);
    if (sum < least) { least = sum; color = vec4(all[i].xy, all[4].z, 1); }
  }
  vec3 alike = vec3(0);
  for (int i = 0; i < 9; i++) if (distance(all[i].xy, color.xy) < 1.5) alike += vec3(all[i].xy, 1);
  color.xy = alike.xy / alike.z;
}`;
  // Trajets possibles de chaque point vers l'image intermédiaire, à mi-définition, pour le réseau « blend » :
  // l'image d'avant et celle d'après, déplacées selon chacun des deux mouvements, ou laissées en place (logo, sous-titre).
  const PATHS = `
uniform sampler2D next;
uniform sampler2D ahead;
uniform sampler2D back;
uniform float moment;
uniform vec2 grid; // un vecteur du mouvement, en fraction de l'image
vec2 f, b, f0, f1, b0, b1;
void paths(vec2 uv) {
  float t = moment;
  f = texture(ahead, uv).xy * grid;
  b = texture(back, uv).xy * grid;
  for (int i = 0; i < 3; i++) {
    f = texture(ahead, uv - t * f).xy * grid;
    b = texture(back, uv - (1. - t) * b).xy * grid;
  }
  f0 = uv - t * f; f1 = f0 + f; b1 = uv - (1. - t) * b; b0 = b1 + b;
}`;
  // Image intermédiaire : les deux images glissent le long du mouvement, puis se rejoignent.
  const BLEND = `${HEAD}${PATHS}
void main() {
  vec2 uv = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y) / size;
  float t = moment;
  vec3 before = texture(image, uv).rgb, after = texture(next, uv).rgb;
  // Changement de plan : rien à relier, on garde l'image la plus proche.
  if (textureLod(ahead, vec2(.5), 20.).z > .055) { color = vec4(t < .5 ? before : after, 1); return; }
  paths(uv);
  vec3 cf0 = texture(image, f0).rgb, cf1 = texture(next, f1).rgb, cb0 = texture(image, b0).rgb, cb1 = texture(next, b1).rgb;
  // Deux trajets possibles : celui dont les deux bouts se ressemblent le plus l'emporte, en douceur.
  float wf = exp(-3. * abs(luma(cf0) - luma(cf1))) + 1e-4, wb = exp(-3. * abs(luma(cb0) - luma(cb1))) + 1e-4;
  vec3 cf = mix(cf0, cf1, t), cb = mix(cb0, cb1, t);
  color = vec4((cf * wf + cb * wb) / (wf + wb), 1);
}`;
  const CANDIDATES = `${HEAD.replace("out vec4 color;", "layout(location = 0) out vec4 a; layout(location = 1) out vec4 b_; layout(location = 2) out vec4 c;")}${PATHS}
float light(sampler2D s, vec2 uv) { return dot(texture(s, uv).rgb, vec3(.2126, .7152, .0722)); }
void main() {
  vec2 uv = gl_FragCoord.xy / size;
  paths(uv);
  a = vec4(light(image, f0), light(next, f1), light(image, b0), light(next, b1));
  float mean = dot(a, vec4(.25));
  a -= mean;
  b_ = vec4(clamp(vec3(texture(ahead, f0).z, texture(back, b1).z, length((f + b) / grid) * .1), 0., 1.), moment);
  c = vec4(light(image, uv) - mean, light(next, uv) - mean, mean, 0);
}`;
  const REFINED = `${HEAD}${PATHS}
uniform sampler2D choice0;
uniform sampler2D choice1;
void main() {
  vec2 uv = vec2(gl_FragCoord.x, size.y - gl_FragCoord.y) / size;
  float t = moment;
  vec3 before = texture(image, uv).rgb, after = texture(next, uv).rgb;
  if (textureLod(ahead, vec2(.5), 20.).z > .055) { color = vec4(t < .5 ? before : after, 1); return; }
  paths(uv);
  vec4 pairs = vec4(1. - t, t, 1. - t, t) + .02;
  vec4 w = exp(clamp(texture(choice0, uv), -8., 8.)) * pairs;
  vec2 v = exp(clamp(texture(choice1, uv).xy, -8., 8.)) * pairs.xy * .05;
  vec3 sum = texture(image, f0).rgb * w.x + texture(next, f1).rgb * w.y + texture(image, b0).rgb * w.z + texture(next, b1).rgb * w.w + before * v.x + after * v.y;
  color = vec4(sum / (dot(w, vec4(1)) + v.x + v.y), 1);
}`;

  // Mémoire : ce que le réseau avait dessiné à l'image précédente, remis en place selon le mouvement.
  // Une image doublée tient dans une texture de taille simple, 4 points par texel.
  const RECALL = `${HEAD}
uniform sampler2D memory;
uniform sampler2D back;
vec4 cubic(float t) { return vec4(((-.5 * t + 1.) * t - .5) * t, (1.5 * t - 2.5) * t * t + 1., ((-1.5 * t + 2.) * t + .5) * t, (.5 * t - .5) * t * t); }
void main() {
  ivec2 last = textureSize(memory, 0) * 2 - 1;
  vec2 cell = 2. * size / vec2(textureSize(back, 0));
  vec4 found;
  for (int i = 0; i < 4; i++) {
    vec2 p = floor(gl_FragCoord.xy) * 2. + vec2(i & 1, i >> 1);
    p += texture(back, (p + .5) / (2. * size)).xy * cell;
    ivec2 o = ivec2(floor(p));
    vec4 wx = cubic(p.x - float(o.x)), wy = cubic(p.y - float(o.y));
    float sum = 0.;
    for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) {
      ivec2 q = clamp(o + ivec2(x, y) - 1, ivec2(0), last);
      sum += texelFetch(memory, q >> 1, 0)[(q.y & 1) * 2 + (q.x & 1)] * wx[x] * wy[y];
    }
    found[i] = sum;
  }
  color = found;
}`;
  // Là où l'ancien dessin et le nouveau s'accordent, l'ancien compte pour 60 % ; ailleurs (objet découvert, erreur de suivi), pour rien.
  const FUSE = `${HEAD}
uniform sampler2D old;
void main() {
  edge = textureSize(image, 0) - 1;
  ivec2 p = ivec2(gl_FragCoord.xy);
  float gap = 0.;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    ivec2 q = clamp(p + ivec2(x, y), ivec2(0), edge);
    gap += abs(dot(texelFetch(old, q, 0) - texelFetch(image, q, 0), vec4(.25)));
  }
  gap /= 9. * .03;
  color = clamp(mix(texelFetch(image, p, 0), texelFetch(old, p, 0), .6 * exp(-gap * gap)), 0., 1.);
}`;
  const SHOW = `${HEAD}
float noise(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
void main() {
  vec3 c = texelFetch(image, ivec2(gl_FragCoord.x, size.y - gl_FragCoord.y), 0).rgb;
  color = vec4(c + (noise(gl_FragCoord.xy) - .5) / 255., 1); // évite les bandes en passant de 10 à 8 bits
}`;

  const compile = (type, code) => {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, code);
    gl.compileShader(shader);
    return shader;
  };
  const vertex = compile(gl.VERTEX_SHADER, "#version 300 es\nvoid main() { gl_Position = vec4(gl_VertexID == 1 ? 3 : -1, gl_VertexID == 2 ? 3 : -1, 0, 1); }");
  const programs = new Map();
  /** Programme compilé au premier usage : une option coupée ne coûte rien. */
  function program(code) {
    if (programs.has(code)) return programs.get(code);
    const p = gl.createProgram();
    const fragment = compile(gl.FRAGMENT_SHADER, code);
    gl.attachShader(p, vertex);
    gl.attachShader(p, fragment);
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`programme refusé par la carte graphique : ${gl.getShaderInfoLog(fragment)}`);
    const uniforms = {};
    for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) {
      const { name, type } = gl.getActiveUniform(p, i);
      const at = gl.getUniformLocation(p, name);
      if (at) uniforms[name] = { at, type };
    }
    programs.set(code, { p, uniforms });
    return programs.get(code);
  }
  const [nearest, linear] = [gl.NEAREST, gl.LINEAR].map((filter) => {
    const sampler = gl.createSampler();
    gl.samplerParameteri(sampler, gl.TEXTURE_MAG_FILTER, filter);
    gl.samplerParameteri(sampler, gl.TEXTURE_MIN_FILTER, filter);
    gl.samplerParameteri(sampler, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.samplerParameteri(sampler, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return sampler;
  });
  const surfaces = new Map();
  let clock = 0; // images préparées
  /** Zone de travail réutilisée d'une image à l'autre, recréée si sa taille change. */
  function surface(name, size, format = gl.RGB10_A2, count = 1, levels = 1) {
    let s = surfaces.get(name);
    if (s && s.size[0] === size[0] && s.size[1] === size[1]) {
      s.used = clock;
      return s;
    }
    if (s) discard(name);
    s = { size, frame: gl.createFramebuffer(), textures: [], used: clock };
    gl.bindFramebuffer(gl.FRAMEBUFFER, s.frame);
    gl.activeTexture(gl.TEXTURE0);
    for (let i = 0; i < count; i++) {
      const texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texStorage2D(gl.TEXTURE_2D, levels, format, ...size);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, texture, 0);
      s.textures.push(texture);
    }
    gl.drawBuffers(s.textures.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
    s.texture = s.textures[0];
    surfaces.set(name, s);
    return s;
  }
  function discard(name) {
    const s = surfaces.get(name);
    if (!s) return;
    s.textures.forEach((texture) => gl.deleteTexture(texture));
    gl.deleteFramebuffer(s.frame);
    surfaces.delete(name);
  }
  /** Rend à la carte les zones qui ne servent plus : autre définition, option coupée… */
  function sweep() {
    for (const [name, s] of surfaces) if (clock - s.used > 30) discard(name);
  }
  /** Dessine avec un programme. Les textures sont passées par nom ; smooth : lues avec interpolation ; area : partie à dessiner (x, y, largeur, hauteur). */
  function pass(code, target, textures, values = {}, smooth = false, area = [0, 0, ...target.size]) {
    const { p, uniforms } = program(code);
    gl.useProgram(p);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.frame);
    gl.viewport(...area);
    if (uniforms.size) gl.uniform2f(uniforms.size.at, ...target.size);
    let unit = 0;
    for (const name in textures) {
      if (!uniforms[name]) continue;
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, textures[name]);
      gl.bindSampler(unit, smooth ? linear : nearest);
      gl.uniform1i(uniforms[name].at, unit++);
    }
    for (const name in values) {
      const u = uniforms[name];
      if (!u) continue;
      if (u.type === gl.FLOAT_VEC2) gl.uniform2f(u.at, ...values[name]);
      else if (u.type === gl.FLOAT) gl.uniform1f(u.at, values[name]);
      else gl.uniform1i(u.at, values[name]);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return target;
  }

  /* Réseaux de neurones : suites de convolutions 3×3. Un canal est une composante de texture, 4 par texture. */
  /** Réseau qui double la taille : width canaux, depth couches. La première s'ajoute à l'entrée de la dernière. */
  const redrawing = (width, depth) => ({
    inputs: 1,
    banks: width / 4,
    layers: Array.from({ length: depth }, (_, i) => ({ dilation: 1, relu: i > 0 && i < depth - 2, skip: i === depth - 1 })),
    last: 1,
  });
  const SHAPES = {
    faithful: redrawing(16, 7),
    faithful3: redrawing(32, 7),
    cleaned: redrawing(16, 7),
    cleaned3: redrawing(32, 7),
    filmed: redrawing(16, 7),
    filmed2: redrawing(16, 12),
    filmed3: redrawing(32, 7),
    blend: { inputs: 3, banks: 4, layers: [1, 2, 4, 1].map((dilation, i) => ({ dilation, relu: i < 3 })), last: 2 },
  };
  const PART = 2; // mesuré : 4 est cinq fois plus lent avec 32 canaux
  const networks = {};
  /** Une couche large est dessinée en plusieurs fois : ses poids doivent tenir dans le cache de la carte. */
  const split = (outputs) => Array.from({ length: Math.ceil(outputs / PART) }, (_, i) => Math.min(PART, outputs - i * PART));
  function network(name) {
    if (networks[name]) return networks[name];
    const shape = SHAPES[name];
    const half = new Uint16Array(Uint8Array.from(atob(NETWORKS[name]), (c) => c.charCodeAt(0)).buffer);
    const weights = Float32Array.from(half, (h) => {
      const e = (h >> 10) & 31;
      return (h >> 15 ? -1 : 1) * (e ? 2 ** (e - 15) * (1 + (h & 1023) / 1024) : (2 ** -14 * (h & 1023)) / 1024);
    });
    let used = 0;
    return (networks[name] = shape.layers.map(({ dilation, relu, skip }, layer) => {
      const gray = !layer && shape.inputs === 1; // l'image elle-même : seule sa luminance entre
      const inputs = layer ? shape.banks : shape.inputs;
      const range = (n) => [...Array(n).keys()];
      const parts = split(layer === shape.layers.length - 1 ? shape.last : shape.banks).map((outputs) => {
      // Un vec4 de poids par point lu (image grise) ou une matrice 4×4 : bien plus rapide à compiler que 16 produits.
      const code = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform vec2 shift, edge; // décalage et limite de la bande à lire
layout(std140) uniform Weights { ${gray ? "vec4" : "mat4"} w[${outputs * inputs * 9}]; vec4 bias[${outputs}]; };
${range(inputs).map((i) => `uniform sampler2D t${i}, s${i};`).join("\n")}
${range(outputs).map((o) => `layout(location = ${o}) out vec4 r${o};`).join("\n")}
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy + shift), last = ivec2(edge), q;
  ${gray ? "float" : "vec4"} v;
  ${range(outputs).map((o) => `vec4 a${o} = bias[${o}];`).join(" ")}
  ${range(9).map((n) => `q = clamp(p + ivec2(${((n % 3) - 1) * dilation}, ${(Math.floor(n / 3) - 1) * dilation}), ivec2(0), last);
  ${range(inputs).map((i) => {
    const read = gray ? "v = dot(texelFetch(t0, q, 0).rgb, vec3(.2126, .7152, .0722));" : `v = texelFetch(t${i}, q, 0)${skip ? ` + texelFetch(s${i}, q, 0)` : ""};`;
    return read + range(outputs).map((o) => `a${o} += w[${(o * inputs + i) * 9 + n}] * v;`).join(" ");
  }).join("\n  ")}`).join("\n  ")}
  ${range(outputs).map((o) => `r${o} = ${relu ? `max(a${o}, 0.)` : `a${o}`};`).join(" ")}
}`;
      const { p } = program(code);
      gl.uniformBlockBinding(p, 0, 0);
      // Dans le fichier, chaque sortie a son biais puis ses poids ; la carte reçoit tous les poids, puis les biais.
      const count = inputs * 9 * (gray ? 4 : 16);
      const block = new Float32Array(outputs * (count + 4));
      for (let o = 0; o < outputs; o++) {
        block.set(weights.subarray(used, used + 4), outputs * count + o * 4);
        block.set(weights.subarray(used + 4, used + 4 + count), o * count);
        used += 4 + count;
      }
      const buffer = gl.createBuffer();
      gl.bindBuffer(gl.UNIFORM_BUFFER, buffer);
      gl.bufferData(gl.UNIFORM_BUFFER, block, gl.STATIC_DRAW);
      return { code, buffer };
      });
      return { parts, skip };
    }));
  }
  /**
   * Passe des textures dans un réseau. output : zone qui reçoit le résultat.
   * L'image est traitée par bandes horizontales : les zones de travail, très lourdes, n'en contiennent qu'une.
   * Les bandes débordent assez l'une sur l'autre pour que le résultat soit exactement le même.
   */
  let budget = 36e5; // points traités d'un coup : moins, c'est moins de mémoire, pour exactement la même image
  function think(name, textures, size, output) {
    const [width, height] = size;
    const { banks, layers } = SHAPES[name];
    const spill = layers.reduce((sum, { dilation }) => sum + dilation, 0);
    const strip = Math.ceil(height / Math.ceil(((width * height) / budget) * (banks + 2)));
    const room = [width, Math.min(height, strip + 2 * spill)];
    // Partagées par tous les réseaux : elles s'agrandissent au besoin, et chacun n'en occupe qu'un coin.
    const bank = (i) => split(banks).map((count, part) => {
      const zone = `net${i}.${part} ${count}`;
      const old = surfaces.get(zone)?.size ?? room;
      return surface(zone, room.map((n, axis) => Math.max(n, old[axis])), gl.RGBA16F, count);
    });
    const read = (surfaces) => surfaces.flatMap((s) => s.textures);
    for (let top = 0; top < height; top += strip) {
      const start = Math.max(0, top - spill);
      const rows = Math.min(height, top + strip + spill) - start;
      let from = textures;
      // Deux zones servent à tour de rôle ; la première couche est gardée si la dernière en a besoin.
      network(name).forEach(({ parts, skip }, layer, all) => {
        const inputs = Object.fromEntries(from.map((t, i) => [`t${i}`, t]));
        if (skip) read(bank(0)).forEach((t, i) => (inputs[`s${i}`] = t));
        const end = layer === all.length - 1;
        const values = { shift: [0, layer ? (end ? -start : 0) : start], edge: [width - 1, (layer ? rows : height) - 1] };
        const area = end ? [0, top, width, Math.min(strip, height - top)] : [0, 0, width, rows];
        const targets = end ? [output] : bank(layer ? 1 + (layer & 1) : 0);
        parts.forEach(({ code, buffer }, part) => {
          gl.bindBufferBase(gl.UNIFORM_BUFFER, 0, buffer);
          pass(code, targets[part], inputs, values, false, area);
        });
        from = read(targets);
      });
    }
    return output;
  }
  /** Double la taille d'une image. memory : s'aider de l'image précédente ; back : mouvement vers elle, s'il est connu. */
  function redraw(name, source, size, target, memory, back) {
    let detail = think(name, [source], size, surface(`detail ${size}`, size, gl.RGBA16F));
    if (memory) {
      const last = surfaces.get(`memory${turn ^ 1}`);
      const old = back && last && String(last.size) === String(size) ? pass(RECALL, surface("recall", size, gl.RGBA16F), { image: source, memory: last.texture, back: back.texture }, {}, true) : detail;
      detail = pass(FUSE, surface(`memory${turn}`, size, gl.RGBA16F), { image: detail.texture, old: old.texture });
    }
    // Couleurs lues avec interpolation ; les détails passent par texelFetch, qui l'ignore.
    return pass(ASSEMBLE, target, { image: source, detail: detail.texture }, {}, true);
  }

  const input = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, input);
  for (const [key, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, key, value);
  gl.bindVertexArray(gl.createVertexArray());

  function resize(source, to, target) {
    const across = surface("across", [to[0], source.size[1]], gl.RGBA16F);
    pass(SHRINK, across, { image: source.texture }, { vertical: false });
    return pass(SHRINK, target, { image: across.texture }, { vertical: true });
  }

  /* Mouvement entre l'image précédente et l'actuelle */
  let turn = 0;
  let ready = 0; // images consécutives de même taille déjà préparées
  /** side : nom de la suite de tailles. full : commence à la taille de l'image au lieu de sa moitié. */
  function pyramid(source, side, full = false) {
    let size = full ? source.size : source.size.map((n) => Math.ceil(n / 2));
    const levels = [];
    for (let i = 0; i === 0 || Math.min(...size) >= 12; i++) {
      const target = surface(`${side} ${i}`, size, gl.R16F);
      pass(LUMA, target, { image: i ? levels[i - 1].texture : source.texture }, { first: !i }, true);
      levels.push(target);
      size = size.map((n) => Math.ceil(n / 2));
    }
    return levels;
  }
  /** fine : précision du dernier niveau, en points. */
  function track(name, from, to, finest, fine = 0.25) {
    let coarse;
    for (let i = from.length - 1; i >= finest; i--) {
      const { size } = from[i];
      const raw = surface(`flow ${size}`, size, gl.RGBA16F); // relue aussitôt : la même sert à tous les suivis
      pass(FLOW, raw, { image: from[i].texture, other: to[i].texture, coarse: (coarse ?? from[i]).texture }, { start: !coarse, wide: coarse ? (i === finest ? fine * 4 : 1) : 2, fine: i === finest ? fine : 0.25 }, true);
      const mips = i === finest ? Math.floor(Math.log2(Math.max(...size))) + 1 : 1;
      coarse = pass(SETTLE, surface(`${name} net ${i} ${mips}`, size, gl.RGBA16F, 1, mips), { image: raw.texture });
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, coarse.texture);
    gl.generateMipmap(gl.TEXTURE_2D);
    return coarse;
  }
  let shown, previous, ahead, back;
  let seen = 0; // images consécutives gardées en mémoire par le réseau

  return {
    gl,
    /** Envoie une image (vidéo, canevas) à la carte. */
    load(source) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, input);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    },
    /**
     * Prépare l'image chargée, de taille from, à la taille to.
     * ai : réseau de neurones, "drawn" (dessins) ou "filmed" ; power : sa taille, de 1 à 3 ; memory : il s'aide des images précédentes ;
     * compact : moins de mémoire, un peu plus de calcul ; clean : 0 à 1 ; motion : 0, 1 (suivre le mouvement) ou 2 (plus finement).
     */
    prepare(from, to, { ai = null, power = 1, memory = false, sharp = 0, clean = 0, motion = 0, compact = false }) {
      const share = compact ? 9e5 : 36e5;
      if (share !== budget) for (const name of [...surfaces.keys()]) if (name.startsWith("net")) discard(name);
      budget = share;
      if (++clock % 60 === 0) sweep();
      let image = { texture: input, size: from };
      const small = Math.max(to[0] / from[0], to[1] / from[1]);
      if (clean) image = pass(CLEAN, surface("clean", from), { image: input }, { strength: 0.01 + 0.035 * clean });
      turn ^= 1;
      let recall;
      const remember = ai && memory && small > 1.15;
      if (remember) {
        const now = pyramid(image, `source${turn}`, true);
        const old = now.map((_, i) => surfaces.get(`source${turn ^ 1} ${i}`));
        seen = old.every((s, i) => s && String(s.size) === String(now[i].size)) ? seen + 1 : 1;
        if (seen > 1) recall = track("recall", now, old, 0, 0.125);
      } else seen = 0;
      for (let i = 0; image.size[0] < to[0] || image.size[1] < to[1]; i++) {
        const left = to[0] / image.size[0];
        if (ai && left > 1.15) {
          const size = image.size.map((n) => n * 2);
          // Doubler encore une image déjà refaite coûte quatre fois plus et change peu : le petit réseau suffit.
          const grade = i || power < (ai === "filmed" ? 2 : 3) ? "" : power; // deux tailles pour les dessins, trois pour le filmé
          const name = (ai === "filmed" ? "filmed" : clean && !i ? "cleaned" : "faithful") + grade;
          image = redraw(name, image.texture, image.size, surface(`double${i}`, size), remember && !i, recall);
        } else {
          // Une étape double au plus la taille : au-delà, EASU laisse des escaliers.
          const size = image.size.map((n, axis) => Math.min(n * 2, to[axis]));
          image = pass(EASU, surface(`large${i}`, size), { image: image.texture });
          // Affiner entre deux étapes garde des contours francs sur les petites vidéos.
          if (size[0] < to[0]) image = pass(RCAS, surface(`crisp${i}`, size), { image: image.texture }, { sharp });
        }
      }
      if (image.size[0] > to[0] || image.size[1] > to[1]) image = resize(image, to, surface("fit", to));
      const same = shown && shown.size[0] === to[0] && shown.size[1] === to[1];
      previous = shown;
      // Le réseau et la réduction donnent déjà une image nette : la netteté y est plus légère.
      shown = pass(RCAS, surface(`image${turn}`, to), { image: image.texture }, { sharp: ai || small < 1 ? sharp * 0.5 : sharp });
      ready = motion ? (same ? ready + 1 : 1) : 0;
      if (!motion) return;
      const now = pyramid(shown, `luma${turn}`);
      if (ready < 2) return;
      const before = now.map((_, i) => surfaces.get(`luma${turn ^ 1} ${i}`));
      ahead = track("ahead", before, now, 2 - motion);
      back = track("back", now, before, 2 - motion);
    },
    /** Affiche l'image préparée, ou une image intermédiaire si moment est entre 0 (la précédente) et 1 (l'actuelle). refine : le réseau choisit les trajets. */
    show(moment = 1, refine = false) {
      const { size } = shown;
      if (canvas.width !== size[0]) canvas.width = size[0];
      if (canvas.height !== size[1]) canvas.height = size[1];
      const screen = { frame: null, size };
      if (ready < 2 || moment >= 1) return pass(SHOW, screen, { image: shown.texture });
      if (moment <= 0) return pass(SHOW, screen, { image: previous.texture });
      const grid = ahead.size.map((n) => 1 / n);
      const textures = { image: previous.texture, next: shown.texture, ahead: ahead.texture, back: back.texture };
      if (!refine) return pass(BLEND, screen, textures, { moment, grid }, true);
      const half = size.map((n) => Math.ceil(n / 2));
      const paths = pass(CANDIDATES, surface("paths", half, gl.RGBA16F, 3), textures, { moment, grid }, true);
      const choice = think("blend", paths.textures, half, surface("choice", half, gl.RGBA16F, 2));
      pass(REFINED, screen, { ...textures, choice0: choice.textures[0], choice1: choice.textures[1] }, { moment, grid }, true);
    },
    /** Oublie le mouvement en cours (saut dans la vidéo, autre vidéo). */
    reset() {
      ready = seen = 0;
    },
    /** Libère la mémoire de la carte ; les zones utiles sont recréées à la prochaine image. */
    trim() {
      for (const name of [...surfaces.keys()]) discard(name);
      shown = previous = ahead = back = undefined;
      ready = seen = 0;
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, input);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      canvas.width = canvas.height = 1;
      gl.flush(); // une page masquée n'enverrait pas ces ordres à la carte
    },
  };
};
