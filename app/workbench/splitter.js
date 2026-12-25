/* PathPony · 工作区 / 小马会话面板 分隔条（独立模块，作用域样式自注入）
   加载：home.html 以 <script defer src="./splitter.js"></script> 引入；
   服务：run.py do_GET 的 workbench 白名单需含 '/splitter.js'（或由 compose 复制到 TD/web/static）。
   行为：拖动竖分隔条实时调宽/调窄右侧小马面板（中间工作区随之伸缩），双击复位，
   键盘 Left/Right/Home/End 可调；宽度按成员本机持久化；<=1160px 收起为浮层时不显示分隔条，
   保留原有 hideAI 收起与左栏召回入口，不改任何全局布局规则。 */
(function () {
  'use strict';
  function key() {return 'ark.split.ai.v1.' + (typeof W!=='undefined' && W.me?.user?.id || 'guest')}
  var MIN = 240, CENTER_MIN = 350, STEP = 16;
  function boot() {
    var shell = document.getElementById('shell') || document.querySelector('.shell');
    var assistant = document.getElementById('assistant');
    var nav = document.getElementById('nav');
    if (!shell || !assistant || document.getElementById('arkSplit')) return;
    if (!document.getElementById('arkSplitStyle')) {
      var st = document.createElement('style');
      st.id = 'arkSplitStyle';
      st.textContent = [
        '#arkSplit{position:absolute;top:16px;bottom:16px;width:18px;margin-left:-9px;cursor:col-resize;z-index:19;display:flex;align-items:center;justify-content:center;touch-action:none;background:transparent;border:0;padding:0}',
        '#arkSplit:before{content:"";width:3px;height:46px;border-radius:3px;background:#8fb2c2;opacity:.5;transition:opacity .15s,height .15s,background .15s}',
        '#arkSplit:hover:before,#arkSplit:focus-visible:before,.shell.arkSplitting #arkSplit:before{opacity:1;height:70px;background:#00897b}',
        '#arkSplit:focus-visible{outline:2px solid #00897b;outline-offset:-3px;border-radius:9px}',
        '.shell.arkSplitting{user-select:none;-webkit-user-select:none;cursor:col-resize}',
        '.shell.arkSplitting #page,.shell.arkSplitting #work,.shell.arkSplitting #assistant{pointer-events:none}',
        '@media(max-width:1160px){#arkSplit{display:none}}'
      ].join('\n');
      (document.head || document.documentElement).appendChild(st);
    }
    var handle = document.createElement('div');
    handle.id = 'arkSplit';
    handle.setAttribute('role', 'separator');
    handle.setAttribute('aria-orientation', 'vertical');
    handle.setAttribute('tabindex', '0');
    handle.setAttribute('aria-label', '拖动调整小马会话面板宽度，双击复位');
    handle.title = '拖动调宽 / 调窄 · 双击复位';
    shell.appendChild(handle);
    var mq = window.matchMedia('(min-width:1161px)');
    function stored() {
      try { var v = parseInt(localStorage.getItem(key()), 10); return isFinite(v) ? v : null; } catch (e) { return null; }
    }
    function save(v) { try { localStorage.setItem(key(), String(Math.round(v))); } catch (e) {} }
    function clear() { try { localStorage.removeItem(key()); } catch (e) {} }
    function maxW() {
      var rail = nav ? nav.offsetWidth : 174;
      return Math.max(MIN, Math.min(Math.floor(shell.clientWidth / 2), shell.clientWidth - rail - CENTER_MIN - 48));
    }
    function clamp(w) { return Math.max(MIN, Math.min(maxW(), w)); }
    function liveW() { return assistant.getBoundingClientRect().width || parseFloat(getComputedStyle(assistant).width) || 300; }
    function apply(w, persist) {
      w = clamp(w);
      shell.style.setProperty('--ai', Math.round(w) + 'px');
      handle.setAttribute('aria-valuemin', String(MIN));
      handle.setAttribute('aria-valuemax', String(Math.round(maxW())));
      handle.setAttribute('aria-valuenow', String(Math.round(w)));
      if (persist) save(w);
      place();
      return w;
    }
    function reset() {
      shell.style.removeProperty('--ai');
      clear();
      place();
      handle.setAttribute('aria-valuenow', String(Math.round(liveW())));
    }
    function assistantVisible() {
      return mq.matches && !shell.classList.contains('hideAI') && assistant.offsetWidth > 0;
    }
    function place() {
      var on = assistantVisible();
      handle.hidden = !on;
      handle.style.display = on?'flex':'none';
      if (on) {
        var gap=parseFloat(getComputedStyle(shell).columnGap)||14;
        handle.style.left = (assistant.offsetLeft-gap/2)+'px';
        handle.setAttribute('aria-valuenow',String(Math.round(liveW())));
      }
    }
    function sync() {
      if (!mq.matches || !shell.clientWidth) { shell.style.removeProperty('--ai'); place(); return; }
      var v = stored();
      if (v != null) apply(v, false); else {shell.style.removeProperty('--ai'); place();}
      handle.setAttribute('aria-valuemax',String(maxW()));
      handle.setAttribute('aria-valuemin',String(MIN));
    }
    var drag = null;
    handle.addEventListener('pointerdown', function (e) {
      if (!assistantVisible() || e.button !== 0) return;
      e.preventDefault();
      drag = { x: e.clientX, w: liveW(), left:parseFloat(handle.style.left) };
      shell.classList.add('arkSplitting');
      try { handle.setPointerCapture(e.pointerId); } catch (err) {}
    });
    handle.addEventListener('pointermove', function (e) {
      if (!drag) return;
      // Move the guide only. A single layout on release keeps glyphs at native resolution.
      const w=clamp(drag.w + (drag.x - e.clientX));
      handle.style.left=Math.round(drag.left+drag.w-w)+'px';
      handle.setAttribute('aria-valuenow',String(Math.round(w)));
    });
    function end(e) {
      if (!drag) return;
      var w = e.type==='pointerup'?clamp(drag.w + (drag.x - e.clientX)):drag.w;
      drag = null;
      shell.classList.remove('arkSplitting');
      try { handle.releasePointerCapture(e.pointerId); } catch (err) {}
      apply(w, true);
    }
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
    handle.addEventListener('lostpointercapture', end);
    handle.addEventListener('dblclick', function (e) { e.preventDefault(); reset(); });
    handle.addEventListener('keydown', function (e) {
      if (!assistantVisible()) return;
      var w = liveW(), d = 0;
      if (e.key === 'ArrowLeft') d = STEP;
      else if (e.key === 'ArrowRight') d = -STEP;
      else if (e.key === 'Home') { e.preventDefault(); apply(MIN, true); return; }
      else if (e.key === 'End') { e.preventDefault(); apply(maxW(), true); return; }
      else return;
      e.preventDefault();
      apply(w + d, true);
    });
    if (mq.addEventListener) mq.addEventListener('change', sync);
    else if (mq.addListener) mq.addListener(sync);
    window.addEventListener('resize', function () { if (mq.matches && stored() != null) apply(stored(), false); else place(); });
    if (window.MutationObserver) {
      new window.MutationObserver(function(){sync()}).observe(shell, { attributes: true, attributeFilter: ['class','hidden'] });
    }
    if(window.ResizeObserver)new ResizeObserver(place).observe(assistant);
    window.arkSplitter = {
      reset: reset,
      width: function () { return Math.round(liveW()); },
      set: function (w) { return apply(w, true); }
    };
    sync();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
