/* 宿舍桌面：点击物件 → 开/关 + 底部提示 3 秒 */
(function () {
  var MESSAGES = {
    laptop: '我喜欢猫和老鼠',
    tablet: '线性代数好难',
    keychain: '做梦成为包租公',
    lamp: '很少使用',
    cup: '诶呀，碰倒了',
    thermos: '水还是温的',
    pothos: '好心情'
  };

  var tipbar = document.getElementById('tipbar');
  var scene = document.getElementById('scene');
  var objs = [].slice.call(document.querySelectorAll('.fit'));
  var video = document.getElementById('pcVideo');
  var laptop = document.querySelector('.fit--laptop');
  var timer = null;
  var hinted = false;

  function showTip(text) {
    if (!tipbar || !text) return;
    tipbar.textContent = text;
    tipbar.classList.add('is-on');
    clearTimeout(timer);
    timer = setTimeout(function () { tipbar.classList.remove('is-on'); }, 3000);
  }

  function setOn(el, on) {
    el.classList.toggle('is-on', on);
    el.setAttribute('aria-pressed', on ? 'true' : 'false');
  }

  objs.forEach(function (el) {
    el.addEventListener('click', function () {
      if (!hinted && scene) { scene.classList.remove('is-hinting'); hinted = true; }
      var on = !el.classList.contains('is-on');
      setOn(el, on);
      if (on) {
        showTip(MESSAGES[el.dataset.obj]);
        if (el.dataset.obj === 'laptop' && video) {
          var p = video.play();
          if (p && p.catch) p.catch(function () {});
        }
      } else if (el.dataset.obj === 'laptop' && video) {
        video.pause();
      }
    });
  });

  /* 视频文件一到位，就用真视频盖住画好的屏幕 */
  if (video && laptop) {
    video.addEventListener('canplay', function () { laptop.classList.add('has-video'); });
    video.addEventListener('error', function () { laptop.classList.remove('has-video'); });
  }

  if (scene) scene.classList.add('is-hinting');

  var reset = document.getElementById('resetAll');
  if (reset) {
    reset.addEventListener('click', function () {
      objs.forEach(function (el) { setOn(el, false); });
      if (video) { try { video.pause(); } catch (e) {} }
      if (tipbar) tipbar.classList.remove('is-on');
      clearTimeout(timer);
    });
  }
})();
