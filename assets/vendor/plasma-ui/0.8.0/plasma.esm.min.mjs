/*! plasma-ui 0.8.0 engine (PlasmaRenderer only, no React) | MIT (c) 2026 Crux Garden | github.com/CruxGarden/plasma-ui @09ecfb7 | bundled: esbuild 0.28.2 --bundle --format=esm --target=es2020 --minify, entry exports PlasmaRenderer, MATERIALS, moods, hexToRgb, vert, makeShaders */
var Z=`#version 300 es
in vec2 p; void main(){ gl_Position = vec4(p, 0., 1.); }`;function Q(c){let t=`
precision highp float;
uniform vec2 uRes; uniform vec4 uView; uniform float uScale, uTime, uGoo, uEnergy, uLight, uMouseAmt, uDropR, uPull, uAmbient, uScroll, uVisc, uFlow, uTension, uThick;
uniform vec2 uMouse;
uniform vec4 uP[${c}]; uniform vec4 uR[${c}]; uniform float uF[${c}]; uniform vec4 uT[${c}]; uniform float uFr[${c}]; uniform float uEl[${c}]; uniform float uSolo[${c}];
uniform int uCount;
uniform vec4 uRip[4];
uniform vec3 uA, uB, uC;

float hash(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
float noise(vec2 p){
  vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x), mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x), f.y);
}
float fbm(vec2 p){ float v=0., a=.5; for(int i=0;i<4;i++){ v+=a*noise(p); p=p*2.03+vec2(1.7,9.2); a*=.5; } return v; }
float smin(float a, float b, float k){ float h=max(k-abs(a-b),0.)/k; return min(a,b)-h*h*k*.25; }

// Rounded box distance plus its outward direction.
// r holds per-corner radii (top-right, bottom-right, top-left, bottom-left), y pointing down.
// The last component is 1 near a squared-off corner (one that sits against a neighbor),
// where blending would otherwise raise a bump at the seam.
vec4 sdBoxG(vec2 p, vec2 b, vec4 rc, float rmax){
  float r = p.x > 0. ? (p.y > 0. ? rc.y : rc.x) : (p.y > 0. ? rc.w : rc.z);
  vec2 q = abs(p) - b + r;
  vec2 mq = max(q, 0.);
  float lo = length(mq);
  vec2 g = lo > 0. ? mq / lo : (q.x > q.y ? vec2(1., 0.) : vec2(0., 1.));
  float sharp = (mq.x > 0. && mq.y > 0.) ? 1. - smoothstep(0., rmax * .35 + .01, r) : 0.;
  return vec4(lo + min(max(q.x, q.y), 0.) - r, g * sign(p + 1e-5), sharp);
}

float scene(vec2 p){
  float d = 1e4;      // fusing surfaces, blended
  float ds = 1e4;     // solo surfaces (fuse={false}), hard union only
  vec2 g = vec2(0.);
  float sh = 0.;
  for(int i=0;i<uCount;i++){
    float f = uF[i];
    if(f < .005) continue;
    vec2 c = uP[i].xy; vec2 h = uP[i].zw * f;
    float rmax = max(max(uR[i].x, uR[i].y), max(uR[i].z, uR[i].w));
    vec4 bx = sdBoxG(p-c, h, min(uR[i], vec4(min(h.x, h.y))), rmax);
    if(uSolo[i] > .5){ ds = min(ds, bx.x); continue; }
    if(d > 1e3){ d = bx.x; g = bx.yz; sh = bx.w; continue; }
    // Blend only where surfaces face different ways (corners, gaps, steps);
    // edges that face the same way stay perfectly straight.
    float k = uGoo * clamp((1. - dot(g, bx.yz)) / .8, 0., 1.) * (1. - sh) * (1. - bx.w);
    float nd = k < .5 ? min(d, bx.x) : smin(d, bx.x, k);
    if(bx.x < d){ g = bx.yz; sh = bx.w; }
    d = nd;
  }
  d = min(d, ds);
  if(uAmbient > .5){
    float t = uTime*.4;
    vec2 home = uView.xy + vec2(uView.z*.88, uView.w*.74);
    d = smin(d, length(p - home - vec2(cos(t),sin(t*1.3))*70.) - 38., uGoo);
    d = smin(d, length(p - home - vec2(cos(t*1.7+2.),sin(t*.9+1.))*90.) - 26., uGoo);
    d = smin(d, length(p - home - vec2(sin(t*.7),cos(t*1.1))*40.) - 20., uGoo);
  }
  // The pointer, two ways: the bead that follows it (uDropR), and the pull \u2014
  // the surface swelling toward it as it nears an edge (uPull). Each its own.
  if(uDropR > 0.) d = smin(d, length(p-uMouse) - uDropR*uMouseAmt, 18.);
  if(uPull > 0.){
    float md = length(p-uMouse);
    d -= 3. * uPull * uMouseAmt * exp(-md*md/4000.);
  }
  for(int i=0;i<4;i++){
    float age = uTime - uRip[i].z;
    if(age < 0. || age > 3.) continue;
    float ring = length(p-uRip[i].xy) - age*mix(680., 330., uVisc);
    d -= uRip[i].w * mix(5., 2., uVisc) * exp(-ring*ring/900.) * exp(-age*mix(.8, 2.6, uVisc));
  }
  // slow ripple along the outline
  if(uFlow > 0.) d += uFlow * 5. * (noise(p/70. + vec2(uTime*.23, -uTime*.17)) - .5) * mix(1.4, .6, uVisc);
  return d;
}
vec2 fragPos(){ return vec2(gl_FragCoord.x, uRes.y*uScale - gl_FragCoord.y) / uScale; }
`,e=`#version 300 es
${t}
out vec4 o;
void main(){ o = vec4(smoothstep(1.5, -1.5, scene(fragPos()))); }`,i=`#version 300 es
${t}
layout(location = 0) out vec4 o;
layout(location = 1) out vec4 o2;
void main(){
  vec2 p = fragPos();
  float m = smoothstep(1.5, -1.5, scene(p));
  vec4 acc = vec4(0.); float fr = 0.; float el = 0.; float wsum = 0.;
  for(int i=0;i<uCount;i++){
    if(uF[i] < .005) continue;
    vec2 h = uP[i].zw * uF[i];
    float rmax = max(max(uR[i].x, uR[i].y), max(uR[i].z, uR[i].w));
    float d = sdBoxG(p - uP[i].xy, h, min(uR[i], vec4(min(h.x, h.y))), rmax).x;
    float w = exp(-max(d, 0.) / 18.) * (1. + smoothstep(0., -24., d) * 4.);
    acc += uT[i] * w; fr += uFr[i] * w; el += uEl[i] * w; wsum += w;
  }
  vec4 t = wsum > 0. ? acc / wsum : vec4(0.);
  o = vec4(t.rgb * m, t.a * m);
  o2 = vec4((wsum > 0. ? fr / wsum : 0.) * m, (wsum > 0. ? el / wsum : 0.) * m, 0., 1.);
}`,r=`#version 300 es
precision highp float;
uniform sampler2D uTex; uniform vec2 uDir, uOut;
out vec4 o;
void main(){
  vec2 ts = vec2(textureSize(uTex, 0));
  vec2 uv = gl_FragCoord.xy / uOut;
  vec2 st = uDir / ts;
  vec4 s = texture(uTex, uv) * .1964825501511404;
  s += (texture(uTex, uv + st*1.411764705882353) + texture(uTex, uv - st*1.411764705882353)) * .2969069646728344;
  s += (texture(uTex, uv + st*3.2941176470588234) + texture(uTex, uv - st*3.2941176470588234)) * .09447039785044732;
  s += (texture(uTex, uv + st*5.176470588235294) + texture(uTex, uv - st*5.176470588235294)) * .010381362401148057;
  o = s;
}`,s=`#version 300 es
${t}
uniform sampler2D uImg;
uniform vec2 uImgRes;
uniform float uHasImg;
uniform vec3 uBgColor;
uniform float uBgSolid;
uniform float uClear;
out vec4 o;
vec3 bg(vec2 p){
  p.y += uScroll;
  vec2 q = p/520.;
  float t = uTime*.035;
  vec2 w = vec2(fbm(q+t), fbm(q+vec2(5.2,1.3)-t));
  float n = fbm(q*1.4 + w*1.8 + t*.6);
  vec3 col = mix(uA, uB, smoothstep(.25,.75,n));
  col = mix(col, uC, smoothstep(.55,.9, w.x*n*1.6));
  float lines = abs(fract(n*14.)-.5);
  col += (1.-smoothstep(0.,.06,lines)) * .07 * (0.6+uEnergy);
  vec2 v = (p - vec2(0., uScroll) - uView.xy)/uView.zw - .5;
  col *= .55 + .45*smoothstep(1.2,.2,length(v));
  return mix(col, mix(vec3(.90,.93,.95), col, .42), uLight);
}
void main(){
  vec2 p = fragPos();
  vec2 bp = p;
  for(int i=0;i<4;i++){
    float age = uTime - uRip[i].z;
    if(age < 0. || age > 3.) continue;
    vec2 dir = normalize(p-uRip[i].xy+.001);
    float ring = length(p-uRip[i].xy) - age*mix(680., 330., uVisc);
    bp -= dir * uRip[i].w * mix(18., 9., uVisc) * exp(-ring*ring/2500.) * exp(-age*mix(.7, 2.2, uVisc));
  }
  if (uBgSolid > .5) {
    // solid color background: subtle luminance drift so refraction stays visible
    float shade = (fbm(p*.0012 + vec2(uTime*.02, -uTime*.015)) - .5) * .10
                + (fbm(p*.004 + 7.3) - .5) * .04
                + length(bp - p) * .004;
    o = vec4(uBgColor * (1. + shade), 1.);
    return;
  }
  if (uHasImg > .5 && uClear > .5) {
    // a clear ground samples what is beneath it exactly - no swirl, no warp -
    // so a refraction of it lines up with the page it sits on
    float sc = max(uView.z / uImgRes.x, uView.w / uImgRes.y);
    vec2 uv = (p - uView.xy - .5*uView.zw) / (uImgRes * sc) + .5;
    o = vec4(texture(uImg, clamp(uv, 0., 1.)).rgb, 1.);
    return;
  }
  if (uClear > .5) { o = vec4(0., 0., 0., 1.); return; }
  if (uHasImg > .5) {
    // image background: slow swirl plus the pulse warp above
    vec2 q = bp;
    q += (vec2(sin(q.y*.006 + uTime*.22), cos(q.x*.005 + uTime*.17)) * 7.
        + vec2(fbm(q*.004 + uTime*.05) - .5, fbm(q*.004 + 31.7 - uTime*.04) - .5) * 22.)
        * (.5 + uFlow*.5);
    // cover-fit the image to the canvas
    float sc = max(uView.z / uImgRes.x, uView.w / uImgRes.y);
    vec2 uv = (q - uView.xy - .5*uView.zw) / (uImgRes * sc) + .5;
    o = vec4(texture(uImg, clamp(uv, 0., 1.)).rgb, 1.);
    return;
  }
  o = vec4(bg(bp), 1.);
}`,l=`#version 300 es
${t}
uniform sampler2D uH, uS, uTint, uBg, uBgM, uBgH, uFrost;
uniform float uRefract, uDisp, uRim, uRimMode, uRimWidth, uSpec, uHair, uShim, uShimSp, uGlow, uWash, uGrain;
// Which material the surfaces are made of, and the one light every opaque one
// reads. Glass fakes its lighting off the pointer because you see through it;
// the moment anything is opaque, two materials disagreeing about where the sun
// is looks broken in a way no single shader can fix. So there is one light.
uniform float uMat;
// 1 when the ground is clear: alpha is the surface's coverage (and its
// shadow's darkness), so the canvas can sit above other content.
uniform float uClear;
uniform vec3 uLightDir;
// Surface finish, shared by every material that has one: 0 is a mirror, 1 is
// chalk. Anisotropy stretches the highlight along the grain \u2014 brushed metal
// and varnished wood both need it, and neither reads right without it.
uniform float uRough, uAniso;
// How thick a panel is, in CSS px, and how much the material rounds itself
// against that. Mercury has enormous surface tension, so a bead pulls toward
// a sphere; tension drives both the corner radius and how eagerly two beads
// merge into one body.
// The edge treatment. A rounded rectangle is right for a liquid, and wrong for
// almost everything else: stone chips, cloud billows, metal is cut. These
// displace the silhouette itself \u2014 amplitude in CSS px, scale in cycles \u2014
// before anything decides what is inside, so the outline, the rim, the shadow
// and the material all agree about where the panel ends.
uniform float uEdge, uEdgeScale, uEdgeSharp;
uniform vec3 uRimColor;
out vec4 o;

vec3 pal(float t){ return .5 + .5*cos(6.2831*(t + vec3(0., .33, .67))); }
float H(vec2 uv){ return texture(uH, uv).r; }
// Clamped, because a reflection offset is far larger than a refraction one:
// metal sweeps up to 150px and walks straight off the texture, where
// CLAMP_TO_EDGE smears the last row of pixels into arcs across the panel.
vec2 uvAt(vec2 q){ return clamp(vec2(q.x, uRes.y - q.y) / uRes, vec2(.001), vec2(.999)); }
// background seen through plasma with frost f: sharp, then medium, then heavy blur
vec3 seen(vec2 q, float f){
  vec2 u = uvAt(q);
  vec3 sharp = texture(uBg, u).rgb;
  if(f < .002) return sharp;
  vec3 soft = mix(texture(uBgM, u).rgb, texture(uBgH, u).rgb, smoothstep(.45, 1., f));
  return mix(sharp, soft, smoothstep(0., .45, f));
}
// \u2500\u2500 Shading kit \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
// A real microfacet BRDF, not pow(ndl, n). GGX + height-correlated Smith +
// Schlick is what every modern renderer uses, and it is the single biggest
// difference between a material that reads as itself and one that reads as
// coloured plastic.
float D_GGX(float ndh, float a){ float a2 = a*a; float d = ndh*ndh*(a2-1.)+1.; return a2/(3.14159265*d*d + 1e-7); }
// Anisotropic GGX: the highlight stretches along a direction. This is the tell
// for wood and for brushed metal \u2014 an isotropic highlight on wood looks wrong
// even when nothing else does.
float D_GGXaniso(float ndh, float tdh, float bdh, float ax, float ay){
  float d = tdh*tdh/(ax*ax) + bdh*bdh/(ay*ay) + ndh*ndh;
  return 1./(3.14159265*ax*ay*d*d + 1e-7);
}
float V_SmithGGX(float ndv, float ndl, float a){
  float a2 = a*a;
  float gv = ndl*sqrt(ndv*ndv*(1.-a2)+a2);
  float gl = ndv*sqrt(ndl*ndl*(1.-a2)+a2);
  return .5/max(gv+gl, 1e-5);
}
vec3 F_Schlick(vec3 f0, float u){ return f0 + (1.-f0)*pow(clamp(1.-u,0.,1.), 5.); }

// Lighting has to happen in linear light. Doing it in gamma space is the
// oldest way to make a render look cheap: highlights clip early and midtones
// go chalky. sqrt/square is the standard cheap sRGB pair.
vec3 toLinear(vec3 c){ return c*c; }
vec3 toSrgb(vec3 c){ return sqrt(max(c, 0.)); }
// ACES filmic, fitted. Keeps a bright specular from flattening into white.
vec3 tonemap(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14), 0., 1.); }

// Plain fbm reads as fractal mush. Warping the domain by another fbm is what
// makes grain and rock look grown rather than generated \u2014 the background
// shader already leans on this.
vec2 warp(vec2 q, float k){
  return q + k*vec2(fbm(q + vec2(1.7, 9.2)), fbm(q + vec2(5.3, 2.8)));
}

// Metal only reads as metal when it reflects something with structure, and a
// page background is nearly uniform \u2014 reflect it alone and you get grey paint
// with a shiny rim. So reflective materials also see a small studio: a sky
// gradient, a horizon, and a sun in the same direction as the light. Roughness
// widens the sun and flattens the band, which is what a prefiltered
// environment map does for real.
vec3 envmap(vec3 R, float rough){
  float h = clamp(R.y * .5 + .5, 0., 1.);
  vec3 sky = mix(vec3(.62, .70, .84), vec3(.10, .13, .19), pow(1. - h, 1.5));
  vec3 ground = vec3(.055, .05, .048);
  vec3 c = mix(ground, sky, smoothstep(.40, .60, h));
  vec3 L = normalize(uLightDir);
  float sun = pow(max(dot(R, L), 0.), mix(260., 5., rough));
  c += vec3(1., .96, .88) * sun * (1. - rough * .7) * 2.2;
  // the horizon band is what gives a curved metal edge its sweep
  c += vec3(.75, .82, .95) * (1. - smoothstep(.0, .22, abs(h - .54))) * .45 * (1. - rough * .55);
  return c;
}

// \u2500\u2500 The scene as a solid \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
// Everything above shades a flat card: a 2D silhouette, a perturbed normal,
// a texture lookup. That is skinning, and it is why wood came out looking
// like a wood-effect laminate. A material reads as a material when there is a
// body to light \u2014 so the same shapes are extruded into a slab and the view ray
// is marched through it, the way a game would.
//
// The 2D mask is a free conservative bound: outside it there is nothing to
// hit, so the march never starts.
float map3(vec3 q, float tension, float thick){
  float d = 1e5;
  for (int i = 0; i < uCount; i++) {
    float f = uF[i];
    if (f < .005) continue;
    vec2 c = uP[i].xy;
    vec2 h = uP[i].zw * f;
    float rmax = max(max(uR[i].x, uR[i].y), max(uR[i].z, uR[i].w));
    // The footprint is the element's, exactly as plasma's is. Mercury is not
    // a blob that swallows the layout \u2014 it is a panel, poured. Tension belongs
    // to the edge and to the merge, not to the shape: pulling the whole
    // footprint toward a disc threw the panel away and left content floating
    // over nothing.
    float d2 = sdBoxG(q.xy - c, h, min(uR[i], vec4(min(h.x, h.y))), rmax).x;
    // Extrude, with the rim rolled over so the slab has a shoulder rather than
    // a cut edge. Tension fattens that roll \u2014 where a bead of mercury reads as
    // poured is its edge, not its outline.
    float roll = thick * (.22 + .50 * tension);
    vec2 w = vec2(d2 + roll, abs(q.z) - (thick - roll));
    float de = min(max(w.x, w.y), 0.) + length(max(w, 0.)) - roll;
    d = (i == 0) ? de : smin(d, de, uGoo * (.6 + 1.8 * tension));
  }
  // Two slow swells across the whole body, displacing the surface itself
  // rather than tilting a normal \u2014 the march finds a moving surface, so the
  // reflection travels over real waves. This is what separates water from a
  // picture of water.
  // Displacing a distance field costs it the property the march depends on:
  // d is no longer a safe distance, so a full step overshoots the surface and
  // the ray lands inside, which is the mottled crust this produced at first.
  // The amplitude is kept small and the march below steps at a fraction, which
  // is the standard price of displacement.
  if (tension > .01) {
    float wv = (fbm(q.xy * .0075 + vec2(uTime * .11, uTime * .06)) - .5) * 1.6
             + (fbm(q.xy * .019 - vec2(uTime * .08, uTime * .13)) - .5) * .6;
    d -= wv * thick * .07 * tension;
  }
  return d;
}

/**
 * A crystalline crown: the panel's face is a regular triangular lattice, and
 * every triangle is a flat facet with its own plane.
 *
 * Regular, not random \u2014 a Delaunay scatter reads as shattered safety glass,
 * and a lattice reads as something cut. The heights at the lattice corners are
 * hashed, so the facets tilt differently while the pattern stays symmetric.
 *
 * The normal comes out exact rather than differenced, which is what makes the
 * faces crisp: a facet is a plane, so its normal is constant across it, and
 * there is nothing for a march to stipple.
 */
vec3 facetPlane(vec2 uv, float amp, out float height){
  vec2 c = floor(uv), f = fract(uv);
  float h00 = hash(c) * amp;
  float h10 = hash(c + vec2(1., 0.)) * amp;
  float h01 = hash(c + vec2(0., 1.)) * amp;
  float h11 = hash(c + vec2(1., 1.)) * amp;
  float dx, dy;
  // Which way the cell's diagonal runs is decided per cell. One diagonal
  // everywhere reads as corduroy; alternating reads as cut.
  bool flip = hash(c + 91.7) > .5;
  bool lower = flip ? (f.x + f.y < 1.) : (f.x > f.y);
  if (lower) {
    height = h00 + (h10 - h00) * f.x + (h01 - h00) * f.y;
    dx = h10 - h00; dy = h01 - h00;
  } else {
    height = h11 + (h01 - h11) * (1. - f.x) + (h10 - h11) * (1. - f.y);
    dx = h11 - h01; dy = h11 - h10;
  }
  return normalize(vec3(-dx, -dy, 1.));
}

/**
 * The crystal's top surface, as a height in page px, plus the exact plane
 * normal of whichever facet the point lies on. This is a real surface: the
 * march below has to find where the ray crosses it, so the facets occlude one
 * another, break the silhouette, and shadow each other. A normal returned
 * without an intersection would be a normal map, which is what the version
 * before this was.
 */
float crownZ(vec2 xy, float gcut, float amp, float thick, out vec3 nrm){
  float h;
  nrm = facetPlane(xy / gcut, amp / gcut, h);
  return thick + h * gcut;
}

// \u2500\u2500 The gem \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
// Facet directions, spread over a hemisphere and mirrored, standing in for a
// cut stone's crown and pavilion. Generated rather than tabulated so the count
// is a constant to change, not a table to rewrite.
vec3 facetN(int i){
  float fi = float(i);
  float a = fi * 2.3999632;                       // golden angle, so they do not band
  float z = mix(.22, .92, fract(fi * .6180339));
  float r = sqrt(max(0., 1. - z * z));
  return normalize(vec3(cos(a) * r, sin(a) * r, z));
}

/**
 * The panel as a piece of gem. The slab is the element's own footprint,
 * extruded; the facets are half-spaces cut through it.
 *
 * The cuts are anchored in PAGE space, not the panel's, which is the whole
 * trick: a facet plane runs on across the gap and slices the next panel too,
 * so the panels read as pieces carved out of one stone rather than as
 * separate gems that happen to match.
 */
float mapGem(vec3 q, float thick, float cut){
  float d = 1e5;
  for (int i = 0; i < uCount; i++) {
    float f = uF[i];
    if (f < .005) continue;
    vec2 c = uP[i].xy;
    vec2 h = uP[i].zw * f;
    float rmax = max(max(uR[i].x, uR[i].y), max(uR[i].z, uR[i].w));
    float d2 = sdBoxG(q.xy - c, h, min(uR[i], vec4(min(h.x, h.y))), rmax).x;
    vec2 w = vec2(d2, abs(q.z) - thick);
    float de = min(max(w.x, w.y), 0.) + length(max(w, 0.)) - 1.5;
    d = (i == 0) ? de : min(d, de);
  }
  // Cut the stone. Each plane repeats on a lattice so the whole page is one
  // crystal the panels are taken out of. Six directions, and the lattice is
  // wide \u2014 a few facets across a panel, not hundreds. Cut it finely and a gem
  // stops being a gem and becomes gravel, which is exactly what nine planes at
  // 34px produced on the first try.
  for (int i = 0; i < 6; i++) {
    vec3 nn = facetN(i);
    if (fract(float(i) * .5) > .25) nn.z = -nn.z;   // mirror half of them below
    // The plane sits near the far end of its lattice cell, so a cut trims a
    // corner instead of slicing the body in half. Six planes at 70% of the
    // cell removed most of the volume and left the panels as floating shards.
    // A gem is faceted, not shattered.
    float hgt = dot(q, nn);
    float plane = floor(hgt / cut) * cut + cut * .965;
    d = max(d, hgt - plane);
  }
  return d;
}

vec3 gemNormal(vec3 q, float thick, float cut){
  vec2 e = vec2(.4, 0.);
  return normalize(vec3(
    mapGem(q + e.xyy, thick, cut) - mapGem(q - e.xyy, thick, cut),
    mapGem(q + e.yxy, thick, cut) - mapGem(q - e.yxy, thick, cut),
    mapGem(q + e.yyx, thick, cut) - mapGem(q - e.yyx, thick, cut)
  ));
}

vec3 normal3(vec3 q, float tension, float thick){
  vec2 e = vec2(.75, 0.);
  return normalize(vec3(
    map3(q + e.xyy, tension, thick) - map3(q - e.xyy, tension, thick),
    map3(q + e.yxy, tension, thick) - map3(q - e.yxy, tension, thick),
    map3(q + e.yyx, tension, thick) - map3(q - e.yyx, tension, thick)
  ));
}

// Worley/Voronoi: nearest cell, second nearest, and the cell's id. The gap
// between the two is the distance to a cell wall, which is what draws the
// seams of a crystal without any geometry.
vec4 voronoi(vec2 q){
  vec2 ip = floor(q), fp = fract(q);
  float d1 = 8., d2 = 8.;
  vec2 id = vec2(0.);
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 g = vec2(float(i), float(j));
      vec2 cell = ip + g;
      vec2 o = vec2(hash(cell), hash(cell + 31.7));
      vec2 r = g + o - fp;
      float d = dot(r, r);
      if (d < d1) { d2 = d1; d1 = d; id = cell; }
      else if (d < d2) { d2 = d; }
    }
  }
  return vec4(sqrt(d1), sqrt(d2), id);
}

// B-spline bicubic from four bilinear taps keeps curved outlines round.
float S(vec2 uv){
  vec2 ts = vec2(textureSize(uS, 0));
  vec2 st = uv*ts - .5;
  vec2 i = floor(st), f = st - i;
  vec2 f2 = f*f, f3 = f2*f;
  vec2 w0 = (1. - 3.*f + 3.*f2 - f3)/6.;
  vec2 w1 = (4. - 6.*f2 + 3.*f3)/6.;
  vec2 w2 = (1. + 3.*f + 3.*f2 - 3.*f3)/6.;
  vec2 w3 = f3/6.;
  vec2 g0 = w0 + w1, g1 = w2 + w3;
  vec2 h0 = (w1/g0 - 1. + i + .5)/ts;
  vec2 h1 = (w3/g1 + 1. + i + .5)/ts;
  return g0.y*(g0.x*texture(uS, vec2(h0.x,h0.y)).r + g1.x*texture(uS, vec2(h1.x,h0.y)).r)
       + g1.y*(g0.x*texture(uS, vec2(h0.x,h1.y)).r + g1.x*texture(uS, vec2(h1.x,h1.y)).r);
}

void main(){
  vec2 p = fragPos();
  vec2 uv = gl_FragCoord.xy / (uRes*uScale);
  vec2 tx = 1. / vec2(textureSize(uS, 0));
  float cssPerTexel = uRes.x / float(textureSize(uS, 0).x);

  float s = S(uv);
  vec2 gs = vec2(S(uv+vec2(tx.x,0.)) - S(uv-vec2(tx.x,0.)), S(uv+vec2(0.,tx.y)) - S(uv-vec2(0.,tx.y))) / (2.*cssPerTexel);
  float sd = clamp((s - .5) / max(length(gs), 1e-3), -60., 60.);
  if (uEdge > .01) {
    // Two octaves: the first gives the large shape (billows, chips), the
    // second the fine break-up. Warping keeps it from reading as a sine wave
    // stamped around the outline.
    vec2 ep = warp(p * uEdgeScale, .7);
    float e1 = fbm(ep) - .5;
    float e2 = fbm(ep * 3.3 + 17.) - .5;
    float disp = e1 * 1.5 + e2 * .55;
    // uEdgeSharp 0 leaves it rolling; 1 pushes it toward flats and points,
    // which is what reads as chipped rather than melted.
    disp = mix(disp, sign(disp) * pow(abs(disp) * 2., .55) * .5, clamp(uEdgeSharp, 0., 1.));
    sd += disp * uEdge;
  }

  vec3 back = texture(uBg, uv).rgb;
  float grain = 1.;
  float cover = 0.;

  // shadow: offset and strength follow the surface's elevation
  float msk = max(texture(uS, uv).r, 1e-3);
  float elHere = clamp(texture(uFrost, uv).g / msk, 0., 1.);
  float elCast = clamp(texture(uFrost, uv - vec2(0., 20. / uRes.y)).g / max(texture(uS, uv - vec2(0., 20. / uRes.y)).r, 1e-3), 0., 1.);
  float el = max(elHere, elCast);
  float hs = H(uv + vec2(0., (4. + el * 28.) / uRes.y));
  float shStr = .5 * smoothstep(0., .12, el) * clamp(el + .35, 0., 1.);
  vec3 col = back * (1. - shStr*smoothstep(.02, .55, hs)*(1.-uLight*.6));
  float hHere = H(uv);
  // Palette phases run on viewport position, like the grain: a frame drawn for
  // a taller region must colour its viewport band exactly as the live frame does.
  vec2 vp = p - uView.xy;
  col += pal(uTime*.03 + vp.x/1400.) * .06 * smoothstep(.0, .45, hHere) * (1.+uEnergy) * uGlow;

  if(sd > -2.){
    vec2 th = 2. / vec2(textureSize(uH, 0));
    vec2 g = vec2(H(uv+vec2(th.x,0.)) - H(uv-vec2(th.x,0.)), H(uv+vec2(0.,th.y)) - H(uv-vec2(0.,th.y)));
    g.y = -g.y;
    float slope = clamp(length(g) / .16, 0., 1.);
    vec2 n = -g / (length(g) + 1e-4);
    float bevel = 1. - smoothstep(.42, .97, hHere);
    float depth = 1. - bevel;
    float lift = sqrt(1. - bevel*bevel);

    vec2 off = -n * pow(bevel, 2.2) * 50. * slope * uRefract;
    float disp = (.16 + uEnergy*.1) * uDisp;
    float fr = clamp(texture(uFrost, uv).r / msk, 0., 1.);
    vec3 refr = vec3(
      seen(p + off*(1.+disp), fr).r,
      seen(p + off, fr).g,
      seen(p + off*(1.-disp), fr).b
    );
    // uWash 0 hands the background through untouched - glass with no cast of
    // its own. 1 is the original desaturate-and-lift that gives the material
    // its body.
    vec3 clearRefr = refr;
    refr = mix(refr, vec3(dot(refr, vec3(.333))), .18) * mix(1.08, .9, uLight) + .03*(1.-uLight);
    refr = mix(clearRefr, refr, uWash);
    // frosted: milkier and a little brighter
    refr = mix(refr, mix(refr, vec3(dot(refr, vec3(.333))), .25) * mix(1.12, .97, uLight) + mix(.05, .03, uLight), fr);
    float hl = 1. - .55*uLight;

    // tint: un-premultiply by the equally blurred silhouette
    vec4 tn = texture(uTint, uv);
    vec3 tcol = clamp(tn.rgb / msk, 0., 1.);
    float talpha = clamp(tn.a / msk, 0., 1.);
    // a little of the background shows through partial tints; full opacity is a flat color
    refr = mix(refr, tcol * mix(1., .92, uLight) + refr * .08 * (1. - talpha), talpha);

    vec2 L = normalize(uMouse - p + vec2(0., -200.));
    float spec = pow(max(dot(n, L), 0.), 26.) * pow(bevel, 2.) * slope;
    float fres = pow(bevel, 5. / max(uRimWidth, .05)) * slope;
    // rim color: 0 iridescent, 1 solid color, 2 each surface's tint
    vec3 rimCol = pal(dot(n, L)*.35*slope + depth*.8 + uTime*.04 + uEnergy*.3);
    float facing = .75 + .5 * max(dot(n, L), 0.) * slope;
    if (uRimMode > .5 && uRimMode < 1.5) rimCol = uRimColor * facing * 1.4;
    else if (uRimMode > 1.5) rimCol = tcol * facing * 1.4;

    // A 3D normal from the 2D height gradient: flat in the middle, turning
    // outward and down across the bevel. Every material shades from this, and
    // the opaque ones perturb it further with their own detail.
    vec3 Nb = normalize(vec3(n * (.30 + .70 * bevel), max(.20, 1. - bevel)));
    vec3 Ldir = normalize(uLightDir);
    vec3 V = vec3(0., 0., 1.);            // orthographic view, straight on
    vec3 plasma = refr;
    float a = smoothstep(-.8, .8, sd);

    if (uMat < .5) {
      // \u2500\u2500 plasma \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
      plasma += rimCol * fres * .45 * hl * uRim;
      plasma += vec3(1.) * spec * .75 * hl * uSpec;
      // faint shimmer across the body; fades out as the tint becomes opaque
      plasma += pal(uTime*.04*uShimSp + vp.y/900. + uEnergy*.3) * .05 * lift * (1.+uEnergy*2.) * hl * (1. - talpha) * uShim;
      vec3 hairCol = uRimMode > .5 ? mix(vec3(1.), rimCol / 1.4, .6) : vec3(.9,.95,1.);
      plasma += hairCol * (1.-smoothstep(0., 1.6, abs(sd - .7))) * .4 * hl * uHair;
    } else if (uMat < 1.5) {
      // \u2500\u2500 crystal \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
      // Actual 3D. The panel is a solid whose top is a cut crown \u2014 a lattice
      // of flat facets, anchored in PAGE space so a facet runs on across the
      // gap into the next panel. The view ray is marched until it crosses that
      // surface, so the facets genuinely occlude each other, break the
      // silhouette where they rise and fall, and shadow one another.
      //
      // A height field is marched by stepping and testing which side of the
      // surface you are on, then bisecting \u2014 not by sphere tracing, which a
      // piecewise-planar field is hostile to.
      float gcut = max(uThick * 2.4, 52.);
      float amp = gcut * .45;
      float gthick = max(uThick, 10.);

      vec3 gro = vec3(p, gthick + amp * 1.6 + 4.);
      vec3 grd = normalize(vec3((p - uMouse) * .00055, -1.));

      float tPrev = 0., tHit = -1.;
      vec3 nHit = vec3(0., 0., 1.);
      float stepLen = max(amp * .16, 1.2);
      for (int i = 0; i < 64; i++) {
        float t = float(i) * stepLen;
        vec3 q = gro + grd * t;
        // Outside the panel's footprint there is no stone to hit.
        if (scene(q.xy) > 0.) { tPrev = t; continue; }
        vec3 nn;
        float sz = crownZ(q.xy, gcut, amp, gthick, nn);
        if (q.z <= sz) {
          // Crossed it. Bisect for the exact facet plane.
          float lo = tPrev, hi = t;
          for (int k = 0; k < 6; k++) {
            float mid = (lo + hi) * .5;
            vec3 qm = gro + grd * mid;
            vec3 nm;
            float szm = crownZ(qm.xy, gcut, amp, gthick, nm);
            if (qm.z <= szm) { hi = mid; nHit = nm; } else { lo = mid; }
          }
          tHit = hi;
          break;
        }
        tPrev = t;
      }

      if (tHit < 0.) {
        a = 0.;                       // the ray passed over the stone
      } else {
        vec3 q0 = gro + grd * tHit;
        vec3 Nf = nHit;
        float ndv = max(dot(Nf, -grd), 1e-3);
        float ndl = max(dot(Nf, Ldir), 0.);
        vec3 H = normalize(Ldir - grd);

        // Shadow: march back toward the light across the crown. This is the
        // thing a normal map can never do \u2014 one facet standing in another's
        // light.
        float shade = 1.;
        for (int i = 1; i <= 10; i++) {
          vec3 qs = q0 + Ldir * (float(i) * amp * .30);
          vec3 nn;
          float sz = crownZ(qs.xy, gcut, amp, gthick, nn);
          if (qs.z < sz - .5 && scene(qs.xy) < 0.) { shade = .25; break; }
        }

        // Through the stone: refract in, cross the body, refract out at the
        // underside.
        float ior = 1.85;
        vec3 rin = refract(grd, Nf, 1. / ior);
        vec3 nn2;
        float h2;
        vec3 Nb2 = facetPlane((q0.xy + rin.xy * gthick * 2.) / gcut + 23.7, amp / gcut, h2);
        vec3 rout = refract(rin, -Nb2, ior);
        if (dot(rout, rout) < 1e-6) rout = reflect(rin, -Nb2);

        float disp = .06 * max(uDisp, .001) * 6.;
        vec2 off2 = rout.xy * gthick * 4.;
        vec3 thru = toLinear(vec3(
          seen(p + off2 * (1. + disp), fr).r,
          seen(p + off2, fr).g,
          seen(p + off2 * (1. - disp), fr).b
        ));

        vec3 body = toLinear(mix(vec3(.62, .48, .92), tcol, talpha));
        vec3 lit = body * (.10 + 1.15 * ndl * shade);
        lit += thru * body * 1.2 * (.25 + .75 * ndv);

        vec3 F0 = vec3(.13);
        float fres = pow(1. - ndv, 4.);
        lit = mix(lit, envmap(reflect(grd, Nf), .02), F0.x + (1. - F0.x) * fres * .9);

        float aa = .018 * .018;
        lit += F_Schlick(F0, max(dot(H, -grd), 0.))
             * D_GGX(max(dot(Nf, H), 0.), aa) * V_SmithGGX(ndv, ndl, aa) * ndl * 26. * uSpec * shade;
        plasma = toSrgb(tonemap(lit));
        a = 1.;
      }
    } else if (uMat < 3.5) {
      bool merc = uMat > 2.5;
      if (merc) {
        // \u2500\u2500 mercury \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
        // Marched, not painted. The ray enters the slab, and every normal
        // below comes from the solid's own gradient \u2014 which is what makes a
        // bead read as a bead instead of a rectangle with a chrome gradient
        // on it. Surface tension does the rest: the footprint rounds toward a
        // disc, and two panels within reach pull into one body with a neck.
        float thick = max(uThick, 8.);
        float tension = clamp(uTension, 0., 1.);
        vec3 ro = vec3(p, thick * 3.5);
        vec3 rd = normalize(vec3((p - uMouse) * .00035, -1.));   // a hair of perspective
        float t = 0., hit = -1.;
        for (int i = 0; i < 96; i++) {
          vec3 q = ro + rd * t;
          float dd = map3(q, tension, thick);
          if (dd < .35) { hit = t; break; }
          t += max(dd * .30, .25);
          if (t > thick * 8.) break;
        }
        if (hit < 0.) {
          a = 0.;                       // the march missed: leave the ground
        } else {
          vec3 q = ro + rd * hit;
          vec3 Nm = normal3(q, tension, thick);
          float ndv = max(dot(Nm, -rd), 1e-3);
          float ndl = max(dot(Nm, Ldir), 0.);
          vec3 H = normalize(Ldir - rd);
          vec3 R = reflect(rd, Nm);

          float rough = .04;
          // A real reflection off a real normal, of the studio and of what is
          // actually behind the bead.
          vec2 roff = R.xy * 210.;
          vec3 env = mix(envmap(R, rough), toLinear(seen(p - roff, rough)), .30);
          vec3 F0 = mix(vec3(.86, .87, .90), toLinear(tcol), talpha);
          vec3 Fr = F_Schlick(F0, ndv);
          float aa = max(rough * rough, 1e-4);
          vec3 sun = F_Schlick(F0, max(dot(H, -rd), 0.))
                   * D_GGX(max(dot(Nm, H), 0.), aa)
                   * V_SmithGGX(ndv, ndl, aa) * ndl;
          vec3 me = env * Fr + sun * 16. * uSpec;
          me += F0 * .03;
          // Shimmer comes from the modelled swell moving under a sharp
          // highlight, not from a noise field tinting the surface. The only
          // colour added is thin-film interference, which is a function of the
          // angle the geometry presents \u2014 no texture in it.
          me += toLinear(pal(pow(1. - ndv, 1.6) * 1.4)) * .12 * uShim * pow(1. - ndv, .9);
          plasma = toSrgb(tonemap(me));
          // The silhouette is the march's, so a bead that has pulled away from
          // the rectangle actually looks pulled away.
          a = 1.;
        }
      } else {
        // \u2500\u2500 metal \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
        // Milled, not poured: flat stock with a cut edge. Still the screen
        // space path, which is honest for a flat sheet.
        float rough = clamp(uRough, .04, .95);
        vec3 Nm = Nb;
        float aniso = uAniso;
        if (aniso > .01) {
          float brush = fbm(vec2(p.x * .9, p.y * 22.)) - .5;
          Nm = normalize(Nm + vec3(0., brush * aniso * .55, 0.));
        }
        float mr = fbm(p * .035) - .5;
        Nm = normalize(Nm + vec3(mr * .16, (fbm(p * .035 + 11.) - .5) * .16, 0.));
        float ndv = max(dot(Nm, V), 1e-3);
        float ndl = max(dot(Nm, Ldir), 0.);
        vec3 H = normalize(Ldir + V);
        vec3 R = reflect(-V, Nm);
        vec2 roff = R.xy * pow(bevel, .9) * 150. * (1. - rough * .5);
        vec3 env = mix(envmap(R, rough), toLinear(seen(p - roff, rough)), .22);
        vec3 F0 = mix(vec3(.95, .93, .88), toLinear(tcol), talpha);
        vec3 Fr = F_Schlick(F0, ndv);
        float aa = max(rough * rough, 1e-3);
        float D = aniso > .01
          ? D_GGXaniso(max(dot(Nm, H), 0.), dot(vec3(1.,0.,0.), H), dot(vec3(0.,1.,0.), H), aa * (1. + aniso * 3.), aa)
          : D_GGX(max(dot(Nm, H), 0.), aa);
        vec3 sun = F_Schlick(F0, max(dot(H, V), 0.)) * D * V_SmithGGX(ndv, ndl, aa) * ndl;
        vec3 me = env * Fr + sun * 14. * uSpec;
        me += F0 * .035;
        plasma = toSrgb(tonemap(me));
      }
    } else if (uMat < 4.5) {
      // \u2500\u2500 wood \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
      // Grain lives in page coordinates, so a panel that resizes keeps its
      // grain instead of stretching it \u2014 the first thing an opaque natural
      // material asks for that glass never did.
      vec2 wp = p * .0021;
      // Rings are warped, then squeezed across one axis: straight fbm reads as
      // camouflage, warped fbm reads as a board cut from a trunk.
      vec2 wq = warp(vec2(wp.x * .40, wp.y * 4.2), .55);
      float ring = fract(fbm(wq) * 2.05);
      float band = abs(ring - .5) * 2.;
      float pore = fbm(vec2(p.x * .18, p.y * .022));
      float h0 = band * .7 + pore * .3;
      // Detail normal by finite difference of that height, so the grain
      // actually catches the light instead of being painted on.
      vec2 e = vec2(1.4, 0.);
      float hx = fract(fbm(warp(vec2((wp.x + e.x*.0021) * .40, wp.y * 4.2), .55)) * 2.05);
      float hy = fract(fbm(warp(vec2(wp.x * .40, (wp.y + e.x*.0021) * 4.2), .55)) * 2.05);
      hx = abs(hx - .5) * 2.; hy = abs(hy - .5) * 2.;
      vec3 Nw = normalize(Nb + vec3((hx - band) * .85, (hy - band) * .85, 0.));

      // Real boards are lower contrast than the first instinct: a wide dark-to
      // -light sweep reads as charring, not as timber.
      vec3 lightWood = toLinear(vec3(.62, .45, .28));
      vec3 darkWood  = toLinear(vec3(.40, .26, .145));
      // A board is mostly one tone with the grain reading as a whisper over it.
      vec3 alb = mix(darkWood, lightWood, smoothstep(.30, .70, band) * .55 + .22);
      alb *= .95 + .09 * pore;
      alb = mix(alb, toLinear(tcol), talpha * .6);

      float ndv = max(dot(Nw, V), 1e-3);
      float ndl = max(dot(Nw, Ldir), 0.);
      vec3 H = normalize(Ldir + V);
      // Anisotropic along the grain: a varnished board's highlight is a streak.
      float aa = .34 * .34;
      float D = D_GGXaniso(max(dot(Nw, H), 0.), dot(vec3(1.,0.,0.), H), dot(vec3(0.,1.,0.), H), aa * 4., aa);
      vec3 F = F_Schlick(vec3(.045), max(dot(H, V), 0.));
      vec3 wo = alb * (.16 + .95 * ndl);
      wo += F * D * V_SmithGGX(ndv, ndl, aa) * ndl * 5.5 * uSpec;
      wo += alb * pow(1. - ndv, 3.5) * .35;
      plasma = toSrgb(tonemap(wo));
    } else if (uMat < 5.5) {
      // \u2500\u2500 stone \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
      vec2 sq = warp(p * .022, .9);
      float body = fbm(sq) * .62 + fbm(sq * 3.7) * .26 + fbm(sq * 11.) * .12;
      float fleck = hash(floor(p * 2.2));
      float vein = smoothstep(.52, .58, fbm(sq * .55 + 7.1));
      float h0 = body + (fleck - .5) * .35;
      float hx = fbm(warp((p + vec2(1.6, 0.)) * .022, .9)) + (hash(floor((p + vec2(1.6,0.)) * 2.2)) - .5) * .35;
      float hy = fbm(warp((p + vec2(0., 1.6)) * .022, .9)) + (hash(floor((p + vec2(0.,1.6)) * 2.2)) - .5) * .35;
      vec3 Ns = normalize(Nb + vec3((hx - h0) * 3.4, (hy - h0) * 3.4, 0.));

      vec3 alb = mix(toLinear(vec3(.24, .235, .25)), toLinear(vec3(.55, .545, .55)), body);
      alb = mix(alb, toLinear(vec3(.70, .69, .67)), vein * .5);
      alb *= .92 + (fleck - .5) * .18;
      alb = mix(alb, toLinear(tcol), talpha * .6);

      float ndv = max(dot(Ns, V), 1e-3);
      float ndl = max(dot(Ns, Ldir), 0.);
      vec3 H = normalize(Ldir + V);
      float aa = .72 * .72;                             // stone is rough
      vec3 F = F_Schlick(vec3(.035), max(dot(H, V), 0.));
      vec3 st = alb * (.20 + .95 * ndl);
      st += F * D_GGX(max(dot(Ns, H), 0.), aa) * V_SmithGGX(ndv, ndl, aa) * ndl * 3.2 * uSpec;
      st += alb * pow(1. - ndv, 4.) * .25;              // dusty edge
      plasma = toSrgb(tonemap(st));
    } else {
      // \u2500\u2500 cloud \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
      // The one volume. The SDF is the boundary, density is noise inside it,
      // and the light is marched rather than dotted: transmittance by
      // Beer-Lambert, scattering by Henyey-Greenstein. A lambert cloud looks
      // painted; a marched one looks lit from a direction.
      // Bounded tight to the silhouette, which the edge displacement has
      // already made billowy \u2014 the panel's outline is the cloud's outline. The
      // interior is dense, so it reads as a thing made of cloud rather than as
      // haze lying over a rectangle.
      float inside = smoothstep(-1., 9., sd);
      vec2 dq = warp(p * .0058 + vec2(uTime * .010, uTime * .004), 1.15);
      float base = fbm(dq) * .58 + fbm(dq * 2.7) * .28 + fbm(dq * 6.9) * .14;
      float dens = clamp(inside * (.55 + base * 1.15) - .12, 0., 1.);

      // March toward the light and accumulate what it has to pass through.
      float shadow = 0.;
      vec2 step2 = normalize(Ldir.xy + vec2(1e-4)) * 16.;
      for (int i = 1; i <= 5; i++) {
        vec2 sp3 = p + step2 * float(i);
        float ins = smoothstep(-1., 9., sd + float(i) * 5.);
        vec2 q3 = warp(sp3 * .0058 + vec2(uTime * .010, uTime * .004), 1.15);
        shadow += clamp(ins * (.55 + fbm(q3) * 1.15) - .12, 0., 1.);
      }
      float transmit = exp(-shadow * .55);
      float cosT = dot(normalize(vec3(n, .6)), Ldir);
      float g = .45;
      float hg = (1. - g*g) / pow(1. + g*g - 2.*g*cosT, 1.5) * .0796;
      vec3 sunCol = toLinear(vec3(1., .96, .89));
      vec3 skyCol = toLinear(vec3(.42, .50, .64));
      vec3 cl = skyCol * (.35 + .65 * dens) + sunCol * transmit * (.55 + 5.5 * hg);
      cl = mix(cl, toLinear(tcol), talpha * .45);
      plasma = toSrgb(tonemap(cl));
      a = smoothstep(.04, .42, dens);   // density is the coverage, not the outline
    }

    col = mix(col, plasma, a);
    grain = 1. - a;   // grain is background-only; panels stay clean
    cover = a;
  }
  if (uClear > .5) {
    // Outside a surface only its shadow lands on the page: black at the
    // shadow's darkness. Inside, the surface itself. The edge blends the two
    // by coverage, un-premultiplied for a non-premultiplied canvas.
    float shade = clamp(shStr * smoothstep(.02, .55, hs) * (1. - uLight*.6), 0., 1.);
    float alpha = max(cover, shade);
    o = vec4(col * (cover / max(alpha, 1e-4)), alpha);
    return;
  }
  // Keyed on viewport position, so a frame drawn for a taller region has the
  // same grain in its viewport band as the live frame that replaces it.
  col += (hash(p - uView.xy + uTime) - .5) * .025 * grain * uGrain;
  o = vec4(col, 1.);
}`;return{maskFrag:e,tintFrag:i,blurFrag:r,bgFrag:s,compFrag:l}}var le={tidal:{colors:["#04111c","#0f4c5c","#6a5acd"],blend:40,spring:{stiffness:170,damping:16}},aurora:{colors:["#050b12","#0f5e46","#b04bd6"],blend:40,spring:{stiffness:120,damping:11}},ember:{colors:["#12060a","#6b1a2a","#e39a3b"],blend:40,spring:{stiffness:260,damping:20}}};function V(c){let t=c.replace("#",""),e=t.length===3?t.split("").map(i=>i+i).join(""):t;return[0,2,4].map(i=>parseInt(e.slice(i,i+2),16)/255)}var ne=["plasma","crystal","metal","mercury","wood","stone","cloud"],te="data-plasma-forming",he="plasmaforming",oe="plasmaformed";function ie(c,t,e){typeof CustomEvent>"u"||typeof c.dispatchEvent!="function"||c.dispatchEvent(new CustomEvent(t,{bubbles:!0,detail:{id:e}}))}var ue=["uRes","uView","uScale","uTime","uGoo","uEnergy","uLight","uMouseAmt","uDropR","uPull","uAmbient","uScroll","uMouse","uP","uR","uF","uT","uFr","uEl","uSolo","uTint","uImg","uImgRes","uHasImg","uBgColor","uBgSolid","uBg","uBgM","uBgH","uFrost","uOut","uCount","uRip","uA","uB","uC","uH","uS","uTex","uDir","uVisc","uFlow","uRefract","uDisp","uRim","uRimMode","uRimColor","uRimWidth","uSpec","uHair","uShim","uShimSp","uGlow","uWash","uGrain","uClear","uMat","uLightDir","uRough","uAniso","uEdge","uEdgeScale","uEdgeSharp","uThick","uTension"],q=.5,se=26e5;function z(c){let t=c.getBoundingClientRect(),e=c.offsetWidth,i=c.offsetHeight;return{l:t.left+(t.width-e)/2,t:t.top+(t.height-i)/2,w:e,h:i}}var W=c=>c<=0?1:c>=6?0:1-c/6*(c/6)*(3-2*c/6);function ce(c,t,e,i){let r=c.l+c.w,s=c.t+c.h;return[[1,-1],[1,1],[-1,-1],[-1,1]].map(([u,g])=>{let n=0;for(let p=0;p<e.length&&n<1;p++){if(p===i)continue;let f=e[p],y=f.l+f.w,T=f.t+f.h;if((u>0?y>r+1:f.l<c.l-1)&&(g<0?T>c.t+1:f.t<s-1)){let R=W(u>0?f.l-r:c.l-y),A=W(g<0?f.t-c.t:s-T);n=Math.max(n,R*A)}if((g<0?f.t<c.t-1:T>s+1)&&(u>0?f.l<r-1:y>c.l+1)){let R=W(g<0?c.t-T:f.t-s),A=W(u>0?r-y:f.l-c.l);n=Math.max(n,R*A)}}return t*(1-n)})}function $(c){if(typeof document>"u")return null;let t=$._c??($._c=document.createElement("canvas").getContext("2d"));if(!t)return null;t.fillStyle="#010203",t.fillStyle=c;let e=t.fillStyle;t.fillStyle="#040506",t.fillStyle=c;let i=t.fillStyle;if(e!==i)return null;let r=/^#([0-9a-f]{6})$/i.exec(e);if(r)return[0,2,4].map(l=>parseInt(r[1].slice(l,l+2),16)/255);let s=/^rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)/.exec(e);return s?[+s[1]/255,+s[2]/255,+s[3]/255]:null}var H=class H{constructor(t,e,i){this.imgTex=null;this.imgRes=[1,1];this.imgSrc=null;this.bgColor=null;this.srcEl=null;this.floatOK=!1;this.lost=!1;this.warnedOverflow=!1;this.destroyed=!1;this.owned={tex:[],fb:[],prog:[],buf:[]};this.recs=new Map;this.nextId=1;this.raf=0;this.last=0;this.time=0;this.dpr=1;this.coarse=typeof matchMedia=="function"&&matchMedia("(pointer: coarse)").matches;this.frozen=!1;this.resizeWhileFrozen=!1;this.drawnScroll=[0,0];this.region={ox:0,oy:0,w:0,h:0};this.energy=0;this.mouse={x:0,y:0,tx:0,ty:0,amt:0,target:0};this.pulses=Array.from({length:4},()=>[0,0,-99,0]);this.pulseIdx=0;this.colors=[[0,0,0],[0,0,0],[0,0,0]];this.colorTarget=[[0,0,0],[0,0,0],[0,0,0]];this.blend=40;this.lightQuery=typeof matchMedia<"u"?matchMedia("(prefers-color-scheme: light)"):null;this.tintCache=new Map;this.RP=new Float32Array(16);this.onContextLost=t=>{t.preventDefault(),this.lost=!0,cancelAnimationFrame(this.raf),this.raf=0};this.onContextRestored=()=>{if(this.lost=!1,this.initGL(),this.last=0,this.frozen){clearTimeout(this.scrollIdle),this.thaw();return}this.applyResize(),!document.hidden&&!this.raf&&(this.raf=requestAnimationFrame(this.frame))};this.onVisibility=()=>{document.hidden?(cancelAnimationFrame(this.raf),this.raf=0):!this.raf&&!this.frozen&&(this.last=0,this.raf=requestAnimationFrame(this.frame))};this.onScroll=()=>{this.settings.freezeOnScroll&&(this.frozen||this.freeze(),clearTimeout(this.scrollIdle),this.scrollIdle=setTimeout(this.thaw,120))};this.thaw=()=>{if(!this.frozen)return;let t=this.canvas;t.style.top="",t.style.left="",t.style.width="100%",t.style.height="100%",t.style.position="fixed",t.style.inset="0",this.frozen=!1,this.resizeWhileFrozen=!1,this.applyResize(),this.last=0,!document.hidden&&!this.raf&&(this.raf=requestAnimationFrame(this.frame))};this.onPointer=t=>{this.mouse.tx=t.clientX,this.mouse.ty=t.clientY,this.mouse.target=1};this.onLeave=()=>{this.mouse.target=0};this.resize=()=>{clearTimeout(this.resizeSettle),this.resizeSettle=setTimeout(this.applyResize,120)};this.applyResize=()=>{if(this.frozen){this.resizeWhileFrozen=!0;return}this.region={ox:0,oy:0,w:innerWidth,h:innerHeight},this.allocate()};this.allocate=()=>{let t=this.gl,{w:e,h:i}=this.region,r=Math.min(devicePixelRatio||1,this.settings.quality),s=e*i*r*r;s>se&&(r*=Math.sqrt(se/s)),this.dpr=r;let l=Math.max(1,Math.round(e*this.dpr)),u=Math.max(1,Math.round(i*this.dpr));if(l===this.canvas.width&&u===this.canvas.height)return;this.canvas.width=l,this.canvas.height=u;let g=Math.max(1,Math.round(this.canvas.width*q)),n=Math.max(1,Math.round(this.canvas.height*q)),p=(f,y,T,F=!1)=>{f.w=y,f.h=T,t.bindTexture(t.TEXTURE_2D,f.tex),this.floatOK&&!F?t.texImage2D(t.TEXTURE_2D,0,t.RGBA16F,y,T,0,t.RGBA,t.HALF_FLOAT,null):t.texImage2D(t.TEXTURE_2D,0,t.RGBA8,y,T,0,t.RGBA,t.UNSIGNED_BYTE,null),t.bindFramebuffer(t.FRAMEBUFFER,f.fb),t.framebufferTexture2D(t.FRAMEBUFFER,t.COLOR_ATTACHMENT0,t.TEXTURE_2D,f.tex,0)};[this.rtA,this.rtB,this.rtC,this.rtT,this.rtFr,this.rtBgM,this.rtBgH].forEach(f=>p(f,g,n)),p(this.rtBg,this.canvas.width,this.canvas.height,!0),t.bindFramebuffer(t.FRAMEBUFFER,this.mrtFb),t.framebufferTexture2D(t.FRAMEBUFFER,t.COLOR_ATTACHMENT0,t.TEXTURE_2D,this.rtT.tex,0),t.framebufferTexture2D(t.FRAMEBUFFER,t.COLOR_ATTACHMENT1,t.TEXTURE_2D,this.rtFr.tex,0),t.drawBuffers([t.COLOR_ATTACHMENT0,t.COLOR_ATTACHMENT1]),t.bindFramebuffer(t.FRAMEBUFFER,null)};this.frame=t=>{if(this.lost){this.raf=0;return}this.oneShot||(this.raf=requestAnimationFrame(this.frame));let e=this.last?Math.min((t-this.last)/1e3,.05):.016;this.last=t;let i=this.settings;this.time+=e*(i.reducedMotion?.4:1);let r=this.mouse;r.x+=(r.tx-r.x)*.18,r.y+=(r.ty-r.y)*.18,r.amt+=(r.target-r.amt)*Math.min(1,e*4);let s=1-Math.exp(-e*2);this.colors.forEach((o,b)=>o.forEach((h,d)=>{o[d]=h+(this.colorTarget[b][d]-h)*s})),this.blend+=(i.blend-this.blend)*s,this.energy*=Math.exp(-e*1.2);let l=this.region,u=-l.oy-80,g=l.h-l.oy+80,n=-l.ox-80,p=l.w-l.ox+80,f=[],y=Math.max(.1,Math.min(10,i.formSpeed||1)),T=680*y*y,F=52*y,B=Math.max(1,Math.ceil(e*y/.016)),R=e/B;this.recs.forEach(o=>{if(o.removing){for(let h=0;h<B;h++)o.formV+=(T*2.56*(0-o.form)-F*1.6*o.formV)*R,o.form+=o.formV*R;if(o.form<.02){this.recs.delete(o.id);return}o.box=o.removeBox,f.push(o);return}if(!o.el.isConnected)return;if(i.reducedMotion)o.form=1;else for(let h=0;h<B;h++)o.formV+=(T*(1-o.form)-F*o.formV)*R,o.form+=o.formV*R;o.forming&&o.form>.985&&(o.forming=!1,o.el.removeAttribute(te),ie(o.el,oe,o.id));let b=z(o.el);if(o.box=b,b.w===0||b.l>p||b.t>g||b.l+b.w<n||b.t+b.h<u){o.sp.live=!1;return}f.push(o)});let A=f.map(o=>this.layoutBoxOf(o)),S=Math.max(1.5,this.blend*.5);f.forEach((o,b)=>{let h=A[b],d={top:!1,right:!1,bottom:!1,left:!1},I=f[b].fuse===!1;A.forEach((v,C)=>{if(C===b||I||f[C].fuse===!1)return;let X=v.l<h.l+h.w-1&&v.l+v.w>h.l+1,O=v.t<h.t+h.h-1&&v.t+v.h>h.t+1;X&&(h.t-(v.t+v.h)<S&&v.t<h.t&&(d.top=!0),v.t-(h.t+h.h)<S&&v.t+v.h>h.t+h.h&&(d.bottom=!0)),O&&(h.l-(v.l+v.w)<S&&v.l<h.l&&(d.left=!0),v.l-(h.l+h.w)<S&&v.l+v.w>h.l+h.w&&(d.right=!0))});let k=d.top||d.right||d.bottom||d.left;k!==o.joined&&(o.joined=k,o.onJoin?.(k));let N=`${+d.top}${+d.right}${+d.bottom}${+d.left}`;N!==o.sidesKey&&(o.sidesKey=N,o.onSides?.(d));let _=0,w=0;if(o.lean>0&&!k&&!o.dragging&&!i.reducedMotion){let v=r.tx-(h.l+h.w/2),C=r.ty-(h.t+h.h/2),X=Math.exp(-(v*v+C*C)/12e4)*o.lean*r.amt,O=Math.hypot(v,C)||1;_=v/O*X,w=C/O*X}let M=1-Math.exp(-e*3);o.lx+=(_-o.lx)*M,o.ly+=(w-o.ly)*M,Math.abs(_-o.lx)<.05&&Math.abs(w-o.ly)<.05&&(o.lx=_,o.ly=w);let K=_===0&&w===0&&o.lx===0&&o.ly===0?"":`${o.lx.toFixed(2)}px ${o.ly.toFixed(2)}px`;K!==o.leanCss&&(o.leanCss=K,o.el.style.translate=K);let j=(this.time-o.pulseAt)/.36,J=o.pulseAt>=0&&j>=0&&j<=1&&!i.reducedMotion?String(1+.04*o.pulseS*Math.sin(Math.PI*j)):"";J!==o.scaleCss&&(o.scaleCss=J,o.el.style.scale=J)});let m=Math.min(Math.max(i.viscosity,0),1),G=Math.max(i.stretch,0),a=(900-810*m)/Math.max(G*G,1e-4),E=2*(.28+.87*m)*Math.sqrt(a),L=scrollX,P=scrollY,Y=.2/Math.sqrt(Math.max(a,1e-6)),U=Math.min(240,Math.max(Math.ceil(e*120),Math.ceil(e/Y),1)),D=e/U;f.forEach(o=>{let b=o.el.getBoundingClientRect(),h=[b.left+L,b.top+P,b.right+L,b.bottom+P],d=o.sp;if(!d.live||G<.01||i.reducedMotion)d.e=h.slice(),d.v=[0,0,0,0],d.live=!0;else{for(let w=0;w<U;w++)for(let M=0;M<4;M++)d.v[M]+=(a*(h[M]-d.e[M])-E*d.v[M])*D,d.e[M]+=d.v[M]*D;for(let w=0;w<4;w++)Math.abs(h[w]-d.e[w])<.02&&Math.abs(d.v[w])<.05&&(d.e[w]=h[w],d.v[w]=0)}let I=Math.min(h[0],d.e[0])-L,k=Math.min(h[1],d.e[1])-P,N=Math.max(h[2],d.e[2])-L,_=Math.max(h[3],d.e[3])-P;o.drawn={l:I,t:k,w:N-I,h:_-k}}),this.drawnScroll=[scrollX,scrollY],f.length>this.max&&!this.warnedOverflow&&(this.warnedOverflow=!0,console.warn(`[plasma-ui] ${f.length} plasma surfaces are on screen but maxSurfaces is ${this.max}; the rest are not drawn. Raise maxSurfaces on <PlasmaProvider>.`)),this.lastList=f.slice(0,this.max),this.draw(this.lastList)};this.lastList=[];this.oneShot=!1;this.rgbCache=new Map;this.canvas=t,this.gl=e,this.settings=i,this.max=Math.max(1,Math.round(i.maxSurfaces||16)),this.allocUniformArrays(),this.initGL(),this.mouse.x=this.mouse.tx=innerWidth/2,this.mouse.y=this.mouse.ty=innerHeight/2,t.addEventListener("webglcontextlost",this.onContextLost),t.addEventListener("webglcontextrestored",this.onContextRestored),addEventListener("resize",this.resize),document.addEventListener("visibilitychange",this.onVisibility),this.coarse&&addEventListener("scroll",this.onScroll,{passive:!0}),addEventListener("pointermove",this.onPointer,{passive:!0}),document.addEventListener("pointerleave",this.onLeave),this.applyResize(),this.raf=requestAnimationFrame(this.frame)}static create(t,e){let i=t.getContext("webgl2",{antialias:!1,premultipliedAlpha:!1,preserveDrawingBuffer:!!e.preserveDrawingBuffer});if(!i)return null;try{return new H(t,i,e)}catch(r){return console.error("[plasma-ui]",r),null}}loadBackground(t){if(t===this.imgSrc)return;this.imgSrc=t;let e=this.gl,i=()=>{this.imgTex&&(e.deleteTexture(this.imgTex),this.imgTex=null)};if(this.bgColor=null,this.srcEl=null,!t){i();return}if(typeof t!="string"){i();let l=e.createTexture();e.bindTexture(e.TEXTURE_2D,l),e.texParameteri(e.TEXTURE_2D,e.TEXTURE_MIN_FILTER,e.LINEAR),e.texParameteri(e.TEXTURE_2D,e.TEXTURE_MAG_FILTER,e.LINEAR),e.texParameteri(e.TEXTURE_2D,e.TEXTURE_WRAP_S,e.CLAMP_TO_EDGE),e.texParameteri(e.TEXTURE_2D,e.TEXTURE_WRAP_T,e.CLAMP_TO_EDGE),this.imgTex=l;let u=(g,n,p)=>{this.destroyed||!n||!p||(e.bindTexture(e.TEXTURE_2D,this.imgTex),e.pixelStorei(e.UNPACK_FLIP_Y_WEBGL,!0),e.texImage2D(e.TEXTURE_2D,0,e.RGBA8,e.RGBA,e.UNSIGNED_BYTE,g),e.pixelStorei(e.UNPACK_FLIP_Y_WEBGL,!1),this.imgRes=[n,p])};if(t instanceof HTMLCanvasElement||typeof HTMLVideoElement<"u"&&t instanceof HTMLVideoElement)this.srcEl=t;else if(typeof ImageBitmap<"u"&&t instanceof ImageBitmap)u(t,t.width,t.height);else{let g=t;g.complete&&g.naturalWidth?u(g,g.naturalWidth,g.naturalHeight):g.addEventListener("load",()=>{!this.destroyed&&this.imgSrc===t&&u(g,g.naturalWidth,g.naturalHeight)},{once:!0})}return}let r=$(t);if(r){this.bgColor=r,i();return}let s=new Image;s.crossOrigin="anonymous",s.onload=()=>{if(this.destroyed||this.imgSrc!==t)return;let l=e.createTexture();e.bindTexture(e.TEXTURE_2D,l),e.pixelStorei(e.UNPACK_FLIP_Y_WEBGL,!0),e.texImage2D(e.TEXTURE_2D,0,e.RGBA8,e.RGBA,e.UNSIGNED_BYTE,s),e.pixelStorei(e.UNPACK_FLIP_Y_WEBGL,!1),e.texParameteri(e.TEXTURE_2D,e.TEXTURE_MIN_FILTER,e.LINEAR),e.texParameteri(e.TEXTURE_2D,e.TEXTURE_MAG_FILTER,e.LINEAR),e.texParameteri(e.TEXTURE_2D,e.TEXTURE_WRAP_S,e.CLAMP_TO_EDGE),e.texParameteri(e.TEXTURE_2D,e.TEXTURE_WRAP_T,e.CLAMP_TO_EDGE),this.imgTex&&e.deleteTexture(this.imgTex),this.imgTex=l,this.imgRes=[s.naturalWidth,s.naturalHeight]},s.src=t}configure(t,e=!1){let i=t.quality!==this.settings.quality,r=Math.max(1,Math.round(t.maxSurfaces||16));if(this.settings=t,r!==this.max){this.setMax(r);return}this.loadBackground(t.background??null),this.colorTarget=t.colors.map(V),e&&(this.colors=this.colorTarget.map(s=>[...s]),this.blend=t.blend),i&&this.resize()}register(t,e,i,r){let s=this.nextId++,l={id:s,el:t,...e,form:this.settings.reducedMotion||!(e.formIn??this.settings.formIn)?1:0,formV:0,removing:!1,removeBox:null,forming:!1,lx:0,ly:0,leanCss:"",scaleCss:"",joined:!1,dragging:!1,layoutBox:null,pulseAt:-1,pulseS:0,box:null,onJoin:i,onSides:r,sidesKey:"",sp:{e:[0,0,0,0],v:[0,0,0,0],live:!1},drawn:null,elevNow:-1};return!this.settings.reducedMotion&&(e.formIn??this.settings.formIn)&&typeof t.setAttribute=="function"?(l.forming=!0,t.setAttribute(te,""),ie(t,he,s)):ie(t,oe,s),this.recs.set(s,l),{id:s,update:u=>Object.assign(l,u),setLayoutBox:u=>{l.layoutBox=u},setDragging:u=>{l.dragging=u},leanOffset:()=>({x:l.lx,y:l.ly}),isJoined:()=>l.joined,remove:()=>{t.style.translate="",t.style.scale="",l.forming&&(l.forming=!1,t.removeAttribute(te));let u=l.box??(t.isConnected?z(t):null);if((l.formOut??this.settings.formOut)&&!this.settings.reducedMotion&&!this.destroyed&&u&&l.form>.05){l.removing=!0,l.removeBox=u,l.fuse=!1,l.dragging=!1,l.layoutBox=null;return}this.recs.delete(s)}}}layoutBoxes(t,e=!1,i){let r=[];return this.recs.forEach(s=>{s.removing||s.id!==t&&(e&&s.fuse===!1||i!==void 0&&(s.group??null)!==i||r.push(this.layoutBoxOf(s)))}),r}layoutBoxOf(t){if(t.layoutBox)return t.layoutBox();let e=t.box??z(t.el);return{l:e.l-t.lx,t:e.t-t.ly,w:e.w,h:e.h}}pulse(t,e,i=1){this.pulses[this.pulseIdx]=[t,e,this.time,i],this.pulseIdx=(this.pulseIdx+1)%4,this.recs.forEach(r=>{let s=z(r.el),l=Math.hypot(s.l+s.w/2-t,s.t+s.h/2-e);r.pulseAt=this.time+l/520,r.pulseS=i}),this.bump(.9*i)}bump(t){this.energy=Math.max(this.energy,Math.min(t,1))}setMax(t){this.max=t,this.allocUniformArrays(),this.releaseGL(),this.initGL(),this.applyResize(),this.warnedOverflow=!1}allocUniformArrays(){this.P=new Float32Array(this.max*4),this.R=new Float32Array(this.max*4),this.F=new Float32Array(this.max),this.T=new Float32Array(this.max*4),this.FR=new Float32Array(this.max),this.EL=new Float32Array(this.max),this.SOLO=new Float32Array(this.max)}releaseGL(){let t=this.gl;t.isContextLost()||(this.owned.tex.forEach(e=>t.deleteTexture(e)),this.owned.fb.forEach(e=>t.deleteFramebuffer(e)),this.owned.prog.forEach(e=>t.deleteProgram(e)),this.owned.buf.forEach(e=>t.deleteBuffer(e)),this.imgTex&&t.deleteTexture(this.imgTex)),this.imgTex=null,this.imgSrc=null,this.srcEl=null,this.owned={tex:[],fb:[],prog:[],buf:[]}}initGL(){let t=this.gl;this.owned={tex:[],fb:[],prog:[],buf:[]},this.imgTex=null,this.imgSrc=null,this.srcEl=null,this.floatOK=!!t.getExtension("EXT_color_buffer_float");let e=Q(this.max);this.progs={bg:this.program(e.bgFrag),mask:this.program(e.maskFrag),tint:this.program(e.tintFrag),blur:this.program(e.blurFrag),comp:this.program(e.compFrag)};let i=t.createBuffer();i&&this.owned.buf.push(i),t.bindBuffer(t.ARRAY_BUFFER,i),t.bufferData(t.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),t.STATIC_DRAW),t.enableVertexAttribArray(0),t.vertexAttribPointer(0,2,t.FLOAT,!1,0,0),this.rtA=this.target(),this.rtB=this.target(),this.rtC=this.target(),this.rtT=this.target(),this.rtFr=this.target(),this.rtBg=this.target(),this.rtBgM=this.target(),this.rtBgH=this.target(),this.mrtFb=t.createFramebuffer(),this.owned.fb.push(this.mrtFb),this.configure(this.settings,!0),this.canvas.width=this.canvas.height=0}destroy(){this.destroyed=!0,cancelAnimationFrame(this.raf),clearTimeout(this.resizeSettle),this.canvas.removeEventListener("webglcontextlost",this.onContextLost),this.canvas.removeEventListener("webglcontextrestored",this.onContextRestored),removeEventListener("resize",this.resize),document.removeEventListener("visibilitychange",this.onVisibility),removeEventListener("scroll",this.onScroll),clearTimeout(this.scrollIdle),removeEventListener("pointermove",this.onPointer),document.removeEventListener("pointerleave",this.onLeave),this.recs.forEach(t=>{t.el.style.translate="",t.el.style.scale=""}),this.recs.clear(),this.releaseGL()}freeze(){let t=this.canvas;cancelAnimationFrame(this.raf),this.raf=0;let e=innerWidth,i=innerHeight,r=Math.round(i*H.RUNWAY);this.region={ox:0,oy:r,w:e,h:i+2*r},this.allocate(),this.oneShot=!0,this.frame(performance.now()),this.oneShot=!1,t.style.inset="",t.style.width=`${this.region.w}px`,t.style.height=`${this.region.h}px`,t.style.position="absolute",t.style.top="0px",t.style.left="0px";let s=t.getBoundingClientRect();t.style.top=`${-s.top-(scrollY-this.drawnScroll[1])-r}px`,t.style.left=`${-s.left-(scrollX-this.drawnScroll[0])}px`,this.frozen=!0}isLight(){let t=this.settings.theme;if(t!=="auto")return t==="light";let e=document.documentElement.dataset.theme;return e==="light"||e==="dark"?e==="light":!!this.lightQuery?.matches}draw(t){let e=this.gl,i=this.settings,r=this.region,s=t.map(a=>a.drawn??z(a.el));t.forEach((a,x)=>{let E=s[x];this.P.set([E.l+E.w/2+r.ox,E.t+E.h/2+r.oy,E.w/2,E.h/2],x*4);let L=a.fuse===!1?[]:s.filter((b,h)=>h!==x&&t[h].fuse!==!1);this.R.set(ce(E,a.radius,L,-1),x*4),this.F[x]=Math.max(0,a.form);let[P,Y,U]=this.rgb(a.tint??i.tint);this.T.set([P,Y,U,Math.min(Math.max(a.opacity??i.opacity,0),1)],x*4),this.FR[x]=Math.min(Math.max(a.frost??i.frost,0),1);let D=Math.min(Math.max(a.elevation??i.elevation,0),1),o=a.dragging?Math.min(D+.35,1):D;a.elevNow=a.elevNow<0?o:a.elevNow+(o-a.elevNow)*.12,this.EL[x]=a.elevNow,this.SOLO[x]=a.fuse===!1?1:0}),this.pulses.forEach((a,x)=>this.RP.set([a[0]+r.ox,a[1]+r.oy,a[2],a[3]],x*4));let l=this.isLight()?1:0,u=(a,x)=>{e.uniform2f(a.uRes,r.w,r.h),e.uniform4f(a.uView,r.ox,r.oy,innerWidth,innerHeight),e.uniform1f(a.uScale,x),e.uniform1f(a.uTime,this.time),e.uniform1f(a.uGoo,this.blend),e.uniform1f(a.uEnergy,this.energy),e.uniform1f(a.uLight,l),e.uniform1f(a.uMouseAmt,this.mouse.amt),e.uniform1f(a.uDropR,i.pointerDrop?15:0),e.uniform1f(a.uPull,i.pointerPull&&!i.reducedMotion?1:0),e.uniform1f(a.uAmbient,i.ambientDrops?1:0),e.uniform1f(a.uScroll,this.coarse&&i.freezeOnScroll?scrollY-r.oy:scrollY*.25),e.uniform1f(a.uVisc,Math.min(Math.max(i.viscosity,0),1)),e.uniform1f(a.uFlow,Math.max(i.flow,0)),e.uniform2f(a.uMouse,this.mouse.x+r.ox,this.mouse.y+r.oy),e.uniform4fv(a.uP,this.P),e.uniform4fv(a.uR,this.R),e.uniform1fv(a.uF,this.F),e.uniform4fv(a.uT,this.T),e.uniform1fv(a.uFr,this.FR),e.uniform1fv(a.uEl,this.EL),e.uniform1fv(a.uSolo,this.SOLO),e.uniform1i(a.uCount,t.length),e.uniform4fv(a.uRip,this.RP),e.uniform3fv(a.uA,this.colors[0]),e.uniform3fv(a.uB,this.colors[1]),e.uniform3fv(a.uC,this.colors[2]),e.uniform1f(a.uTension,i.tension),e.uniform1f(a.uThick,i.thickness)},g=this.progs.blur,n=(a,x,E,L)=>{e.bindFramebuffer(e.FRAMEBUFFER,x.fb),e.bindTexture(e.TEXTURE_2D,a.tex),e.uniform2f(g.u.uDir,E,L),e.uniform2f(g.u.uOut,x.w,x.h),e.drawArrays(e.TRIANGLES,0,3)},p=this.dpr/1.25;if(e.bindFramebuffer(e.FRAMEBUFFER,this.rtBg.fb),e.viewport(0,0,this.rtBg.w,this.rtBg.h),e.useProgram(this.progs.bg.pr),u(this.progs.bg.u,this.dpr),e.activeTexture(e.TEXTURE7),this.srcEl&&this.imgTex){let a=this.srcEl;if(a instanceof HTMLCanvasElement?a.width>0:a.readyState>=2){let E=a instanceof HTMLCanvasElement?a.width:a.videoWidth,L=a instanceof HTMLCanvasElement?a.height:a.videoHeight;e.bindTexture(e.TEXTURE_2D,this.imgTex),e.pixelStorei(e.UNPACK_FLIP_Y_WEBGL,!0),e.texImage2D(e.TEXTURE_2D,0,e.RGBA8,e.RGBA,e.UNSIGNED_BYTE,a),e.pixelStorei(e.UNPACK_FLIP_Y_WEBGL,!1),this.imgRes=[E,L]}}e.bindTexture(e.TEXTURE_2D,this.imgTex),e.uniform1i(this.progs.bg.u.uImg,7),e.uniform2f(this.progs.bg.u.uImgRes,this.imgRes[0],this.imgRes[1]),e.uniform1f(this.progs.bg.u.uHasImg,this.imgTex?1:0);let f=this.bgColor;e.uniform3f(this.progs.bg.u.uBgColor,f?.[0]??0,f?.[1]??0,f?.[2]??0),e.uniform1f(this.progs.bg.u.uBgSolid,f?1:0),e.uniform1f(this.progs.bg.u.uClear,i.ground==="clear"?1:0),e.drawArrays(e.TRIANGLES,0,3),e.activeTexture(e.TEXTURE0),e.viewport(0,0,this.rtA.w,this.rtA.h),e.useProgram(g.pr),e.uniform1i(g.u.uTex,0),e.activeTexture(e.TEXTURE0);let y=Math.min(40,Math.max(0,i.backgroundBlur||0));if(y>0){let a=y*this.dpr*q/4;n(this.rtBg,this.rtBgM,0,0);for(let x=0;x<3;x++)n(this.rtBgM,this.rtB,a,0),n(this.rtB,this.rtBgM,0,a);e.viewport(0,0,this.rtBg.w,this.rtBg.h),n(this.rtBgM,this.rtBg,0,0),e.viewport(0,0,this.rtA.w,this.rtA.h)}let T=t.length,F=!1,B=!1,R=!1;for(let a=0;a<T;a++)this.FR[a]>.002&&(F=!0),this.T[a*4+3]>.002&&(B=!0),this.EL[a]>.002&&(R=!0);let A=i.material==="metal"||i.material==="crystal";(F||A)&&(n(this.rtBg,this.rtB,1.5*p,0),n(this.rtB,this.rtBgM,0,2.5*p),n(this.rtBgM,this.rtB,2.5*p,0),n(this.rtB,this.rtBgM,0,2.5*p),n(this.rtBgM,this.rtB,2.5*p,0),n(this.rtB,this.rtBgM,0,2.5*p),n(this.rtBgM,this.rtB,5*p,0),n(this.rtB,this.rtBgH,0,5*p),n(this.rtBgH,this.rtB,5*p,0),n(this.rtB,this.rtBgH,0,5*p),n(this.rtBgH,this.rtB,5*p,0),n(this.rtB,this.rtBgH,0,5*p)),e.bindFramebuffer(e.FRAMEBUFFER,this.rtA.fb),e.viewport(0,0,this.rtA.w,this.rtA.h),e.useProgram(this.progs.mask.pr),u(this.progs.mask.u,this.dpr*q),e.drawArrays(e.TRIANGLES,0,3),e.bindFramebuffer(e.FRAMEBUFFER,this.mrtFb),e.useProgram(this.progs.tint.pr),u(this.progs.tint.u,this.dpr*q),e.drawArrays(e.TRIANGLES,0,3),e.useProgram(g.pr),e.uniform1i(g.u.uTex,0),e.activeTexture(e.TEXTURE0);let S=1.4*p*i.smoothness;for(let a=0;a<3;a++)n(this.rtA,this.rtB,S,0),n(this.rtB,this.rtA,0,S);if(B)for(let a=0;a<3;a++)n(this.rtT,this.rtB,S,0),n(this.rtB,this.rtT,0,S);if(F||R)for(let a=0;a<3;a++)n(this.rtFr,this.rtB,S,0),n(this.rtB,this.rtFr,0,S);n(this.rtA,this.rtB,2*p,0),n(this.rtB,this.rtC,0,2*p);for(let a=0;a<3;a++)n(this.rtC,this.rtB,2*p,0),n(this.rtB,this.rtC,0,2*p);let m=this.progs.comp;e.bindFramebuffer(e.FRAMEBUFFER,null),e.viewport(0,0,this.canvas.width,this.canvas.height),e.useProgram(m.pr),u(m.u,this.dpr),e.uniform1f(m.u.uRefract,i.refraction),e.uniform1f(m.u.uDisp,i.dispersion),e.uniform1f(m.u.uRim,i.rim);let G=i.rimColor==="iridescent"?0:i.rimColor==="tint"?2:1;e.uniform1f(m.u.uRimMode,G),e.uniform3fv(m.u.uRimColor,G===1?this.rgb(i.rimColor):[1,1,1]),e.uniform1f(m.u.uRimWidth,i.rimWidth),e.uniform1f(m.u.uSpec,i.highlight),e.uniform1f(m.u.uHair,i.edgeLine),e.uniform1f(m.u.uShim,i.shimmer),e.uniform1f(m.u.uShimSp,i.shimmerSpeed),e.uniform1f(m.u.uGlow,i.glow),e.uniform1f(m.u.uWash,i.wash),e.uniform1f(m.u.uGrain,i.grain),e.uniform1f(m.u.uClear,i.ground==="clear"?1:0),e.uniform1f(m.u.uMat,Math.max(0,ne.indexOf(i.material))),e.uniform3f(m.u.uLightDir,i.lightDir[0],i.lightDir[1],i.lightDir[2]),e.uniform1f(m.u.uRough,i.roughness),e.uniform1f(m.u.uAniso,i.anisotropy),e.uniform1f(m.u.uEdge,i.edge),e.uniform1f(m.u.uEdgeScale,i.edgeScale),e.uniform1f(m.u.uEdgeSharp,i.edgeSharpness),e.uniform1f(m.u.uThick,i.thickness),e.uniform1f(m.u.uTension,i.tension),e.activeTexture(e.TEXTURE0),e.bindTexture(e.TEXTURE_2D,this.rtC.tex),e.activeTexture(e.TEXTURE1),e.bindTexture(e.TEXTURE_2D,this.rtA.tex),e.activeTexture(e.TEXTURE2),e.bindTexture(e.TEXTURE_2D,this.rtT.tex),e.activeTexture(e.TEXTURE3),e.bindTexture(e.TEXTURE_2D,this.rtBg.tex),e.activeTexture(e.TEXTURE4),e.bindTexture(e.TEXTURE_2D,this.rtBgM.tex),e.activeTexture(e.TEXTURE5),e.bindTexture(e.TEXTURE_2D,this.rtBgH.tex),e.activeTexture(e.TEXTURE6),e.bindTexture(e.TEXTURE_2D,this.rtFr.tex),e.uniform1i(m.u.uBg,3),e.uniform1i(m.u.uBgM,4),e.uniform1i(m.u.uBgH,5),e.uniform1i(m.u.uFrost,6),e.uniform1i(m.u.uH,0),e.uniform1i(m.u.uS,1),e.uniform1i(m.u.uTint,2),e.drawArrays(e.TRIANGLES,0,3),e.activeTexture(e.TEXTURE0)}rgb(t){let e=this.rgbCache.get(t);return e||(e=this.rgbParse(t),this.rgbCache.set(t,e)),e}rgbParse(t){let e=this.tintCache.get(t);return e||(e=/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(t)?V(t):[1,1,1],this.tintCache.set(t,e)),e}program(t){let e=this.gl,i=(u,g)=>{let n=e.createShader(u);if(e.shaderSource(n,g),e.compileShader(n),!e.getShaderParameter(n,e.COMPILE_STATUS)){let p=e.getShaderInfoLog(n);throw e.deleteShader(n),new Error(p||"shader compile failed")}return n},r=e.createProgram(),s=[];try{let u=i(e.VERTEX_SHADER,Z),g;try{g=i(e.FRAGMENT_SHADER,t)}catch(n){throw e.deleteShader(u),n}if(e.attachShader(r,u),s.push(u),e.attachShader(r,g),s.push(g),e.bindAttribLocation(r,0,"p"),e.linkProgram(r),!e.getProgramParameter(r,e.LINK_STATUS))throw new Error(e.getProgramInfoLog(r)||"program link failed")}catch(u){throw e.deleteProgram(r),u}finally{s.forEach(u=>{e.detachShader(r,u),e.deleteShader(u)})}let l={};return ue.forEach(u=>{l[u]=e.getUniformLocation(r,u)}),this.owned.prog.push(r),{pr:r,u:l}}target(){let t=this.gl,e=t.createTexture();t.bindTexture(t.TEXTURE_2D,e),t.texParameteri(t.TEXTURE_2D,t.TEXTURE_MIN_FILTER,t.LINEAR),t.texParameteri(t.TEXTURE_2D,t.TEXTURE_MAG_FILTER,t.LINEAR),t.texParameteri(t.TEXTURE_2D,t.TEXTURE_WRAP_S,t.CLAMP_TO_EDGE),t.texParameteri(t.TEXTURE_2D,t.TEXTURE_WRAP_T,t.CLAMP_TO_EDGE);let i=t.createFramebuffer();return this.owned.tex.push(e),this.owned.fb.push(i),{tex:e,fb:i,w:0,h:0}}};H.RUNWAY=1;var ae=H;export{ne as MATERIALS,ae as PlasmaRenderer,V as hexToRgb,Q as makeShaders,le as moods,Z as vert};
