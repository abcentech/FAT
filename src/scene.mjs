/**
 * The sky and the bubbles, drawn with WebGL. Every bubble is a true sphere to the shader: it has a curved surface, a thin
 * film whose colours flow, and light from the sun in front of it and from its own far wall.
 * The scene knows positions and colours only. Names stay in the page.
 */

const SKY_V = `#version 300 es
in vec2 p; void main(){ gl_Position=vec4(p,0.,1.); }`;

const NOISE = `
float hash(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float noise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
vec3 film(float t){ return .5+.5*cos(6.2832*(t*vec3(1.,1.19,1.46)+vec3(.02,.34,.62))); }`;

const SKY_F = `#version 300 es
precision highp float;
uniform vec2 uRes; uniform float uT,uDawn,uDay,uInside,uFlash; uniform vec3 uHue; uniform vec2 uTilt; out vec4 o;
${NOISE}
float fbm(vec2 p){ float a=.5,s=0.; for(int i=0;i<4;i++){ s+=a*noise(p); p=p*2.03+17.7; a*=.5; } return s; }
void main(){
  vec2 uv=gl_FragCoord.xy/uRes; float asp=uRes.x/uRes.y; vec2 q=vec2((uv.x-.5)*asp,uv.y)+uTilt*.03;
  float y=uv.y;
  // Before first light, sunrise, and the clear morning further down the page.
  vec3 n0=vec3(.018,.028,.085),n1=vec3(.07,.075,.21),n2=vec3(.23,.13,.29);
  vec3 d0=vec3(.055,.105,.33),d1=vec3(.36,.24,.54),d2=vec3(.98,.50,.36);
  vec3 m0=vec3(.02,.17,.37),m1=vec3(.08,.38,.55),m2=vec3(.64,.62,.62);
  vec3 a=mix(mix(n0,d0,uDawn),m0,uDay),b=mix(mix(n1,d1,uDawn),m1,uDay),c=mix(mix(n2,d2,uDawn),m2,uDay);
  vec3 col=mix(c,b,smoothstep(-.12,.42,y)); col=mix(col,a,smoothstep(.30,1.,y));
  vec2 sun=vec2(.10*asp,-.03+uDawn*.13+uDay*.10); float r=length((q-sun)*vec2(1.,1.15));
  float up=smoothstep(0.,1.,uDawn);
  col+=vec3(1.,.60,.34)*(.50*exp(-r*r*46.)+.30*exp(-r*3.4)+.12*exp(-r*1.5))*up*(1.-uDay*.55);
  vec2 dir=(q-sun)/max(r,.001);
  float ray=noise(dir*3.1+uT*.03)*.6+noise(dir*7.3-uT*.041+9.)*.4;
  col+=vec3(1.,.72,.50)*pow(ray,2.2)*exp(-r*1.25)*smoothstep(.02,.55,r)*.62*up*(1.-uDay*.6);
  // Low cloud, lit from below by the sun.
  float band=smoothstep(.46,.04,y); if(band>0.){
    float f=fbm(vec2(q.x*2.1+uT*.012,y*7.5-uT*.004)); float cl=smoothstep(.47,.83,f)*band;
    vec3 lit=mix(vec3(.16,.13,.30),mix(vec3(1.,.66,.50),vec3(.86,.88,.90),uDay),uDawn); col=mix(col,lit,cl*(.30+.32*up)); }
  // Stars, fading as the light comes.
  vec2 g=gl_FragCoord.xy/uRes.y*46.; vec2 id=floor(g); float h=hash(id);
  if(h>.93){ vec2 s=fract(g)-.5-.3*vec2(hash(id+3.)-.5,hash(id+7.)-.5); float tw=.6+.4*sin(uT*(1.+h*2.)+h*90.);
    col+=vec3(.86,.9,1.)*smoothstep(.10,.0,length(s))*tw*(h-.93)*13.*smoothstep(.25,.7,y)*(1.-uDawn*.92); }
  // Inside a bubble: the film seen from within.
  if(uInside>0.){ vec2 w=vec2(q.x,uv.y-.5)*vec2(1.5,1.); float d=length(w*vec2(1.,.92)); float t=uT*.035;
    float fl=fbm(w*1.15+vec2(t,-t*1.4)); float fl2=fbm(w*1.7-fl*1.25+vec2(-t*.8,t));
    vec3 fi=film(.62+fl2*1.35+d*.9); float wall=smoothstep(.16,.86,d);
    vec3 deep=mix(vec3(.035,.05,.15),uHue*vec3(.30,.27,.36),.52); vec3 inn=deep*(1.05-.35*d);
    inn+=fi*(.05+.42*wall*wall)*(.34+uHue*.52);
    inn+=mix(vec3(.75,.85,1.),uHue,.5)*.20*exp(-dot(w-vec2(-.34,.40),w-vec2(-.34,.40))*9.);
    float arc=smoothstep(.030,.0,abs(length(w-vec2(.0,-.02))-.70+fl*.03))*smoothstep(.35,.95,dot(normalize(w+1e-4),normalize(vec2(-.45,.9)))); inn+=vec3(1.,.97,.93)*arc*.24;
    col=mix(col,inn,uInside); }
  col+=vec3(1.,.86,.7)*uFlash;
  col+=(hash(gl_FragCoord.xy+fract(uT))-.5)/160.;
  o=vec4(col,1.);
}`;

