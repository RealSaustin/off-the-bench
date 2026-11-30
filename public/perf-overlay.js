/* Off the Bench ?perf=1 overlay.
   Design-only companion for audits/speed-tests-2026-11-27/perf-overlay.patch.
   Loads only when the page URL has ?perf=1 (or localStorage otb-perf=1).
   Safe on real iPhone Safari: no CDP, no service-worker changes, no network calls.
   Long Tasks API is Chromium-only, so on iOS we report rAF hitches instead. */
(function () {
  var want = /[?&]perf=1\b/.test(location.search)
  try { if (localStorage.getItem('otb-perf') === '1') want = true } catch (e) {}
  if (!want) return

  var t0 = performance.now()
  var nav = performance.getEntriesByType && performance.getEntriesByType('navigation')[0]
  var start = nav ? (t0 - nav.fetchStart) : t0 // ms since fetchStart if we can, else since this script
  // Prefer a monotonic origin at navigation start
  var origin = 0
  function now() { return performance.now() - origin }

  var state = {
    v: 1,
    at: new Date().toISOString(),
    href: location.href,
    ua: navigator.userAgent,
    introMs: null,
    shellMs: null,
    contentMs: null,
    contentSel: null,
    fcp: null,
    lcp: null,
    cls: 0,
    fps: null,
    p95FrameMs: null,
    worstFrameMs: null,
    over33: 0,
    over50: 0,
    longTasks: [],
    hitches: [],
    events: [],
    worstINP: 0,
  }

  var SHELL = ['[data-testid=bottom-nav]', '[data-testid=game-head]', '[data-testid=props-top]']
  var CONTENT = {
    home: ['[data-testid=score-card]', '[data-testid=home-headline]'],
    scores: ['[data-testid=game-tile]'],
    props: ['[data-testid=az-pick]'],
    game: ['[data-testid=last-play]', '[data-testid=game-feed]', '[data-testid=feed-panel]', '[data-testid=box-player]'],
    more: ['[data-testid=more-page]', '[data-testid=more-list]'],
    any: ['[data-testid=score-card]', '[data-testid=game-tile]', '[data-testid=az-pick]', '[data-testid=last-play]', '[data-testid=game-head]', '[data-testid=more-list]'],
  }
  function firstMatch(list) {
    for (var i = 0; i < list.length; i++) {
      try { if (document.querySelector(list[i])) return list[i] } catch (e) {}
    }
    return null
  }
  function markShell() {
    if (state.shellMs != null) return
    var s = firstMatch(SHELL)
    if (s) state.shellMs = Math.round(now())
  }
  function markContent() {
    if (state.contentMs != null) return
    var hash = (location.hash || location.pathname || '').toLowerCase()
    var keys = /research|props/.test(hash) ? CONTENT.props
      : /\/scores\/.+\/\d+|\/game\//.test(hash) ? CONTENT.game
      : /scores/.test(hash) ? CONTENT.scores
      : /more/.test(hash) ? CONTENT.more
      : CONTENT.home
    var s = firstMatch(keys) || firstMatch(CONTENT.any)
    if (s) { state.contentMs = Math.round(now()); state.contentSel = s }
  }
  function markIntro() {
    if (state.introMs != null) return
    var el = document.getElementById('otb-intro')
    var on = document.documentElement.classList.contains('otb-intro-on')
    if (!el || el.hidden || !on) state.introMs = Math.round(now())
  }

  // Paint + CLS + (Chromium) long tasks + event timing
  try {
    new PerformanceObserver(function (l) {
      l.getEntries().forEach(function (e) {
        if (e.name === 'first-contentful-paint') state.fcp = Math.round(e.startTime)
      })
    }).observe({ type: 'paint', buffered: true })
  } catch (e) {}
  try {
    new PerformanceObserver(function (l) {
      l.getEntries().forEach(function (e) { state.lcp = Math.round(e.startTime) })
    }).observe({ type: 'largest-contentful-paint', buffered: true })
  } catch (e) {}
  try {
    new PerformanceObserver(function (l) {
      l.getEntries().forEach(function (e) {
        if (!e.hadRecentInput) state.cls = +(state.cls + e.value).toFixed(3)
      })
    }).observe({ type: 'layout-shift', buffered: true })
  } catch (e) {}
  try {
    new PerformanceObserver(function (l) {
      l.getEntries().forEach(function (e) {
        state.longTasks.push({ t: Math.round(e.startTime), d: Math.round(e.duration) })
        if (state.longTasks.length > 40) state.longTasks.shift()
        paint()
      })
    }).observe({ type: 'longtask', buffered: true })
  } catch (e) {}
  try {
    new PerformanceObserver(function (l) {
      l.getEntries().forEach(function (e) {
        if (e.duration >= 16) {
          state.events.push({ n: e.name, d: Math.round(e.duration), t: Math.round(e.startTime) })
          if (state.events.length > 30) state.events.shift()
          if (e.duration > state.worstINP) state.worstINP = Math.round(e.duration)
        }
      })
    }).observe({ type: 'event', buffered: true, durationThreshold: 16 })
  } catch (e) {}

  // rAF FPS + hitch detector (the iPhone-safe stand-in for long tasks)
  var frames = []
  var last = performance.now()
  var over33 = 0, over50 = 0, worst = 0
  function loop(t) {
    var dt = t - last
    last = t
    if (dt < 1000) {
      frames.push(dt)
      if (frames.length > 180) frames.shift()
      if (dt > 33.4) over33++
      if (dt > 50) {
        over50++
        state.hitches.push({ t: Math.round(now()), d: Math.round(dt) })
        if (state.hitches.length > 40) state.hitches.shift()
      }
      if (dt > worst) worst = dt
      var sum = 0
      for (var i = 0; i < frames.length; i++) sum += frames[i]
      state.fps = +(1000 * frames.length / (sum || 1)).toFixed(1)
      var sorted = frames.slice().sort(function (a, b) { return a - b })
      state.p95FrameMs = Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.95))] || 0)
      state.worstFrameMs = Math.round(worst)
      state.over33 = over33
      state.over50 = over50
    }
    requestAnimationFrame(loop)
  }
  requestAnimationFrame(loop)

  var mo = new MutationObserver(function () { markIntro(); markShell(); markContent() })
  mo.observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['class', 'hidden'] })
  setInterval(function () { markIntro(); markShell(); markContent() }, 100)
  markIntro(); markShell(); markContent()

  // UI
  var css = [
    '#otb-perf{all:initial;position:fixed;z-index:2147483646;right:8px;bottom:calc(12px + env(safe-area-inset-bottom,0px));',
    'font:11px/1.35 -apple-system,BlinkMacSystemFont,sans-serif;color:#f4f4ee;background:rgba(12,12,12,.82);',
    '-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px);border:1px solid rgba(255,255,255,.14);',
    'border-radius:10px;padding:6px 8px;max-width:220px;box-shadow:0 4px 16px rgba(0,0,0,.4);',
    'pointer-events:auto;user-select:none;-webkit-user-select:none}',
    '#otb-perf button{all:unset;display:inline-block;margin-top:4px;margin-right:6px;padding:3px 7px;border-radius:6px;',
    'background:#0090e8;color:#111;font:600 11px/1 -apple-system,sans-serif}',
    '#otb-perf .muted{color:#b0b0a8} #otb-perf .bad{color:#ff8a8a} #otb-perf .ok{color:#9fe6a0}',
    '#otb-perf .row{display:flex;justify-content:space-between;gap:8px}',
    '#otb-perf.mini{padding:5px 8px;max-width:none}',
  ].join('')
  var style = document.createElement('style')
  style.textContent = css
  var box = document.createElement('div')
  box.id = 'otb-perf'
  box.className = 'mini'
  var open = false
  function fmt(ms) { return ms == null ? '—' : (ms >= 1000 ? (ms / 1000).toFixed(2) + 's' : Math.round(ms) + 'ms') }
  function tbt() {
    var s = 0
    state.longTasks.forEach(function (x) { s += Math.max(0, x.d - 50) })
    return s
  }
  function paint() {
    if (!box.isConnected) return
    var fpsClass = state.fps == null ? '' : state.fps < 45 ? 'bad' : state.fps < 55 ? '' : 'ok'
    var contentClass = state.contentMs == null ? '' : state.contentMs > 4000 ? 'bad' : 'ok'
    var longN = state.longTasks.length
    var hitchN = state.hitches.length
    var longLabel = longN ? (longN + ' long / TBT ' + fmt(tbt())) : (hitchN ? hitchN + ' hitches (>50ms)' : 'no long tasks')
    if (!open) {
      box.innerHTML = '<div><strong>OTB perf</strong> · <span class="' + contentClass + '">' + fmt(state.contentMs) + '</span> · <span class="' + fpsClass + '">' + (state.fps || '—') + ' fps</span></div>'
      return
    }
    box.innerHTML = [
      '<div><strong>OTB perf</strong> <span class="muted">tap to hide</span></div>',
      '<div class="row"><span>Intro gone</span><span>' + fmt(state.introMs) + '</span></div>',
      '<div class="row"><span>Shell</span><span>' + fmt(state.shellMs) + '</span></div>',
      '<div class="row"><span>Real content</span><span class="' + contentClass + '">' + fmt(state.contentMs) + '</span></div>',
      '<div class="row"><span>FCP / LCP</span><span>' + fmt(state.fcp) + ' / ' + fmt(state.lcp) + '</span></div>',
      '<div class="row"><span>FPS</span><span class="' + fpsClass + '">' + (state.fps || '—') + ' · p95 ' + (state.p95FrameMs || '—') + 'ms</span></div>',
      '<div class="row"><span>Worst frame</span><span>' + fmt(state.worstFrameMs) + (state.over50 ? ' · ' + state.over50 + ' >50ms' : '') + '</span></div>',
      '<div class="row"><span>Main thread</span><span>' + longLabel + '</span></div>',
      '<div class="row"><span>INP / CLS</span><span>' + fmt(state.worstINP) + ' / ' + state.cls + '</span></div>',
      '<div class="muted">' + (state.contentSel || 'waiting for content') + '</div>',
      '<button type="button" data-act="copy">Copy results</button>',
      '<button type="button" data-act="reset" style="background:#333;color:#eee">Reset</button>',
    ].join('')
  }
  function payload() {
    return JSON.stringify({
      v: state.v, at: new Date().toISOString(), href: location.href, ua: navigator.userAgent,
      introMs: state.introMs, shellMs: state.shellMs, contentMs: state.contentMs, contentSel: state.contentSel,
      fcp: state.fcp, lcp: state.lcp, cls: state.cls,
      fps: state.fps, p95FrameMs: state.p95FrameMs, worstFrameMs: state.worstFrameMs,
      over33: state.over33, over50: state.over50,
      longTasks: state.longTasks, hitches: state.hitches, worstINP: state.worstINP,
      tbtApprox: tbt(),
    }, null, 2)
  }
  function copy() {
    var text = payload()
    function ok() { toast('Copied') }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(ok).catch(fallback)
    } else fallback()
    function fallback() {
      var ta = document.createElement('textarea')
      ta.value = text
      ta.style.position = 'fixed'
      ta.style.left = '-9999px'
      document.body.appendChild(ta)
      ta.select()
      try { document.execCommand('copy'); ok() } catch (e) { prompt('Copy performance results', text) }
      ta.remove()
    }
  }
  function toast(msg) {
    var t = document.createElement('div')
    t.textContent = msg
    t.style.cssText = 'position:absolute;left:8px;right:8px;bottom:-22px;font:11px sans-serif;color:#9fe6a0;text-align:center'
    box.appendChild(t)
    setTimeout(function () { t.remove() }, 1200)
  }
  box.addEventListener('click', function (e) {
    var act = e.target && e.target.getAttribute && e.target.getAttribute('data-act')
    if (act === 'copy') { e.preventDefault(); e.stopPropagation(); copy(); return }
    if (act === 'reset') {
      e.preventDefault(); e.stopPropagation()
      state.longTasks = []; state.hitches = []; state.events = []; state.worstINP = 0
      over33 = 0; over50 = 0; worst = 0; frames = []
      paint(); return
    }
    open = !open
    box.className = open ? '' : 'mini'
    paint()
  })
  function mount() {
    if (!document.body) return setTimeout(mount, 20)
    if (!style.isConnected) (document.head || document.documentElement).appendChild(style)
    if (!box.isConnected) document.body.appendChild(box)
    paint()
  }
  mount()
  setInterval(paint, 400)
  window.__otbPerf = function () { return JSON.parse(payload()) }
})()
