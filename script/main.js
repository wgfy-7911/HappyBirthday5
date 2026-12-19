// 内嵌默认配置：双击 index.html（file://）时 fetch 会被浏览器拦截，用它兜底
const DEFAULT_CONFIG = {
  startHint: "准备好了吗？点击开始收下这份惊喜 😊",
  startButtonLabel: "准备好了，我们开始吧！",
  greeting: "你好啊",
  name: "XX",
  greetingText: "很庆幸能在最美丽的年华遇见最美丽的你",
  wishText: "朱颜长似，头上花枝，岁岁年年。愿君青丝不老，岁岁皆欢。",
  imagePath: "img/avatar-placeholder.svg",
  text1: "今天是你的生日啊!!! :D",
  textInChatBox: "非常非常非常诚挚的祝你生日快乐！！！很多很多的快乐……",
  sendButtonLabel: "发送",
  text2: "我想给你一个惊喜",
  text3: "我认真的想了很久",
  text4: "我认识到，我想要做一些",
  smiley: ":)",
  bigTextPart1: "所",
  bigTextPart2: "以",
  wishHeading: "生日快乐啊!",
  outroText: "我希望你喜欢这个小小的惊喜!",
  replayText: "如果你喜欢的话，可以再看一次哦!或者……",
  outroSmiley: ":)",
  music: "",
  fonts: [],
  slides: [],
  slideDuration: 3.2
};

let audioUrl = "";
let audio = null;
let isPlaying = false;
let timeline = null;
let slideDuration = 3.2;

// ===== 结尾幕自动跳转：6 秒内不点「还有一点点东西」就自动进入下一页 =====
// P14 的按钮不是唯一入口：倒计时结束仍未点击则自动跳到圣诞树页（christmas/index.html）
const AUTO_JUMP_SECONDS = 6;
let autoJumpTimer = null;
let autoJumpHint = null;

function stopAutoJump() {
  if (autoJumpTimer) { clearTimeout(autoJumpTimer); autoJumpTimer = null; }
  if (autoJumpHint) {
    autoJumpHint.textContent = "";
    autoJumpHint.classList.remove("show");
  }
}

function startAutoJump() {
  stopAutoJump();
  const hint = document.getElementById("autoJumpHint");
  autoJumpHint = hint;
  let left = AUTO_JUMP_SECONDS;
  const tick = function () {
    if (left <= 0) {
      stopAutoJump();
      location.href = "christmas/index.html";
      return;
    }
    if (hint) {
      hint.textContent = left + " 秒后自动继续…";
      hint.classList.add("show");
    }
    left -= 1;
    autoJumpTimer = setTimeout(tick, 1000);
  };
  tick();
}

// 点「还有一点点东西」= 主动跳转，取消自动跳转倒计时（避免重复导航）
// 在全局绑定：不依赖时间轴是否已创建，任何时候点按钮都能立刻撤掉倒计时
(function bindAutoJumpCancel() {
  const btn = document.getElementById("toChristmas");
  if (btn) btn.addEventListener("click", function () { stopAutoJump(); });
})();

// 音乐强制预下载：整首抓成 Blob 后走本地 URL 播放，彻底摆脱播放时的网络缓冲
let audioBlobUrl = "";
let audioFetchPromise = null;
let audioDownloadRatio = 0;   // 真实下载进度 0~1
let audioUnlocked = false;    // 是否已在用户手势中解锁音频播放权限

