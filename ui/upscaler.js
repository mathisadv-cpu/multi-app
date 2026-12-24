// Agrandit une image sur la carte graphique, avec les algorithmes EASU (contours) et RCAS (netteté)
// de FidelityFX Super Resolution 1.0. Copyright (c) 2021 Advanced Micro Devices, Inc., licence MIT.
// Utilisé par l'interface (test de la carte) et, via main.rs, par src-tauri/src/upscale.js.
const createUpscaler = (canvas) => {
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false, powerPreference: "high-performance" });
  if (!gl) return null;

  const HEAD = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform sampler2D image;
uniform vec2 size; // taille de sortie
uniform float sharp;
uniform bool flip;
out vec4 color;
ivec2 edge;
vec3 at(ivec2 p) { return texelFetch(image, clamp(p, ivec2(0), edge), 0).rgb; }
float luma(vec3 c) { return .5 * c.r + c.g + .5 * c.b; }
vec2 here() { return flip ? vec2(gl_FragCoord.x, size.y - gl_FragCoord.y) : gl_FragCoord.xy; }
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
  vec2 p = here() * vec2(source) / size - .5;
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
  ivec2 p = ivec2(here());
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

  const compile = (type, code) => {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, code);
    gl.compileShader(shader);
    return shader;
  };
  const vertex = compile(gl.VERTEX_SHADER, "#version 300 es\nvoid main() { gl_Position = vec4(gl_VertexID == 1 ? 3 : -1, gl_VertexID == 2 ? 3 : -1, 0, 1); }");
  const program = (code) => {
    const p = gl.createProgram();
    gl.attachShader(p, vertex);
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, code));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error("upscaler : programme refusé par la carte graphique");
    return { p, at: Object.fromEntries(["size", "sharp", "flip"].map((name) => [name, gl.getUniformLocation(p, name)])) };
  };
  const enlarge = program(EASU);
  const sharpen = program(RCAS);
  const texture = () => {
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  };
  const input = texture();
  const steps = [];
  gl.bindVertexArray(gl.createVertexArray());

  // Une étape double au plus la taille : au-delà, EASU laisse des escaliers.
  function plan(from, to) {
    const sizes = [];
    for (let [w, h] = from; w < to[0] || h < to[1]; ) sizes.push([w, h] = [Math.min(w * 2, to[0]), Math.min(h * 2, to[1])]);
    return sizes;
  }
  function surface(i, size) {
    const step = (steps[i] ??= { texture: texture(), frame: gl.createFramebuffer() });
    if (step.size?.join() !== size.join()) {
      step.size = size;
      gl.bindTexture(gl.TEXTURE_2D, step.texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, ...size, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, step.frame);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, step.texture, 0);
    }
    return step;
  }
  function pass({ p, at }, source, target, [w, h], sharp, flip) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.viewport(0, 0, w, h);
    gl.useProgram(p);
    gl.bindTexture(gl.TEXTURE_2D, source);
    gl.uniform2f(at.size, w, h);
    gl.uniform1f(at.sharp, sharp);
    gl.uniform1i(at.flip, flip);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  return {
    gl,
    /** Envoie une image (vidéo, canevas) à la carte. */
    load(source) {
      gl.bindTexture(gl.TEXTURE_2D, input);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    },
    /** Dessine l'image chargée, de taille from, à la taille to. */
    draw(from, to, sharp) {
      if (canvas.width !== to[0]) canvas.width = to[0];
      if (canvas.height !== to[1]) canvas.height = to[1];
      let source = input;
      plan(from, to).forEach((size, i, all) => {
        const large = surface(2 * i, size);
        pass(enlarge, source, large.frame, size, 0, false);
        source = large.texture;
        if (i === all.length - 1) return;
        // Affiner entre deux étapes garde des contours francs sur les petites vidéos.
        const crisp = surface(2 * i + 1, size);
        pass(sharpen, source, crisp.frame, size, sharp, false);
        source = crisp.texture;
      });
      pass(sharpen, source, null, to, sharp, true);
    },
  };
};
