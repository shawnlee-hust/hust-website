/* 极简 Web Audio：60 BPM 的荷塘小曲 + 预备拍 + 几个音效。没有任何音频文件。 */
var GameAudio = (function () {
  var BEAT = 1.0;
  var MUSIC_LEVEL = 0.5;
  var ctx = null, master = null, musicGain = null, sfxGain = null;
  var muted = false, running = false;
  var startTime = 0, beatCursor = 0;

  function midi(m) { return 440 * Math.pow(2, (m - 69) / 12); }

  function ensure() {
    if (ctx) return ctx;
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.9;
    master.connect(ctx.destination);
    musicGain = ctx.createGain();
    musicGain.gain.value = MUSIC_LEVEL;
    musicGain.connect(master);
    sfxGain = ctx.createGain();
    sfxGain.gain.value = 0.5;
    sfxGain.connect(master);
    return ctx;
  }

  function env(node, t, attack, hold, release, peak) {
    var g = node.gain;
    g.setValueAtTime(0.0001, t);
    g.exponentialRampToValueAtTime(peak, t + attack);
    g.setValueAtTime(peak, t + attack + hold);
    g.exponentialRampToValueAtTime(0.0001, t + attack + hold + release);
  }

  function tone(t, freq, dur, gain, type, dest, cutoff) {
    var o = ctx.createOscillator();
    var g = ctx.createGain();
    o.type = type || 'triangle';
    o.frequency.value = freq;
    if (cutoff) {
      var f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = cutoff;
      o.connect(f); f.connect(g);
    } else {
      o.connect(g);
    }
    g.connect(dest || musicGain);
    env(g, t, 0.012, Math.max(0.01, dur * 0.35), dur * 0.65, gain);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  function noise(t, dur, gain, sharp) {
    var len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    var buf = ctx.createBuffer(1, len, ctx.sampleRate);
    var data = buf.getChannelData(0);
    for (var i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    var src = ctx.createBufferSource();
    src.buffer = buf;
    var f = ctx.createBiquadFilter();
    f.type = sharp ? 'highpass' : 'bandpass';
    f.frequency.value = sharp ? 5200 : 1400;
    var g = ctx.createGain();
    g.gain.value = gain;
    src.connect(f); f.connect(g); g.connect(musicGain);
    src.start(t);
  }

  var CHORDS = [
    { root: 45, notes: [57, 60, 64] },  // Am
    { root: 41, notes: [53, 57, 60] },  // F
    { root: 48, notes: [55, 60, 64] },  // C
    { root: 43, notes: [55, 59, 62] }   // G
  ];
  var SCALE = [69, 72, 74, 76, 79, 81, 84];
  var PATTERN = [3, 1, 4, 2, 5, 2, 4, 0];

  /* 预备拍：只有清脆的点击，越接近开场越高 */
  function countInBeat(n, t, last) {
    tone(t, last ? 1320 : 880, 0.11, 0.18, 'square', musicGain, 4000);
    tone(t, last ? 660 : 440, 0.09, 0.08, 'sine', musicGain, 2500);
    var k = ctx.createOscillator();
    var kg = ctx.createGain();
    k.type = 'sine';
    k.frequency.setValueAtTime(110, t);
    k.frequency.exponentialRampToValueAtTime(60, t + 0.12);
    kg.gain.setValueAtTime(0.0001, t);
    kg.gain.exponentialRampToValueAtTime(0.3, t + 0.01);
    kg.gain.exponentialRampToValueAtTime(0.0001, t + 0.18);
    k.connect(kg); kg.connect(musicGain);
    k.start(t); k.stop(t + 0.2);
  }

  function scheduleBeat(n, t) {
    var bar = Math.floor(n / 4);
    var inBar = ((n % 4) + 4) % 4;
    var chord = CHORDS[bar % 4];

    // 底鼓
    var k = ctx.createOscillator();
    var kg = ctx.createGain();
    k.type = 'sine';
    k.frequency.setValueAtTime(90, t);
    k.frequency.exponentialRampToValueAtTime(46, t + 0.16);
    kg.gain.setValueAtTime(0.0001, t);
    kg.gain.exponentialRampToValueAtTime(inBar === 0 ? 0.5 : 0.28, t + 0.01);
    kg.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
    k.connect(kg); kg.connect(musicGain);
    k.start(t); k.stop(t + 0.26);

    // 反拍木鱼
    noise(t + BEAT * 0.5, 0.05, 0.05, true);

    // 和弦铺底
    if (inBar === 0) {
      chord.notes.forEach(function (m) {
        tone(t, midi(m), BEAT * 3.6, 0.05, 'triangle', musicGain, 900);
      });
      tone(t, midi(chord.root), BEAT * 3.4, 0.12, 'sine', musicGain, 400);
    }

    // 五声音阶拨弦
    var note = SCALE[PATTERN[inBar] % SCALE.length];
    tone(t, midi(note), 0.5, 0.07, 'square', musicGain, 2200);
    if (inBar === 2) tone(t + BEAT * 0.5, midi(note + 12), 0.35, 0.035, 'triangle', musicGain, 3000);
  }

  var API = {
    BEAT: BEAT,
    warm: function () {
      ensure();
      if (ctx && ctx.state === 'suspended') ctx.resume();
    },
    /* countIn: 开场前留几拍预备（负数拍） */
    start: function (countIn) {
      if (!ensure()) return false;
      if (ctx.state === 'suspended') ctx.resume();
      var n = Math.max(0, countIn || 0);
      // 上一局结束时把音乐淡到了 0，这里必须恢复，否则重来就没声音
      try {
        musicGain.gain.cancelScheduledValues(ctx.currentTime);
        musicGain.gain.setValueAtTime(MUSIC_LEVEL, ctx.currentTime);
      } catch (e) { musicGain.gain.value = MUSIC_LEVEL; }
      startTime = ctx.currentTime + 0.3 + n * BEAT;
      beatCursor = -n;
      running = true;
      return true;
    },
    stop: function () {
      running = false;
      if (musicGain && ctx) {
        try {
          musicGain.gain.cancelScheduledValues(ctx.currentTime);
          musicGain.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.08);
        } catch (e) { musicGain.gain.value = 0.0001; }
      }
    },
    now: function () {
      return ctx ? ctx.currentTime - startTime : 0;
    },
    // 每帧调用：把未来 0.35 秒内的拍子排进音频时钟
    schedule: function () {
      if (!running || !ctx) return;
      var horizon = ctx.currentTime + 0.35;
      var guard = 0;
      while (startTime + beatCursor * BEAT < horizon && guard++ < 16) {
        var t = startTime + beatCursor * BEAT;
        if (beatCursor < 0) countInBeat(beatCursor, t, beatCursor === -1);
        else scheduleBeat(beatCursor, t);
        beatCursor++;
      }
    },
    setMuted: function (m) {
      muted = m;
      if (master && ctx) master.gain.setTargetAtTime(m ? 0 : 0.9, ctx.currentTime, 0.05);
      return muted;
    },
    isMuted: function () { return muted; },
    key: function (kind) {
      if (!ctx) return;
      var t = ctx.currentTime + 0.01;
      tone(t, kind === 'X' ? 784 : 587, 0.14, 0.16, 'triangle', sfxGain, 4000);
      tone(t + 0.04, kind === 'X' ? 1046 : 880, 0.12, 0.09, 'sine', sfxGain, 5000);
    },
    wrong: function () {
      if (!ctx) return;
      var t = ctx.currentTime + 0.01;
      tone(t, 180, 0.22, 0.18, 'sawtooth', sfxGain, 700);
      tone(t + 0.02, 120, 0.24, 0.14, 'square', sfxGain, 500);
    },
    splash: function () {
      if (!ctx) return;
      var t = ctx.currentTime + 0.01;
      noise(t, 0.28, 0.22, false);
      tone(t, 300, 0.2, 0.08, 'sine', sfxGain, 1200);
    },
    win: function () {
      if (!ctx) return;
      var t = ctx.currentTime + 0.05;
      [0, 4, 7, 12, 16].forEach(function (semi, i) {
        tone(t + i * 0.11, midi(69 + semi), 0.5, 0.14, 'triangle', sfxGain, 4000);
      });
    },
    lose: function () {
      if (!ctx) return;
      var t = ctx.currentTime + 0.05;
      [0, -3, -7, -12].forEach(function (semi, i) {
        tone(t + i * 0.13, midi(57 + semi), 0.5, 0.13, 'sawtooth', sfxGain, 900);
      });
    }
  };
  return API;
})();