// ===== 音频诊断：仅当网址带 ?diag=1 时启用，不影响正常访问 =====
// 真机（安卓/微信）无声时，把 play() 的真实结果、错误名、audio 状态显示在屏幕顶部，
// 便于一次性定位问题，而不是继续盲改。
const DIAG_ON = /[?&]diag=1/.test(location.search);
const DIAG_T0 = Date.now();
const diagLines = [];
function dlog(s) {
  if (!DIAG_ON) return;
  diagLines.push(((Date.now() - DIAG_T0) / 1000).toFixed(1) + "s " + s);
  const box = document.getElementById("audioDiagBox");
  if (box) { box.textContent = diagLines.join("\n"); box.scrollTop = box.scrollHeight; }
}
if (DIAG_ON) {
  const box = document.createElement("div");
  box.id = "audioDiagBox";
  box.style.cssText = "position:fixed;left:0;top:0;z-index:999999;width:100%;max-height:50vh;overflow:auto;background:rgba(0,0,0,.85);color:#8f8;font:12px/1.5 monospace;padding:8px;white-space:pre-wrap;word-break:break-all;box-sizing:border-box;";
  (document.body || document.documentElement).appendChild(box);
  dlog("UA=" + navigator.userAgent);

  const origPlay = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () {
    const self = this;
    dlog("PLAY() src=" + (self.src || "").slice(0, 45) + " rs=" + self.readyState + " paused=" + self.paused + " net=" + self.networkState);
    let p;
    try { p = origPlay.apply(self, arguments); }
    catch (e) { dlog("PLAY THROW " + (e && e.name) + ": " + (e && e.message)); throw e; }
    if (p && p.then) {
      p.then(function () { dlog("PLAY RESOLVED ✓ rs=" + self.readyState + " ct=" + (self.currentTime || 0).toFixed(2)); })
       .catch(function (e) { dlog("PLAY REJECTED ✗ " + (e && e.name) + ": " + (e && e.message)); });
    }
    return p;
  };

  const OrigAudio = window.Audio;
  window.Audio = function () {
    const a = new OrigAudio();
    ["error", "waiting", "stalled", "canplay", "canplaythrough", "playing", "loadstart", "suspend", "emptied"].forEach(function (ev) {
      a.addEventListener(ev, function () {
        dlog("EVT " + ev + " rs=" + a.readyState + " net=" + a.networkState + " err=" + (a.error ? a.error.code : "-") + " ct=" + (a.currentTime || 0).toFixed(2));
      });
    });
    return a;
  };
  window.Audio.prototype = OrigAudio.prototype;

  const origCO = URL.createObjectURL;
  URL.createObjectURL = function (blob) {
    dlog("createObjectURL size=" + (blob && blob.size) + " type=" + (blob && blob.type));
    return origCO.call(URL, blob);
  };
}
// ===== 诊断结束 =====

// 配置就绪信号：main.js 初始化完成（含验证按钮绑定）后放行加载页
let resolveAppReady;
const appReady = new Promise(function (resolve) { resolveAppReady = resolve; });

// 图片就绪信号：所有放映照片 load/error 完成后才放行加载页，避免照片没缓冲好就放映
let resolveImagesReady;
const imagesReady = new Promise(function (resolve) { resolveImagesReady = resolve; });

// 把配置写进页面：靠 data-node-name 属性做映射
function applyConfig(data) {
  const config = Object.assign({}, DEFAULT_CONFIG, data);
  slideDuration = Number(config.slideDuration) || 3.2;

  Object.keys(config).forEach(function (key) {
    const value = config[key];
    if (value === "" || value === null || value === undefined) return;

    const el = document.querySelector('[data-node-name*="' + key + '"]');

    if (key === "imagePath") {
      if (el) el.setAttribute("src", value);
    } else if (key === "fonts") {
      if (!Array.isArray(value)) return;
      value.forEach(function (font) {
        if (!font.path) return;
        const link = document.createElement("link");
        link.rel = "stylesheet";
        link.href = font.path;
        document.head.appendChild(link);
        document.body.style.fontFamily = font.name + ', "STKaiti", "楷体", serif';
      });
    } else if (key === "music") {
      audioUrl = value;
      if (value) {
        audio = new Audio();
        audio.loop = true;
        audio.preload = "none";
        audio.addEventListener("error", function () {
          audio = null;
          console.info("音乐文件加载失败，页面将静音播放动画");
        });
        // 网络抖动导致缓冲断流后，恢复时自动续播，避免一直静默
        audio.addEventListener("canplay", function () {
          if (isPlaying && audio.paused) {
            const p = audio.play();
            if (p && p.catch) p.catch(function () {});
          }
        });
        // 不在这里设 src，避免 3.6MB 音乐在验证页阶段就开始下载
      }
    } else if (key === "slides") {
      buildSlides(value);
    } else {
      if (el) el.innerText = value;
    }
  });
}

