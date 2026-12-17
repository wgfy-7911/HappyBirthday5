/* 流星幕 —— 从 meteor-birthday.html 抽出的 WebGL 实现
   只对外暴露 window.MeteorShow.init() / start() / stop()
   给 C 版本时间轴在「照片放映」与「结尾」之间调用 */
(function () {
  "use strict";

  // ===== 可调参数（当前值与 meteor-birthday.html 一致）=====
  const NUM_METEOR_DESKTOP = 66;   // 桌面流星数量
  const NUM_METEOR_MOBILE  = 30;   // 手机降载，防止和照片放映抢性能
  const SPEED_SCALE  = 2.0;        // 整体速度倍率
  const ENTRY_DIST   = 2.30;       // 入场平面到屏幕中心的距离
  const CORE_K       = 70.0;       // 核心紧实度
  const CORE_GAIN    = 2.6;        // 核心亮度
  const HALO_K       = 14.0;       // 光晕紧实度
  const HALO_STRENGTH = 0.35;      // 光晕强度
  const SAT          = 1.8;        // 饱和度
  const WARM_SECONDS = 2.5;        // 每次出现先预跑，保证一开场天上就有流星
  // =========================================================

  const isMobile = !!(window.matchMedia && window.matchMedia("(max-width: 600px)").matches);
  const NUM_METEOR = isMobile ? NUM_METEOR_MOBILE : NUM_METEOR_DESKTOP;
  const DPR_CAP = isMobile ? 1.5 : 2;

  let gl = null, unusable = false, running = false, rafId = 0;
  let pSky, pStar, pTail, pCore, skyBuf, starBufs, tailBufs, coreBufs, posBuf, indexBuf;
  let NUM_STARS = 220;
  let pos, speed, tailLen, thick, size, col, posData;
  let A = 1, proj = new Float32Array([1, 1]), S_MIN = 0, S_MAX = 0;
  let elapsed = 0, last = 0;

  const md = (function () {
    const x = -0.75, y = -0.55, l = Math.hypot(x, y);
    return [x / l, y / l];
  })();
  const MOVE_DIR = md;
  const TAIL_DIR = [-md[0], -md[1]];
  const PERP = [-md[1], md[0]];

  const PALETTE = [
    [1.00,0.98,0.90, 0.95,0.20,0.05, 1.00,0.80,0.50, 0.30,0.04,0.00],
    [1.00,0.75,0.45, 1.00,0.10,0.02, 1.00,0.60,0.35, 0.35,0.02,0.00],
    [0.70,0.90,1.00, 0.10,0.40,0.95, 0.30,0.70,1.00, 0.02,0.08,0.35],
    [0.90,0.70,1.00, 0.50,0.10,0.80, 0.75,0.45,1.00, 0.15,0.02,0.30],
    [1.00,0.95,0.50, 1.00,0.30,0.05, 1.00,0.75,0.25, 0.35,0.12,0.00],
    [1.00,1.00,1.00, 0.40,0.65,1.00, 0.60,0.85,1.00, 0.05,0.12,0.30]
  ];

  // ===== 着色器（与原 Python 版 #version 330 逐行对应）=====
  const VS_SKY =
    "attribute vec2 a_pos; varying vec2 v_uv;" +
    "void main(){ v_uv = a_pos; gl_Position = vec4(a_pos, 0.0, 1.0); }";
  const FS_SKY =
    "precision highp float; varying vec2 v_uv;" +
    "void main(){ float t = clamp((v_uv.y + 1.0) * 0.5, 0.0, 1.0);" +
    "vec3 deep_purple = vec3(0.12, 0.02, 0.18);" +
    "vec3 deep_blue = vec3(0.02, 0.10, 0.35);" +
    "gl_FragColor = vec4(mix(deep_purple, deep_blue, t), 1.0); }";

  const VS_STAR =
    "attribute vec2 a_pos; attribute float a_phase; attribute float a_size;" +
    "uniform float u_time; uniform float u_px; varying float v_alpha;" +
    "void main(){ v_alpha = sin(u_time * 1.8 + a_phase) * 0.45 + 0.55;" +
    "gl_Position = vec4(a_pos, 0.0, 1.0); gl_PointSize = a_size * u_px; }";
  const FS_STAR =
    "precision highp float; varying float v_alpha;" +
    "void main(){ vec2 c = gl_PointCoord - vec2(0.5); float d = length(c);" +
    "float glow = exp(-d * 4.2);" +
    "gl_FragColor = vec4(vec3(1.0, 0.97, 0.92) * glow * v_alpha, glow * v_alpha); }";

  const VS_TAIL =
    "attribute vec2 a_corner; attribute float a_len; attribute float a_thick;" +
    "attribute vec3 a_tstart; attribute vec3 a_tend; attribute vec2 a_pos;" +
    "uniform vec2 u_dir; uniform vec2 u_proj;" +
    "varying float v_t; varying vec2 v_uv; varying vec3 v_cs; varying vec3 v_ce;" +
    "void main(){ float t = a_corner.x;" +
    "float th = a_thick * (1.0 - 0.92 * t * t);" +
    "vec2 perp = vec2(-u_dir.y, u_dir.x);" +
    "vec2 p = a_pos + u_dir * (t * a_len) + perp * (a_corner.y * th);" +
    "v_t = t; v_uv = a_corner; v_cs = a_tstart; v_ce = a_tend;" +
    "gl_Position = vec4(p * u_proj, 0.0, 1.0); }";
  const FS_TAIL =
    "precision highp float;" +
    "varying float v_t; varying vec2 v_uv; varying vec3 v_cs; varying vec3 v_ce;" +
    "void main(){ float side = exp(-v_uv.y * v_uv.y * 5.5);" +
    "float tip = pow(1.0 - v_t, 2.2); float a = side * tip;" +
    "gl_FragColor = vec4(mix(v_cs, v_ce, v_t) * a * 3.0, a); }";

  const VS_CORE =
    "attribute vec2 a_corner; attribute float a_size;" +
    "attribute vec3 a_bright; attribute vec3 a_deep; attribute vec2 a_pos;" +
    "uniform vec2 u_proj; varying vec2 v_uv; varying vec3 v_bright; varying vec3 v_deep;" +
    "void main(){ v_uv = a_corner; v_bright = a_bright; v_deep = a_deep;" +
    "vec2 p = a_pos + a_corner * a_size;" +
    "gl_Position = vec4(p * u_proj, 0.0, 1.0); }";
  const FS_CORE =
    "precision highp float;" +
    "varying vec2 v_uv; varying vec3 v_bright; varying vec3 v_deep;" +
    "uniform float u_core_k, u_core_gain, u_halo_k, u_halo_gain, u_sat;" +
    "void main(){ float d = length(v_uv);" +
    "float core = exp(-d * d * u_core_k);" +
    "float halo = exp(-d * d * u_halo_k);" +
    "vec3 c = mix(v_bright, v_deep, clamp(d * d * 1.6, 0.0, 1.0));" +
    "float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));" +
    "c = mix(vec3(lum), c, u_sat);" +
    "float intensity = core * u_core_gain + halo * u_halo_gain;" +
    "float a = clamp(intensity, 0.0, 1.0);" +
    "vec3 hot = mix(c, vec3(1.0), clamp(intensity - 1.0, 0.0, 1.0));" +
    "gl_FragColor = vec4(hot, a); }";

  function sh(type, src) {
    const s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    return s;
  }
  function prog(vs, fs) {
    const p = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const o = { p: p, a: {}, u: {} };
    const na = gl.getProgramParameter(p, gl.ACTIVE_ATTRIBUTES);
    for (let i = 0; i < na; i++) {
      const n = gl.getActiveAttrib(p, i).name;
      o.a[n] = gl.getAttribLocation(p, n);
    }
    const nu = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < nu; i++) {
      const n = gl.getActiveUniform(p, i).name;
      o.u[n] = gl.getUniformLocation(p, n);
    }
    return o;
  }
  function B(data, usage) {
    const b = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, data, usage || gl.STATIC_DRAW);
    return b;
  }
  function bindAttr(program, name, buf, n) {
    const loc = program.a[name];
    if (loc === undefined || loc < 0) return;
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, n, gl.FLOAT, false, 0, 0);
  }

  function init(canvas) {
    if (!canvas) { unusable = true; return false; }
    try {
      gl = canvas.getContext("webgl", {
        alpha: false, antialias: false, depth: false,
        premultipliedAlpha: false, powerPreference: "high-performance"
      });
      if (!gl) { unusable = true; return false; }

      pSky  = prog(VS_SKY, FS_SKY);
      pStar = prog(VS_STAR, FS_STAR);
      pTail = prog(VS_TAIL, FS_TAIL);
      pCore = prog(VS_CORE, FS_CORE);

      skyBuf = B(new Float32Array([-1,-1, 1,-1, 1,1, -1,-1, 1,1, -1,1]));

      const TAIL_CORNER = [0,-1, 0,1, 1,1, 1,-1];
      const CORE_CORNER = [-1,-1, 1,-1, 1,1, -1,1];
      const idx = new Uint16Array(NUM_METEOR * 6);
      const q = [0,1,2, 0,2,3];
      for (let i = 0; i < NUM_METEOR; i++) {
        for (let k = 0; k < 6; k++) idx[i * 6 + k] = q[k] + i * 4;
      }
      indexBuf = gl.createBuffer();                       // 必须用 ELEMENT_ARRAY_BUFFER 创建
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuf);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);

      speed = new Float32Array(NUM_METEOR);
      tailLen = new Float32Array(NUM_METEOR);
      thick = new Float32Array(NUM_METEOR);
      size = new Float32Array(NUM_METEOR);
      col = new Float32Array(NUM_METEOR * 12);
      pos = new Float32Array(NUM_METEOR * 2);
      posData = new Float32Array(NUM_METEOR * 4 * 2);

      for (let i = 0; i < NUM_METEOR; i++) {
        speed[i]   = (1.00 + Math.random() * 1.40) * SPEED_SCALE;
        tailLen[i] = 0.70 + Math.random() * 1.00;
        thick[i]   = 0.012 + Math.random() * 0.022;
        size[i]    = 0.085 + Math.random() * 0.095;
        col.set(PALETTE[(Math.random() * PALETTE.length) | 0], i * 12);
      }

      const n4 = NUM_METEOR * 4;
      const tc = new Float32Array(n4 * 2), tl = new Float32Array(n4), th = new Float32Array(n4);
      const ts = new Float32Array(n4 * 3), te = new Float32Array(n4 * 3);
      const cc = new Float32Array(n4 * 2), cs = new Float32Array(n4);
      const cb = new Float32Array(n4 * 3), cd = new Float32Array(n4 * 3);
      for (let i = 0; i < NUM_METEOR; i++) {
        for (let v = 0; v < 4; v++) {
          const j = i * 4 + v;
          tc[j*2] = TAIL_CORNER[v*2]; tc[j*2+1] = TAIL_CORNER[v*2+1];
          tl[j] = tailLen[i]; th[j] = thick[i];
          cc[j*2] = CORE_CORNER[v*2]; cc[j*2+1] = CORE_CORNER[v*2+1];
          cs[j] = size[i];
          for (let k = 0; k < 3; k++) {
            ts[j*3+k] = col[i*12 + 6 + k];
            te[j*3+k] = col[i*12 + 9 + k];
            cb[j*3+k] = col[i*12 + k];
            cd[j*3+k] = col[i*12 + 3 + k];
          }
        }
      }
      tailBufs = {
        corner: B(tc), len: B(tl), thick: B(th), ts: B(ts), te: B(te)
      };
      coreBufs = {
        corner: B(cc), size: B(cs), bright: B(cb), deep: B(cd)
      };
      posBuf = B(posData, gl.DYNAMIC_DRAW);

      resize(canvas);   // 先建一次星星与位置
      window.addEventListener("resize", function () { resize(canvas); });

      gl.useProgram(pTail.p);
      gl.uniform2f(pTail.u.u_dir, TAIL_DIR[0], TAIL_DIR[1]);

      return true;
    } catch (e) {
      console.warn("流星幕初始化失败，将只显示文字：", e);
      unusable = true;
      return false;
    }
  }

  function buildStars() {
    NUM_STARS = Math.round(220 * Math.min(1.6, Math.max(1, A)));
    const p = new Float32Array(NUM_STARS * 2);
    const ph = new Float32Array(NUM_STARS);
    const sz = new Float32Array(NUM_STARS);
    for (let i = 0; i < NUM_STARS; i++) {
      p[i*2]     = (Math.random() * 2 - 1) * A;
      p[i*2 + 1] = Math.random() * 2 - 1;
      ph[i] = Math.random() * 6.283;
      sz[i] = 1.2 + Math.random() * 2.6;
    }
    if (starBufs) {
      [starBufs.p, starBufs.ph, starBufs.sz].forEach(function (b) { gl.deleteBuffer(b); });
    }
    starBufs = { p: B(p), ph: B(ph), sz: B(sz), n: NUM_STARS };
  }

  function spawnOne(i) {
    const s = S_MIN - 0.10 + Math.random() * (S_MAX - S_MIN + 0.20);
    pos[i*2]     = -MOVE_DIR[0] * ENTRY_DIST + PERP[0] * s;
    pos[i*2 + 1] = -MOVE_DIR[1] * ENTRY_DIST + PERP[1] * s;
  }
  function respawnAll() {
    for (let i = 0; i < NUM_METEOR; i++) spawnOne(i);
    uploadPos();
  }
  function uploadPos() {
    for (let i = 0; i < NUM_METEOR; i++) {
      for (let v = 0; v < 4; v++) {
        posData[(i*4+v)*2]     = pos[i*2];
        posData[(i*4+v)*2 + 1] = pos[i*2 + 1];
      }
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, posBuf);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, posData);
  }

  function resize(canvas) {
    const dpr = Math.min(window.devicePixelRatio || 1, DPR_CAP);
    const w = Math.floor(innerWidth * dpr), h = Math.floor(innerHeight * dpr);
    canvas.width = w; canvas.height = h;
    gl.viewport(0, 0, w, h);
    A = w / h;
    proj = new Float32Array([1 / A, 1]);

    const cx = [-A, A, A, -A], cy = [-1, -1, 1, 1];
    let mn = Infinity, mx = -Infinity;
    for (let i = 0; i < 4; i++) {
      const s = cx[i] * PERP[0] + cy[i] * PERP[1];
      if (s < mn) mn = s;
      if (s > mx) mx = s;
    }
    S_MIN = mn; S_MAX = mx;
    buildStars();
    respawnAll();
  }

  function step(dt) {
    elapsed += dt;
    for (let i = 0; i < NUM_METEOR; i++) {
      pos[i*2]     += MOVE_DIR[0] * speed[i] * dt;
      pos[i*2 + 1] += MOVE_DIR[1] * speed[i] * dt;
      if (pos[i*2] < -A - 1.9 || pos[i*2 + 1] < -1.9) spawnOne(i);
    }
  }

  function render() {
    gl.disable(gl.BLEND);
    gl.useProgram(pSky.p);
    bindAttr(pSky, "a_pos", skyBuf, 2);
    gl.drawArrays(gl.TRIANGLES, 0, 6);

    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);

    gl.useProgram(pStar.p);
    gl.uniform1f(pStar.u.u_time, elapsed);
    gl.uniform1f(pStar.u.u_px, Math.min(window.devicePixelRatio || 1, DPR_CAP));
    bindAttr(pStar, "a_pos", starBufs.p, 2);
    bindAttr(pStar, "a_phase", starBufs.ph, 1);
    bindAttr(pStar, "a_size", starBufs.sz, 1);
    gl.drawArrays(gl.POINTS, 0, starBufs.n || NUM_STARS);

    gl.useProgram(pTail.p);
    gl.uniform2f(pTail.u.u_dir, TAIL_DIR[0], TAIL_DIR[1]);
    gl.uniform2f(pTail.u.u_proj, proj[0], proj[1]);
    bindAttr(pTail, "a_corner", tailBufs.corner, 2);
    bindAttr(pTail, "a_len", tailBufs.len, 1);
    bindAttr(pTail, "a_thick", tailBufs.thick, 1);
    bindAttr(pTail, "a_tstart", tailBufs.ts, 3);
    bindAttr(pTail, "a_tend", tailBufs.te, 3);
    bindAttr(pTail, "a_pos", posBuf, 2);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuf);
    gl.drawElements(gl.TRIANGLES, NUM_METEOR * 6, gl.UNSIGNED_SHORT, 0);

    gl.useProgram(pCore.p);
    gl.uniform2f(pCore.u.u_proj, proj[0], proj[1]);
    gl.uniform1f(pCore.u.u_core_k, CORE_K);
    gl.uniform1f(pCore.u.u_core_gain, CORE_GAIN);
    gl.uniform1f(pCore.u.u_halo_k, HALO_K);
    gl.uniform1f(pCore.u.u_halo_gain, HALO_STRENGTH);
    gl.uniform1f(pCore.u.u_sat, SAT);
    bindAttr(pCore, "a_corner", coreBufs.corner, 2);
    bindAttr(pCore, "a_size", coreBufs.size, 1);
    bindAttr(pCore, "a_bright", coreBufs.bright, 3);
    bindAttr(pCore, "a_deep", coreBufs.deep, 3);
    bindAttr(pCore, "a_pos", posBuf, 2);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuf);
    gl.drawElements(gl.TRIANGLES, NUM_METEOR * 6, gl.UNSIGNED_SHORT, 0);
  }

  function frame(now) {
    if (!running) return;
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    step(dt);
    uploadPos();
    render();
    rafId = requestAnimationFrame(frame);
  }

  function start() {
    if (unusable || running || !gl) return;
    respawnAll();
    for (let i = 0; i < WARM_SECONDS * 60; i++) step(1 / 60);
    uploadPos();
    last = performance.now();
    running = true;
    rafId = requestAnimationFrame(frame);
  }

  function stop() {
    running = false;
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
  }

  window.MeteorShow = { init: init, start: start, stop: stop };

  // ===== 许愿幕：只画夜空 + 闪烁星星，去掉流星 =====
  // 复用同一套 sky / star 着色器，独立画布、独立上下文，交互时间长也不影响流星幕
  (function () {
    let g = null, bad = false, running = false, rafId = 0;
    let pSkyS, pStarS, skyBufS, starBufsS;
    let A = 1, elapsed = 0, last = 0, nStars = 220;

    function shS(type, src) {
      const s = g.createShader(type);
      g.shaderSource(s, src);
      g.compileShader(s);
      if (!g.getShaderParameter(s, g.COMPILE_STATUS)) throw new Error(g.getShaderInfoLog(s));
      return s;
    }
    function progS(vs, fs) {
      const p = g.createProgram();
      g.attachShader(p, shS(g.VERTEX_SHADER, vs));
      g.attachShader(p, shS(g.FRAGMENT_SHADER, fs));
      g.linkProgram(p);
      if (!g.getProgramParameter(p, g.LINK_STATUS)) throw new Error(g.getProgramInfoLog(p));
      const o = { p: p, a: {}, u: {} };
      const na = g.getProgramParameter(p, g.ACTIVE_ATTRIBUTES);
      for (let i = 0; i < na; i++) { const n = g.getActiveAttrib(p, i).name; o.a[n] = g.getAttribLocation(p, n); }
      const nu = g.getProgramParameter(p, g.ACTIVE_UNIFORMS);
      for (let i = 0; i < nu; i++) { const n = g.getActiveUniform(p, i).name; o.u[n] = g.getUniformLocation(p, n); }
      return o;
    }
    function BS(data) {
      const b = g.createBuffer();
      g.bindBuffer(g.ARRAY_BUFFER, b);
      g.bufferData(g.ARRAY_BUFFER, data, g.STATIC_DRAW);
      return b;
    }
    function bindS(program, name, buf, n) {
      const loc = program.a[name];
      if (loc === undefined || loc < 0) return;
      g.bindBuffer(g.ARRAY_BUFFER, buf);
      g.enableVertexAttribArray(loc);
      g.vertexAttribPointer(loc, n, g.FLOAT, false, 0, 0);
    }
    function buildStars() {
      nStars = Math.round(220 * Math.min(1.6, Math.max(1, A)));
      const p = new Float32Array(nStars * 2), ph = new Float32Array(nStars), sz = new Float32Array(nStars);
      for (let i = 0; i < nStars; i++) {
        p[i*2]     = (Math.random() * 2 - 1) * A;
        p[i*2 + 1] = Math.random() * 2 - 1;
        ph[i] = Math.random() * 6.283;
        sz[i] = 1.2 + Math.random() * 2.6;
      }
      if (starBufsS) [starBufsS.p, starBufsS.ph, starBufsS.sz].forEach(function (b) { g.deleteBuffer(b); });
      starBufsS = { p: BS(p), ph: BS(ph), sz: BS(sz) };
    }
    function resize(canvas) {
      const dpr = Math.min(window.devicePixelRatio || 1, DPR_CAP);
      const w = Math.floor(innerWidth * dpr), h = Math.floor(innerHeight * dpr);
      canvas.width = w; canvas.height = h;
      g.viewport(0, 0, w, h);
      A = w / h;
      buildStars();
    }
    function draw() {
      g.disable(g.BLEND);
      g.useProgram(pSkyS.p);
      bindS(pSkyS, "a_pos", skyBufS, 2);
      g.drawArrays(g.TRIANGLES, 0, 6);

      g.enable(g.BLEND);
      g.blendFunc(g.SRC_ALPHA, g.ONE);
      g.useProgram(pStarS.p);
      g.uniform1f(pStarS.u.u_time, elapsed);
      g.uniform1f(pStarS.u.u_px, Math.min(window.devicePixelRatio || 1, DPR_CAP));
      bindS(pStarS, "a_pos", starBufsS.p, 2);
      bindS(pStarS, "a_phase", starBufsS.ph, 1);
      bindS(pStarS, "a_size", starBufsS.sz, 1);
      g.drawArrays(g.POINTS, 0, nStars);
    }
    function frame(now) {
      if (!running) return;
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now; elapsed += dt;
      draw();
      rafId = requestAnimationFrame(frame);
    }
    function init(canvas) {
      if (!canvas) { bad = true; return false; }
      try {
        g = canvas.getContext("webgl", {
          alpha: false, antialias: false, depth: false,
          premultipliedAlpha: false, powerPreference: "high-performance"
        });
        if (!g) { bad = true; return false; }
        pSkyS = progS(VS_SKY, FS_SKY);
        pStarS = progS(VS_STAR, FS_STAR);
        skyBufS = BS(new Float32Array([-1,-1, 1,-1, 1,1, -1,-1, 1,1, -1,1]));
        resize(canvas);
        window.addEventListener("resize", function () { if (g) resize(canvas); });
        return true;
      } catch (e) {
        console.warn("许愿幕夜空初始化失败，将只显示文字：", e);
        bad = true;
        return false;
      }
    }
    function start() {
      if (bad || running || !g) return;
      draw();                       // 立即画一帧，避免首帧空白
      last = performance.now();
      running = true;
      rafId = requestAnimationFrame(frame);
    }
    function stop() {
      running = false;
      if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    }
    window.SkyShow = { init: init, start: start, stop: stop };
  })();

  // 页面脚本加载后立刻建好 WebGL context / 编译着色器（只建不渲染），
  // 避免时间轴走到流星幕时才初始化导致卡顿。找不到 canvas 就安静降级。
  (function boot() {
    if (document.readyState === "loading") {
      document.addEventListener("DOMContentLoaded", ready);
    } else {
      ready();
    }
    function ready() {
      const canvas = document.getElementById("meteorCanvas");
      if (canvas) init(canvas);
      const wishCanvas = document.getElementById("wishSkyCanvas");
      if (wishCanvas && window.SkyShow) SkyShow.init(wishCanvas);
    }
  })();
})();
