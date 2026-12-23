// 3D-Darstellung mit WebGL2: Schattenwurf, Kerzenlicht, leuchtende Schüsse.
// Baut auf render.js auf (Kamera, Minikarte, Beschriftungen) und ersetzt dessen
// flache Zeichnung. Ohne WebGL2 bleibt die einfache Grafik aktiv.
globalThis.TD = globalThis.TD || {};

(() => {
  const { HOLE, BUILD, PATH, KING } = TD.CELL;
  const L = TD.linear;
  const LOW = -0.18;                 // Höhe des Weges
  const MAX_LIGHTS = 16;
  const RIGHT = [Math.SQRT1_2, 0, -Math.SQRT1_2];
  const up = () => { const { sin, cos } = TD.tilt; return [-sin * Math.SQRT1_2, cos, -sin * Math.SQRT1_2]; };

  // ---- Farben und Materialien: [Farbe, Rauheit, Metall, Art] ----
  // Art: 0 glatt, 1 Holz, 2 Schiefer, 3 Fels
  const MAPLE = [L('#94745a'), 0.5, 0, 1], WALNUT = [L('#4b332b'), 0.48, 0, 1];
  const SLATE = [L('#474a5e'), 0.5, 0, 2], ROCK = [L('#4b3a3d'), 0.9, 0, 3];
  const IVORY = [L('#ead6b4'), 0.26, 0, 0], GOLD = [L('#f2b33d'), 0.24, 1, 0], BRASS = [L('#c98a35'), 0.32, 1, 0];
  const CONES = ['#e0392f', '#eba31c', '#2f86d8', '#8a4fd0'].map((c) => [L(c), 0.25, 0, 0]);
  const ENEMY = { die: [L('#c4182c'), 0.2, 0, 0], disc: [L('#1f9a55'), 0.25, 0, 0], domino: [L('#2a2136'), 0.22, 0, 0] };
  const PINE = [L('#c08a4e'), 0.5, 0, 1], EBONY = [L('#17131c'), 0.16, 0, 0];
  const DARK = { blackKnight: 'knight', blackRook: 'rook', blackQueen: 'queen' };
  const STONES = [[L('#16181f'), 0.16, 0, 0], [L('#e9edf5'), 0.2, 0, 0]];
  const FOE_RIM = [0.55, 0.12, 0.5], OWN_RIM = [0.32, 0.2, 0.08];
  const BURST = { cone: '#ffb52e', go: '#cfd9ee', die: '#ff3b50', stack: '#3fdc86', disc: '#3fdc86', domino: '#a58cff', tower: '#e0a45c', blackKnight: '#b45cff', blackRook: '#b45cff', blackQueen: '#d05cff' };
  const TOP = { cone: 0.92, go: 0.42, die: 0.78, stack: 0.62, disc: 0.42, domino: 1.0, tower: 1.35, blackKnight: 1.55, blackRook: 1.45, blackQueen: 1.75 };
  const MUZZLE = { pawn: 0.8, knight: 0.9, bishop: 1.2, rook: 1.0, queen: 1.28 };

  // ---- Shader ----
  const PROJECT = `
    uniform vec2 u_cam, u_scale, u_shift, u_tilt; uniform vec3 u_view;
    vec4 project(vec3 w) {
      vec2 p = vec2((w.x - w.z) * 32.0, (w.x + w.z) * u_tilt.x - w.y * u_tilt.y);
      return vec4((p.x - u_cam.x) * u_scale.x + u_shift.x, -(p.y - u_cam.y) * u_scale.y + u_shift.y, 0.3 - dot(w, u_view) / 45.0, 1.0);
    }`;
  const INSTANCE = `
    layout(location=0) in vec3 a_pos; layout(location=1) in vec3 a_nor; layout(location=2) in vec4 a_col;
    layout(location=3) in vec4 i_pos; layout(location=4) in vec4 i_rot; layout(location=5) in vec4 i_col;
    layout(location=6) in vec4 i_mat; layout(location=7) in vec4 i_rim;
    vec3 turn(vec3 p) {
      float c = cos(i_rot.y), s = sin(i_rot.y); p = vec3(p.x, p.y * c - p.z * s, p.y * s + p.z * c);
      c = cos(i_rot.x); s = sin(i_rot.x); return vec3(p.x * c + p.z * s, p.y, p.z * c - p.x * s);
    }
    vec3 place() { return turn(a_pos * vec3(1.0, i_rot.z, 1.0)) * i_pos.w + i_pos.xyz; }`;
  const HEAD = '#version 300 es\nprecision highp float; precision highp sampler2DShadow;\n';

  const SOLID_VS = HEAD + PROJECT + INSTANCE + `
    out vec3 v_w, v_n, v_l; out vec4 v_c, v_m, v_r; out float v_seed;
    void main() {
      v_w = place(); v_n = turn(a_nor / vec3(1.0, i_rot.z, 1.0)); v_l = a_pos;
      v_c = vec4(mix(i_col.rgb, a_col.rgb, a_col.a), i_col.a); v_m = i_mat; v_r = i_rim; v_seed = i_rot.w;
      gl_Position = project(v_w);
    }`;
  const SOLID_FS = HEAD + `
    in vec3 v_w, v_n, v_l; in vec4 v_c, v_m, v_r; in float v_seed; out vec4 o;
    uniform sampler2D u_noise; uniform sampler2DShadow u_shadow; uniform mat4 u_light;
    uniform vec3 u_sun, u_view; uniform vec4 u_lp[${MAX_LIGHTS}]; uniform vec3 u_lc[${MAX_LIGHTS}]; uniform int u_lights;
    float shadow(vec3 w, vec3 n) {
      vec3 p = (u_light * vec4(w + n * 0.025, 1.0)).xyz * 0.5 + 0.5;
      if (p.x < 0.0 || p.y < 0.0 || p.x > 1.0 || p.y > 1.0) return 1.0;
      float s = 0.0, e = 1.3 / 2048.0;
      for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) s += texture(u_shadow, vec3(p.xy + vec2(x, y) * e, p.z - 0.0012));
      return s / 9.0;
    }
    void main() {
      vec3 n = normalize(v_n), view = u_view, base = v_c.rgb;
      float rough = v_m.x, metal = v_m.y, kind = v_m.w, sheen = 1.0;
      if (kind > 0.5) {
        vec3 a = abs(n);
        vec2 q = a.y > 0.6 ? v_w.xz : a.x > a.z ? v_w.zy : v_w.xy;
        if (kind < 1.5) {
          if (a.y > 0.6 && fract(v_seed * 0.5) > 0.25) q = q.yx;
          vec4 t = texture(u_noise, q * vec2(0.23, 0.31) + v_seed * vec2(0.37, 0.61));
          base *= 0.6 + 0.7 * t.r; base = mix(base, base * vec3(1.06, 0.95, 0.85), t.b * 0.5); rough += (0.5 - t.r) * 0.25;
          // feine Intarsie am Feldrand
          vec2 e = abs(v_l.xz); float edge = max(e.x, e.y);
          if (a.y > 0.9) base *= 1.0 - 0.35 * smoothstep(0.012, 0.004, abs(edge - 0.435));
        } else {
          vec4 t = texture(u_noise, q * 0.42 + v_seed * vec2(0.37, 0.61));
          base *= 0.45 + 1.1 * t.g; rough += (t.b - 0.5) * 0.3;
        }
      }
      rough = clamp(rough, 0.12, 1.0);
      float shine = 2.0 / (rough * rough * rough) + 2.0, gain = (shine + 8.0) * 0.012;
      vec3 f0 = mix(vec3(0.05), base, metal), dif = base * (1.0 - metal);
      float nv = max(dot(n, view), 0.0);
      float sh = shadow(v_w, n);
      vec3 sun = vec3(1.0, 0.70, 0.44) * 1.25 * sh;
      vec3 h = normalize(u_sun + view);
      vec3 c = dif * sun * max(dot(n, u_sun), 0.0) + f0 * sun * pow(max(dot(n, h), 0.0), shine) * gain * step(0.0, dot(n, u_sun));
      // kühles Umgebungslicht von oben, warmer Widerschein von unten
      c += dif * mix(vec3(0.05, 0.026, 0.034), vec3(0.085, 0.085, 0.17), n.y * 0.5 + 0.5);
      vec3 r = reflect(-view, n);
      c += f0 * mix(vec3(0.05, 0.03, 0.05), vec3(1.0, 0.72, 0.42), smoothstep(-0.2, 0.9, r.y) * (0.55 + 0.45 * sin(r.x * 5.0 + r.z * 3.0))) * (metal * 0.95 + 0.25 * pow(1.0 - nv, 4.0));
      for (int i = 0; i < u_lights; i++) {
        vec3 l = u_lp[i].xyz - v_w; float d2 = dot(l, l), k = max(0.0, 1.0 - d2 / (u_lp[i].w * u_lp[i].w));
        if (k <= 0.0) continue;
        l *= inversesqrt(d2);
        vec3 lc = u_lc[i] * k * k / (0.35 + d2);
        c += lc * (dif * max(dot(n, l) * 0.85 + 0.15, 0.0) + f0 * pow(max(dot(n, normalize(l + view)), 0.0), shine) * gain);
      }
      c += v_r.rgb * pow(1.0 - nv, 3.0) + base * v_r.a;
      c = mix(c, vec3(2.6, 2.1, 1.6), v_m.z * 0.7);
      c = mix(c, vec3(0.018, 0.012, 0.032), smoothstep(-0.35, -2.1, v_w.y));
      o = vec4(c * v_c.a, v_c.a);
    }`;
  const SHADOW_VS = HEAD + INSTANCE + 'uniform mat4 u_light; void main() { gl_Position = u_light * vec4(place(), 1.0); }';
  const SHADOW_FS = HEAD + 'void main() {}';

  // Leuchtende und flache Formen: kind siehe K
  const K = { tile: 0, ring: 1, soft: 2, flow: 3, beam: 4, flame: 5, frame: 6 };
  const GLOW_VS = HEAD + PROJECT + `
    layout(location=0) in vec3 a_pos; layout(location=1) in vec2 a_uv; layout(location=2) in vec4 a_col; layout(location=3) in vec3 a_k;
    out vec2 v_u; out vec4 v_c; flat out vec3 v_k;
    void main() { v_u = a_uv; v_c = a_col; v_k = a_k; gl_Position = project(a_pos); }`;
  const GLOW_FS = HEAD + `
    in vec2 v_u; in vec4 v_c; flat in vec3 v_k; out vec4 o; uniform float u_time;
    void main() {
      float m = 0.0, k = v_k.x, r = length(v_u); vec3 c = v_c.rgb;
      if (k < 0.5 || k > 5.5) {
        vec2 q = abs(v_u); float e = max(q.x, q.y), corner = length(max(q - 0.8, 0.0));
        float inside = smoothstep(0.2, 0.16, corner), line = smoothstep(0.09, 0.03, abs(max(e, 0.8 + corner) - 0.94));
        m = k > 5.5 ? line * inside : inside * (0.28 + 0.35 * e * e) + line * inside * 0.9;
      } else if (k < 1.5) m = smoothstep(v_k.z, 0.0, abs(r - 0.8));
      else if (k < 2.5) m = pow(max(0.0, 1.0 - r), 2.0);
      else if (k < 3.5) {
        float d = abs(v_u.y), s = v_u.x + d * 0.42 - u_time * 0.9, f = fract(s);
        m = smoothstep(0.48, 0.38, d) * (smoothstep(0.0, 0.03, f) * smoothstep(0.18, 0.13, f)) + 0.1 * exp(-d * d * 9.0);
      } else if (k < 4.5) { float d = abs(v_u.y); m = (exp(-d * d * 26.0) * 1.6 + exp(-d * d * 4.0) * 0.35) * smoothstep(1.0, 0.7, d) * smoothstep(0.0, 0.08, v_u.x) * smoothstep(1.0, 0.94, v_u.x); }
      else {
        vec2 q = v_u; q.x += sin(u_time * 7.0 + v_k.z * 9.0 + q.y * 3.0) * 0.12 * (q.y + 1.0);
        float w = 0.42 * sqrt(max(0.0, 1.0 - q.y)) * smoothstep(-1.0, -0.45, q.y);
        m = smoothstep(w + 0.02, w * 0.35, abs(q.x)) * smoothstep(1.0, 0.8, q.y) * step(-1.0, q.y);
        c = mix(c, vec3(2.4, 2.0, 1.3), smoothstep(0.5, -0.6, q.y + abs(q.x)));
      }
      m *= v_c.a; o = vec4(c * m, m * (1.0 - v_k.y));
    }`;
  const QUAD_VS = HEAD + 'out vec2 v_u; void main() { v_u = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(v_u * 2.0 - 1.0, 0.9999, 1.0); }';
  const SKY_FS = HEAD + `
    in vec2 v_u; out vec4 o; uniform sampler2D u_noise; uniform float u_time, u_aspect, u_alarm; uniform vec2 u_pan;
    void main() {
      vec2 p = (v_u - 0.5) * vec2(u_aspect, 1.0), q = p + u_pan;
      float a = texture(u_noise, q * 0.22 + u_time * 0.0022).a, b = texture(u_noise, q * 0.5 - vec2(u_time * 0.004, 0.0)).a;
      float mist = smoothstep(0.35, 0.95, a * 0.65 + b * 0.45);
      vec3 c = mix(vec3(0.030, 0.014, 0.034), vec3(0.006, 0.006, 0.016), smoothstep(0.0, 0.85, length(p)));
      c += vec3(0.042, 0.017, 0.022) * exp(-dot(p, p) * 3.5);
      c += mist * mix(vec3(0.045, 0.018, 0.060), vec3(0.008, 0.040, 0.052), smoothstep(0.1, 0.9, v_u.x + b * 0.3)) * (0.22 + 0.3 * (1.0 - v_u.y));
      c = c * mix(vec3(1.0), vec3(0.9, 0.35, 0.35), u_alarm) + u_alarm * vec3(0.20, 0.003, 0.004) * (0.25 + 0.5 * mist + 0.75 * smoothstep(0.1, 0.9, length(p)));
      o = vec4(c, 1.0);
    }`;
  const BRIGHT_FS = HEAD + `
    in vec2 v_u; out vec4 o; uniform sampler2D u_a; uniform vec2 u_px;
    void main() {
      vec3 c = vec3(0.0);
      for (int i = 0; i < 4; i++) c += min(texture(u_a, v_u + u_px * (vec2(i & 1, i >> 1) * 2.0 - 1.0)).rgb, vec3(6.0));
      c *= 0.25; float l = max(c.r, max(c.g, c.b)); o = vec4(c * smoothstep(1.0, 2.4, l), 1.0);
    }`;
  const BLUR_FS = HEAD + `
    in vec2 v_u; out vec4 o; uniform sampler2D u_a; uniform vec2 u_px;
    void main() {
      vec3 c = texture(u_a, v_u).rgb * 0.227;
      c += (texture(u_a, v_u + u_px * 1.385).rgb + texture(u_a, v_u - u_px * 1.385).rgb) * 0.316;
      c += (texture(u_a, v_u + u_px * 3.231).rgb + texture(u_a, v_u - u_px * 3.231).rgb) * 0.0703;
      o = vec4(c, 1.0);
    }`;
  const FINAL_FS = HEAD + `
    in vec2 v_u; out vec4 o; uniform sampler2D u_a, u_b, u_c; uniform float u_time, u_hurt;
    void main() {
      vec3 c = texture(u_a, v_u).rgb + texture(u_b, v_u).rgb * 0.42 + texture(u_c, v_u).rgb * 0.42;
      vec2 p = v_u - 0.5; float v = dot(p, p);
      c *= 1.0 - v * 0.75; c = mix(c, vec3(0.5, 0.02, 0.03), u_hurt * v * 1.4);
      c *= 1.15; c = clamp(c * (2.51 * c + 0.03) / (c * (2.43 * c + 0.59) + 0.14), 0.0, 1.0);
      c = pow(c, vec3(1.0 / 2.2));
      o = vec4(c + (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233)) + u_time) * 43758.5) - 0.5) / 160.0, 1.0);
    }`;

  // Kachelbares Rauschen: R Holzmaserung, G Stein, B grob, A Nebel
  function noisePixels(size) {
    const rng = TD.random(4711), out = new Uint8Array(size * size * 4);
    const layer = (gx, gy) => {
      const grid = Float32Array.from({ length: gx * gy }, () => rng());
      return (u, v) => {
        const x = u * gx, y = v * gy, i = Math.floor(x), j = Math.floor(y), s = (t) => t * t * (3 - 2 * t), a = s(x - i), b = s(y - j);
        const g = (p, q) => grid[(q % gy) * gx + (p % gx)];
        return (g(i, j) * (1 - a) + g(i + 1, j) * a) * (1 - b) + (g(i, j + 1) * (1 - a) + g(i + 1, j + 1) * a) * b;
      };
    };
    const warp = layer(3, 6), rings = layer(2, 14), fibre = layer(6, 128), fine = layer(12, 200);
    const s1 = layer(8, 8), s2 = layer(24, 24), s3 = layer(90, 90), m1 = layer(4, 4), m2 = layer(9, 9), m3 = layer(20, 20);
    for (let y = 0, k = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size;
      const ring = 0.5 + 0.5 * Math.sin((rings(u, v) * 3 + warp(u, v) * 2) * 9);
      const wood = 0.32 * ring + 0.38 * fibre(u, v) + 0.3 * fine(u, v);
      const stone = 0.4 * s1(u, v) + 0.35 * s2(u, v) + 0.25 * s3(u, v);
      const mist = 0.55 * m1(u, v) + 0.3 * m2(u, v) + 0.15 * m3(u, v);
      for (const c of [wood, stone, s1(u, v), mist]) out[k++] = Math.max(0, Math.min(255, c * 255));
    }
    return out;
  }

  const STRIDE = 20;
  class Batch {
    constructor() { this.data = new Float32Array(STRIDE * 16); this.count = 0; }
    add(x, y, z, scale, { yaw = 0, tilt = 0, stretch = 1, seed = 0, alpha = 1, flash = 0, rim = [0, 0, 0], glow = 0 }, [color, rough, metal, kind]) {
      const o = this.count * STRIDE;
      if (o + STRIDE > this.data.length) { const bigger = new Float32Array(this.data.length * 2); bigger.set(this.data); this.data = bigger; }
      this.data.set([x, y, z, scale, yaw, tilt, stretch, seed, color[0], color[1], color[2], alpha, rough, metal, flash, kind, rim[0], rim[1], rim[2], glow], o);
      this.count++;
    }
  }

  class Renderer3D extends TD.Renderer {
    constructor(board, mini) {
      const gl = board.getContext('webgl2', { antialias: false, alpha: false, powerPreference: 'high-performance' });
      if (!gl) throw new Error('WebGL2 fehlt');
      const overlay = document.createElement('canvas');
      overlay.id = 'overlay'; overlay.setAttribute('aria-hidden', 'true');
      board.after(overlay);
      super(overlay, mini);
      this.board = board; this.gl = gl;
      this.level = 0; this.slowFrames = 0; this.frames = 0; this.lockQuality = false;
      this.shards = []; this.hurtGlow = 0;
      this.setup();
      board.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; });
      board.addEventListener('webglcontextrestored', () => { this.setup(); this.lost = false; this.resize(); });
      this.resize();
    }

    // ---- Einrichtung ----
    setup() {
      const gl = this.gl;
      const program = (vs, fs) => {
        const p = gl.createProgram();
        for (const [type, text] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
          const s = gl.createShader(type); gl.shaderSource(s, text); gl.compileShader(s);
          if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s));
          gl.attachShader(p, s);
        }
        gl.linkProgram(p);
        const at = {}, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) || 0;
        for (let i = 0; i < n; i++) { const name = gl.getActiveUniform(p, i).name.replace('[0]', ''); at[name] = gl.getUniformLocation(p, name); }
        return { p, at };
      };
      this.prog = {
        solid: program(SOLID_VS, SOLID_FS), shadow: program(SHADOW_VS, SHADOW_FS), glow: program(GLOW_VS, GLOW_FS), sky: program(QUAD_VS, SKY_FS),
        bright: program(QUAD_VS, BRIGHT_FS), blur: program(QUAD_VS, BLUR_FS), final: program(QUAD_VS, FINAL_FS),
      };
      this.hdr = !!gl.getExtension('EXT_color_buffer_float') || !!gl.getExtension('EXT_color_buffer_half_float');
      this.empty = gl.createVertexArray();

      // Jedes Modell bekommt einen Satz fester und einen Satz wechselnder Instanzen
      this.meshes = {};
      for (const [name, model] of Object.entries(TD.MODELS)) {
        const vb = gl.createBuffer(), ib = gl.createBuffer();
        gl.bindVertexArray(null);
        gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, model.v, gl.STATIC_DRAW);
        const sets = [0, 1, 2].map(() => {
          const vao = gl.createVertexArray(), inst = gl.createBuffer();
          gl.bindVertexArray(vao);
          gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib);
          gl.bindBuffer(gl.ARRAY_BUFFER, vb);
          [[0, 3, 0], [1, 3, 12], [2, 4, 24]].forEach(([loc, size, off]) => { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 40, off); });
          gl.bindBuffer(gl.ARRAY_BUFFER, inst);
          for (let k = 0; k < 5; k++) { gl.enableVertexAttribArray(3 + k); gl.vertexAttribPointer(3 + k, 4, gl.FLOAT, false, STRIDE * 4, k * 16); gl.vertexAttribDivisor(3 + k, 1); }
          return { vao, inst, batch: new Batch() };
        });
        gl.bindVertexArray(sets[0].vao);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, model.i, gl.STATIC_DRAW);
        gl.bindVertexArray(null);
        this.meshes[name] = { sets, size: model.i.length };
      }

      this.glowData = new Float32Array(12 * 6 * 2048); this.glowCount = 0;
      this.glowBuffer = gl.createBuffer(); this.glowVao = gl.createVertexArray();
      gl.bindVertexArray(this.glowVao); gl.bindBuffer(gl.ARRAY_BUFFER, this.glowBuffer);
      [[0, 3, 0], [1, 2, 12], [2, 4, 20], [3, 3, 36]].forEach(([loc, size, off]) => { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 48, off); });
      gl.bindVertexArray(null);

      this.noise = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.noise);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 512, 512, 0, gl.RGBA, gl.UNSIGNED_BYTE, noisePixels(512));
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);

      this.shadowMap = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.shadowMap);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, 2048, 2048);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      this.shadowBuffer = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowBuffer);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.shadowMap, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);

      // Hauptlicht: warm, von links oben
      const s = [-0.62, 1.0, 0.34], l = Math.hypot(...s);
      this.sun = s.map((v) => v / l);
      this.map = null; this.targets = null; this.targetSize = '';
    }

    resize() {
      super.resize();
      if (!this.gl) return;
      const cap = [2, 1.4, 1][this.level];
      this.glRatio = Math.min(cap, devicePixelRatio || 1);
      this.board.width = Math.max(1, Math.round(this.w * this.glRatio)); this.board.height = Math.max(1, Math.round(this.h * this.glRatio));
    }

    // Zwischenbilder in Bildschirmgröße
    makeTargets() {
      const gl = this.gl, W = this.board.width, H = this.board.height, key = `${W}x${H}x${this.level}`;
      if (key === this.targetSize) return;
      this.targetSize = key;
      if (this.targets) for (const t of Object.values(this.targets)) { gl.deleteFramebuffer(t.fb); if (t.tex) gl.deleteTexture(t.tex); for (const r of t.rb || []) gl.deleteRenderbuffer(r); }
      const build = () => {
        const format = this.hdr ? gl.RGBA16F : gl.RGBA8;
        const texture = (w, h) => {
          const tex = gl.createTexture(), fb = gl.createFramebuffer();
          gl.bindTexture(gl.TEXTURE_2D, tex); gl.texStorage2D(gl.TEXTURE_2D, 1, format, w, h);
          for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
          gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
          return { fb, tex, w, h };
        };
        const samples = Math.min(this.level === 2 ? 2 : 4, gl.getParameter(gl.MAX_SAMPLES));
        const fb = gl.createFramebuffer(), rb = [gl.createRenderbuffer(), gl.createRenderbuffer()];
        gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
        [[format, gl.COLOR_ATTACHMENT0], [gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT]].forEach(([f, slot], k) => {
          gl.bindRenderbuffer(gl.RENDERBUFFER, rb[k]); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, f, W, H);
          gl.framebufferRenderbuffer(gl.FRAMEBUFFER, slot, gl.RENDERBUFFER, rb[k]);
        });
        const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
        const q = (d) => [Math.max(1, Math.ceil(W / d)), Math.max(1, Math.ceil(H / d))];
        this.targets = { scene: { fb, rb, w: W, h: H }, full: texture(W, H), a: texture(...q(4)), b: texture(...q(4)), c: texture(...q(12)), d: texture(...q(12)) };
        return ok;
      };
      if (!build() && this.hdr) { this.hdr = false; build(); }
    }

    // ---- Brett ----
    buildBoard(map) {
      this.map = map;
      this.shards = [];
      const { n, grid } = map, rng = TD.random(map.seed + 99);
      for (const m of Object.values(this.meshes)) m.sets[0].batch.count = 0;
      const put = (name, ...rest) => this.meshes[name].sets[0].batch.add(...rest);
      // Abstand zum nächsten Loch: Inseln hängen in der Mitte tiefer durch
      const depth = grid.map((row) => row.map((c) => (c === HOLE ? 0 : 99)));
      for (let pass = 0; pass < 5; pass++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++)
        for (const [a, b] of TD.DIRS) depth[y][x] = Math.min(depth[y][x], (depth[y + b]?.[x + a] ?? 0) + 1);
      grid.forEach((row, y) => row.forEach((c, x) => {
        if (c === HOLE) return;
        const seed = rng() * 60, odd = (x + y) % 2;
        // seed: gerader Ganzzahlanteil dreht die Maserung je Feldfarbe
        const grain = Math.floor(seed / 2) * 2 + odd + rng() * 0.2;
        if (c === PATH) put('slab', x, LOW, y, 1, { seed: grain }, [SLATE[0].map((v) => v * (odd ? 1.12 : 0.88)), ...SLATE.slice(1)]);
        else if (c === KING) put('block', x, 0, y, 1, { seed: grain, rim: [0.1, 0.03, 0.02] }, [L('#7c1524'), 0.4, 0, 1]);
        else { const wood = odd ? WALNUT : MAPLE, tint = 0.9 + rng() * 0.2; put('block', x, 0, y, 1, { seed: grain }, [wood[0].map((v) => v * tint), ...wood.slice(1)]); }
        put('rock' + Math.floor(rng() * 4), x, c === PATH ? -0.36 : -0.32, y, 1, { yaw: Math.floor(rng() * 4) * Math.PI / 2, stretch: 0.35 + depth[y][x] * 0.32 + rng() * 0.3, seed }, ROCK);
      }));
      const gl = this.gl;
      for (const m of Object.values(this.meshes)) {
        const { batch, inst } = m.sets[0];
        if (!batch.count) continue;
        gl.bindBuffer(gl.ARRAY_BUFFER, inst); gl.bufferData(gl.ARRAY_BUFFER, batch.data.subarray(0, batch.count * STRIDE), gl.STATIC_DRAW);
      }

      // Schwebende Kerzen über Löchern und rund um das Brett, möglichst weit verteilt
      const spots = [];
      for (let y = -1; y <= n; y++) for (let x = -1; x <= n; x++) {
        if ((grid[y]?.[x] ?? HOLE) !== HOLE) continue;
        const outside = x < 0 || y < 0 || x >= n || y >= n;
        // Direkt an einem Eingang würde die Kerze stören
        if (map.entries.some(([a, b]) => Math.abs(a - x) + Math.abs(b - y) < 2)) continue;
        spots.push({ x: x + (outside ? Math.sign(x - n / 2) * 0.25 * (x < 0 || x >= n) : 0), z: y + (outside ? Math.sign(y - n / 2) * 0.25 * (y < 0 || y >= n) : 0), outside });
      }
      this.candles = [];
      const want = Math.round(n * 0.75 - 1);
      while (this.candles.length < want && spots.length) {
        let best = null;
        for (const s of spots) {
          const near = Math.min(n * 0.8, ...this.candles.map((c) => Math.hypot(c.x - s.x, c.z - s.z)), Math.hypot(map.king[0] - s.x, map.king[1] - s.z) * 1.2);
          const score = near + (s.outside ? 0 : 0.8) + rng() * 0.4;
          if (!best || score > best.score) best = { s, score };
        }
        this.candles.push({ ...best.s, phase: rng() * 7, h: best.s.outside ? 0.1 : -0.02 });
        spots.splice(spots.indexOf(best.s), 1);
      }
      this.dust = Array.from({ length: Math.round(n * 5) }, () => ({ x: rng() * (n + 4) - 2, z: rng() * (n + 4) - 2, y: rng() * 3 - 0.8, s: rng(), p: rng() * 7 }));

      // Schattenkamera umfasst das ganze Brett
      const c = (n - 1) / 2, r = n * 0.74 + 1.6, f = this.sun;
      const sx = [f[2], 0, -f[0]], sl = Math.hypot(...sx), a = sx.map((v) => v / sl);
      const b = [f[1] * a[2] - f[2] * a[1], f[2] * a[0] - f[0] * a[2], f[0] * a[1] - f[1] * a[0]];
      const dot = (v) => v[0] * c + v[2] * c;
      this.lightMatrix = new Float32Array([a[0] / r, b[0] / r, -f[0] / r / 1.4, 0, a[1] / r, b[1] / r, -f[1] / r / 1.4, 0, a[2] / r, b[2] / r, -f[2] / r / 1.4, 0, -dot(a) / r, -dot(b) / r, dot(f) / r / 1.4, 1]);
    }

    // ---- Leuchtformen sammeln ----
    glow(corners, uvs, color, alpha, kind, additive = 1, extra = 0.16) {
      const need = (this.glowCount + 6) * 12;
      if (need > this.glowData.length) { const bigger = new Float32Array(this.glowData.length * 2); bigger.set(this.glowData); this.glowData = bigger; }
      let o = this.glowCount * 12;
      for (const k of [0, 1, 2, 0, 2, 3]) { this.glowData.set([...corners[k], ...uvs[k], ...color, alpha, kind, additive, extra], o); o += 12; }
      this.glowCount += 6;
    }
    flat(x, y, z, r, color, alpha, kind, additive = 1, extra) {
      this.glow([[x - r, y, z - r], [x + r, y, z - r], [x + r, y, z + r], [x - r, y, z + r]], [[-1, -1], [1, -1], [1, 1], [-1, 1]], color, alpha, kind, additive, extra);
    }
    facing(x, y, z, w, h, color, alpha, kind, extra) {
      const U = this.up, at = (a, b) => [x + RIGHT[0] * a + U[0] * b, y + U[1] * b, z + RIGHT[2] * a + U[2] * b];
      this.glow([at(-w, -h), at(w, -h), at(w, h), at(-w, h)], [[-1, -1], [1, -1], [1, 1], [-1, 1]], color, alpha, kind, 1, extra);
    }
    beam(a, b, width, color, alpha) {
      // Breite quer zur Strecke, in der Bildebene
      const d = b.map((v, k) => v - a[k]), { view: v } = TD.tilt;
      let s = [d[1] * v[2] - d[2] * v[1], d[2] * v[0] - d[0] * v[2], d[0] * v[1] - d[1] * v[0]];
      const l = Math.hypot(...s) || 1; s = s.map((q) => q / l * width);
      const m = (p, k) => p.map((q, i) => q + s[i] * k);
      this.glow([m(a, -1), m(b, -1), m(b, 1), m(a, 1)], [[0, -1], [1, -1], [1, 1], [0, 1]], color, alpha, K.beam);
    }
    light(x, y, z, color, power, radius) { this.lights.push({ x, y, z, c: color.map((v) => v * power), radius }); }
    // Lichtblitz eines Effekts; viele gleichzeitig sollen das Bild nicht überstrahlen
    flash(x, y, z, color, power, radius) { this.light(x, y, z, color, power * 0.5, radius); }

    // ---- Spielereignisse ----
    absorb(events) {
      const lively = !this.calm;
      const burst = (at, color, count, y, speed = 1) => {
        if (lively) for (let k = 0; k < count && this.shards.length < 260; k++) {
          const a = Math.random() * 6.3, v = (0.5 + Math.random() * 1.6) * speed;
          this.shards.push({ x: at.x, y, z: at.y, vx: Math.cos(a) * v, vy: 1.4 + Math.random() * 2.4 * speed, vz: Math.sin(a) * v, color, spin: Math.random() * 9, size: 0.6 + Math.random() * 0.9, age: 0, life: 0.6 + Math.random() * 0.5 });
        }
      };
      for (const e of events) {
        const from = e.piece && { x: e.piece.x, y: e.piece.y };
        if (e.kind === 'shot') this.effects.push({ ...e, from, power: e.piece.level, age: 0, life: { pawn: 0.24, bishop: 0.2, rook: 0.42, knight: 0.42, queen: 0.3 }[e.type] });
        else if (e.kind === 'capture') { this.effects.push({ ...e, from, age: 0, life: 0.6 }); burst(e.to, [L('#ffd45e'), 0.3, 1, 0], 10, 0.2, 1.3); }
        else if (e.kind === 'leak') { this.hurtGlow = 1; this.shake = this.calm ? 0 : 1; this.effects.push({ ...e, age: 0, life: 0.6 }); }
        else if (e.kind === 'death') { this.effects.push({ ...e, color: L(BURST[e.type]), age: 0, life: 0.85 }); burst(e.at, [L(BURST[e.type]), 0.3, 0, 0], TD.CONFIG.enemies[e.type].boss ? 60 : e.type === 'go' ? 5 : 11, 0.1, TD.CONFIG.enemies[e.type].boss ? 1.7 : 1); }
        else if (e.kind === 'leap' || e.kind === 'summon') this.effects.push({ ...e, age: 0, life: 0.7 });
        else if (e.kind === 'upgrade') { this.effects.push({ ...e, age: 0, life: 0.9 }); burst(e.at, GOLD, 12, 0.3, 0.9); }
        else if (e.kind === 'topple') this.effects.push({ ...e, age: 0, life: 0.3 });
      }
      events.length = 0;
    }

    // ---- Szene aus dem Spielstand aufbauen ----
    addPiece(p, x, y, z, { alpha = 1, set = 1, level = p.level || 1 } = {}) {
      const size = level > 2 ? 1.07 : 1;
      this.meshes[p.type].sets[set].batch.add(x, y, z, size, { alpha, rim: OWN_RIM, seed: 3 }, IVORY);
      const wide = p.type === 'pawn' ? 0.94 : 1.05;
      if (level > 1) this.meshes.ring.sets[set].batch.add(x, y + 0.055, z, wide * size, { alpha, glow: 0.12 }, GOLD);
      if (level > 2) this.meshes.ring.sets[set].batch.add(x, y + 0.15, z, wide * 0.82 * size, { alpha, glow: 0.12 }, GOLD);
      if (level > 2 && alpha === 1) this.flat(x, y + 0.012, z, 0.72, [1, 0.62, 0.15], 0.5, K.soft);
    }

    addEnemy(game, e, p) {
      const cells = game.routeOf(e), i = Math.min(cells.length - 2, Math.max(0, Math.floor(e.dist)));
      const dx = cells[i + 1][0] - cells[i][0], dz = cells[i + 1][1] - cells[i][1];
      const hop = this.calm ? 0 : Math.abs(Math.sin(e.dist * Math.PI * 2)), low = LOW + 0.002;
      const look = { rim: FOE_RIM, flash: e.flash * 0.8, seed: 1 }, scale = 1 + e.flash * 0.12;
      const add = (name, y, mat, more) => this.meshes[name].sets[1].batch.add(p.x, low + y, p.y, scale, { ...look, ...more }, mat);
      // Neu aufs Brett Kommende tauchen aus dem Nichts auf
      if (e.dist < 0.35) look.glow = (0.35 - e.dist) * 5;
      if (DARK[e.type]) {
        // Schwarze Schachfiguren: größer, mit violettem Schein
        const leap = TD.CONFIG.enemies[e.type].leap, up = e.air > 0 ? Math.sin(e.air / leap.time * Math.PI) * 1.3 : 0;
        this.meshes[DARK[e.type]].sets[1].batch.add(p.x, low + up, p.y, 1.16 * scale, { ...look, rim: [0.65, 0.14, 0.9], glow: look.glow || 0 }, EBONY);
        this.flat(p.x, low + 0.02, p.y, 0.52 + (this.calm ? 0 : Math.sin(this.clock * 3) * 0.03), [1.1, 0.2, 1.6], 0.85, K.ring, 1, 0.2);
        this.light(p.x, 0.7, p.y, [0.6, 0.15, 1], 1.3, 2.6);
      } else if (e.type === 'tower') {
        const layers = Math.max(1, Math.ceil(e.hp / e.maxHp * 9)), sway = this.calm ? 0 : Math.sin(e.dist * 5) * 0.012;
        for (let k = 0; k < layers; k++) add('planks', k * 0.127, PINE, { yaw: (k % 2) * Math.PI / 2 + sway * k, seed: k * 2 + e.id });
      } else if (e.type === 'cone') add('cone', hop * 0.1, CONES[e.id % 4], { yaw: 0 });
      else if (e.type === 'go') add('go', hop * 0.05, STONES[e.id % 2]);
      else if (e.type === 'die') add('die' + Math.max(1, Math.ceil(e.hp / e.maxHp * 6)), hop * 0.09, ENEMY.die);
      else if (e.type === 'disc') add('disc', 0, ENEMY.disc);
      else if (e.type === 'stack') { add('disc', 0, ENEMY.disc); add('disc', 0.175 + hop * 0.03, ENEMY.disc); }
      else if (e.type === 'domino') add('domino', 0, ENEMY.domino, { yaw: Math.atan2(dx, dz), tilt: this.calm ? 0 : Math.sin(e.dist * Math.PI * 2) * 0.09 });
      this.flat(p.x, low + 0.006, p.y, 0.42, [0, 0, 0], 0.65, K.soft, 0);
    }

    addEffects(dt) {
      const warm = [1, 0.55, 0.18];
      for (const e of this.effects) {
        e.age += dt;
        const t = Math.min(1, e.age / e.life), out = 1 - t;
        if (e.kind === 'shot') {
          const a = [e.from.x, MUZZLE[e.type], e.from.y], b = [e.to.x, LOW + 0.3, e.to.y], strong = 0.8 + e.power * 0.25;
          const mix = (k) => a.map((v, i) => v + (b[i] - v) * k);
          if (e.type === 'pawn') {
            const p = mix(Math.min(1, t * 1.5)), q = mix(Math.max(0, t * 1.5 - 0.45));
            this.beam(q, p, 0.09 * strong, [2.2, 1.5, 0.7], out);
            this.facing(...p, 0.24, 0.24, [2, 1.3, 0.6], out, K.soft);
            this.flash(...p, [1, 0.62, 0.28], 1.6 * out * strong, 2.4);
          } else if (e.type === 'bishop') {
            this.beam(a, b, 0.13 * strong, [0.7, 1.5, 2.6], out);
            this.facing(...b, 0.34, 0.34, [0.6, 1.3, 2.4], out, K.soft);
            for (const k of [0.1, 0.95]) this.flash(...mix(k), [0.35, 0.7, 1], 1.7 * out * strong, 2.6);
          } else if (e.type === 'queen') {
            this.beam(a, b, 0.17 * strong, [2.3, 1.5, 2.2], out);
            this.beam(a, b, 0.06, [3, 3, 3], out);
            this.facing(...b, 0.42, 0.42, [2, 1.2, 1.9], out, K.soft);
            for (const k of [0.05, 0.95]) this.flash(...mix(k), [1, 0.6, 0.9], 2.6 * out * strong, 3);
          } else if (e.type === 'rook') {
            const y = LOW + 0.42, from = [e.from.x, y, e.from.y], to = [e.to.x, y, e.to.y], f = out * out;
            this.beam(from, to, (0.1 + 0.24 * out) * strong, [2.4, 1.05, 0.28], Math.min(1, f * 1.6));
            for (const k of [0.15, 0.5, 0.95]) this.flash(from[0] + (to[0] - from[0]) * k, 0.5, from[2] + (to[2] - from[2]) * k, warm, 4 * f * strong, 3.6);
          } else {
            const k = Math.min(1, t / 0.62), p = mix(k); p[1] += Math.sin(k * Math.PI) * 1.1;
            if (t < 0.62) {
              this.facing(...p, 0.3, 0.3, [1.1, 2.1, 1.9], 1, K.soft); this.facing(...p, 0.12, 0.12, [3, 3, 3], 1, K.soft);
              this.flash(...p, [0.4, 1, 0.85], 1.8 * strong, 2.8);
            } else {
              const s = (t - 0.62) / 0.38;
              this.flat(e.to.x, LOW + 0.02, e.to.y, 0.3 + s * 1.4, [0.9, 2.2, 1.9], 1 - s, K.ring, 1, 0.2);
              this.flash(e.to.x, 0.3, e.to.y, [0.4, 1, 0.85], 5 * (1 - s) * strong, 3.2);
            }
          }
        } else if (e.kind === 'capture') {
          const k = t < 0.4 ? t / 0.4 : (1 - t) / 0.6, s = k * k * (3 - 2 * k);
          this.addPiece(e.piece, e.from.x + (e.to.x - e.from.x) * s, Math.sin(s * Math.PI) * 1.1, e.from.y + (e.to.y - e.from.y) * s);
          if (t > 0.35) {
            const q = (t - 0.35) / 0.65;
            this.flat(e.to.x, LOW + 0.02, e.to.y, 0.3 + q * 1.5, [2.6, 1.7, 0.5], 1 - q, K.ring, 1, 0.22);
            this.flash(e.to.x, 0.5, e.to.y, [1, 0.72, 0.25], 7 * (1 - q), 3.6);
          }
        } else if (e.kind === 'death') {
          const f = out * out;
          this.facing(e.at.x, 0.1, e.at.y, 0.4 + t * 0.5, 0.4 + t * 0.5, e.color.map((v) => v * 1.8 + 0.1), f, K.soft);
          this.flash(e.at.x, 0.3, e.at.y, e.color, 2.4 * f, 2.4);
        } else if (e.kind === 'leak') {
          this.flat(e.at.x, 0.02, e.at.y, 0.4 + t * 2, [2.6, 0.2, 0.2], out, K.ring, 1, 0.25);
          this.flash(e.at.x, 0.8, e.at.y, [1, 0.1, 0.08], 9 * out, 5);
        } else if (e.kind === 'upgrade') {
          for (const d of [0, 0.25]) { const q = Math.max(0, t - d); if (q > 0) this.flat(e.at.x, q * 1.5, e.at.y, 0.5, [2.4, 1.5, 0.4], out, K.ring, 1, 0.18); }
          this.beam([e.at.x, 0, e.at.y], [e.at.x, 2.2, e.at.y], 0.4 * out, [1.6, 1, 0.3], out);
          this.flash(e.at.x, 0.9, e.at.y, [1, 0.68, 0.22], 6 * out, 3.4);
        } else if (e.kind === 'leap' || e.kind === 'summon') {
          this.flat(e.at.x, LOW + 0.03, e.at.y, 0.3 + t * (e.kind === 'summon' ? 1.7 : 0.8), [1.5, 0.3, 2.2], out, K.ring, 1, 0.22);
          this.flash(e.at.x, 0.5, e.at.y, [0.7, 0.2, 1], 5 * out, 3.4);
        } else if (e.kind === 'topple') this.beam([e.from.x, 0.2, e.from.y], [e.to.x, 0.2, e.to.y], 0.2, [1.4, 1.1, 2.4], out);
      }
      this.effects = this.effects.filter((e) => e.age < e.life);

      const shard = this.meshes.shard.sets[1].batch;
      for (const s of this.shards) {
        s.age += dt; s.vy -= 9 * dt; s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
        const ground = this.map.grid[Math.round(s.z)]?.[Math.round(s.x)] ? LOW + 0.05 : -9;
        if (s.y < ground && s.vy < 0) { s.y = ground; s.vy *= -0.4; s.vx *= 0.6; s.vz *= 0.6; }
        shard.add(s.x, s.y, s.z, s.size * Math.min(1, (s.life - s.age) * 4), { yaw: s.spin + s.age * 7, tilt: s.spin * 2 + s.age * 9, glow: 0.35 }, s.color);
      }
      this.shards = this.shards.filter((s) => s.age < s.life);
    }

    compose(game, view, dt) {
      const { map } = game, time = this.clock;
      for (const m of Object.values(this.meshes)) { m.sets[1].batch.count = 0; m.sets[2].batch.count = 0; }
      this.glowCount = 0; this.lights = []; this.up = up();
      const top = (c) => (map.grid[c.y][c.x] === PATH ? LOW : 0) + 0.014;

      // Wege der nächsten Welle
      const seen = new Set(), running = game.phase === 'wave';
      for (const r of game.currentWave.routes) {
        const cells = map.routes[r].cells;
        for (let i = 0; i + 1 < cells.length; i++) {
          const [ax, ay] = cells[i], [bx, by] = cells[i + 1], key = `${ax},${ay},${bx},${by}`;
          if (seen.has(key)) continue;
          seen.add(key);
          const dx = bx - ax, dy = by - ay, w = 0.5, y = LOW + 0.012;
          const at = (f, s) => [ax + dx * f - dy * s * w, y, ay + dy * f + dx * s * w];
          this.glow([at(0, -1), at(1, -1), at(1, 1), at(0, 1)], [[i, -1], [i + 1, -1], [i + 1, 1], [i, 1]], [0.95, 0.42, 0.14], running ? 0.22 : 0.5, K.flow);
        }
      }
      const entry = new Set(game.currentWave.routes.map((r) => map.routes[r].entry));
      for (const k of entry) {
        const [x, y] = map.entries[k];
        this.flat(x, LOW + 0.015, y, 0.48, [1.6, 0.35, 0.9], 0.7 + 0.2 * Math.sin(time * 2.2), K.ring, 1, 0.3);
        this.light(x, 0.35, y, [0.9, 0.2, 0.6], 0.45, 2);
      }

      // Markierungen
      if (view.buildType) map.grid.forEach((row, y) => row.forEach((c, x) => {
        if (c === BUILD && !game.pieceAt(x, y)) this.flat(x, 0.014, y, 0.42, [1, 0.86, 0.6], 0.32, K.frame);
      }));
      for (const c of view.attack || []) this.flat(c.x, top(c), c.y, 0.47, [1.7, 0.2, 0.1], map.grid[c.y][c.x] === PATH ? 0.95 : 0.3, K.tile);
      for (const c of view.moves || []) this.flat(c.x, top(c), c.y, 0.45, [0.15, 1.15, 0.95], 0.75, K.tile);
      for (const c of [view.selected, view.ghost]) if (c) this.flat(c.x, 0.018, c.y, 0.48, [1.6, 1.35, 0.9], 1, K.frame);

      // König
      const [kx, ky] = map.king;
      this.meshes.king.sets[1].batch.add(kx, 0, ky, 1, { yaw: 0, glow: 0.06, rim: [0.5, 0.3, 0.1] }, GOLD);
      this.flat(kx, 0.013, ky, 0.8, [1, 0.6, 0.18], 0.35, K.soft);
      this.light(kx, 1.5, ky, [1, 0.7, 0.32], 1.1, 3);

      // Figuren und Gegner
      const away = new Set(this.effects.filter((e) => e.kind === 'capture').map((e) => e.piece.id));
      for (const p of game.pieces) {
        if (away.has(p.id)) continue;
        this.flat(p.x, 0.01, p.y, 0.52, [0, 0, 0], 0.6, K.soft, 0);
        if (view.ready?.has(p)) this.flat(p.x, 0.02, p.y, 0.49, [1.5, 0.95, 0.15], 0.9, K.ring, 1, 0.1);
        this.addPiece(p, p.x, 0, p.y);
      }
      if (view.ghost?.type) this.addPiece(view.ghost, view.ghost.x, 0.02, view.ghost.y, { alpha: 0.6, set: 2, level: view.selected?.level || 1 });
      for (const e of game.enemies) {
        const p = game.positionOf(e);
        this.addEnemy(game, e, p);
        if (view.captures?.includes(e)) this.flat(p.x, LOW + 0.022, p.y, 0.5 + (this.calm ? 0 : Math.sin(time * 8) * 0.04), [2.4, 1.7, 0.3], 1, K.ring, 1, 0.24);
      }

      this.addEffects(dt);

      // Kerzen
      const flicker = [];
      for (const c of this.candles) {
        const bob = this.calm ? 0 : Math.sin(time * 0.9 + c.phase) * 0.06, y = c.h + bob;
        this.meshes.holder.sets[1].batch.add(c.x, y, c.z, 1, { rim: [0.2, 0.1, 0.03] }, BRASS);
        this.meshes.wax.sets[1].batch.add(c.x, y + 0.02, c.z, 1, { glow: 0.25, rim: [0.3, 0.15, 0.05] }, [L('#ffe6b8'), 0.6, 0, 0]);
        const f = this.calm ? 1 : 1 + 0.09 * Math.sin(time * 11 + c.phase * 5) + 0.07 * Math.sin(time * 17.3 + c.phase * 3);
        this.facing(c.x, y + 0.53, c.z, 0.15, 0.17 * f, [1.9, 0.75, 0.16], 1, K.flame, c.phase);
        this.facing(c.x, y + 0.5, c.z, 0.75, 0.75, [1, 0.42, 0.12], 0.32 * f, K.soft);
        flicker.push({ x: c.x, y: y + 0.75, z: c.z, c: [1, 0.5, 0.19].map((v) => v * 2.1 * f), radius: 5 });
      }
      // Schwebender Staub im Kerzenlicht
      if (this.level < 2) for (const d of this.dust) {
        const x = d.x + Math.sin(time * 0.13 + d.p) * 0.8, y = d.y + Math.sin(time * 0.21 + d.p * 2) * 0.4, z = d.z + Math.cos(time * 0.11 + d.p) * 0.8;
        this.facing(x, y, z, 0.03 + d.s * 0.03, 0.03 + d.s * 0.03, [1.3, 0.8, 0.4], (0.25 + 0.55 * d.s) * (0.55 + 0.45 * Math.sin(time * 1.3 + d.p * 5)), K.soft);
      }

      // Nur die nächstgelegenen Kerzen rechnen mit, Effekte haben Vorrang
      const cx = this.cam.x / 64, cy = this.cam.y / TD.tilt.h, fx = cx + cy, fz = cy - cx;
      const room = [MAX_LIGHTS, 11, 7][this.level];
      const moving = this.lights.sort((a, b) => Math.max(...b.c) - Math.max(...a.c)).slice(0, room - 4);
      flicker.sort((a, b) => Math.hypot(a.x - fx, a.z - fz) - Math.hypot(b.x - fx, b.z - fz));
      this.lights = [...moving, ...flicker.slice(0, room - moving.length)];
    }

    // ---- Zeichnen ----
    drawSet(k, skip) {
      const gl = this.gl;
      for (const [name, m] of Object.entries(this.meshes)) {
        const { vao, batch } = m.sets[k];
        if (!batch.count || skip?.(name)) continue;
        gl.bindVertexArray(vao);
        gl.drawElementsInstanced(gl.TRIANGLES, m.size, gl.UNSIGNED_SHORT, 0, batch.count);
      }
    }

    paint(jolt) {
      const gl = this.gl, { cam } = this;
      this.makeTargets();
      const T = this.targets, use = (name) => { const { p, at } = this.prog[name]; gl.useProgram(p); return at; };
      const bind = (unit, tex) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex); };
      for (const m of Object.values(this.meshes)) for (const k of [1, 2]) {
        const { batch, inst } = m.sets[k];
        if (batch.count) { gl.bindBuffer(gl.ARRAY_BUFFER, inst); gl.bufferData(gl.ARRAY_BUFFER, batch.data.subarray(0, batch.count * STRIDE), gl.DYNAMIC_DRAW); }
      }
      gl.disable(gl.BLEND); gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.depthFunc(gl.LEQUAL); gl.disable(gl.CULL_FACE);

      // 1. Schatten
      bind(1, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowBuffer); gl.viewport(0, 0, 2048, 2048); gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.uniformMatrix4fv(use('shadow').u_light, false, this.lightMatrix);
      gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.5, 2);
      this.drawSet(0, (name) => name.startsWith('rock')); this.drawSet(1);
      gl.disable(gl.POLYGON_OFFSET_FILL);

      // 2. Szene
      gl.bindFramebuffer(gl.FRAMEBUFFER, T.scene.fb); gl.viewport(0, 0, T.scene.w, T.scene.h);
      gl.clear(gl.DEPTH_BUFFER_BIT | gl.COLOR_BUFFER_BIT);
      bind(0, this.noise);
      let at = use('sky');
      gl.depthMask(false); gl.bindVertexArray(this.empty);
      gl.uniform1i(at.u_noise, 0); gl.uniform1f(at.u_time, this.calm ? 0 : this.clock); gl.uniform1f(at.u_aspect, this.w / this.h); gl.uniform1f(at.u_alarm, this.alarm || 0);
      gl.uniform2f(at.u_pan, cam.x / 2600, -cam.y / 2600);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.depthMask(true);
      const camera = (u) => {
        gl.uniform2f(u.u_cam, cam.x, cam.y);
        gl.uniform2f(u.u_tilt, TD.tilt.h / 2, TD.tilt.unit); gl.uniform3fv(u.u_view, TD.tilt.view);
        gl.uniform2f(u.u_scale, cam.zoom * 2 / this.w, cam.zoom * 2 / this.h);
        gl.uniform2f(u.u_shift, jolt * 2 / this.w, 1 - this.focusY * 2 / this.h);
      };
      at = use('solid'); camera(at);
      bind(1, this.shadowMap);
      gl.uniform1i(at.u_noise, 0); gl.uniform1i(at.u_shadow, 1);
      gl.uniformMatrix4fv(at.u_light, false, this.lightMatrix); gl.uniform3fv(at.u_sun, this.sun);
      const lp = new Float32Array(MAX_LIGHTS * 4), lc = new Float32Array(MAX_LIGHTS * 3);
      this.lights.forEach((l, i) => { lp.set([l.x, l.y, l.z, l.radius], i * 4); lc.set(l.c, i * 3); });
      gl.uniform4fv(at.u_lp, lp); gl.uniform3fv(at.u_lc, lc); gl.uniform1i(at.u_lights, this.lights.length);
      this.drawSet(0); this.drawSet(1);

      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      const glows = () => {
        const u = use('glow'); camera(u); gl.uniform1f(u.u_time, this.calm ? 0.35 : this.clock);
        gl.depthMask(false); gl.bindVertexArray(this.glowVao);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.glowBuffer); gl.bufferData(gl.ARRAY_BUFFER, this.glowData.subarray(0, this.glowCount * 12), gl.DYNAMIC_DRAW);
        gl.drawArrays(gl.TRIANGLES, 0, this.glowCount);
        gl.depthMask(true);
      };
      if (this.glowCount) glows();
      gl.useProgram(this.prog.solid.p); this.drawSet(2);
      gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);

      // 3. Glätten, Überstrahlen, Farbabstimmung
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, T.scene.fb); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, T.full.fb);
      gl.blitFramebuffer(0, 0, T.full.w, T.full.h, 0, 0, T.full.w, T.full.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
      gl.bindVertexArray(this.empty);
      const pass = (name, source, target, px, py) => {
        const u = use(name); gl.bindFramebuffer(gl.FRAMEBUFFER, target.fb); gl.viewport(0, 0, target.w, target.h);
        bind(0, source.tex); gl.uniform1i(u.u_a, 0); gl.uniform2f(u.u_px, px, py); gl.drawArrays(gl.TRIANGLES, 0, 3);
      };
      pass('bright', T.full, T.a, 1 / T.full.w, 1 / T.full.h);
      pass('blur', T.a, T.b, 1 / T.a.w, 0); pass('blur', T.b, T.a, 0, 1 / T.a.h);
      pass('blur', T.a, T.d, 1 / T.d.w, 0); pass('blur', T.d, T.c, 0, 1 / T.c.h);
      pass('blur', T.c, T.d, 1 / T.d.w, 0); pass('blur', T.d, T.c, 0, 1 / T.c.h);
      at = use('final');
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, this.board.width, this.board.height);
      bind(0, T.full.tex); bind(1, T.a.tex); bind(2, T.c.tex);
      gl.uniform1i(at.u_a, 0); gl.uniform1i(at.u_b, 1); gl.uniform1i(at.u_c, 2);
      gl.uniform1f(at.u_time, this.clock % 10); gl.uniform1f(at.u_hurt, this.hurtGlow);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindVertexArray(null);
    }

    draw(game, view, dt) {
      if (this.lost) return;
      const { cam } = this, { map } = game;
      this.clock += dt;
      this.shake = Math.max(0, this.shake - dt * 3); this.hurtGlow = Math.max(0, this.hurtGlow - dt * 1.6);
      if (this.map !== map) this.buildBoard(map);
      this.moveCamera(dt); this.clamp(map.n);
      this.alarm = this.alarmGlow(dt);
      this.watchSpeed(dt);
      this.compose(game, view, dt);
      this.paint(Math.sin(this.clock * 60) * this.shake * 5);
      this.drawOverlay(game, view);
    }

    // Schrift, Lebensbalken und Pfeile liegen gestochen scharf über der Szene
    drawOverlay(game, view) {
      const { g, cam } = this, { map } = game;
      g.setTransform(this.ratio, 0, 0, this.ratio, 0, 0); g.clearRect(0, 0, this.w, this.h);
      const z = cam.zoom * this.ratio;
      g.setTransform(z, 0, 0, z, this.w / 2 * this.ratio - cam.x * z, this.focusY * this.ratio - cam.y * z);
      const place = (p, h) => { const c = TD.iso(p.x, p.y); return [c.x, c.y - h * TD.tilt.unit]; };
      for (const e of game.enemies) {
        const [x, y] = place(game.positionOf(e), TOP[e.type] + LOW), ratio = e.hp / e.maxHp;
        if (TD.CONFIG.enemies[e.type].boss) {
          g.fillStyle = 'rgba(12,6,10,.85)'; g.beginPath(); g.roundRect(x - 27, y - 5, 54, 8, 4); g.fill();
          g.fillStyle = '#c86bff'; g.beginPath(); g.roundRect(x - 25.5, y - 3.5, 51 * ratio, 5, 2.5); g.fill();
        } else if (e.type !== 'die' && ratio < 1) {
          g.fillStyle = 'rgba(12,6,10,.8)'; g.beginPath(); g.roundRect(x - 11, y - 2.5, 22, 5, 2.5); g.fill();
          g.fillStyle = ratio > 0.5 ? '#ffe2a6' : '#ff8a5c'; g.beginPath(); g.roundRect(x - 10, y - 1.5, 20 * ratio, 3, 1.5); g.fill();
        }
        if (view.captures?.includes(e)) this.pointer(x, y - 5);
      }
      if (view.lesson?.piece) { const [x, y] = place(view.lesson.piece, 1.3); this.pointer(x, y); }
      g.textAlign = 'center'; g.font = '700 16px "Alegreya Sans", "Trebuchet MS", sans-serif'; g.lineWidth = 3;
      for (const e of this.effects) if (e.kind === 'death' && e.loot) {
        const t = e.age / e.life, [x, y] = place(e.at, 0.75 + t * 0.6), text = '+' + TD.formatPoints(e.loot);
        g.globalAlpha = 1 - t * t; g.strokeStyle = 'rgba(20,8,6,.8)'; g.strokeText(text, x, y); g.fillStyle = '#ffd98a'; g.fillText(text, x, y); g.globalAlpha = 1;
      }
      this.drawLabels(game, view);
    }

    // Zu langsam? Dann schrittweise Auflösung und Lichter verringern
    watchSpeed(dt) {
      if (this.lockQuality || document.hidden) return;
      this.frames++; if (dt > 0.028) this.slowFrames++;
      if (this.frames < 90) return;
      if (this.slowFrames > 45 && this.level < 2) { this.level++; this.resize(); }
      this.frames = 0; this.slowFrames = 0;
    }

    // Bild einer Figur für die Kaufleiste
    icon(canvas, type) {
      const keep = { w: this.w, h: this.h, cam: { ...this.cam }, insets: this.insets, bw: this.board.width, bh: this.board.height, lost: this.map };
      const W = canvas.width, H = canvas.height;
      Object.assign(this, { w: W, h: H, insets: { top: 0, bottom: 0 } });
      this.board.width = W; this.board.height = H;
      const enemy = TD.CONFIG.enemies[type];
      const tall = enemy ? TOP[type] - 0.05 : { pawn: 0.99, knight: 1.17, bishop: 1.29, rook: 1.1, queen: 1.35 }[type];
      const zoom = H / (enemy ? Math.max(48, tall * 46) : 74), tilt = TD.tilt.h;
      TD.tilt.set(32);
      Object.assign(this.cam, { x: 0, y: -tall * TD.tilt.unit / 2 + 3, zoom });
      if (!this.lightMatrix) this.lightMatrix = new Float32Array(16);
      const sets = Object.values(this.meshes).map((m) => m.sets[0].batch.count);
      for (const m of Object.values(this.meshes)) m.sets.forEach((s) => { s.batch.count = 0; });
      this.glowCount = 0;
      this.lights = [{ x: -1.2, y: 1.5, z: 1.4, c: [2.0, 1.2, 0.6], radius: 6 }, { x: 1.6, y: 0.8, z: -0.4, c: [0.6, 0.7, 1.8], radius: 5 }];
      if (enemy) {
        const demo = { id: 1, type, dist: 1, hp: 6, maxHp: 6, flash: 0, route: 0 };
        this.addEnemy({ routeOf: () => [[0, 0], [0, 1], [0, 2]] }, demo, { x: 0, y: 0 });
        this.cam.y -= LOW * TD.tilt.unit;
      } else this.addPiece({ type, level: 1 }, 0, 0, 0);
      this.flat(0, 0, 0, 1.1, [1, 0.5, 0.16], 0.28, K.soft);
      this.paint(0);
      TD.tilt.set(tilt);
      canvas.getContext('2d').drawImage(this.board, 0, 0);
      Object.values(this.meshes).forEach((m, k) => { m.sets[0].batch.count = sets[k]; });
      Object.assign(this, { w: keep.w, h: keep.h, insets: keep.insets }); Object.assign(this.cam, keep.cam);
      this.board.width = keep.bw; this.board.height = keep.bh;
    }
  }

  TD.createRenderer = (board, mini) => {
    try { return new Renderer3D(board, mini); } catch (error) {
      console.warn('3D nicht möglich, einfache Grafik aktiv:', error.message);
      document.getElementById('overlay')?.remove();
      // Eine Zeichenfläche kann nur eine Technik: für 2D eine frische nehmen
      const fresh = board.cloneNode(); board.replaceWith(fresh);
      const view = new TD.Renderer(fresh, mini); view.board = fresh;
      return view;
    }
  };
})();