// 根据配置动态生成照片放映页
function buildSlides(slides) {
  const box = document.getElementById("slideshow");
  if (!box) { if (resolveImagesReady) resolveImagesReady(); return; }
  box.innerHTML = "";

  if (!Array.isArray(slides) || slides.length === 0) {
    slides = [{ src: "img/photo-placeholder.svg", caption: "" }];
  }

  let pending = slides.length;
  let settled = false;
  let imgDone = 0;
  function oneDone(label, w) {
    dlog("IMG " + (label || "done") + " w=" + (w || 0) + " (" + (imgDone + 1) + "/" + slides.length + ")");
    if (settled) return;
    pending -= 1;
    imgDone += 1;
    if (pending <= 0) {
      settled = true;
      dlog("IMAGES ALL DONE");
      if (resolveImagesReady) resolveImagesReady();
    }
  }

  slides.forEach(function (item) {
    const page = document.createElement("div");
    page.className = "slide";

    const img = document.createElement("img");
    img.alt = item.caption || "照片";
    // load / error 都算完成：坏图也不阻塞，避免永远卡在加载页
    const src = item.src || item.image || "img/photo-placeholder.svg";
    let counted = false;  // 每张图只记一次，防止 complete 兜底与 load 事件重复计数
    function done(label, w) {
      if (counted) return;
      counted = true;
      oneDone(label, w);
    }
    img.addEventListener("load", function () { done("OK " + src.split("/").pop(), img.naturalWidth); }, { once: true });
    img.addEventListener("error", function () { done("ERR " + src.split("/").pop(), 0); }, { once: true });
    img.src = src;
    // 缓存命中时可能同步完成，兜底检查
    if (img.complete) done("CACHED " + src.split("/").pop(), img.naturalWidth);
    page.appendChild(img);

    if (item.caption) {
      const cap = document.createElement("p");
      cap.className = "slide-caption";
      cap.textContent = item.caption;
      page.appendChild(cap);
    }

    box.appendChild(page);
  });
}

// 设置音源：只认已下载好的本地 blob，绝不用在线地址边下边播
// （在线流在安卓/微信网络抖动时会 stalled → 开头有声马上断，已实测确认）
function prepareAudio() {
  if (!audio || audio.src || !audioBlobUrl) return;
  audio.src = audioBlobUrl;
  audio.load();
}

// 强制预下载：<audio> 未播放前只缓冲几秒，readyState/canplay 会误报就绪，
// 手机上点播放时才发现没下完 → 卡顿/失声。fetch 的字节进度是真实的，
// 下载完成后生成 blob URL，播放全程不再依赖网络。
function fetchAudioBlob(onProgress) {
  return fetch(audioUrl, { cache: "force-cache" }).then(function (res) {
    if (!res.ok) throw new Error("HTTP " + res.status);
    const total = Number(res.headers.get("Content-Length")) || 0;
    if (!res.body || !res.body.getReader) {
      return res.blob().then(function (blob) {
        if (onProgress) onProgress(1);
        return blob;
      });
    }
    const reader = res.body.getReader();
    const chunks = [];
    let received = 0;
    function pump() {
      return reader.read().then(function (result) {
        if (result.done) {
          if (onProgress) onProgress(1);
          return new Blob(chunks, { type: "audio/mpeg" });
        }
        chunks.push(result.value);
        received += result.value.length;
        if (onProgress) onProgress(total > 0 ? Math.min(1, received / total) : 0.5);
        return pump();
      });
    }
    return pump();
  });
}

function preloadAudioBlob(onProgress) {
  if (!audio || !audioUrl) return Promise.resolve(false);
  if (audioFetchPromise) return audioFetchPromise;
  audioFetchPromise = fetchAudioBlob(onProgress).then(function (blob) {
    audioBlobUrl = URL.createObjectURL(blob);
    // 若已经在线播放，不切 src，避免中途断流
    if (!isPlaying && audio) {
      audio.src = audioBlobUrl;
      audio.load();
    }
    return true;
  }).catch(function (err) {
    console.info("音乐预下载失败，回退在线播放", err);
    prepareAudio();
    return false;
  });
  return audioFetchPromise;
}

// iOS/微信：play() 最好在用户手势的同步调用栈里启动。
// 音乐只认下载好的 blob：若点开始时 blob 还没下完，就等下载完成再播，
// 绝不用在线地址边下边播（实测安卓/微信会 stalled → 开头有声马上断）。
function unlockAudioOnGesture() {
  if (!audio || audioUnlocked) return;
  isPlaying = true;
  if (playPauseButton) playPauseButton.classList.add("playing");

  function doPlay() {
    if (!audio) return;
    prepareAudio();          // 只认 blob，没有则不设 src
    if (!audio.src) return;  // blob 还没就绪（或下载失败），静音降级
    const p = audio.play();
    if (p && p.then) {
      p.then(function () { audioUnlocked = true; })
       .catch(function () { audioUnlocked = false; });
    }
  }

  if (audioBlobUrl) {
    doPlay();                       // 已下载完：手势同步栈内立即播放
  } else if (audioFetchPromise) {
    audioFetchPromise.then(doPlay); // 还没下完：等 blob 就绪再播，不回退在线流
  }
}

// 启动按钮只绑定一次
function bindStart() {
  const btn = document.getElementById("startButton");
  if (!btn || btn.dataset.bound) return;
  btn.dataset.bound = "1";

  btn.addEventListener("click", function () {
    unlockAudioOnGesture();   // 必须在手势同步栈里，不能放进倒计时回调
    document.querySelector(".startSign").style.display = "none";
    runCountdown();
  });
}