const BUB_V = `#version 300 es
in vec2 q; in vec4 aP; in vec4 aA; in vec4 aB; in vec3 aC; uniform vec2 uRes; uniform float uPx;
out vec2 v; flat out vec4 A; flat out vec4 B; flat out vec3 C; flat out float R;
void main(){ float pad=1.32; v=q*pad; A=aA; B=aB; C=aC; R=aP.z*uPx;
  vec2 px=(aP.xy+vec2(q.x,-q.y)*pad*aP.z)*uPx; vec2 c=px/uRes*2.-1.; gl_Position=vec4(c.x,-c.y,0.,1.); }`;

// A: seed, alpha, softness, wobble.  B: glow, film strength, flow speed, body darkness.
const BUB_F = `#version 300 es
precision highp float;
in vec2 v; flat in vec4 A; flat in vec4 B; flat in vec3 C; flat in float R;
uniform float uT,uDawn,uDay; uniform vec2 uTilt; out vec4 o;
${NOISE}
vec3 env(vec3 r){ float h=r.y*.5+.5;
  vec3 low=mix(mix(vec3(.26,.17,.36),vec3(1.,.55,.36),uDawn),vec3(.80,.80,.78),uDay);
  vec3 mid=mix(mix(vec3(.10,.12,.32),vec3(.52,.38,.74),uDawn),vec3(.20,.56,.74),uDay);
  vec3 top=mix(mix(vec3(.20,.26,.52),vec3(.46,.62,.98),uDawn),vec3(.62,.86,.98),uDay);
  return mix(mix(low,mid,smoothstep(.05,.5,h)),top,smoothstep(.5,1.,h)); }
void main(){
  float r=length(v),a=atan(v.y,v.x),s=A.x*6.2832;
  float wob=A.w*(sin(a*2.+uT*2.1+s)*.55+sin(a*3.-uT*2.9+s*2.)*.3+sin(a*5.+uT*3.7)*.13);
  float edge=1.+wob, d=r/edge, aa=max(1.6/R,A.z*.42);
  float cover=1.-smoothstep(1.-aa,1.+aa*.35,d);
  float halo=B.x*exp(-max(d-1.,0.)*7.)*smoothstep(1.30,1.0,d);
  if(cover<=.001&&halo<=.004) discard;
  float k=min(d,1.); vec2 e=v/edge; vec3 n=vec3(e,sqrt(max(0.,1.-k*k))); n=normalize(n);
  float rim=1.-n.z, fr=.035+.965*pow(rim,3.2);
  // The film: thicker towards the bottom, always draining and swirling.
  vec2 fp=n.xy*1.25+vec2(A.x*31.,A.x*17.); float t=uT*B.z;
  float sw=noise(fp*1.4+vec2(t*.21,-t*.16)); float sw2=noise(fp*2.7+sw*2.3+vec2(-t*.17,t*.23));
  float th=.55+(.5-n.y*.5)*1.15+sw2*1.05+sw*.55; vec3 irid=film(th*(.72+.28/max(.35,n.z+.25)));
  vec3 L=normalize(vec3(.42+uTilt.x*.5,.62-uTilt.y*.4,.66)), rf=reflect(vec3(0.,0.,-1.),n);
  vec3 refl=env(rf);
  vec3 lit=refl*fr*1.15+irid*B.y*(mix(.11,.045,smoothstep(.2,.6,B.w))+1.15*pow(rim,1.5))*(.42+.58*refl);
  // Sun and sky in the near wall, then upside down in the far wall.
  float sp=pow(max(dot(rf,L),0.),70.)*1.5+pow(max(dot(rf,L),0.),9.)*.13;
  vec3 nb=normalize(vec3(-e*.93,n.z)); float sb=pow(max(dot(reflect(vec3(0.,0.,-1.),nb),L),0.),26.)*.42;
  float win=smoothstep(.06,.0,abs(length(e-vec2(-.05,-.02))-.80))*smoothstep(.25,.95,dot(normalize(e+1e-4),normalize(vec2(-.62,.78))))*.62;
  lit+=vec3(1.,.95,.88)*(sp+sb+win*(.45+.55*uDawn));
  lit+=C*pow(max(0.,-e.y*.75+.32),2.)*.55*(1.-rim*.6);
  vec3 body=C*(.30+.20*n.y)+refl*.06; float ba=B.w*(.62+.38*rim);
  float al=ba+fr*.35; vec3 col=body*ba+lit;
  float soft=mix(1.,.62,A.z);
  vec3 hc=mix(C,vec3(1.,.8,.6),.35)*halo*.55*(1.-cover);
  o=vec4((col*cover*soft+hc),al*cover*soft)*A.y;
}`;

