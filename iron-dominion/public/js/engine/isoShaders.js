// Ground & water shaders for the grounded isometric renderer.
// All maths runs in display (gamma) space on raw photo textures, so the CC0 aerial
// photographs keep their natural colour exactly like the pre-rendered building art.

const NOISE = /* glsl */`
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x),
             mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x), u.y);
}
#ifdef HQ
#define FBM_OCT 4
#else
#define FBM_OCT 2
#endif
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < FBM_OCT; i++) { v += a * vnoise(p); p = p * 2.03 + 17.1; a *= 0.5; }
  return v / (1.0 - a) * 0.9375;
}
`;

// Shared fog-of-war shading. tFog: R = visibility (0 unexplored .. 0.5 explored .. 1 visible), G = burnt
const FOG = /* glsl */`
vec3 applyFog(vec3 col, vec2 worldXZ, float fogOn) {
  vec2 fuv = clamp(worldXZ / uMapSize, 0.0, 1.0);
  vec4 f = texture2D(tFog, fuv);
  float vis = mix(1.0, f.r, fogOn);
  float n = fbm(worldXZ * 0.006 + vec2(uTime * 0.012, uTime * 0.007));
  float v = clamp(vis + (n - 0.5) * 0.32, 0.0, 1.0);
  float explored = smoothstep(0.14, 0.42, v);
  float visible = smoothstep(0.6, 0.88, v);
  float lum = dot(col, vec3(0.299, 0.587, 0.114));
  vec3 shroud = mix(vec3(lum), col, 0.5) * vec3(0.6, 0.63, 0.68);
  vec3 cloud = mix(vec3(0.075, 0.085, 0.1), vec3(0.24, 0.26, 0.29), smoothstep(0.3, 0.85, n));
  vec3 unexp = mix(cloud, vec3(lum) * 0.22, 0.35);
  return mix(unexp, mix(shroud, col, visible), explored);
}
`;

export const TERRAIN_VS = /* glsl */`
varying vec3 vWorld;
varying vec3 vNormal;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  vNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

export const TERRAIN_FS = /* glsl */`
uniform sampler2D tGrassA;
uniform sampler2D tGrassB;
uniform sampler2D tDirt;
uniform sampler2D tRock;
uniform sampler2D tShore;
uniform sampler2D tForest;
uniform sampler2D tSplat;
uniform sampler2D tFog;
uniform vec4 uExt;        // origin.xz, size.xz of the extended terrain
uniform vec2 uMapSize;
uniform vec3 uSunDir;
uniform vec3 uSunCol;
uniform vec3 uSkyCol;
uniform vec3 uGroundTint;
uniform float uTime;
uniform float uFogOn;
uniform float uScale;     // world units per texture repeat
varying vec3 vWorld;
varying vec3 vNormal;
${NOISE}
${FOG}

vec3 sampleLayer(sampler2D t, vec2 p, float s) {
#ifdef HQ
  vec3 a = texture2D(t, p / s).rgb;
  vec2 q = mat2(0.8, -0.6, 0.6, 0.8) * p / (s * 1.31) + vec2(0.37, 0.71);
  vec3 b = texture2D(t, q).rgb;
  return mix(a, b, smoothstep(0.32, 0.68, vnoise(p / (s * 1.7))));
#else
  return texture2D(t, p / s).rgb;
#endif
}

float blendW(float w, vec3 tex, float n) {
  float h = dot(tex, vec3(0.333));
  return smoothstep(0.4, 0.6, w + (h - 0.45) * 0.42 + (n - 0.5) * 0.34);
}