// 倒计时准备页：3 → 2 → 1，数字 1 出现时开始播放音乐
function runCountdown() {
  const gate = document.getElementById("countdownGate");
  const nums = gate ? gate.querySelectorAll(".count-num") : [];
  if (!gate || nums.length < 3) {
    // 没有倒计时节点时降级为原流程
    animationTimeline();
    if (audio) togglePlay(true);
    if (typeof startFireworks === "function") startFireworks();
    return;
  }

  gate.style.display = "flex";
  // 点开始时就开始缓冲音乐，利用 3、2 的时间下载，到 1 时直接播放
  prepareAudio();

  const tl = new TimelineMax({
    onComplete: function () {
      gate.style.display = "none";
      animationTimeline();
      if (typeof startFireworks === "function") startFireworks();
    }
  });

  nums.forEach(function (num, i) {
    const isLast = i === nums.length - 1;
    const label = "num" + i;
    tl.fromTo(num, 0.45,
      { opacity: 0, scale: 2.2 },
      { opacity: 1, scale: 1, ease: Power2.easeOut }, label);
    // 音乐已在「开始」按钮手势里启动；这里只做兜底：
    // 仅当 iOS 手势 play() 失败导致音频仍处于暂停时，才尝试补播（正常不会触发）
    if (isLast) {
      tl.call(function () {
        // 只在 src 已就绪（blob 已下载）但仍暂停时补播；blob 未就绪时由 unlock 的 promise 负责
        if (audio && audio.src && audio.paused && !audioUnlocked) {
          const p = audio.play();
          if (p && p.catch) p.catch(function () {});
        }
      }, null, label);
    }
    tl.to(num, 0.35, { opacity: 0, scale: 0.7 }, "+=0.45");
  });
}

// 配置双通道：优先 script/config.js（file:// 可用），其次 customize.json（服务器可用）
async function init() {
  let custom = window.CUSTOM_CONFIG || {};

  if (!custom || Object.keys(custom).length === 0) {
    try {
      const res = await fetch("customize.json", { cache: "no-store" });
      if (res.ok) custom = await res.json();
    } catch (e) {
      console.info("本地模式：使用内嵌默认配置");
    }
  }

  applyConfig(custom);
  bindStart();
  if (resolveAppReady) resolveAppReady();
}