const FLOATS = 15;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const rnd = (a, b) => a + Math.random() * (b - a);

export function hueColour(h) {
  const f = n => { const k = (n + h / 30) % 12; return .56 - .40 * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
  return [f(0), f(8), f(4)];
}

/** A damped spring, the same at any frame rate. */
class Spring {
  constructor(x = 0, stiff = 60, damp = 11) { this.x = x; this.to = x; this.v = 0; this.k = stiff; this.c = damp; }
  step(dt) { for (let left = dt; left > 0; left -= 1 / 120) { const h = Math.min(left, 1 / 120); this.v += ((this.to - this.x) * this.k - this.v * this.c) * h; this.x += this.v * h; } return this.x; }
  set(x) { this.x = this.to = x; this.v = 0; return this; }
}

function program(gl, vs, fs) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw Error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw Error(gl.getProgramInfoLog(p));
  const u = {}; for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const n = gl.getActiveUniform(p, i).name; u[n] = gl.getUniformLocation(p, n); }
  return {p, u};
}

/** Gives null when this phone can't draw it. The page then shows its calm version. */
export function createScene(canvas, {onLost} = {}) {
  const gl = canvas.getContext('webgl2', {alpha: false, antialias: false, powerPreference: 'high-performance'});
  if (!gl) return null;
  let sky, bub, quad, inst, vaoSky, vaoBub;
  const MAX = 260, data = new Float32Array(MAX * FLOATS);
  try { setup(); } catch { return null; }

  function setup() {
    sky = program(gl, SKY_V, SKY_F); bub = program(gl, BUB_V, BUB_F);
    quad = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    inst = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, inst); gl.bufferData(gl.ARRAY_BUFFER, data.byteLength, gl.DYNAMIC_DRAW);
    vaoSky = gl.createVertexArray(); gl.bindVertexArray(vaoSky); attr(sky.p, 'p', 2, quad, 0, 0, 0);
    vaoBub = gl.createVertexArray(); gl.bindVertexArray(vaoBub); attr(bub.p, 'q', 2, quad, 0, 0, 0);
    let off = 0; for (const [name, n] of [['aP', 4], ['aA', 4], ['aB', 4], ['aC', 3]]) { attr(bub.p, name, n, inst, FLOATS * 4, off * 4, 1); off += n; }
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }
  function attr(p, name, n, buffer, stride, offset, each) {
    const at = gl.getAttribLocation(p, name); if (at < 0) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer); gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, n, gl.FLOAT, false, stride, offset); gl.vertexAttribDivisor(at, each);
  }

  // ---------- what is in the sky ----------
  let W = 1, H = 1, scale = 1, time = rnd(0, 60), last = 0, raf = 0, slow = 0, quick = 0, still = false;
  let mode = 'gate', scrollY = 0, scrollV = 0, pageH = 1;
  const dawn = new Spring(0, 5, 4.6), day = new Spring(0, 8, 6), inside = new Spring(0, 26, 10), flash = new Spring(0, 90, 15);
  const tiltX = new Spring(0, 22, 9), tiltY = new Spring(0, 22, 9);
  let insideHue = [.4, .5, .8];
  const hero = {x: 0, y: 0, r: new Spring(0, 34, 7), px: new Spring(0, 40, 8), wob: new Spring(.012, 40, 6), speed: 1, on: true, seed: .37};
  const orbs = Array.from({length: 6}, (_, i) => ({lit: new Spring(0, 90, 9), out: new Spring(1, 30, 9), i}));
  let spin = 0, work = false, drops = [], people = [], ambient = [];

  function seedAmbient() {
    const n = clamp(Math.round(W * H / 26000), 14, 34);
    ambient = Array.from({length: n}, (_, i) => ambientBubble(i / n));
  }
  function ambientBubble(at) {
    const z = Math.random(); // 0 far, 1 near
    return {x: rnd(-.05, 1.05) * W, y: at === undefined ? H + 60 : at * H * 1.2, z, r: 4 + z * z * 26 + (z > .93 ? 26 : 0), up: 7 + z * 26, sway: rnd(8, 26), seed: Math.random(), hue: rnd(170, 400) % 360, vx: 0, vy: 0};
  }

  function resize() {
    W = canvas.clientWidth || innerWidth; H = canvas.clientHeight || innerHeight;
    const px = Math.min(devicePixelRatio || 1, 2) * scale;
    canvas.width = Math.max(2, Math.round(W * px)); canvas.height = Math.max(2, Math.round(H * px));
    if (!ambient.length) seedAmbient();
  }

  function burst(x, y, r, n, tint) {
    for (let i = 0; i < n && drops.length < 120; i++) {
      const a = rnd(0, 6.283), sp = rnd(.5, 1.6) * (90 + r * 2.4), z = rnd(-.4, 1);
      drops.push({x: x + Math.cos(a) * r * .9, y: y + Math.sin(a) * r * .9, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 40, r: rnd(2, 5 + r * .055) * (1 + Math.max(0, z)), life: 1, fade: rnd(.55, 1.25), seed: Math.random(), hue: tint ?? rnd(0, 360), z});
    }
  }

  // ---------- one step in time ----------
  function step(dt) {
    time += dt;
    dawn.step(dt); day.to = mode === 'family' ? clamp(scrollY / Math.max(1, pageH - H), 0, 1) * .92 : day.to; day.step(dt); inside.step(dt); flash.step(dt); tiltX.step(dt); tiltY.step(dt);
    hero.r.step(dt); hero.px.step(dt); hero.wob.step(dt); hero.speed += ((work ? 4.2 : 1) - hero.speed) * Math.min(1, dt * 3);
    spin += dt * (work ? 3.6 : .55) * (work ? 1 : 1);
    for (const o of orbs) { o.lit.step(dt); o.out.to = work ? .62 : 1; o.out.step(dt); }
    scrollV *= Math.exp(-dt * 5);
    for (const b of ambient) {
      b.vx *= Math.exp(-dt * 2); b.vy *= Math.exp(-dt * 2);
      b.y += (-b.up * (work ? 2.4 : 1) + b.vy) * dt; b.x += (Math.sin(time * .5 + b.seed * 40) * b.sway * .5 + b.vx) * dt;
      if (b.y < -70 || b.gone) Object.assign(b, ambientBubble(), b.gone ? {gone: false} : {});
    }
    for (const d of drops) { d.vx *= Math.exp(-dt * 1.7); d.vy = d.vy * Math.exp(-dt * 1.7) - 34 * dt; d.x += d.vx * dt; d.y += d.vy * dt; d.life -= dt * d.fade; }
    drops = drops.filter(d => d.life > 0);
    for (const p of people) movePerson(p, dt);
  }

  function anchor(p) {
    const f = 1 - p.dive.x;
    return [p.ax + Math.sin(time * .62 + p.seed * 30) * 5 * f + tiltX.x * (6 + p.z * 15), p.ay - scrollY + Math.cos(time * .5 + p.seed * 50) * 6 * f + tiltY.x * (4 + p.z * 10)];
  }
  function movePerson(p, dt) {
    if (p.wait > 0) { p.wait -= dt; p.x = hero.x; p.y = hero.y; if (p.wait > 0) return; p.size.to = 1; p.sx.set(p.from ? hero.x : anchor(p)[0]); p.sy.set(p.from ? hero.y : anchor(p)[1]); }
    p.dive.step(dt); p.away.step(dt); p.size.step(dt); p.press.step(dt);
    let [x, y] = anchor(p);
    // Bubbles near the finger or near a neighbour that grew lean away.
    p.pushX *= Math.exp(-dt * 3.2); p.pushY *= Math.exp(-dt * 3.2);
    p.sx.to = x + p.pushX; p.sy.to = y + p.pushY;
    // The scroll itself is followed at once, so names never lag behind a finger.
    p.sx.x += 0; p.sy.x += -(scrollY - (p.lastScroll ?? scrollY)); p.lastScroll = scrollY;
    p.x = p.sx.step(dt); p.y = p.sy.step(dt);
    const g = p.dive.x; if (g > .001) { const e = g * g * (3 - 2 * g); p.x += (W / 2 - p.x) * e; p.y += (H * .46 - p.y) * e; }
    p.rad = Math.max(0, p.r * p.size.x * (1 + p.press.x * .12)) * (1 + g * g * (Math.hypot(W, H) / p.r * .78));
    const w = p.away.x; if (w > .001) { const dx = p.x - W / 2, dy = p.y - H * .46, l = Math.hypot(dx, dy) || 1; p.x += dx / l * w * W * .9; p.y += dy / l * w * H * .55; }
  }

  // ---------- drawing ----------
  let used = 0;
  const queue = [];
  function add(x, y, r, z, seed, alpha, softness, wobble, glow, film, flow, body, c) {
    if (r < .4 || alpha <= .003 || y < -r * 1.4 || y > H + r * 1.4 || x < -r * 1.4 || x > W + r * 1.4) return;
    queue.push([z, x, y, r, seed, alpha, softness, wobble, glow, film, flow, body, c]);
  }
  function draw() {
    queue.length = 0;
    const calmSky = 1 - inside.x * .75;
    for (const b of ambient) { const blur = b.z < .3 ? .55 - b.z : b.z > .9 ? .75 : .06; add(b.x + tiltX.x * (b.z * 34), b.y + tiltY.x * (b.z * 22) - (mode === 'family' ? 0 : 0), b.r, b.z - 1, b.seed, (.45 + b.z * .45) * calmSky, blur, .02 + Math.min(.05, Math.abs(scrollV) * .00006), 0, .9, .8, .05, hueColour(b.hue)); }
    if (hero.r.x > 1) {
      const x = hero.x + hero.px.x + tiltX.x * 12, y = hero.y + Math.sin(time * .7) * 6 + tiltY.x * 9, r = hero.r.x;
      add(x, y, r, .5, hero.seed, Math.min(1, r / 24), 0, Math.max(0, hero.wob.x) + (work ? .022 : 0), .20 + dawn.x * .2, 1.1, .9 * hero.speed, .20, hueColour(262));
      for (const o of orbs) {
        const a = spin + o.i * 6.2832 / 6, R = r * 1.27 * o.out.x, ox = Math.cos(a) * R, oz = Math.sin(a), oy = oz * R * .27 + Math.cos(a) * R * .13, lit = o.lit.x;
        const c = hueColour(28 + o.i * 9).map((v, i) => v * (1 - lit * .2) + [1, .74, .34][i] * lit * .75);
        add(x + ox, y + oy, (r * .085 + lit * r * .035) * (1 + oz * .22), .5 + oz * .2, .1 + o.i * .13, (.55 + .45 * lit) * Math.min(1, r / 60) * (.72 + oz * .28), 0, .03, lit * 1.25, .8, 1, .10 + lit * .6, c);
      }
    }
    for (const p of people) {
      if (p.wait > 0 && !p.size.x) { p.place(0, 0, 0, 0); continue; }
      const g = p.dive.x, fade = clamp(1 - p.away.x * 1.5, 0, 1) * clamp((1 - g) * 5, 0, 1);
      add(p.x, p.y, p.rad, p.z + g * 3, p.seed, clamp(p.size.x * 1.4, 0, 1) * fade, 0, .014 + Math.min(.06, Math.abs(p.size.v) * .012 + Math.abs(scrollV) * .00003) + Math.abs(p.press.x) * .035, .26 + p.press.x * .5, 1, .8, .58, p.c);
      p.place(p.x, p.y, p.rad / p.r, clamp((p.size.x - .55) * 2.6, 0, 1) * clamp(1 - g * 4, 0, 1) * clamp(1 - p.away.x * 3, 0, 1));
    }
    for (const d of drops) add(d.x, d.y, d.r * (1.25 - d.life * .25), 1 + d.z, d.seed, clamp(d.life * 2, 0, 1), d.z > .7 ? .5 : 0, .03, .1, 1, 1.5, .1, hueColour(d.hue));
    queue.sort((a, b) => a[0] - b[0]);
    used = Math.min(queue.length, MAX);
    for (let i = 0; i < used; i++) {
      const [z, x, y, r, seed, alpha, soft, wob, glow, film, flow, body, c] = queue[i + queue.length - used], k = i * FLOATS;
      data[k] = x; data[k + 1] = y; data[k + 2] = r; data[k + 3] = z; data[k + 4] = seed; data[k + 5] = alpha; data[k + 6] = soft; data[k + 7] = wob;
      data[k + 8] = glow; data[k + 9] = film; data[k + 10] = flow; data[k + 11] = body; data[k + 12] = c[0]; data[k + 13] = c[1]; data[k + 14] = c[2];
    }
    const w = canvas.width, h = canvas.height;
    gl.viewport(0, 0, w, h);
    gl.disable(gl.BLEND); gl.useProgram(sky.p); gl.bindVertexArray(vaoSky);
    gl.uniform2f(sky.u.uRes, w, h); gl.uniform1f(sky.u.uT, time); gl.uniform1f(sky.u.uDawn, clamp(dawn.x, 0, 1)); gl.uniform1f(sky.u.uDay, clamp(day.x, 0, 1)); gl.uniform1f(sky.u.uInside, clamp(inside.x, 0, 1)); gl.uniform1f(sky.u.uFlash, Math.max(0, flash.x)); gl.uniform3fv(sky.u.uHue, insideHue); gl.uniform2f(sky.u.uTilt, tiltX.x, tiltY.x);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    if (!used) return;
    gl.enable(gl.BLEND); gl.useProgram(bub.p); gl.bindVertexArray(vaoBub); gl.bindBuffer(gl.ARRAY_BUFFER, inst); gl.bufferSubData(gl.ARRAY_BUFFER, 0, data, 0, used * FLOATS);
    gl.uniform2f(bub.u.uRes, w, h); gl.uniform1f(bub.u.uPx, w / W); gl.uniform1f(bub.u.uT, time); gl.uniform1f(bub.u.uDawn, clamp(dawn.x, 0, 1)); gl.uniform1f(bub.u.uDay, clamp(day.x, 0, 1)); gl.uniform2f(bub.u.uTilt, tiltX.x, tiltY.x);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, used);
  }

  function frame(now) {
    raf = requestAnimationFrame(frame);
    const gap = now - last;
    // While someone reads, the sky behind moves gently and saves the battery.
    if (still && gap < 48) return;
    last = now;
    const dt = Math.min(gap / 1000, .05);
    step(dt); draw();
    if (still || !gap) return;
    // Keep it smooth on slower phones by drawing fewer pixels, never by dropping frames.
    if (gap > 24) { slow++; quick = 0; } else if (gap < 18.5) { quick++; slow = Math.max(0, slow - .5); }
    if (slow > 14 && scale > .45) { scale = Math.max(.45, scale * .82); slow = 0; resize(); }
    else if (quick > 900 && scale < .8) { scale = Math.min(1, scale * 1.12); quick = 0; resize(); }
  }
  let dead = false;
  const ears = new AbortController(), signal = ears.signal;
  const start = () => { if (!raf && !dead) { last = performance.now(); raf = requestAnimationFrame(frame); } };
  const stop = () => { cancelAnimationFrame(raf); raf = 0; };
  const end = () => { dead = true; ears.abort(); stop(); };

  addEventListener('resize', resize, {signal});
  document.addEventListener('visibilitychange', () => document.hidden ? stop() : start(), {signal});
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); end(); onLost?.(); }, {signal});
  addEventListener('pointermove', e => { if (e.pointerType === 'mouse') { tiltX.to = (.5 - e.clientX / W) * 1.4; tiltY.to = (.5 - e.clientY / H) * 1.4; } nudge(e.clientX, e.clientY, 9); }, {passive: true, signal});
  // Android phones share their tilt without asking. Phones that would ask are left alone.
  if (globalThis.DeviceOrientationEvent && !DeviceOrientationEvent.requestPermission) {
    let restX = null, restY = null;
    addEventListener('deviceorientation', e => { if (e.gamma == null) return; restX = restX == null ? e.gamma : restX + (e.gamma - restX) * .02; restY = restY == null ? e.beta : restY + (e.beta - restY) * .02; tiltX.to = clamp((e.gamma - restX) / 22, -1, 1); tiltY.to = clamp((e.beta - restY) / 22, -1, 1); }, {passive: true, signal});
  }

  function nudge(x, y, force) {
    for (const p of people) { const dx = p.x - x, dy = p.y - y, d = Math.hypot(dx, dy), reach = p.r + 60; if (d < reach && d > 1) { const f = (1 - d / reach) * force; p.pushX = clamp(p.pushX + dx / d * f, -26, 26); p.pushY = clamp(p.pushY + dy / d * f, -26, 26); } }
    for (const b of ambient) { const dx = b.x - x, dy = b.y - y, d = Math.hypot(dx, dy); if (d < 90 && d > 1) { b.vx += dx / d * force * 3; b.vy += dy / d * force * 3; } }
  }

  resize(); start();

  return {
    /** Where the large opening bubble floats, in screen pixels. */
    gate(x, y, r) { mode = 'gate'; hero.x = x; hero.y = y; hero.r.to = r; if (!hero.r.x) hero.r.x = 1; dawn.to = 0; day.to = 0; },
    moveGate(x, y, r) { hero.x = x; hero.y = y; if (hero.r.to > 0) hero.r.to = r; },
    /** How many of the six words are typed so far. */
    words(n) { orbs.forEach((o, i) => { const on = i < n ? 1 : 0; if (on && !o.lit.to) { o.lit.v = 7; hero.wob.v += .12; } o.lit.to = on; }); },
    working(on) { work = on; hero.wob.to = on ? .03 : .012; },
    refuse() { work = false; hero.wob.to = .012; hero.wob.v = 1.1; hero.px.v = 900; },
    /** The opening bubble bursts, the sun comes up and everyone floats out of it. */
    release() { work = false; burst(hero.x, hero.y, hero.r.x, 64); flash.x = .5; flash.to = 0; hero.r.set(0); for (const o of orbs) { o.lit.set(0); } dawn.to = 1; mode = 'family'; },
    /** list: [{r, hue, seed, place}] with page positions set by layout(). */
    people(list, {burstOut = false} = {}) {
      people = list.map((p, i) => ({...p, c: hueColour(p.hue), z: (Math.sin(p.seed * 77) * .5), ax: 0, ay: 0, x: hero.x, y: hero.y, rad: 0, pushX: 0, pushY: 0, from: burstOut, wait: burstOut ? .10 + i * .055 : .02 + i * .03,
        sx: new Spring(0, 34, 8.4), sy: new Spring(0, 34, 8.4), size: new Spring(0, 58, 8), press: new Spring(0, 190, 9), dive: new Spring(0, 24, 10.5), away: new Spring(0, 22, 10)}));
      mode = 'family'; dawn.to = 1;
    },
    layout(points, height) { pageH = height; points.forEach(([x, y, r], i) => { if (people[i]) { people[i].ax = x; people[i].ay = y; people[i].r = r; } }); },
    scroll(y) { scrollV = scrollV * .6 + (y - scrollY) * 24; scrollY = y; },
    press(i, on) { const p = people[i]; if (p) { p.press.to = on ? 1 : 0; if (on) nudge(p.x, p.y, 7); } },
    /** Fly into one person's bubble. */
    dive(i) { mode = 'person'; insideHue = people[i]?.c || hueColour(210); people.forEach((p, j) => { p.dive.to = i === j ? 1 : 0; p.away.to = i === j ? 0 : 1; p.press.to = 0; }); inside.to = 1; if (people[i]) burst(people[i].x, people[i].y, people[i].rad, 12, people[i].hue); },
    surface() { mode = 'family'; people.forEach(p => { p.dive.to = 0; p.away.to = 0; }); inside.to = 0; },
    /** Touching open sky pops the bubble under the finger. */
    pop(x, y) { for (const b of ambient) if (!b.gone && Math.hypot(b.x + tiltX.x * b.z * 34 - x, b.y - y) < b.r + 14) { burst(b.x, b.y, b.r, 9, b.hue); b.gone = true; return true; } nudge(x, y, 30); return false; },
    celebrate(x, y) { burst(x, y, 40, 26); },
    clear() { people = []; inside.to = 0; day.to = 0; dawn.to = 0; mode = 'gate'; },
    rest(on) { still = on; },
    stats: () => ({scale, used, people: people.length, mode, dawn: dawn.x, inside: inside.x}),
    stop: end,
  };
}
