const canvas = document.getElementById("fireworksCanvas");
const ctx = canvas.getContext("2d");
let fireworks = [];
let rockets = [];
let fireworksStarted = false;

function resizeCanvas() {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
}
window.addEventListener("resize", resizeCanvas);
resizeCanvas();

// 每套配色协调，取代原来的随机单色
const PALETTES = [
  ["#ff2d55", "#ffcc00", "#fff1f1"],
  ["#00e5ff", "#3d7bff", "#d4f6ff"],
  ["#34ff6a", "#ffea00", "#f0fff0"],
  ["#c77dff", "#ff6bff", "#ffe6ff"],
  ["#ff6b35", "#ffd60a", "#fff4e6"],
  ["#ff3b81", "#00f5d4", "#ffffff"]
];
function pickPalette() {
  return PALETTES[Math.floor(Math.random() * PALETTES.length)];
}

class Particle {
  constructor(x, y, color, angle, speed, opts) {
    opts = opts || {};
    this.x = x;
    this.y = y;
    this.color = color;
    this.vx = Math.cos(angle) * speed;
    this.vy = Math.sin(angle) * speed;
    this.size = opts.size != null ? opts.size : (Math.random() * 1.8 + 1.3);
    this.alpha = 1;
    this.decay = opts.decay != null ? opts.decay : (0.007 + Math.random() * 0.009);
    this.gravity = opts.gravity != null ? opts.gravity : 0.045;
    this.drag = opts.drag != null ? opts.drag : 0.976;
    this.trail = [];
    this.twinkle = opts.twinkle != null ? opts.twinkle : (Math.random() < 0.3);
    this.phase = Math.random() * Math.PI * 2;
    this.canSplit = !!opts.split;
    this.hasSplit = false;
    this.glow = opts.glow != null ? opts.glow : (this.size > 2);
  }

  update() {
    this.trail.push({ x: this.x, y: this.y });
    if (this.trail.length > 7) this.trail.shift();
    this.vx *= this.drag;
    this.vy = this.vy * this.drag + this.gravity;
    this.x += this.vx;
    this.y += this.vy;
    this.alpha -= this.decay;
    this.phase += 0.35;
  }

  draw() {
    if (this.alpha <= 0) return;
    const a = Math.max(0, Math.min(1, this.alpha));

    // 拖尾
    if (this.trail.length > 1) {
      ctx.beginPath();
      ctx.moveTo(this.trail[0].x, this.trail[0].y);
      for (let i = 1; i < this.trail.length; i++) ctx.lineTo(this.trail[i].x, this.trail[i].y);
      ctx.lineTo(this.x, this.y);
      ctx.strokeStyle = this.color;
      ctx.globalAlpha = a * 0.45;
      ctx.lineWidth = Math.max(0.6, this.size * 0.7);
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.stroke();
    }

    // 闪烁
    let displayA = a;
    if (this.twinkle) displayA = a * (0.55 + 0.45 * Math.sin(this.phase));

    ctx.globalAlpha = Math.max(0, displayA);
    ctx.fillStyle = this.color;
    if (this.glow) {
      ctx.shadowColor = this.color;
      ctx.shadowBlur = 14;
    }
    ctx.beginPath();
    ctx.arc(this.x, this.y, this.size, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 1;
  }
}

class Firework {
  constructor(x, y, opts) {
    opts = opts || {};
    this.x = x;
    this.y = y;
    this.particles = [];
    const palette = opts.palette || pickPalette();
    const count = opts.count || 72;
    const ring = !!opts.ring;

    for (let i = 0; i < count; i++) {
      const angle = ring
        ? (i / count) * Math.PI * 2 + Math.random() * 0.1
        : Math.random() * Math.PI * 2;
      const speed = ring
        ? (3.5 + Math.random() * 1.8)
        : (Math.pow(Math.random(), 0.55) * 5 + 1.2);
      const color = palette[i % palette.length];
      this.particles.push(new Particle(x, y, color, angle, speed, {
        split: !ring && Math.random() < 0.14,
        glow: Math.random() < 0.45
      }));
    }

    // 中心爆闪
    for (let i = 0; i < 10; i++) {
      this.particles.push(new Particle(x, y, "#ffffff",
        Math.random() * Math.PI * 2, Math.random() * 2.2,
        { size: 2.6, decay: 0.05, gravity: 0.01, glow: true }));
    }
  }