const animationTimeline = () => {
  const textBoxChars = document.getElementsByClassName("hbd-chatbox")[0];
  const hbd = document.getElementsByClassName("wish-hbd")[0];

  textBoxChars.innerHTML = `<span>${textBoxChars.innerHTML
    .split("")
    .join("</span><span>")}</span>`;

  hbd.innerHTML = `<span>${hbd.innerHTML
    .split("")
    .join("</span><span>")}</span>`;

  const ideaTextTrans = { opacity: 0, y: -20, rotationX: 5, skewX: "15deg" };
  const ideaTextTransLeave = { opacity: 0, y: 20, rotationY: 5, skewX: "-15deg" };

  const replayBtn = document.getElementById("replay");
  const christmasBtn = document.getElementById("toChristmas");
  // 放映期间禁用「再看一次」与圣诞树入口：它们虽透明但仍能接收点击，
  // 手机上点屏幕放烟花时容易误触导致 tl.restart() 跳回「你好啊」
  if (replayBtn) replayBtn.style.pointerEvents = "none";
  if (christmasBtn) christmasBtn.style.pointerEvents = "none";

  const tl = new TimelineMax({
    onComplete: function () {
      // 整段动画播完才允许点「再看一次」和圣诞树入口
      if (replayBtn) replayBtn.style.pointerEvents = "auto";
      if (christmasBtn) christmasBtn.style.pointerEvents = "auto";
      // 6 秒内没人点「还有一点点东西」就自动跳到圣诞树页
      startAutoJump();
    }
  });
  timeline = tl;

  tl
    .to(".container", 0.1, { visibility: "visible" })
    .from(".one", 0.7, { opacity: 0, y: 10 })
    .from(".two", 0.4, { opacity: 0, y: 10 })
    .to(".one", 0.7, { opacity: 0, y: 10 }, "+=2.5")
    .to(".two", 0.7, { opacity: 0, y: 10 }, "-=1")
    .from(".three", 0.7, { opacity: 0, y: 10 })
    .to(".three", 0.7, { opacity: 0, y: 10 }, "+=2")
    .from(".four", 0.7, { scale: 0.2, opacity: 0 })
    .from(".fake-btn", 0.3, { scale: 0.2, opacity: 0 })
    .staggerTo(".hbd-chatbox span", 0.5, { visibility: "visible" }, 0.05)
    .to(".fake-btn", 0.1, { backgroundColor: "#8FE3B6" })
    .to(".four", 0.5, { scale: 0.2, opacity: 0, y: -150 }, "+=0.7")
    .from(".idea-1", 0.7, ideaTextTrans)
    .to(".idea-1", 0.7, ideaTextTransLeave, "+=1.5")
    .from(".idea-2", 0.7, ideaTextTrans)
    .to(".idea-2", 0.7, ideaTextTransLeave, "+=1.5")
    .from(".idea-3", 0.7, ideaTextTrans)
    .to(".idea-3", 0.7, ideaTextTransLeave, "+=1.5")
    .from(".idea-5", 0.7, {
      rotationX: 15, rotationZ: -10, skewY: "-5deg", y: 50, z: 10, opacity: 0
    }, "+=0.5")
    .to(".idea-5 .smiley", 0.7, { rotation: 90, x: 8 }, "+=0.4")
    .to(".idea-5", 0.7, { scale: 0.2, opacity: 0 }, "+=2")
    .staggerFrom(".idea-6 span", 0.8, {
      scale: 3, opacity: 0, rotation: 15, ease: Expo.easeOut
    }, 0.2)
    .staggerTo(".idea-6 span", 0.8, {
      scale: 3, opacity: 0, rotation: -15, ease: Expo.easeOut
    }, 0.2, "+=1")
    .call(function () { if (typeof startAutoFireworks === "function") startAutoFireworks(); })
    .staggerFromTo(".baloons img", 2.5,
      { opacity: 0.9, y: 1400 },
      { opacity: 1, y: -1000 }, 0.2)
    .from(".lydia-dp", 0.5, {
      scale: 3.5, opacity: 0, x: 25, y: -25, rotationZ: -45
    }, "-=2")
    .from(".hat", 0.5, { x: -100, y: 350, rotation: -180, opacity: 0 })
    .staggerFrom(".wish-hbd span", 0.7, {
      opacity: 0, y: -50, rotation: 150, skewX: "30deg",
      ease: Elastic.easeOut.config(1, 0.5)
    }, 0.1)
    .staggerFromTo(".wish-hbd span", 0.7,
      { scale: 1.4, rotationY: 150 },
      { scale: 1, rotationY: 0, color: "#ff69b4", ease: Expo.easeOut }, 0.1, "party")
    .from(".wish h5", 0.5, { opacity: 0, y: 10, skewX: "-15deg" }, "party")
    .staggerTo(".eight svg", 0.5, {
      visibility: "visible", opacity: 0, scale: 80, repeat: 3, repeatDelay: 0.6
      // .eight duration 改为 0.5（爆炸已隐藏，不影响视觉）
    }, 0.3)
    .call(function () { if (typeof stopAutoFireworks === "function") stopAutoFireworks(); })
    .to(".six", 0.5, { opacity: 0, y: 30, zIndex: "-1" });

  const slides = document.querySelectorAll(".slideshow .slide");
  if (slides.length > 0) {
    tl.set(".slideshow", { visibility: "visible" });
    slides.forEach(function (page) {
      tl.fromTo(page, 0.7,
        { opacity: 0, scale: 0.88, rotationY: -12 },
        { opacity: 1, scale: 1, rotationY: 0, ease: Power2.easeOut })
        .to(page, 0.7, { opacity: 0, scale: 1.08, rotationY: 12 }, "+=" + slideDuration);
    });
    tl.set(".slideshow", { visibility: "hidden" });
  }

  // ===== P11 蛋糕许愿幕（照片放映之后、吹蜡烛烟花幕之前），停留后自动继续 =====
  const wishScene = document.getElementById("wishScene");

  function leaveWish() {
    if (typeof tl.resume === "function") tl.resume(); else tl.play();
  }

  if (wishScene) {
    // 淡入 → 暂停 1.2 秒 → 自动 resume 进入 P12（无提示文字）
    tl.set(".wishScene", { visibility: "visible" })
      .fromTo(".wishScene", 0.9, { opacity: 0 }, { opacity: 1 })
      .call(function () {
        setTimeout(leaveWish, 1200);
        tl.pause();
      });
    // leaveWish() 里 resume 之后从这里继续：淡出 → 隐藏
    tl.to(".wishScene", 0.7, { opacity: 0 })
      .set(".wishScene", { visibility: "hidden" });
  }

  // ===== P12 吹蜡烛烟花幕（蛋糕许愿幕之后、流星幕之前），暂停等待用户吹蜡烛 =====
  // 流程：点烛火 → 「呼——」+烟雾 → 800ms 后全屏放烟花视频（静音）→ 播完出祝福卡
  //       → 播完出祝福卡 → 停留 5 秒后自动淡出本幕，时间轴接着走流星幕
  const cakeScene    = document.getElementById("cakeScene");
  const cakeFlameTap = document.getElementById("cakeFlameTap");
  const cakeBlowText = document.getElementById("cakeBlowText");
  const cakeFwWrap   = document.getElementById("cakeFwWrap");
  const cakeFwVideo  = document.getElementById("cakeFwVideo");
  const cakeFinale   = document.getElementById("cakeFinale");
  const cakeWishCard = document.getElementById("cakeWishCard");
  const cakeAutoHint = document.getElementById("cakeAutoHint");

  function makeCakeSparks() {
    if (!cakeFinale) return;
    for (let i = 0; i < 34; i++) {
      const s = document.createElement("div");
      s.className = "cakeSpark";
      s.style.left = (8 + Math.random() * 84) + "%";
      s.style.top = (12 + Math.random() * 76) + "%";
      s.style.opacity = "0";
      s.animate([
        { opacity: 0, transform: "translateY(0) scale(.5)" },
        { opacity: 1, transform: "translateY(-24px) scale(1.4)", offset: .35 },
        { opacity: 0, transform: "translateY(-70px) scale(.2)" }
      ], { duration: (1400 + Math.random() * 2200), delay: Math.random() * 1200, iterations: Infinity });
      cakeFinale.appendChild(s);
    }
  }

  if (cakeScene) {
    let armed = false;       // 是否正在等待用户点烛火
    let cardShown = false;   // 祝福卡是否已出（ended 与定时器双保险，只出一次）
    let fwTimer = null;
    let autoTimer = null;    // 祝福卡停留后的自动跳转定时器

    const cakeSmokes = ["ckSm1", "ckSm2", "ckSm3"].map(function (id) {
      return document.getElementById(id);
    });

    function cakeClearSparks() {
      cakeScene.querySelectorAll(".cakeSpark").forEach(function (s) { s.remove(); });
    }

    // 祝福卡停留 5 秒后自动进入 P13 流星幕（无按钮，倒计时 5 → 4 → … → 继续）
    const CAKE_AUTO_SECONDS = 5;

    function cakeShowCard() {
      if (cardShown) return;
      cardShown = true;
      if (fwTimer) { clearTimeout(fwTimer); fwTimer = null; }
      cakeFinale.classList.add("on");
      cakeWishCard.classList.add("on");
      makeCakeSparks();
      let left = CAKE_AUTO_SECONDS;
      const tick = function () {
        if (left <= 0) { cakeLeave(); return; }
        if (cakeAutoHint) cakeAutoHint.textContent = left + " 秒后继续…";
        left -= 1;
        autoTimer = setTimeout(tick, 1000);
      };
      tick();
    }

    function cakePlayFireworks() {
      cardShown = false;
      if (fwTimer) { clearTimeout(fwTimer); fwTimer = null; }
      if (autoTimer) { clearTimeout(autoTimer); autoTimer = null; }
      if (cakeAutoHint) cakeAutoHint.textContent = "";
      cakeFinale.classList.remove("on");
      cakeWishCard.classList.remove("on");
      cakeClearSparks();
      cakeFwWrap.classList.add("on");
      try { cakeFwVideo.currentTime = 0; } catch (e) {}
      const dur = cakeFwVideo.duration || 10.2;
      cakeFwVideo.addEventListener("ended", cakeShowCard, { once: true });
      // 兜底：个别环境 ended 事件不触发
      fwTimer = setTimeout(cakeShowCard, Math.ceil(dur * 1000) + 800);
      const p = cakeFwVideo.play();
      if (p && p.catch) p.catch(function () {
        // 自动播放被拒：等不到画面就直接出祝福卡（用户手动操作后视频可正常播）
        fwTimer = setTimeout(cakeShowCard, 600);
      });
    }

    function cakeOnFlameTap() {
      if (!armed) return;
      armed = false;
      cakeBlowText.classList.add("go");
      cakeSmokes.forEach(function (s) { if (s) s.classList.add("go"); });
      setTimeout(cakePlayFireworks, 800);
    }
    if (cakeFlameTap) cakeFlameTap.addEventListener("click", cakeOnFlameTap);

    function cakeLeave() {
      armed = false;
      cardShown = false;
      if (fwTimer) { clearTimeout(fwTimer); fwTimer = null; }
      if (autoTimer) { clearTimeout(autoTimer); autoTimer = null; }
      if (cakeAutoHint) cakeAutoHint.textContent = "";
      try { cakeFwVideo.pause(); } catch (e) {}
      cakeFinale.classList.remove("on");
      cakeWishCard.classList.remove("on");
      cakeFwWrap.classList.remove("on");
      cakeBlowText.classList.remove("go");
      cakeSmokes.forEach(function (s) { if (s) s.classList.remove("go"); });
      cakeClearSparks();
      if (typeof tl.resume === "function") tl.resume(); else tl.play();
    }

    // 淡入 → 在此暂停，等用户点烛火
    tl.set(".cakeScene", { visibility: "visible" })
      .fromTo(".cakeScene", 0.9, { opacity: 0 }, { opacity: 1 })
      .call(function () { armed = true; tl.pause(); });
    // 「继续」resume 之后从这里继续：淡出 → 隐藏
    tl.to(".cakeScene", 0.7, { opacity: 0 })
      .set(".cakeScene", { visibility: "hidden" });
  }

  // ===== P13 流星幕（吹蜡烛烟花幕之后、结尾之前）=====
  // WebGL 已在页面加载时初始化好，这里只负责淡入/启动/淡出/停止
  tl.set(".meteorScene", { visibility: "visible" })
    .fromTo(".meteorScene", 1.0, { opacity: 0 }, { opacity: 1 })
    .call(function () { if (window.MeteorShow) MeteorShow.start(); })
    .to(".meteorScene", 0.8, { opacity: 0 }, "+=10")   // 停留 10 秒后淡出（总时长 1.0 + 10 + 0.8 = 11.8s）
    .call(function () { if (window.MeteorShow) MeteorShow.stop(); })
    .set(".meteorScene", { visibility: "hidden" });

  tl
    .staggerFrom(".nine p", 1, ideaTextTrans, 1.2)
    .from(".christmas-btn", 0.8, { opacity: 0, y: 10 }, "-=1.4")
    .to(".last-smile", 0.5, { rotation: 90 }, "+=1");

  if (replayBtn) replayBtn.addEventListener("click", function () {
    // 双保险：未播完时即使被触发也不重播
    if (replayBtn.style.pointerEvents === "none") return;
    replayBtn.style.pointerEvents = "none";  // 重播期间再次锁住，避免连环误触
    if (christmasBtn) christmasBtn.style.pointerEvents = "none";
    stopAutoJump();  // 重播会重新走一遍时间轴，先撤掉自动跳转倒计时
    tl.restart();
    if (audio && !isPlaying) togglePlay(true);
  });
};

