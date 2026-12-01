/* 第一关：荷塘节拍
   规则：青蛙每拍（1 秒）往右或往上跳一格。目标格必须是荷叶：
        空水面按 L 长荷叶 / 荷花按 X 压成荷叶 / 已经是荷叶就不用按。
   判定：按键只在一拍的 ±200ms 内有效，错过窗口就落水。 */
(function () {
  'use strict';

  /* ---------- 棋盘（画布坐标 = 背景图原生 1536x1024） ---------- */
  var W = 1536, H = 1024;
  var G = { OX: 225, OY: 40, CW: 112, CH: 119, COLS: 10, ROWS: 8 };

  var BEAT = 1.0;        // 60 BPM
  var WIN = 0.20;        // 判定窗口 ±200ms
  var PERFECT = 0.07;
  var GOOD = 0.13;
  var COUNT_IN = 2;      // 两拍预备
  var MAX_LIVES = 3;

  // 起点左下 (0,7) → 终点右上 (8,0)，只往上/往右走，不回头
  var ROUTE = [
    [0, 7], [1, 7], [1, 6], [2, 6], [2, 5], [3, 5], [3, 4], [4, 4],
    [4, 3], [5, 3], [5, 2], [6, 2], [7, 2], [7, 1], [8, 1], [8, 0]
  ];
  // 初始荷叶（前两跳已经铺好，不用操作）
  var LEAVES = [[1, 7], [1, 6], [2, 6], [4, 5], [1, 4], [3, 2], [7, 1], [5, 0], [3, 0]];
  var FLOWERS = [[3, 7], [3, 4], [1, 3], [4, 3], [6, 2]];
  // 亭子 / 树 / 桥：水里也站不住，不参与游戏
  var BLOCKED = [[0, 0], [1, 0], [2, 0], [9, 0], [0, 1], [1, 1], [2, 1], [0, 2], [1, 2],
    [0, 3], [6, 3], [7, 3], [8, 3], [0, 4], [5, 4], [6, 4], [7, 4], [8, 4],
    [0, 5], [6, 5], [7, 5], [8, 5], [0, 6], [5, 6], [6, 6], [7, 6], [8, 6],
    [6, 7], [7, 7]];

  var TOTAL = ROUTE.length - 1;

  /* ---------- DOM ---------- */
  var canvas = document.getElementById('board');
  var ctx = canvas.getContext('2d');
  var stage = document.getElementById('stage');
  var toastLayer = document.getElementById('toasts');
  var overlayStart = document.getElementById('overlayStart');
  var overlayEnd = document.getElementById('overlayEnd');
  var endKicker = document.getElementById('endKicker');
  var endTitle = document.getElementById('endTitle');
  var endText = document.getElementById('endText');
  var endStats = document.getElementById('endStats');
  var endActions = document.getElementById('endActions');
  var beatEl = document.getElementById('beatCount');
  var accEl = document.getElementById('accuracy');
  var rankEl = document.getElementById('rankText');
  var hearts = [].slice.call(document.querySelectorAll('.heart'));
  var soundBtn = document.getElementById('soundBtn');
  var btnL = document.getElementById('btnL');
  var btnX = document.getElementById('btnX');
  var startBtn = document.getElementById('startGame');

  /* ---------- 图片 ---------- */
  var IMG = {};
  var NAMES = ['lake', 'leaf_calm', 'leaf_sway', 'flower_calm', 'flower_sway', 'frog_sit', 'frog_puff'];
  var SRC = {
    lake: 'assets/lake-bg.png',
    leaf_calm: 'assets/sprites/lotus_leaf_calm.png',
    leaf_sway: 'assets/sprites/lotus_leaf_sway.png',
    flower_calm: 'assets/sprites/lotus_flower_calm.png',
    flower_sway: 'assets/sprites/lotus_flower_sway.png',
    frog_sit: 'assets/sprites/frog_sit.png',
    frog_puff: 'assets/sprites/frog_puff.png'
  };
  var pending = NAMES.length;
  var ready = false;
  NAMES.forEach(function (n) {
    var im = new Image();
    im.onload = im.onerror = function () { if (--pending === 0) ready = true; };
    im.src = SRC[n];
    IMG[n] = im;
  });

  /* ---------- 时钟 ---------- */
  var clock = {
    audio: false, t0: 0, started: false,
    start: function () {
      this.started = true;
      var ok = false;
      try { ok = GameAudio.start(COUNT_IN); } catch (e) { ok = false; }
      this.audio = !!ok;
      this.t0 = performance.now();
    },
    now: function () {
      if (this.audio) return GameAudio.now();
      return (performance.now() - this.t0) / 1000 - COUNT_IN * BEAT;
    },
    stop: function () {
      this.started = false;
      try { GameAudio.stop(); } catch (e) {}
    }
  };

  /* ---------- 状态 ---------- */
  var S = null;
  function key(c, r) { return c + ',' + r; }
  function endCell() { return ROUTE[ROUTE.length - 1]; }
  function isEnd(c, r) { var e = endCell(); return c === e[0] && r === e[1]; }

  function buildState() {
    var cells = {};
    for (var r = 0; r < G.ROWS; r++) {
      for (var c = 0; c < G.COLS; c++) cells[key(c, r)] = 'water';
    }
    BLOCKED.forEach(function (p) { cells[key(p[0], p[1])] = 'blocked'; });
    LEAVES.forEach(function (p) { cells[key(p[0], p[1])] = 'leaf'; });
    FLOWERS.forEach(function (p) { cells[key(p[0], p[1])] = 'flower'; });
    return {
      cells: cells,
      routeIdx: 0,
      frog: { c: ROUTE[0][0], r: ROUTE[0][1] },
      lives: MAX_LIVES,
      phase: 'ready',
      attempts: 0,
      judged: 0,
      correct: 0,
      mistakes: 0,
      perfect: 0,
      good: 0,
      ok: 0,
      jump: null,
      splash: null,
      flash: null,
      hintAt: 0,
      startedAt: 0,
      finishedAt: 0
    };
  }

  function target() {
    if (!S || S.routeIdx >= ROUTE.length - 1) return null;
    return ROUTE[S.routeIdx + 1];
  }
  function targetType() {
    var t = target();
    if (!t) return null;
    if (isEnd(t[0], t[1])) return 'end';
    return S.cells[key(t[0], t[1])];
  }
  function attemptTime() { return S.attempts * BEAT; }

  function center(c, r) {
    return { x: G.OX + c * G.CW + G.CW / 2, y: G.OY + r * G.CH + G.CH / 2 };
  }

  /* ---------- 画 ---------- */
  function drawSprite(name, cx, cy, dy) {
    var im = IMG[name];
    if (!im || !im.complete) return;
    ctx.drawImage(im, Math.round(cx - 48), Math.round(cy - 48 + (dy || 0)), 96, 96);
  }

  function render(t) {
    if (!ready && pending > 0) return;
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, W, H);
    if (IMG.lake.complete) ctx.drawImage(IMG.lake, 0, 0, W, H);
    else { ctx.fillStyle = '#1d5f9e'; ctx.fillRect(0, 0, W, H); }

    var nowMs = performance.now();
    var phase = (t !== null) ? (((t % BEAT) + BEAT) % BEAT) / BEAT : (nowMs / 1000) % 1;
    var sway = phase < 0.5 ? 'calm' : 'sway';

    for (var r = 0; r < G.ROWS; r++) {
      for (var c = 0; c < G.COLS; c++) {
        var type = S ? S.cells[key(c, r)] : 'water';
        var p = center(c, r);
        if (type === 'leaf') drawSprite('leaf_' + sway, p.x, p.y, 2);
        else if (type === 'flower') drawSprite('flower_' + sway, p.x, p.y, 0);
      }
    }

    var e = endCell();
    var ep = center(e[0], e[1]);
    drawEnd(ep.x, ep.y, nowMs);

    var fp = frogPos(nowMs);
    var mouth = phase < 0.5 ? 'frog_puff' : 'frog_sit';
    drawSprite(mouth, fp.x, fp.y, -6);

    if (S && (S.phase === 'running' || S.phase === 'ready')) {
      var tg = target();
      if (tg) {
        var tp = center(tg[0], tg[1]);
        drawTarget(tp.x, tp.y);
        if (t !== null) drawBeatRing(fp.x, fp.y, t);
      }
    }

    if (S && S.splash) {
      var el = (nowMs - S.splash.at) / 1000;
      if (el > 0.7) S.splash = null;
      else drawSplash(center(S.splash.c, S.splash.r), el);
    }

    if (S && S.flash) {
      var age = (nowMs - S.flash.at) / 1000;
      if (age > 0.8) S.flash = null;
      else drawFlash(fp.x, fp.y - 60 - age * 36, S.flash.text, S.flash.color, 1 - age / 0.8);
    }
  }

  function drawEnd(cx, cy, nowMs) {
    var pulse = 1 + Math.sin(nowMs / 260) * 0.06;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(pulse, pulse);
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.ellipse(0, 10, 54, 38, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#f7f4e9';
    ctx.beginPath(); ctx.ellipse(0, 12, 46, 30, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#e4e0d1';
    ctx.beginPath(); ctx.ellipse(0, 16, 38, 22, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#4a3a28';
    ctx.fillRect(-2, -58, 5, 62);
    ctx.fillStyle = '#c8322c';
    ctx.beginPath();
    ctx.moveTo(3, -58); ctx.lineTo(42, -44); ctx.lineTo(3, -28);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#e05a4e';
    ctx.fillRect(6, -54, 20, 5);
    ctx.restore();
  }

  function drawTarget(cx, cy) {
    var w = G.CW * 0.48, h = G.CH * 0.4, l = 16;
    ctx.strokeStyle = 'rgba(255,255,255,0.92)';
    ctx.lineWidth = 4;
    [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(function (d) {
      ctx.beginPath();
      ctx.moveTo(cx + d[0] * w, cy + d[1] * (h - l));
      ctx.lineTo(cx + d[0] * w, cy + d[1] * h);
      ctx.lineTo(cx + d[0] * (w - l), cy + d[1] * h);
      ctx.stroke();
    });
  }

  function drawBeatRing(cx, cy, t) {
    var remain = attemptTime() - t;
    if (remain > 0.55 || remain < -0.12) return;
    var k = Math.max(0, Math.min(1, remain / 0.55));
    var radius = 44 + 34 * k;
    ctx.strokeStyle = 'rgba(255,255,255,' + (0.22 + 0.55 * (1 - k)).toFixed(2) + ')';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(cx, cy - 4, radius, 0, Math.PI * 2);
    ctx.stroke();
  }

  function drawSplash(p, el) {
    var k = Math.min(1, el / 0.55);
    ctx.strokeStyle = 'rgba(255,255,255,' + (1 - k).toFixed(2) + ')';
    ctx.lineWidth = 5;
    for (var i = 0; i < 3; i++) {
      ctx.beginPath();
      ctx.ellipse(p.x, p.y + 12, 18 + i * 16 + k * 42, 9 + i * 8 + k * 20, 0, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  function drawFlash(x, y, text, color, alpha) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, alpha);
    ctx.font = 'bold 34px "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.lineWidth = 6;
    ctx.strokeStyle = 'rgba(20,32,46,0.55)';
    ctx.strokeText(text, x, y);
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
    ctx.restore();
  }

  function frogPos(nowMs) {
    if (S && S.jump) {
      var dur = 200;
      var k = (nowMs - S.jump.at) / dur;
      if (k >= 1) { S.jump = null; }
      else {
        var a = center(S.jump.from.c, S.jump.from.r);
        var b = center(S.jump.to.c, S.jump.to.r);
        var e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
        return {
          x: a.x + (b.x - a.x) * e,
          y: a.y + (b.y - a.y) * e - Math.sin(Math.PI * k) * 26
        };
      }
    }
    return S ? center(S.frog.c, S.frog.r) : center(ROUTE[0][0], ROUTE[0][1]);
  }

  /* ---------- 判定 ---------- */
  function gradeOf(dt) {
    var a = Math.abs(dt);
    if (a <= PERFECT) return { text: 'PERFECT', cls: 'perfect', color: '#ffe9a8' };
    if (a <= GOOD) return { text: 'GOOD', cls: 'good', color: '#bff3cf' };
    return { text: 'OK', cls: 'ok', color: '#ffffff' };
  }

  function flash(text, color) { S.flash = { text: text, color: color, at: performance.now() }; }

  function jumpTo(cell, grade) {
    S.jump = { from: { c: S.frog.c, r: S.frog.r }, to: { c: cell[0], r: cell[1] }, at: performance.now() };
    S.frog = { c: cell[0], r: cell[1] };
    S.routeIdx++;
    S.attempts++;
    S.judged++;
    S.correct++;
    if (grade) {
      flash(grade.text, grade.color);
      if (grade.cls === 'perfect') S.perfect++;
      else if (grade.cls === 'good') S.good++;
      else S.ok++;
    }
    if (S.routeIdx >= ROUTE.length - 1) win();
  }

  function hazard(reason, cell) {
    S.lives--;
    S.mistakes++;
    S.judged++;
    S.attempts++;
    S.splash = { c: cell[0], r: cell[1], at: performance.now() };
    try { GameAudio.splash(); } catch (e) {}
    flash(reason, '#ffd7d7');
    shake();
    updateHearts();
    if (S.lives <= 0) lose();
  }

  function win() {
    S.phase = 'win';
    clock.stop();
    S.finishedAt = clock.now();
    try { GameAudio.win(); } catch (e) {}
    setTimeout(function () { showEnd('win'); }, 800);
  }

  function lose() {
    S.phase = 'fail';
    clock.stop();
    S.finishedAt = clock.now();
    try { GameAudio.lose(); } catch (e) {}
    setTimeout(function () { showEnd('fail'); }, 700);
  }

  /* ---------- 输入 ---------- */
  function press(kind) {
    if (!S || S.phase !== 'running') return;
    var t = clock.now();
    var Ta = attemptTime();
    var dt = t - Ta;

    if (Math.abs(dt) > WIN) {
      var nowMs = performance.now();
      if (nowMs - S.hintAt > 500) {
        S.hintAt = nowMs;
        toast(dt < 0 ? '早了 · 等拍子到' : '晚了 · 这一拍错过了', 'bad');
      }
      return;
    }

    var tg = target();
    if (!tg) return;
    var type = targetType();
    var k = key(tg[0], tg[1]);

    if (type === 'water') {
      if (kind === 'L') {
        S.cells[k] = 'leaf';
        try { GameAudio.key('L'); } catch (e) {}
        jumpTo(tg, gradeOf(dt));
      } else {
        hazard('按错键了 · 生命 -1', tg);
      }
      return;
    }
    if (type === 'flower') {
      if (kind === 'X') {
        S.cells[k] = 'leaf';
        try { GameAudio.key('X'); } catch (e) {}
        jumpTo(tg, gradeOf(dt));
      } else {
        hazard('荷花没压 · 生命 -1', tg);
      }
      return;
    }
    // 已经是荷叶 / 终点：不需要按键
    S.lives--;
    S.mistakes++;
    try { GameAudio.wrong(); } catch (e) {}
    flash('这里不用按 · 生命 -1', '#ffd7d7');
    shake();
    updateHearts();
    if (S.lives <= 0) lose();
  }

  function toast(text, kind) {
    var el = document.createElement('div');
    el.className = 'toast' + (kind ? ' toast--' + kind : '');
    el.textContent = text;
    toastLayer.appendChild(el);
    setTimeout(function () { el.remove(); }, 900);
  }

  function shake() {
    if (!stage) return;
    stage.classList.remove('is-shaking');
    void stage.offsetWidth;
    stage.classList.add('is-shaking');
    setTimeout(function () { stage.classList.remove('is-shaking'); }, 320);
  }

  function updateHearts() {
    hearts.forEach(function (h, i) { h.setAttribute('data-off', i < S.lives ? '0' : '1'); });
  }

  /* ---------- 主循环 ---------- */
  function frame() {
    requestAnimationFrame(frame);
    if (!ready) return;

    if (S && S.phase === 'running') {
      var t = clock.now();
      try { GameAudio.schedule(); } catch (e) {}
      var Ta = attemptTime();
      var type = targetType();

      if (type === 'leaf' || type === 'end') {
        if (t >= Ta) jumpTo(target(), null);
      } else if (type === 'water' || type === 'flower') {
        if (t >= Ta + WIN) hazard('错过拍子 · 生命 -1', target());
      }
      render(t);
    } else {
      render(null);
    }
    updateHud();
  }

  /* ---------- HUD ---------- */
  function updateHud() {
    if (!S) return;
    var acc = S.judged ? Math.round(S.correct / S.judged * 100) : 100;
    beatEl.textContent = pad2(Math.min(S.attempts, TOTAL)) + ' / ' + TOTAL;
    accEl.textContent = acc + '%';
    if (rankEl) {
      if (S.phase === 'running' && clock.now() < 0) rankEl.textContent = '预备 · 听拍子';
      else if (S.phase === 'running' && S.attempts < 2) rankEl.textContent = '热身 · 不用按';
      else if (S.phase === 'running') rankEl.textContent = '判定 ±0.2s';
      else rankEl.textContent = '待开始';
    }
  }
  function pad2(n) { return (n < 10 ? '0' : '') + n; }

  /* ---------- 流程 ---------- */
  function startGame() {
    try { GameAudio.warm(); } catch (e) {}
    S = buildState();
    overlayStart.hidden = true;
    overlayEnd.hidden = true;
    S.phase = 'running';
    S.startedAt = performance.now();
    updateHearts();
    clock.start();
    updateHud();
  }

  function showEnd(kind) {
    overlayEnd.hidden = false;
    var acc = S.judged ? Math.round(S.correct / S.judged * 100) : 0;
    var sec = Math.max(0, (S.finishedAt || 0)).toFixed(1);

    if (kind === 'win') {
      endKicker.textContent = 'CLEARED · 第一关';
      endTitle.textContent = '到岸了';
      endText.textContent = '青蛙在终点浮台上坐下了。荷叶还在跟着拍子晃，这一湖就算走完了。';
      endStats.innerHTML =
        '<span>PERFECT <b>' + S.perfect + '</b></span>' +
        '<span>GOOD <b>' + S.good + '</b></span>' +
        '<span>失误 <b>' + S.mistakes + '</b></span>' +
        '<span>剩余生命 <b>' + S.lives + '</b></span>';
      endActions.innerHTML =
        '<button class="btn" id="againBtn" type="button">再跳一次</button>' +
        '<a class="btn btn--ghost" href="index.html#entries">回到目录</a>';
    } else {
      endKicker.textContent = 'GAME OVER · 第一关';
      endTitle.textContent = '三条命用完了';
      endText.textContent = '注意听拍子：白圈收拢到青蛙身上的一瞬间，就是该按键的那一拍。按空格从头再来，或者按回车回到目录。';
      endStats.innerHTML =
        '<span>走到第 <b>' + Math.min(S.attempts, TOTAL) + '</b> 拍</span>' +
        '<span>命中 <b>' + acc + '%</b></span>' +
        '<span>失误 <b>' + S.mistakes + '</b></span>';
      endActions.innerHTML =
        '<button class="btn" id="againBtn" type="button">重来 · 空格</button>' +
        '<a class="btn btn--ghost" href="index.html#entries">回到目录 · 回车</a>';
    }
    var again = document.getElementById('againBtn');
    if (again) again.addEventListener('click', startGame);
  }

  /* ---------- 键鼠 ---------- */
  document.addEventListener('keydown', function (e) {
    if (e.repeat) return;
    var k = (e.key || '').toLowerCase();
    if (k === 'l') { press('L'); e.preventDefault(); return; }
    if (k === 'x') { press('X'); e.preventDefault(); return; }
    if (k === ' ' || e.key === 'Spacebar') {
      e.preventDefault();
      if (!S || S.phase === 'ready' || S.phase === 'fail') startGame();
      else if (S.phase === 'win') window.location.href = 'index.html#entries';
      return;
    }
    if (e.key === 'Enter' && S && (S.phase === 'fail' || S.phase === 'win')) {
      window.location.href = 'index.html#entries';
    }
  });

  if (btnL) btnL.addEventListener('pointerdown', function (e) { e.preventDefault(); press('L'); });
  if (btnX) btnX.addEventListener('pointerdown', function (e) { e.preventDefault(); press('X'); });
  if (startBtn) startBtn.addEventListener('click', startGame);

  if (soundBtn) {
    soundBtn.addEventListener('click', function () {
      var muted = !GameAudio.isMuted();
      GameAudio.setMuted(muted);
      soundBtn.setAttribute('aria-pressed', String(!muted));
      soundBtn.textContent = muted ? '音效 关' : '音效 开';
    });
  }

  /* 自测用的钩子（tools/test_game.js 会读它） */
  window.__lakeGame = {
    state: function () { return S; },
    clock: clock,
    route: ROUTE,
    cellType: function (c, r) { return S.cells[key(c, r)]; }
  };

  /* ---------- 初始化 ---------- */
  S = buildState();
  updateHearts();
  updateHud();
  requestAnimationFrame(frame);
})();