  update() {
    const extra = [];
    this.particles.forEach(function (p) {
      p.update();
      // 二次爆裂：粒子衰减到一半时裂成小星
      if (p.canSplit && !p.hasSplit && p.alpha < 0.55) {
        p.hasSplit = true;
        for (let j = 0; j < 7; j++) {
          extra.push(new Particle(p.x, p.y, p.color,
            Math.random() * Math.PI * 2, Math.random() * 1.6 + 0.7,
            { size: 1, decay: 0.022, gravity: 0.03, glow: false }));
        }
      }
    });
    this.particles = this.particles.concat(extra).filter(function (p) {
      return p.alpha > 0;
    });
  }

  draw() {
    this.particles.forEach(function (p) { p.draw(); });
  }
}

// 火箭：从底部升空后炸开，带金色尾迹
class Rocket {
  constructor(x, targetY, palette) {
    this.x = x;
    this.y = canvas.height + 10;
    this.targetY = targetY;
    this.vy = -(6 + Math.random() * 3);
    this.palette = palette;
    this.trail = [];
    this.dead = false;
  }

  update() {
    this.trail.push({ x: this.x, y: this.y });
    if (this.trail.length > 14) this.trail.shift();
    this.y += this.vy;
    this.vy += 0.075;
    if (this.y <= this.targetY || this.vy > -0.4) this.dead = true;
  }

  draw() {
    if (!this.trail.length) return;
    ctx.beginPath();
    ctx.moveTo(this.trail[0].x, this.trail[0].y);
    for (let i = 1; i < this.trail.length; i++) ctx.lineTo(this.trail[i].x, this.trail[i].y);
    ctx.lineTo(this.x, this.y);
    ctx.strokeStyle = "#ffd700";
    ctx.globalAlpha = 0.85;
    ctx.lineWidth = 2.4;
    ctx.lineCap = "round";
    ctx.shadowColor = "#ffd700";
    ctx.shadowBlur = 12;
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 1;
  }
}

function animate() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  rockets.forEach(function (r, index) {
    r.update();
    r.draw();
    if (r.dead) {
      fireworks.push(new Firework(r.x, r.y, {
        palette: r.palette,
        count: 70 + Math.floor(Math.random() * 30),
        ring: Math.random() < 0.25
      }));
      rockets.splice(index, 1);
    }
  });

  fireworks.forEach(function (f, index) {
    f.update();
    f.draw();
    if (f.particles.length === 0) fireworks.splice(index, 1);
  });

  requestAnimationFrame(animate);
}

// 点击任意位置：原地炸开一朵（开场后才响应，验证页不触发）
document.addEventListener("click", function (e) {
  if (!fireworksStarted) return;
  const rect = canvas.getBoundingClientRect();
  const x = e.clientX - rect.left;
  const y = e.clientY - rect.top;
  fireworks.push(new Firework(x, y, { count: 60, ring: Math.random() < 0.2 }));
});

// 点「开始」后才启动动画循环，避免验证页阶段空转拖慢输入
function startFireworks() {
  if (fireworksStarted) return;
  fireworksStarted = true;
  resizeCanvas();
  animate();
}

// 照片与祝福页（.six）：火箭升空自动放，偶尔双发
let autoFireworkTimer = null;
function launchRocket() {
  const x = canvas.width * (0.12 + Math.random() * 0.76);
  const y = canvas.height * (0.12 + Math.random() * 0.38);
  rockets.push(new Rocket(x, y, pickPalette()));
}
function startAutoFireworks() {
  startFireworks();
  stopAutoFireworks();
  launchRocket();
  autoFireworkTimer = setInterval(function () {
    launchRocket();
    if (Math.random() < 0.3) launchRocket();
  }, 850);
}
function stopAutoFireworks() {
  if (autoFireworkTimer) {
    clearInterval(autoFireworkTimer);
    autoFireworkTimer = null;
  }
}

// 不再自动启动；由 main.js 在点「开始」时调用 startFireworks()