function togglePlay(play) {
  if (!audio) return;
  isPlaying = play;
  if (play) {
    if (!audio.src) prepareAudio(); // 兜底：若验证阶段没预加载，这里再补上
    const p = audio.play();
    if (p && p.catch) p.catch(function () {});
  } else {
    audio.pause();
  }
  playPauseButton.classList.toggle("playing", play);
}

init();

// 机器人验证：答对才进入开场
(function setupVerify() {
  const gate = document.getElementById("verifyGate");
  const input = document.getElementById("verifyInput");
  const btn = document.getElementById("verifyBtn");
  const err = document.getElementById("verifyError");
  if (!gate || !input || !btn) return;

  function passed() {
    // 去掉所有空白字符再判断，兼容手机输入法可能带入的空格/全角符号
    const v = input.value.replace(/[\s\u3000]/g, "");
    if (v.indexOf("留不住") === -1) return false;
    gate.style.display = "none";
    document.querySelector(".startSign").style.display = "flex";
    err.textContent = "";
    return true;
  }

  function check() {
    if (passed()) return;
    err.textContent = "答案错误";
    input.value = "";
    input.focus();
  }

  let lastTouch = 0;
  // 手机：输入框聚焦时第一次点按钮可能只收键盘、吞掉 click，用 touchend 兜底
  btn.addEventListener("touchend", function (e) {
    lastTouch = Date.now();
    e.preventDefault();
    input.blur();
    check();
  }, { passive: false });
  btn.addEventListener("click", function () {
    if (Date.now() - lastTouch < 800) return; // 触摸已处理，避免重复
    input.blur();
    check();
  });
  input.addEventListener("keydown", function (e) {
    const k = (e.key || "").toLowerCase();
    if (e.keyCode === 13 || k === "enter" || k === "go" || k === "done" || k === "search") {
      e.preventDefault();
      input.blur();
      check();
    }
  });
})();

