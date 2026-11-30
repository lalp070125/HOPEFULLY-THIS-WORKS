'use strict';
/* Rearrange the Home screen like iOS. Touch and hold a widget (or use Rearrange Home in the Widgets sheet):
   the widgets jiggle, you drag one to a new spot (even into another section), the minus badge hides it,
   Done saves. The order itself is kept by app.js (window.dashEdit). */
(function () {
  var E = window.dashEdit;
  var root = document.getElementById('quickTiles'), view = document.getElementById('view-home');
  if (!E || !root || !view) return;

  var HOLD_ENTER = 480, HOLD_DRAG = 170, SLOP = 8;
  var editing = false, press = null, drag = null, loop = 0;

  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function tiles() { return Array.prototype.slice.call(root.querySelectorAll('[data-wid]')); }
  function family(n) { return n.closest('.chips') ? 'chip' : 'grid'; }
  function byId(id) { return root.querySelector('[data-wid="' + id.replace(/"/g, '') + '"]'); }

  /* ---------- bar ---------- */
  var bar = el('div'); bar.id = 'editBar'; bar.hidden = true;
  var bReset = el('button', '', 'Reset'), bWid = el('button', '', 'Widgets'), bDone = el('button', 'solid', 'Done');
  [bReset, bWid, bDone].forEach(function (b) { b.type = 'button'; });
  bar.appendChild(bReset); bar.appendChild(bWid); bar.appendChild(bDone);
  document.body.appendChild(bar);
  bDone.addEventListener('click', exit);
  bWid.addEventListener('click', function () { E.openWidgets(); });
  bReset.addEventListener('click', function () {
    if (!window.confirm('Put the widgets back in their original order?')) return;
    E.reset();
  });
  var wsArrange = document.getElementById('wsArrange');
  if (wsArrange) wsArrange.addEventListener('click', function () {
    var done = document.getElementById('wsDone'); if (done) done.click();
    setTimeout(enter, 150);
  });

  /* ---------- decorate: minus badges and empty-section markers (also called by app.js after it redraws) ---------- */
  function refreshHints() {
    root.querySelectorAll('.tiles').forEach(function (g) {
      if (!g.querySelector(':scope > .drop-hint')) g.insertBefore(el('div', 'drop-hint', 'Drop widgets here'), g.firstChild);
      g.classList.toggle('is-empty', !g.querySelector('[data-wid]'));
    });
  }
  window.dashEditDecorate = function () {
    tiles().forEach(function (t) {
      if (t.querySelector(':scope > .he-badge')) return;
      var b = el('button', 'he-badge'); b.type = 'button'; b.setAttribute('aria-label', 'Hide this widget');
      b.addEventListener('click', function (e) { e.stopPropagation(); hideTile(t); });
      t.appendChild(b);
    });
    refreshHints();
  };
  function hideTile(t) {
    var id = t.dataset.wid;
    E.hide(id);
    var done = function () { t.remove(); refreshHints(); };
    if (t.animate) { var a = t.animate([{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(0.6)', opacity: 0 }], { duration: 170, easing: 'ease-in' }); a.onfinish = done; }
    else done();
  }

  /* ---------- enter / exit ---------- */
  function enter() {
    if (editing || !tiles().length) return;
    editing = true;
    E.start(); // only flips the page into rearranging mode: nothing is redrawn, so a finger that is down keeps working
    bar.hidden = false;
    window.dashEditDecorate();
    document.addEventListener('keydown', onKey);
  }
  function exit() {
    if (!editing) return;
    cancelPress();
    if (drag) drop();
    editing = false;
    bar.hidden = true;
    document.removeEventListener('keydown', onKey);
    E.end();
  }
  function onKey(e) { if (e.key === 'Escape') exit(); }
  new MutationObserver(function () { if (editing && !view.classList.contains('active')) exit(); }).observe(view, { attributes: true, attributeFilter: ['class'] });

  /* ---------- touch and hold, then drag ---------- */
  function cancelPress() { if (press) { clearTimeout(press.timer); press = null; } }
  root.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  // while rearranging, nothing on a widget opens or toggles; only the badge and the "Edit widgets" tile work
  root.addEventListener('click', function (e) {
    if (!editing) return;
    if (e.target.closest('.he-badge') || e.target.closest('[data-fixed]')) return;
    e.preventDefault(); e.stopPropagation();
  }, true);

  root.addEventListener('pointerdown', function (e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (drag || press) return;
    var t = e.target.closest ? e.target.closest('[data-wid]') : null;
    if (!t || e.target.closest('.he-badge')) return;
    if (!editing && e.target.closest('.lt-sl')) return; // moving a brightness slider is not a long press
    press = { t: t, id: t.dataset.wid, x: e.clientX, y: e.clientY, pid: e.pointerId, timer: setTimeout(fire, editing ? HOLD_DRAG : HOLD_ENTER) };
  });
  function fire() {
    if (!press) return;
    var p = press; press = null;
    if (!editing) enter();
    var t = byId(p.id) || p.t;
    lift(t, p.x, p.y, p.pid);
  }
  document.addEventListener('pointermove', function (e) {
    if (press && (!press.pid || e.pointerId === press.pid)) {
      press.lx = e.clientX; press.ly = e.clientY;
      if (Math.abs(e.clientX - press.x) > SLOP || Math.abs(e.clientY - press.y) > SLOP) cancelPress(); // the finger is scrolling, not holding
      return;
    }
    if (drag && e.pointerId === drag.pid) { drag.x = e.clientX; drag.y = e.clientY; if (e.cancelable) e.preventDefault(); frame(); }
  }, { passive: false });
  document.addEventListener('pointerup', function (e) { cancelPress(); if (drag && e.pointerId === drag.pid) drop(); });
  document.addEventListener('pointercancel', function (e) { cancelPress(); if (drag && e.pointerId === drag.pid) drop(); });
  // once a widget is lifted the page must not scroll under the finger
  document.addEventListener('touchmove', function (e) { if (drag && e.cancelable) e.preventDefault(); }, { passive: false });

  function lift(t, x, y, pid) {
    t.style.transform = 'none';
    var r = t.getBoundingClientRect();
    drag = { t: t, pid: pid, x: x, y: y, offX: x - r.left, offY: y - r.top, fam: family(t), tx: 0, ty: 0 };
    t.classList.add('he-lift');
    frame();
    if (!loop) loop = requestAnimationFrame(scrollLoop);
  }

  /* One step of dragging: follow the finger, and swap places when it is over another widget. */
  function frame() {
    var d = drag; if (!d) return;
    d.t.style.transform = 'none';
    var r = d.t.getBoundingClientRect();
    var nx = d.x - d.offX - r.left, ny = d.fam === 'chip' ? 0 : d.y - d.offY - r.top;
    d.t.style.transform = 'translate(' + nx + 'px,' + ny + 'px) scale(1.04)';
    var target = hit(d);
    if (target) { reorder(d, target); frame2(d); }
  }
  function frame2(d) { // after the order changed, put the lifted widget back under the finger
    d.t.style.transform = 'none';
    var r = d.t.getBoundingClientRect();
    d.t.style.transform = 'translate(' + (d.x - d.offX - r.left) + 'px,' + (d.fam === 'chip' ? 0 : d.y - d.offY - r.top) + 'px) scale(1.04)';
  }
  function inner(r, k) { var w = r.width * k, h = r.height * k; return { l: r.left + (r.width - w) / 2, r: r.left + (r.width + w) / 2, t: r.top + (r.height - h) / 2, b: r.top + (r.height + h) / 2 }; }
  function hit(d) {
    var x = d.x, y = d.y, best = null;
    var cands = tiles().concat(Array.prototype.slice.call(root.querySelectorAll('[data-fixed]')));
    for (var i = 0; i < cands.length; i++) {
      var c = cands[i];
      if (c === d.t || family(c) !== d.fam) continue;
      if (c.dataset.fixed && d.fam === 'chip') continue;
      var b = inner(c.getBoundingClientRect(), 0.6); // only the middle of a widget counts, so they do not flicker back and forth
      if (x >= b.l && x <= b.r && y >= b.t && y <= b.b) { best = { el: c }; break; }
    }
    if (best) return best;
    if (d.fam === 'grid') { // an empty section: dropping on it puts the widget in it
      var gs = root.querySelectorAll('.tiles');
      for (var j = 0; j < gs.length; j++) {
        var g = gs[j];
        if (g === d.t.parentNode) continue;
        var others = Array.prototype.filter.call(g.querySelectorAll('[data-wid]'), function (n) { return n !== d.t; });
        if (others.length) continue;
        var gr = g.getBoundingClientRect();
        if (gr.height > 0 && x >= gr.left && x <= gr.right && y >= gr.top && y <= gr.bottom) return { el: null, into: g };
      }
    }
    return null;
  }
  function reorder(d, target) {
    var t = d.t, all = tiles().concat(Array.prototype.slice.call(root.querySelectorAll('[data-fixed]')));
    var first = all.filter(function (n) { return n !== t; }).map(function (n) { return [n, n.getBoundingClientRect()]; });
    if (target.into) {
      var fixed = target.into.querySelector('[data-fixed]');
      target.into.insertBefore(t, fixed || null);
    } else {
      var c = target.el, sameBox = c.parentNode === t.parentNode;
      var kids = Array.prototype.slice.call(c.parentNode.children);
      var after = sameBox && kids.indexOf(t) < kids.indexOf(c);
      if (c.dataset.fixed) c.parentNode.insertBefore(t, c);
      else c.parentNode.insertBefore(t, after ? c.nextSibling : c);
    }
    t.style.transform = 'none';
    refreshHints();
    first.forEach(function (p) { // slide the others to their new places
      var n = p[0], r1 = p[1], r2 = n.getBoundingClientRect(), dx = r1.left - r2.left, dy = r1.top - r2.top;
      if ((Math.abs(dx) > 1 || Math.abs(dy) > 1) && n.animate) n.animate([{ transform: 'translate(' + dx + 'px,' + dy + 'px)' }, { transform: 'none' }], { duration: 220, easing: 'cubic-bezier(.2,.8,.2,1)' });
    });
  }

  function scrollLoop() { // dragging near the top or bottom edge scrolls the page; near the sides it scrolls the top row
    loop = 0;
    var d = drag; if (!d) return;
    var vh = window.innerHeight, dy = 0;
    if (d.fam === 'grid') {
      if (d.y < 130) dy = -Math.min(18, (130 - d.y) / 5 + 2);
      else if (d.y > vh - 150) dy = Math.min(18, (d.y - (vh - 150)) / 5 + 2);
      if (dy) { window.scrollBy(0, dy); frame(); }
    } else {
      var box = d.t.parentNode, dx = 0;
      if (d.x < 56) dx = -10; else if (d.x > window.innerWidth - 56) dx = 10;
      if (dx) { box.scrollLeft += dx; frame(); }
    }
    loop = requestAnimationFrame(scrollLoop);
  }

  function drop() {
    var d = drag; if (!d) return;
    drag = null;
    if (loop) { cancelAnimationFrame(loop); loop = 0; }
    var t = d.t, cur = t.style.transform;
    t.classList.remove('he-lift');
    t.style.transform = '';
    if (t.animate && cur && cur !== 'none') t.animate([{ transform: cur }, { transform: 'none' }], { duration: 200, easing: 'cubic-bezier(.2,.8,.2,1)' });
    var out = { chip: [], fav: [], lights: [], more: [] };
    root.querySelectorAll('[data-zone]').forEach(function (box) {
      var z = box.dataset.zone;
      Array.prototype.forEach.call(box.querySelectorAll('[data-wid]'), function (n) { out[z].push(n.dataset.wid); });
    });
    E.save(out);
  }
})();
