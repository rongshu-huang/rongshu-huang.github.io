/* 果园环境音效模块 —— 纯 Web Audio 合成，零素材文件
 * 用法：
 *   SFX.unlock();                 // 必须在用户手势里调用（浏览器自动播放策略）
 *   SFX.startAmbience();          // 开启环境音
 *   SFX.setLayer('bird', false);  // 单独开关某一层
 *   SFX.play('water');            // 触发一次交互音效
 *   SFX.setVolume(0.7);
 *   SFX.stopAmbience();
 * 依赖：无。兼容 Chrome / Safari / Firefox / Android WebView。
 */
var SFX = (function () {
  var AC = window.AudioContext || window.webkitAudioContext;
  var ctx = null, master = null;
  var vol = 0.7, ambOn = false;
  var bus = {}, layerOn = { wind: true, water: true, bird: true, insect: true, chime: true, music: true };
  var nodes = [], timer = null, st = null;

  /* ---------- 工具 ---------- */
  function mkRand(seed) {
    var s = (seed >>> 0) || 1;
    return function () { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
  }
  function noiseBuf(c, sec, rnd) {
    var n = Math.max(1, Math.floor(c.sampleRate * sec));
    var b = c.createBuffer(1, n, c.sampleRate), d = b.getChannelData(0);
    for (var i = 0; i < n; i++) d[i] = rnd() * 2 - 1;
    return b;
  }
  function ramp(g, t, pts) {
    g.gain.setValueAtTime(pts[0][1], t + pts[0][0]);
    for (var i = 1; i < pts.length; i++) {
      var p = pts[i];
      if (p[2] === 'exp') g.gain.exponentialRampToValueAtTime(Math.max(0.0005, p[1]), t + p[0]);
      else g.gain.linearRampToValueAtTime(p[1], t + p[0]);
    }
  }

  function buildWind(c, dest, t0, rnd) {
    var out = c.createGain(); out.gain.value = 0; out.connect(dest);
    var src = c.createBufferSource(); src.buffer = noiseBuf(c, 8, rnd); src.loop = true;
    var lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 420; lp.Q.value = 0.4;
    var hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 90;
    var am = c.createGain(); am.gain.value = 0.55;
    var l1 = c.createOscillator(); l1.frequency.value = 0.07; var g1 = c.createGain(); g1.gain.value = 0.30;
    var l2 = c.createOscillator(); l2.frequency.value = 0.19; var g2 = c.createGain(); g2.gain.value = 0.16;
    l1.connect(g1); g1.connect(am.gain); l2.connect(g2); g2.connect(am.gain);
    src.connect(lp); lp.connect(hp); hp.connect(am); am.connect(out);
    var s2 = c.createBufferSource(); s2.buffer = noiseBuf(c, 6, rnd); s2.loop = true;
    var bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 3200; bp.Q.value = 0.8;
    var leafG = c.createGain(); leafG.gain.value = 0.05;
    var l3 = c.createOscillator(); l3.frequency.value = 0.11; var g3 = c.createGain(); g3.gain.value = 0.04;
    l3.connect(g3); g3.connect(leafG.gain);
    s2.connect(bp); bp.connect(leafG); leafG.connect(out);
    [src, s2, l1, l2, l3].forEach(function (n) { n.start(t0); });
    ramp(out, t0, [[0, 0], [2.5, 0.42]]);
    return { out: out, nodes: [src, s2, l1, l2, l3] };
  }

  function buildWater(c, dest, t0, rnd) {
    var out = c.createGain(); out.gain.value = 0; out.connect(dest);
    var src = c.createBufferSource(); src.buffer = noiseBuf(c, 5, rnd); src.loop = true;
    var bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1400; bp.Q.value = 0.6;
    var bp2 = c.createBiquadFilter(); bp2.type = 'bandpass'; bp2.frequency.value = 2600; bp2.Q.value = 1.2;
    var hi = c.createGain(); hi.gain.value = 0.45;
    var am = c.createGain(); am.gain.value = 0.6;
    var l1 = c.createOscillator(); l1.frequency.value = 0.23; var g1 = c.createGain(); g1.gain.value = 0.12;
    l1.connect(g1); g1.connect(am.gain);
    src.connect(bp); bp.connect(am); src.connect(bp2); bp2.connect(hi); hi.connect(am);
    am.connect(out);
    [src, l1].forEach(function (n) { n.start(t0); });
    ramp(out, t0, [[0, 0], [2.0, 0.11]]);
    return { out: out, nodes: [src, l1] };
  }

  function bubble(c, dest, t, rnd, peak) {
    var o = c.createOscillator(), g = c.createGain();
    var f0 = 500 + rnd() * 700;
    o.type = 'sine';
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f0 * (1.6 + rnd() * 0.8), t + 0.07);
    ramp(g, t, [[0, 0], [0.008, peak || (0.03 + rnd() * 0.025)], [0.09, 0.0008, 'exp']]);
    o.connect(g); g.connect(dest); o.start(t); o.stop(t + 0.12);
  }

  function chirp(c, dest, t, rnd) {
    var n = 2 + Math.floor(rnd() * 4);
    var base = 2200 + rnd() * 1800;
    var out = dest;
    if (c.createStereoPanner) {
      var p = c.createStereoPanner(); p.pan.value = rnd() * 1.6 - 0.8; p.connect(dest); out = p;
    }
    for (var i = 0; i < n; i++) {
      var tt = t + i * (0.09 + rnd() * 0.07);
      var o = c.createOscillator(), g = c.createGain();
      var f0 = base * (0.9 + rnd() * 0.25);
      o.type = 'sine';
      o.frequency.setValueAtTime(f0, tt);
      o.frequency.exponentialRampToValueAtTime(f0 * (0.75 + rnd() * 0.6), tt + 0.06 + rnd() * 0.05);
      ramp(g, tt, [[0, 0], [0.01, 0.07 + rnd() * 0.04], [0.07 + rnd() * 0.06, 0.0008, 'exp']]);
      o.connect(g); g.connect(out); o.start(tt); o.stop(tt + 0.18);
    }
  }

  function insect(c, dest, t0, dur, rnd) {
    var o = c.createOscillator(); o.type = 'sine'; o.frequency.value = 4300 + rnd() * 900;
    var am = c.createGain(); am.gain.value = 0;
    var l = c.createOscillator(); l.type = 'square'; l.frequency.value = 28 + rnd() * 14;
    var lg = c.createGain(); lg.gain.value = 0.06;
    var g = c.createGain(); g.gain.value = 0;
    l.connect(lg); lg.connect(am.gain);
    o.connect(am); am.connect(g); g.connect(dest);
    ramp(g, t0, [[0, 0], [0.3, 1], [dur - 0.4, 1], [dur, 0]]);
    o.start(t0); l.start(t0); o.stop(t0 + dur + 0.05); l.stop(t0 + dur + 0.05);
  }

  function chime(c, dest, t, rnd) {
    var notes = [1318.5, 1568, 1760, 1975.5, 2093, 2637];
    var f = notes[Math.floor(rnd() * notes.length)];
    [1, 2.76, 5.4].forEach(function (m, i) {
      var o = c.createOscillator(), g = c.createGain();
      o.type = 'sine'; o.frequency.value = f * m;
      ramp(g, t, [[0, 0], [0.004, 0.045 / (i + 1)], [1.6 / (i + 1), 0.0005, 'exp']]);
      o.connect(g); g.connect(dest); o.start(t); o.stop(t + 1.8);
    });
  }

  var SCALE = [293.66, 329.63, 369.99, 440.00, 493.88, 587.33, 659.25, 739.99, 880.00];
  var STEP = 60 / 112 / 2;
  var MOTIFS = [
    [5, 4, 5, 6, 5, 4, 3, 4],
    [5, 6, 7, 6, 5, 4, 3, -1],
    [3, 4, 5, 4, 3, 2, 3, -1],
    [7, 6, 5, 6, 5, 4, 5, -1],
    [5, 4, 3, 4, 5, 6, 5, 4],
    [8, 7, 6, 5, 6, 5, 4, -1]
  ];

  function pluck(c, dest, t, f, vol, len) {
    var o = c.createOscillator(), g = c.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(f * 1.035, t);
    o.frequency.exponentialRampToValueAtTime(f, t + 0.045);
    var o2 = c.createOscillator(), g2 = c.createGain();
    o2.type = 'sine'; o2.frequency.setValueAtTime(f * 2, t);
    g2.gain.setValueAtTime(vol * 0.35, t);
    g2.gain.exponentialRampToValueAtTime(0.0005, t + len * 0.5);
    ramp(g, t, [[0, 0], [0.006, vol], [len, 0.0006, 'exp']]);
    o.connect(g); o2.connect(g2); g2.connect(g); g.connect(dest);
    o.start(t); o2.start(t); o.stop(t + len + 0.05); o2.stop(t + len + 0.05);
  }
  function tick(c, dest, t, vol) {
    var o = c.createOscillator(), g = c.createGain();
    o.type = 'sine';
    o.frequency.setValueAtTime(880, t); o.frequency.exponentialRampToValueAtTime(620, t + 0.03);
    ramp(g, t, [[0, 0], [0.003, vol], [0.07, 0.0006, 'exp']]);
    o.connect(g); g.connect(dest); o.start(t); o.stop(t + 0.09);
  }
  function musicBar(c, dest, t, rnd, bar) {
    var m = MOTIFS[bar % MOTIFS.length];
    var last = bar % 4 === 3;
    for (var i = 0; i < 8; i++) {
      var tt = t + i * STEP;
      var idx = m[i];
      if (i === 0) pluck(c, dest, tt, SCALE[0] / 2, 0.085, 0.9);
      if (idx >= 0) {
        if (last && i === 6) idx = 5;
        pluck(c, dest, tt, SCALE[idx], 0.075 + (i % 2 === 0 ? 0.012 : 0), STEP * 2.6);
      }
      if (i === 2 || i === 6) tick(c, dest, tt, 0.03);
    }
  }

  function schedule(c, dests, t0, until, state, rnd, only) {
    if (!only || only === 'bird') { while (state.bird < until) { chirp(c, dests.bird, state.bird, rnd); state.bird += 2.5 + rnd() * 6; } }
    if (!only || only === 'chime') { while (state.chime < until) { chime(c, dests.chime, state.chime, rnd); state.chime += 5 + rnd() * 11; } }
    if (!only || only === 'water') { while (state.bub < until) { bubble(c, dests.water, state.bub, rnd); state.bub += 0.25 + rnd() * 1.1; } }
    if (!only || only === 'insect') {
      while (state.ins < until) {
        var d = 1.5 + rnd() * 2.5;
        insect(c, dests.insect, state.ins, d, rnd);
        state.ins += d + 2 + rnd() * 7;
      }
    }
    if (!only || only === 'music') {
      while (state.mus < until) { musicBar(c, dests.music, state.mus, rnd, state.bar); state.mus += STEP * 8; state.bar++; }
    }
  }
  function newState(t0) { return { bird: t0 + 1.2, chime: t0 + 3.5, bub: t0 + 0.3, ins: t0 + 2.0, mus: t0 + 0.6, bar: 0 }; }

  function buildAmbience(c, dest, t0, until, seed, only) {
    var rnd = mkRand(seed || (Date.now() & 0xffffff));
    var d = { wind: c.createGain(), water: c.createGain(), bird: c.createGain(), insect: c.createGain(), chime: c.createGain(), music: c.createGain() };
    var built = [];
    Object.keys(d).forEach(function (k) { d[k].gain.value = 1; d[k].connect(dest); });
    if (!only || only === 'wind') built.push(buildWind(c, d.wind, t0, rnd));
    if (!only || only === 'water') built.push(buildWater(c, d.water, t0, rnd));
    var state = newState(t0);
    schedule(c, { bird: d.bird, chime: d.chime, water: d.water, insect: d.insect, music: d.music }, t0, until, state, rnd, only);
    return { buses: d, layers: built, state: state };
  }

  var SFXS = {
    click: function (c, d, t, rnd) {
      var o = c.createOscillator(), g = c.createGain();
      o.type = 'triangle';
      o.frequency.setValueAtTime(700, t); o.frequency.exponentialRampToValueAtTime(420, t + 0.04);
      ramp(g, t, [[0, 0], [0.002, 0.18], [0.07, 0.0008, 'exp']]);
      o.connect(g); g.connect(d); o.start(t); o.stop(t + 0.09);
    },
    water: function (c, d, t, rnd) {
      /* ① 水柱：窄带噪声由低扫到高再回落，像水壶倒下来那一下 */
      var s = c.createBufferSource(); s.buffer = noiseBuf(c, 1.4, rnd);
      var bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 1.1;
      bp.frequency.setValueAtTime(620, t);
      bp.frequency.exponentialRampToValueAtTime(1500, t + 0.55);
      bp.frequency.exponentialRampToValueAtTime(900, t + 1.2);
      var lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 3200;
      var g = c.createGain();
      ramp(g, t, [[0, 0], [0.06, 0.19], [0.55, 0.17], [1.05, 0.10], [1.4, 0.0008, 'exp']]);
      s.connect(bp); bp.connect(lp); lp.connect(g); g.connect(d); s.start(t); s.stop(t + 1.4);
      /* ② 水珠打在叶子和土上：几颗短促的"嘀" */
      for (var i = 0; i < 7; i++) bubble(c, d, t + 0.08 + i * 0.13 + rnd() * 0.04, rnd, 0.075);
      /* ③ 渗进土里：低频噪声尾巴，收得干净，别拖成一片嘶声 */
      var s2 = c.createBufferSource(); s2.buffer = noiseBuf(c, 0.7, rnd);
      var lp2 = c.createBiquadFilter(); lp2.type = 'lowpass';
      lp2.frequency.setValueAtTime(520, t); lp2.frequency.exponentialRampToValueAtTime(240, t + 0.6);
      var g2 = c.createGain(); ramp(g2, t, [[0.15, 0], [0.35, 0.12], [0.9, 0.0008, 'exp']]);
      s2.connect(lp2); lp2.connect(g2); g2.connect(d); s2.start(t); s2.stop(t + 1.0);
    },
    pick: function (c, d, t, rnd) {
      /* 果柄"啪"地断开：8ms 高频噪声，先给一个物理感 */
      var sn = c.createBufferSource(); sn.buffer = noiseBuf(c, 0.06, rnd);
      var bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 2600; bp.Q.value = 1.4;
      var gs = c.createGain(); ramp(gs, t, [[0, 0], [0.004, 0.13], [0.055, 0.0008, 'exp']]);
      sn.connect(bp); bp.connect(gs); gs.connect(d); sn.start(t); sn.stop(t + 0.07);
      /* 果子离枝的两声上行铃音 */
      [1, 2, 3.01].forEach(function (m, i) {
        var o = c.createOscillator(), g = c.createGain();
        o.type = 'sine';
        o.frequency.setValueAtTime(880 * m * 1.02, t + 0.02); o.frequency.exponentialRampToValueAtTime(880 * m, t + 0.07);
        ramp(g, t + 0.02, [[0, 0], [0.004, 0.16 / (i + 1)], [0.45 / (i + 1), 0.0006, 'exp']]);
        o.connect(g); g.connect(d); o.start(t + 0.02); o.stop(t + 0.52);
      });
      var s = c.createBufferSource(); s.buffer = noiseBuf(c, 0.25, rnd);
      var hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 3500;
      var g2 = c.createGain(); ramp(g2, t + 0.02, [[0, 0], [0.02, 0.06], [0.22, 0.001, 'exp']]);
      s.connect(hp); hp.connect(g2); g2.connect(d); s.start(t + 0.02); s.stop(t + 0.28);
    },
    checkin: function (c, d, t, rnd) {
      [0, 0.16].forEach(function (dt, i) {
        var o = c.createOscillator(), g = c.createGain();
        o.type = 'sine';
        o.frequency.setValueAtTime(620 + i * 180, t + dt);
        o.frequency.exponentialRampToValueAtTime(480 + i * 180, t + dt + 0.09);
        ramp(g, t + dt, [[0, 0], [0.003, 0.3], [0.16, 0.0008, 'exp']]);
        o.connect(g); g.connect(d); o.start(t + dt); o.stop(t + dt + 0.2);
      });
    },
    levelup: function (c, d, t, rnd) {
      /* 低音铺底：一级一级升上去时给个"长高"的支撑，不然只有叮叮当当很飘 */
      [130.81, 196.0].forEach(function (f, i) {
        var o = c.createOscillator(), g = c.createGain();
        o.type = 'sine'; o.frequency.value = f;
        ramp(g, t, [[0, 0], [0.18, 0.075 / (i + 1)], [1.35, 0.0006, 'exp']]);
        o.connect(g); g.connect(d); o.start(t); o.stop(t + 1.4);
      });
      [523.25, 587.33, 659.25, 783.99, 880, 1046.5].forEach(function (f, i) {
        var tt = t + i * 0.085;
        [1, 2].forEach(function (m, j) {
          var o = c.createOscillator(), g = c.createGain();
          o.type = 'sine'; o.frequency.value = f * m;
          ramp(g, tt, [[0, 0], [0.005, 0.14 / (j + 1)], [0.6 / (j + 1), 0.0006, 'exp']]);
          o.connect(g); g.connect(d); o.start(tt); o.stop(tt + 0.7);
        });
      });
      /* 收尾的高音泛音：像新叶"唰"地展开 */
      [1568, 2093].forEach(function (f, i) {
        var o = c.createOscillator(), g = c.createGain();
        o.type = 'sine'; o.frequency.value = f;
        ramp(g, t + 0.42, [[0, 0], [0.05, 0.035 / (i + 1)], [0.95, 0.0005, 'exp']]);
        o.connect(g); g.connect(d); o.start(t + 0.42); o.stop(t + 1.4);
      });
    },
    fill: function (c, d, t, rnd) {
      /* 石盆舀水：① 入水那一下 —— 宽带噪声砸进盆里，低频收得快 */
      var s1 = c.createBufferSource(); s1.buffer = noiseBuf(c, 0.5, rnd);
      var lp1 = c.createBiquadFilter(); lp1.type = 'lowpass';
      lp1.frequency.setValueAtTime(2100, t); lp1.frequency.exponentialRampToValueAtTime(460, t + 0.34);
      var g1 = c.createGain(); ramp(g1, t, [[0, 0], [0.012, 0.42], [0.12, 0.30], [0.42, 0.0008, 'exp']]);
      s1.connect(lp1); lp1.connect(g1); g1.connect(d); s1.start(t); s1.stop(t + 0.5);
      /* ② 水位往上爬：窄带噪声 520→1250Hz 上扫，石盆里那种闷闷的共鸣 */
      var s2 = c.createBufferSource(); s2.buffer = noiseBuf(c, 1.35, rnd);
      var bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 1.5;
      bp.frequency.setValueAtTime(520, t + 0.05);
      bp.frequency.exponentialRampToValueAtTime(1250, t + 0.92);
      var g2 = c.createGain(); ramp(g2, t, [[0, 0], [0.10, 0.26], [0.85, 0.17], [1.35, 0.0008, 'exp']]);
      s2.connect(bp); bp.connect(g2); g2.connect(d); s2.start(t); s2.stop(t + 1.38);
      /* ③ 盆壁：一声低音，随水位升高往下滑，给个"盆"的体积 */
      var o = c.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(196, t + 0.05); o.frequency.exponentialRampToValueAtTime(146, t + 1.05);
      var g3 = c.createGain(); ramp(g3, t + 0.05, [[0, 0], [0.09, 0.11], [0.95, 0.0006, 'exp']]);
      o.connect(g3); g3.connect(d); o.start(t + 0.05); o.stop(t + 1.1);
      /* ④ 几颗水珠打在水面上 */
      for (var i = 0; i < 4; i++) bubble(c, d, t + 0.2 + i * 0.17 + rnd() * 0.05, rnd, 0.085);
      /* ⑤ 收尾：水面晃两下的轻响，别拖成嘶声 */
      var s3 = c.createBufferSource(); s3.buffer = noiseBuf(c, 0.85, rnd);
      var lp3 = c.createBiquadFilter(); lp3.type = 'lowpass'; lp3.frequency.value = 680;
      var g4 = c.createGain(); ramp(g4, t + 0.55, [[0, 0], [0.18, 0.13], [0.85, 0.0006, 'exp']]);
      s3.connect(lp3); lp3.connect(g4); g4.connect(d); s3.start(t + 0.55); s3.stop(t + 1.42);
    },
    coin: function (c, d, t, rnd) {
      [1318.5, 1760, 2637].forEach(function (f, i) {
        var tt = t + i * 0.07;
        var o = c.createOscillator(), g = c.createGain();
        o.type = 'sine'; o.frequency.value = f;
        ramp(g, tt, [[0, 0], [0.003, 0.12 / (1 + i * 0.45)], [0.22, 0.0006, 'exp']]);
        o.connect(g); g.connect(d); o.start(tt); o.stop(tt + 0.25);
      });
    }
  };
  var SFX_DUR = { click: 0.12, water: 1.45, fill: 1.42, pick: 0.6, checkin: 0.45, levelup: 1.45, coin: 0.35 };

  function ensure() {
    if (ctx || !AC) return !!ctx;
    try { ctx = new AC(); } catch (e) { return false; }
    master = ctx.createGain(); master.gain.value = vol;
    var comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 4; comp.attack.value = 0.005; comp.release.value = 0.2;
    master.connect(comp); comp.connect(ctx.destination);
    ['wind', 'water', 'bird', 'insect', 'chime', 'music', 'sfx'].forEach(function (k) {
      bus[k] = ctx.createGain(); bus[k].gain.value = 1; bus[k].connect(master);
    });
    return true;
  }
  function unlock() {
    if (!ensure()) return false;
    if (ctx.state === 'suspended') { ctx.resume(); }
    return true;
  }
  function startAmbience() {
    if (!ensure() || ambOn) return;
    var t0 = ctx.currentTime + 0.05;
    var built = buildAmbience(ctx, master, t0, t0 + 2.5, Date.now() & 0xffffff);
    Object.keys(built.buses).forEach(function (k) { built.buses[k].disconnect(); built.buses[k].connect(bus[k]); });
    nodes = built.layers;
    st = newState(t0);
    timer = setInterval(function () {
      if (!ctx || !st) return;
      var now = ctx.currentTime;
      if (st.bird < now) st.bird = now + 0.5;
      if (st.chime < now) st.chime = now + 1.0;
      if (st.bub < now) st.bub = now + 0.2;
      if (st.ins < now) st.ins = now + 0.8;
      if (st.mus < now) st.mus = now + 0.1;
      schedule(ctx, { bird: bus.bird, chime: bus.chime, water: bus.water, insect: bus.insect, music: bus.music }, now, now + 2.5, st, Math.random);
    }, 800);
    ambOn = true;
    applyLayers();
  }
  function stopAmbience() {
    if (!ambOn) return;
    clearInterval(timer); timer = null;
    var t = ctx.currentTime;
    Object.keys(bus).forEach(function (k) {
      if (k === 'sfx') return;
      bus[k].gain.cancelScheduledValues(t);
      bus[k].gain.setValueAtTime(bus[k].gain.value, t);
      bus[k].gain.linearRampToValueAtTime(0, t + 0.6);
    });
    var toStop = nodes;
    setTimeout(function () {
      toStop.forEach(function (L) {
        try { L.out.disconnect(); } catch (e) {}
        L.nodes.forEach(function (n) { try { n.stop(); } catch (e) {} });
      });
    }, 800);
    nodes = []; st = null; ambOn = false;
  }
  function applyLayers() {
    if (!ctx) return;
    Object.keys(layerOn).forEach(function (k) {
      if (!bus[k]) return;
      var t = ctx.currentTime;
      bus[k].gain.cancelScheduledValues(t);
      bus[k].gain.setTargetAtTime(layerOn[k] ? 1 : 0, t, 0.25);
    });
  }
  function setLayer(k, on) { if (k in layerOn) { layerOn[k] = !!on; applyLayers(); } }
  function setVolume(v) {
    vol = Math.max(0, Math.min(1, +v));
    if (master) master.gain.setTargetAtTime(vol, ctx.currentTime, 0.05);
  }
  /* 连点去重：同一音效 50~350ms 内不重复触发，避免几十个振荡器叠成噪音 */
  var GAP = { click: 0.05, water: 0.35, pick: 0.12, coin: 0.12, checkin: 0.25, levelup: 0.6 };
  var lastAt = {};
  function play(name) {
    if (!ensure() || !SFXS[name]) return;
    var now = ctx.currentTime;
    if (now - (lastAt[name] || -9) < (GAP[name] || 0.06)) return;
    lastAt[name] = now;
    // Android WebView / iOS：resume() 是异步的，等它真的 running 再排音，
    // 否则第一次点击那声会被吞掉（一直是"点了没声"的老问题）。
    if (ctx.state === 'suspended') {
      var p = ctx.resume();
      if (p && typeof p.then === 'function') {
        p.then(function () { SFXS[name](ctx, bus.sfx, ctx.currentTime + 0.02, Math.random); }).catch(function () {});
        return;
      }
    }
    SFXS[name](ctx, bus.sfx, now + 0.02, Math.random);
  }

  function renderOffline(kind, name, sec, seed) {
    var sr = 48000;
    var oc = new OfflineAudioContext(2, Math.ceil(sr * sec), sr);
    var m = oc.createGain(); m.gain.value = 0.7; m.connect(oc.destination);
    if (kind === 'amb') buildAmbience(oc, m, 0, sec, seed || 12345);
    else if (kind === 'layer') buildAmbience(oc, m, 0, sec, seed || 12345, name);
    else SFXS[name](oc, m, 0.01, mkRand(seed || 777));
    return oc.startRendering().then(function (buf) {
      var pk = 0, sq = 0, n = 0;
      for (var ch = 0; ch < buf.numberOfChannels; ch++) {
        var d = buf.getChannelData(ch);
        for (var i = 0; i < d.length; i++) { var a = Math.abs(d[i]); if (a > pk) pk = a; sq += d[i] * d[i]; n++; }
      }
      return { peak: +pk.toFixed(4), rms: +Math.sqrt(sq / n).toFixed(5), dur: +buf.duration.toFixed(2) };
    });
  }
  function renderBuffer(kind, name, sec, seed) {
    var sr = 48000;
    var oc = new OfflineAudioContext(1, Math.ceil(sr * sec), sr);
    var m = oc.createGain(); m.gain.value = 0.7; m.connect(oc.destination);
    if (kind === 'amb') buildAmbience(oc, m, 0, sec, seed || 12345);
    else if (kind === 'layer') buildAmbience(oc, m, 0, sec, seed || 12345, name);
    else SFXS[name](oc, m, 0.01, mkRand(seed || 777));
    return oc.startRendering();
  }

  return {
    unlock: unlock, startAmbience: startAmbience, stopAmbience: stopAmbience,
    setLayer: setLayer, setVolume: setVolume, play: play, renderOffline: renderOffline, renderBuffer: renderBuffer,
    get ambienceOn() { return ambOn; },
    LAYERS: ['wind', 'water', 'bird', 'insect', 'chime', 'music'],
    SFXS: Object.keys(SFXS), SFX_DUR: SFX_DUR
  };
})();
if (typeof module !== 'undefined') module.exports = SFX;