const playPauseButton = document.getElementById("playPauseButton");
playPauseButton.addEventListener("click", function () {
  if (audio) togglePlay(!isPlaying);
});

// 开场加载页：等配置就绪 + 音乐缓冲完成，再进入验证页
(function setupLoadingGate() {
  const loading = document.getElementById("loadingGate");
  const verify = document.getElementById("verifyGate");
  const bar = document.getElementById("loadingBar");
  const percent = document.getElementById("loadingPercent");
  const text = document.getElementById("loadingText");
  if (!loading) return;

  const MIN_MS = 1600;    // 至少完整走一遍进度，避免一闪而过
  const MAX_MS = 30000;   // 照片等其它资源的等待上限
  const HARD_MAX_MS = 60000;  // 兜底 1 分钟：音乐最多等 60 秒，超时强制放行
  const start = Date.now();
  let progress = 0;
  let configReady = false;
  let audioSettled = false;   // 音乐已就绪 / 失败 / 无音乐
  let audioStarted = false;   // 是否已开始下载音乐
  let imagesSettled = false;  // 所有放映照片已加载 / 失败
  let revealed = false;
  let timer = null;

  function stage(p) {
    if (!configReady) return "正在准备一份惊喜…";
    if (audio && !audioSettled) return "正在下载背景音乐…";
    if (!imagesSettled) return "正在装载照片…";
    if (p < 100) return "快好了…";
    return "准备好了！";
  }

  function paint(p) {
    p = Math.min(100, Math.round(p));
    progress = p;
    if (bar) bar.style.width = p + "%";
    if (percent) percent.textContent = p + "%";
    if (text) text.textContent = stage(p);
  }

  // 配置就绪后，用 fetch 强制把整首音乐下载成 Blob，进度条读真实字节进度
  function beginAudio() {
    audioStarted = true;
    if (!audio) { audioSettled = true; return; }  // 无音乐配置，直接算就绪
    preloadAudioBlob(function (ratio) {
      audioDownloadRatio = ratio;
    }).then(function () {
      audioSettled = true;
    });
  }

  timer = setInterval(function () {
    if (configReady && !audioStarted) beginAudio();

    let ceiling;
    if (audioSettled && imagesSettled) {
      ceiling = 100;
    } else if (audio && !audioSettled) {
      // 音乐还没下载完：30% 起步，按 fetch 真实字节进度映射到 30~90%
      ceiling = 30 + audioDownloadRatio * 60;
    } else if (!imagesSettled) {
      ceiling = 92;  // 音乐好了，照片还在加载，逼近 92% 等照片
    } else {
      ceiling = 25;  // 配置未就绪时慢慢逼近
    }
    const step = (audioSettled && imagesSettled) ? 9 : (Math.random() * 2 + 1);
    paint(Math.min(ceiling, progress + step));

    if (audioSettled && imagesSettled && progress >= 100) {
      clearInterval(timer);
      reveal();
    }
  }, 90);
  paint(0);

  function markConfigReady() {
    configReady = true;
  }

  function reveal() {
    if (revealed) return;
    revealed = true;
    clearInterval(timer);
    paint(100);
    setTimeout(function () {
      loading.classList.add("hide");
      if (verify) verify.style.display = "flex";
      setTimeout(function () {
        if (loading.parentNode) loading.parentNode.removeChild(loading);
      }, 600);
    }, 250);
  }

  function maybeRevealByTimeout() {
    const elapsed = Date.now() - start;
    // 关键：音乐没下载完时绝不放行。否则用户点「开始」时 blob 未就绪，
    // 要么回退在线流被安卓 stall，要么等下载完再播会脱离手势栈被浏览器拒绝（NotAllowedError）。
    // 音乐是通过 preloadAudioBlob 的 then/catch 设置 audioSettled 的，这里不再强制改写它。
    if (elapsed >= HARD_MAX_MS) {
      // 绝对上限（2 分钟）：极端卡死才强制放行，此时静音进场好过永久卡住
      audioSettled = true;
      imagesSettled = true;
      reveal();
    } else if (elapsed >= MAX_MS && audioSettled) {
      // 音乐已就绪，只是照片慢：30 秒后放行
      imagesSettled = true;
      reveal();
    }
  }

  // 配置就绪信号；window.load 兜底；MAX_MS 硬超时
  if (typeof imagesReady !== "undefined") {
    imagesReady.then(function () { imagesSettled = true; });
  } else {
    imagesSettled = true;
  }
  if (typeof appReady !== "undefined") appReady.then(markConfigReady);
  if (document.readyState === "complete") {
    setTimeout(markConfigReady, 100);
  } else {
    window.addEventListener("load", function () { setTimeout(markConfigReady, 100); });
  }
  const timeoutCheck = setInterval(function () {
    maybeRevealByTimeout();
    if (revealed) clearInterval(timeoutCheck);
  }, 200);
})();