void main() {
  vec2 p = vWorld.xz;
  vec2 euv = (p - uExt.xy) / uExt.zw;
  vec4 sp = texture2D(tSplat, euv);
  float n = fbm(p * 0.018);

  vec3 ga = sampleLayer(tGrassA, p, uScale);
  vec3 gb = sampleLayer(tGrassB, p, uScale * 1.23);
  vec3 col = mix(ga, gb, smoothstep(0.38, 0.72, fbm(p * 0.0028 + 3.7)));
  col *= mix(vec3(0.9, 0.93, 0.86), vec3(1.07, 1.05, 0.98), fbm(p * 0.0075 + 9.1));

  vec3 forest = sampleLayer(tForest, p, uScale * 0.8);
  col = mix(col, forest * 0.92, blendW(sp.a, forest, n));

  vec3 dirt = sampleLayer(tDirt, p, uScale * 0.9);
  col = mix(col, dirt, blendW(sp.r, dirt, n));

  vec3 shore = sampleLayer(tShore, p, uScale * 0.7);
  col = mix(col, shore, blendW(sp.b, shore, n));

  vec3 N = normalize(vNormal);
  float slope = 1.0 - clamp(N.y, 0.0, 1.0);
  vec3 rock = sampleLayer(tRock, p, uScale * 1.1);
  float rw = max(blendW(sp.g, rock, n), smoothstep(0.16, 0.38, slope + (n - 0.5) * 0.12));
  col = mix(col, rock, rw);

  // Riverbed: darker, wet and slightly teal below the water line
  float wet = smoothstep(-2.0, -11.0, vWorld.y);
  col = mix(col, col * vec3(0.55, 0.62, 0.62), wet);

  // Sun + sky lighting, normalised so flat ground keeps the photo's natural brightness
  float diff = max(dot(N, uSunDir), 0.0) / max(uSunDir.y, 0.2);
  vec3 light = uSkyCol * (0.42 + 0.12 * N.y) + uSunCol * 0.58 * diff;
  col *= light * uGroundTint;

  // Burnt forest scorch
  vec2 fuv = clamp(p / uMapSize, 0.0, 1.0);
  float burnt = texture2D(tFog, fuv).g;
  col = mix(col, col * vec3(0.32, 0.29, 0.27), burnt * 0.85);

  col = applyFog(col, p, uFogOn);

  // Outside the battlefield the land slips into a soft dark vignette
  vec2 outside = max(max(-p, p - uMapSize), 0.0);
  float d = length(outside);
  col = mix(col, col * 0.38 + vec3(0.02, 0.025, 0.03), smoothstep(40.0, 520.0, d));

  gl_FragColor = vec4(col, 1.0);
}`;

export const WATER_VS = TERRAIN_VS;

export const WATER_FS = /* glsl */`
uniform sampler2D tMask;
uniform sampler2D tFog;
uniform vec4 uExt;
uniform vec2 uMapSize;
uniform vec3 uSunDir;
uniform vec3 uViewDir;
uniform vec3 uDeep;
uniform vec3 uShallow;
uniform vec3 uSky;
uniform float uTime;
uniform float uFogOn;
varying vec3 vWorld;
varying vec3 vNormal;
${NOISE}
${FOG}

float waves(vec2 p) {
  float t = uTime;
  return sin(p.x * 0.045 + t * 1.1) * 0.35 + sin(p.y * 0.052 - t * 0.9) * 0.3
       + sin((p.x + p.y) * 0.09 + t * 1.7) * 0.18 + fbm(p * 0.035 + vec2(t * 0.06, -t * 0.045)) * 1.3;
}

void main() {
  vec2 p = vWorld.xz;
  vec2 euv = (p - uExt.xy) / uExt.zw;
  float m = texture2D(tMask, euv).r;
  if (m < 0.04) discard;

  float e = 1.5;
  float h0 = waves(p);
  vec3 N = normalize(vec3((h0 - waves(p + vec2(e, 0.0))) * 1.6, 1.0, (h0 - waves(p + vec2(0.0, e))) * 1.6));
  vec3 V = normalize(uViewDir);
  float fres = pow(1.0 - max(dot(N, V), 0.0), 3.0);
  float depth = smoothstep(0.25, 0.95, m);
  vec3 col = mix(uShallow, uDeep, depth);
  col = mix(col, uSky, clamp(fres * 0.65 + 0.08, 0.0, 0.7));
  vec3 H = normalize(uSunDir + V);
  float spec = pow(max(dot(N, H), 0.0), 140.0);
  col += spec * vec3(1.0, 0.94, 0.8) * 1.4;

  float band = smoothstep(0.1, 0.32, m) * (1.0 - smoothstep(0.34, 0.6, m));
  float fn = vnoise(p * 0.09 + vec2(uTime * 0.35, uTime * 0.21));
  col = mix(col, vec3(0.9, 0.94, 0.92), band * smoothstep(0.42, 0.78, fn) * 0.85);

  col = applyFog(col, p, uFogOn);
  vec2 outside = max(max(-p, p - uMapSize), 0.0);
  col = mix(col, col * 0.38, smoothstep(40.0, 520.0, length(outside)));

  float alpha = smoothstep(0.04, 0.3, m) * mix(0.5, 0.9, depth);
  gl_FragColor = vec4(col, alpha);
}`;


// Buildable-zone overlay: union of every friendly build radius, soft fill + marching dashed rim
export const ZONE_FS = /* glsl */`
uniform sampler2D tZone;
uniform vec2 uMapSize;
uniform float uTime;
uniform vec3 uColor;
varying vec3 vWorld;
varying vec3 vNormal;
void main() {
  float m = texture2D(tZone, vWorld.xz / uMapSize).r;
  float fill = smoothstep(0.42, 0.58, m) * 0.12;
  float edge = smoothstep(0.34, 0.47, m) * (1.0 - smoothstep(0.5, 0.63, m));
  float dash = step(0.0, sin((vWorld.x + vWorld.z) * 0.11 - uTime * 2.2));
  float a = fill + edge * (0.3 + 0.5 * dash);
  if (a < 0.01) discard;
  gl_FragColor = vec4(uColor, a);
}`;
