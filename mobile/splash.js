/* LiteCraft splash screen: pixel texture, particles, 3s timeline, skip. */
(function () {
  'use strict';
  var el = document.getElementById('splash');
  if (!el) return;

  /* One play per window session. Add ?splash=1 to force a replay. */
  var KEY = 'litecraft.splash.shown';
  var force = /[?&]splash=1/.test(location.search);
  try {
    if (!force && sessionStorage.getItem(KEY) === '1') { el.parentNode.removeChild(el); return; }
    sessionStorage.setItem(KEY, '1');
  } catch (e) { /* storage blocked: just play */ }

  var NS = 'http://www.w3.org/2000/svg';
  function noise(n) { var v = Math.sin(n * 127.1 + 78.233) * 43758.5453; return v - Math.floor(v); }
  function rect(group, x, y, s, fill, alpha) {
    var r = document.createElementNS(NS, 'rect');
    r.setAttribute('x', x.toFixed(1)); r.setAttribute('y', y.toFixed(1));
    r.setAttribute('width', s.toFixed(1)); r.setAttribute('height', s.toFixed(1));
    r.setAttribute('fill', fill); r.setAttribute('opacity', alpha.toFixed(2));
    group.appendChild(r);
  }
  var GREEN = ['#7cc84a', '#6bbd3c', '#8ed45b', '#5fae32', '#79c749', '#94d962'];
  var DIRT  = ['#8b5a2b', '#7c4e24', '#976333', '#6e441f', '#a26c38', '#845528'];

  function paintPixels() {
    var top = document.getElementById('sp-px-top');
    var left = document.getElementById('sp-px-left');
    var right = document.getElementById('sp-px-right');
    if (!top || !left || !right) return;
    var N = 9, ux = 82 / N, uy = 46 / N, M = 7, vy = 72 / M, s = ux * 0.86;
    var i, j, k, t, c, y;

    /* top face: isometric diamond grid */
    for (i = 0; i < N; i++) for (j = 0; j < N; j++) {
      k = i * 17 + j * 7 + 1; t = noise(k);
      c = GREEN[Math.floor(t * GREEN.length)];
      rect(top, 100 + (i - j) * ux + ux / 2 - s / 2,
                26 + (i + j) * uy + uy / 2 - s / 2, s, c, .35 + t * .4);
    }
    /* two side faces, with a grass fringe on the first row */
    for (i = 0; i < N; i++) for (j = 0; j < M; j++) {
      k = 300 + i * 19 + j * 11; t = noise(k);
      c = (j === 0 && t > .28)
        ? GREEN[Math.floor(t * GREEN.length)]
        : DIRT[Math.floor(t * DIRT.length)];
      y = 72 + (i + .5) * uy + (j + .5) * vy - s / 2;
      rect(left,  18 + (i + .5) * ux - s / 2, y, s, c, .3 + t * .4);
      rect(right, 182 - (i + .5) * ux - s / 2, y, s, c, .3 + t * .4);
    }
  }

  function makeParticles() {
    var box = el.querySelector('.splash-particles');
    if (!box) return;
    for (var i = 0; i < 16; i++) {
      var p = document.createElement('i');
      p.style.setProperty('--x', (4 + noise(i * 23 + 5) * 92).toFixed(1) + '%');
      p.style.setProperty('--sz', (4 + noise(i * 9 + 2) * 7).toFixed(1) + 'px');
      p.style.setProperty('--dur', (2.4 + noise(i * 13 + 1) * 2.2).toFixed(2) + 's');
      p.style.setProperty('--delay', (-noise(i * 31 + 8) * 3).toFixed(2) + 's');
      box.appendChild(p);
    }
  }

  paintPixels();
  makeParticles();

  var phase = document.getElementById('sp-phase');
  var timers = [], done = false;
  function later(ms, fn) { timers.push(setTimeout(fn, ms)); }
  function setPhase(text) { if (phase) phase.textContent = text; }
  function finish() {
    if (done) return;
    done = true;
    timers.forEach(clearTimeout);
    el.classList.add('sp-out');
    setTimeout(function () {
      if (el.parentNode) el.parentNode.removeChild(el);
      document.dispatchEvent(new CustomEvent('litecraft:splash-done'));
    }, 470);
  }

  later(820, function () { setPhase('正在加载组件…'); });
  later(2050, function () { setPhase('准备就绪'); });
  later(3000, finish);
  el.addEventListener('click', finish);
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') finish();
  });
})();
