/* Counterfactual Debugging — project page interactions.
   Data comes from assets/data/*.json (written by website/scripts/*.py from the saved results). */
(function () {
  "use strict";
  const { el, text, svg, lin, log, niceTicks, bar, tip, untip, tipAt, fmt } = window.VZ;
  const C = { fix: "#2a78d6", fixLight: "#a9c6ec", real: "#eb6834", wm: "#1baf7a", base: "#52514e", ink: "#0b0b0b",
              ink2: "#52514e", muted: "#898781", mutedText: "#6f6e69", grid: "#e1e0d9", axis: "#c3c2b7", surface: "#fcfcfb",
              neg: "#c9c7bf" };
  const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
  const getJSON = url => fetch(url, { cache: "no-cache" }).then(r => { if (!r.ok) throw new Error(url + " " + r.status); return r.json(); });
  const loadImg = src => new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => rej(new Error(src)); i.src = src; });
  const scoreStr = v => (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v);
  const PLAY = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4v16l13-8z"/></svg>';
  const PAUSE = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6 4h4v16H6zM14 4h4v16h-4z"/></svg>';

  /* run fn once when node comes within `margin` of the viewport */
  function whenNear(node, fn, margin) {
    if (!node) return;
    if (!("IntersectionObserver" in window)) { fn(); return; }
    const o = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) { o.disconnect(); fn(); } }, { rootMargin: margin || "800px 0px" });
    o.observe(node);
  }

  /* ------------------------------------------------------------ KaTeX */
  function renderMath() {
    if (window.renderMathInElement) {
      window.renderMathInElement(document.body, {
        delimiters: [{ left: "$$", right: "$$", display: true }, { left: "$", right: "$", display: false }],
        throwOnError: false,
      });
    }
  }

  /* ------------------------------------------------------------ videos: autoplay while visible, user control wins */
  const visible = new Set();
  function updatePlayback(v) {
    const vids = v ? [v] : $$("video[data-autoplay-visible]");
    for (const vid of vids) {
      if (vid.dataset.user === "paused") { vid.pause(); continue; }
      if (document.hidden || !visible.has(vid) || (reduceMotion.matches && vid.dataset.user !== "playing")) vid.pause();
      else { const p = vid.play(); if (p && p.catch) p.catch(() => {}); }
    }
  }
  const io = "IntersectionObserver" in window ? new IntersectionObserver(entries => {
    for (const e of entries) { if (e.isIntersecting) visible.add(e.target); else visible.delete(e.target); updatePlayback(e.target); }
  }, { threshold: 0.35 }) : null;
  function observeVideo(v) {
    if (v.dataset.observed) return;
    v.dataset.observed = "1";
    v.muted = true; v.setAttribute("data-autoplay-visible", "");
    if (reduceMotion.matches) {                             // reduced motion: never autoplay, but always playable
      if (!v.closest(".fhost")) v.controls = true;          // a floating bar already gives play and seek
      v.addEventListener("play", () => { v.dataset.user = "playing"; });
      v.addEventListener("pause", () => { if (visible.has(v) && !document.hidden && !v.dataset.scrub) v.dataset.user = "paused"; });
    }
    if (io) io.observe(v); else { visible.add(v); updatePlayback(v); }
  }
  // click toggles a video; remembers the choice so visibility changes don't override it
  function toggleVideo(v, fromClick) {
    if (fromClick && v.controls) return;                    // native controls already handle clicks
    if (v.paused) { v.dataset.user = "playing"; const p = v.play(); if (p && p.catch) p.catch(() => {}); }
    else { v.dataset.user = "paused"; v.pause(); }
  }
  document.addEventListener("visibilitychange", () => updatePlayback());
  if (reduceMotion.addEventListener) reduceMotion.addEventListener("change", () => updatePlayback());

  /* a case study's third column: what picked the real chunks. phi is sampled on SuperMimic and Pong, exact on Cube */
  const FIX_BY = { sampled: 'Fix by <span class="sym">φ̂</span>', exact: 'Fix by <span class="sym">φ</span>', error: "Fix by prediction error" };

  /* video frame -> step, for videos that pause at injections: each of the n steps lasts `per` frames,
     injected ones `hold` frames longer; anything past the end (the closing hold) maps to `last` */
  function frameMap(n, per, injected, hold, last) {
    const inj = new Set(injected || []), map = [];
    for (let k = 0; k < n; k++) for (let i = per + (inj.has(k) ? hold || 0 : 0); i > 0; i--) map.push(k);
    return f => (f < map.length ? map[f] : last);
  }
  const INJ_DWELL = 1.2;   // seconds the case-study players pause on a phi-picked injection

  /* a driving panel's reasoning line: Alpamayo's latest decision by scene time t, green when it stops or brakes for the light or once
     NuRec's light is green (safeFrom), red when it drives on before that */
  function showDecision(el, decisions, t, safeFrom) {
    let d = null;
    for (const x of decisions || []) { if (x.t <= t + 1e-6) d = x; else break; }
    const said = !!(d && d.reason), stops = said && (/^(stop|brake)\b/i.test(d.reason) || d.t >= (safeFrom ?? Infinity));
    el.textContent = said ? `“${d.reason}”` : "no decision yet";
    el.classList.toggle("none", !said);
    el.classList.toggle("safe", stops);
    el.classList.toggle("unsafe", said && !stops);
  }

  /* frame-synchronised overlay for a <video>: cb(frameIndex) */
  function onVideoFrame(video, fpsArg, cb) {
    const fpsOf = () => (typeof fpsArg === "function" ? fpsArg() : fpsArg);
    let last = -1;
    const emit = f => { if (f !== last) { last = f; cb(f); } };
    const fromTime = () => emit(Math.max(0, Math.floor(video.currentTime * fpsOf() + 1e-3)));
    if ("requestVideoFrameCallback" in HTMLVideoElement.prototype) {
      let handle = 0;
      const loop = (now, md) => { emit(Math.max(0, Math.round(md.mediaTime * fpsOf()))); handle = video.requestVideoFrameCallback(loop); };
      const arm = () => { if (handle) video.cancelVideoFrameCallback(handle); handle = video.requestVideoFrameCallback(loop); };
      arm();
      // a src swap, or a burst of seeks while scrubbing, can drop the pending callback: re-arm, or the overlay stops while the video plays on
      for (const ev of ["loadeddata", "seeked", "play"]) video.addEventListener(ev, arm);
      video.addEventListener("seeked", fromTime);
    } else {
      const loop = () => { fromTime(); requestAnimationFrame(loop); };
      requestAnimationFrame(loop);
    }
    fromTime();
    return { reset: () => { last = -1; fromTime(); } };
  }

  /* ------------------------------------------------------------ scrubbing and the floating play bar */
  /* one seek in flight at a time: a drag asks for many positions, and a pile of seeks can stall some browsers */
  const seekQueues = new WeakMap();
  function seekTo(v, t) {
    let q = seekQueues.get(v);
    if (!q) {
      q = { want: null };
      q.go = () => { if (q.want == null || v.readyState < 1) return; const x = q.want; q.want = null; v.currentTime = x; };
      v.addEventListener("seeked", q.go); v.addEventListener("loadedmetadata", () => { q.want = null; });
      seekQueues.set(v, q);
    }
    q.want = Math.max(0, Math.min(t, (v.duration || t) - 0.02));   // short of the end, where a looping video would wrap
    if (!v.seeking) q.go();
  }
  /* pause a video while its playhead is dragged, and carry on afterwards if it was playing */
  function videoHold(v) {
    let was = false;
    return {
      start() { was = !v.paused; v.dataset.scrub = "1"; v.pause(); },
      end() { delete v.dataset.scrub; if (was) updatePlayback(v); },
    };
  }
  /* the same for a frame player, which a drag used to stop for good */
  function playerHold(player) {
    let was = false;
    return { start() { was = player.state.playing; player.play(false); }, end() { if (was && !player.state.userPaused) player.play(true); } };
  }
  /* press and drag anywhere on a chart (mouse, pen) or tap it (touch) to move the playhead; on touch a swipe still scrolls */
  function chartScrub(s, W, x0, x1, onFrac, hold) {
    s.classList.add("scrub");
    const frac = e => { const r = s.getBoundingClientRect(); return Math.max(0, Math.min(1, ((e.clientX - r.left) / r.width * W - x0) / (x1 - x0))); };
    let drag = null, tap = null;
    s.addEventListener("pointerdown", e => {
      if (e.button) return;
      if (e.pointerType === "touch") { tap = { x: e.clientX, y: e.clientY }; return; }
      drag = e.pointerId; try { s.setPointerCapture(e.pointerId); } catch (_) {}
      e.preventDefault(); untip(); hold.start(); onFrac(frac(e));
    });
    s.addEventListener("pointermove", e => { if (drag === e.pointerId) { untip(); onFrac(frac(e)); } });
    const end = e => {
      if (tap && e.type === "pointerup" && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 10) { hold.start(); onFrac(frac(e)); hold.end(); }
      tap = null;
      if (drag === e.pointerId) { drag = null; hold.end(); }
    };
    s.addEventListener("pointerup", end); s.addEventListener("pointercancel", end);
  }
  /* wrap a video in a positioned box for the bar to float in */
  function barHost(v) { const w = document.createElement("div"); v.parentNode.insertBefore(w, v); w.appendChild(v); return w; }
  /* A play bar floating over the frames, after pi07's: play, where we are, a seek track with phi's highlighted pauses
     marked on it, and the length. Shown while the pointer is over the player, while it has focus, or while paused.
     api: playing(), toggle(), frac(), seek(frac), hold {start, end}, now(), end(), marks() -> [[from, to] as fractions], step() */
  function floatBar(host, api) {
    host.classList.add("fhost");
    const bar = document.createElement("div"); bar.className = "fbar";
    bar.innerHTML = '<button type="button" class="fb-play"></button><span class="fb-now"></span>' +
      '<div class="fb-track" role="slider" tabindex="0" aria-label="Seek" aria-valuemin="0" aria-valuemax="100">' +
      '<div class="fb-rail"></div><div class="fb-fill"></div><div class="fb-marks"></div><div class="fb-thumb"></div></div><span class="fb-end"></span>';
    host.appendChild(bar);
    const pb = $(".fb-play", bar), now = $(".fb-now", bar), end = $(".fb-end", bar), track = $(".fb-track", bar);
    const fill = $(".fb-fill", bar), thumb = $(".fb-thumb", bar), marks = $(".fb-marks", bar);
    let dragging = false, wake = 0, shown = null;
    function update() {
      const p = api.playing(), f = Math.max(0, Math.min(1, api.frac() || 0)), pct = (f * 100).toFixed(2) + "%";
      // redraw the icon only when it changes: update() runs every frame, and replacing the icon under a press loses the click
      const icon = p || dragging ? "pause" : "play";
      if (icon !== shown) { shown = icon; pb.innerHTML = icon === "pause" ? PAUSE : PLAY; pb.setAttribute("aria-label", icon === "pause" ? "Pause" : "Play"); }
      host.classList.toggle("is-paused", !p && !dragging);
      fill.style.width = pct; thumb.style.left = pct;
      const n = api.now(); now.textContent = n;
      track.setAttribute("aria-valuenow", Math.round(f * 100)); track.setAttribute("aria-valuetext", n);
    }
    function refresh() {
      end.textContent = api.end();
      marks.textContent = "";
      for (const [a, b] of api.marks()) {
        const m = document.createElement("i");
        m.style.left = (a * 100).toFixed(2) + "%"; m.style.width = ((b - a) * 100).toFixed(2) + "%";
        marks.appendChild(m);
      }
      update();
    }
    pb.addEventListener("click", () => { api.toggle(); update(); });
    const fracOf = e => { const r = track.getBoundingClientRect(); return Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)); };
    track.addEventListener("pointerdown", e => {
      if (e.button) return;
      dragging = true; try { track.setPointerCapture(e.pointerId); } catch (_) {}
      e.preventDefault(); api.hold.start(); api.seek(fracOf(e)); update();
    });
    track.addEventListener("pointermove", e => { if (dragging) { api.seek(fracOf(e)); update(); } });
    const stop = () => { if (!dragging) return; dragging = false; api.hold.end(); update(); };
    track.addEventListener("pointerup", stop); track.addEventListener("pointercancel", stop);
    track.addEventListener("keydown", e => {
      const f = api.frac(), d = api.step();
      const to = { ArrowRight: f + d, ArrowUp: f + d, ArrowLeft: f - d, ArrowDown: f - d, PageUp: f + 5 * d, PageDown: f - 5 * d, Home: 0, End: 1 }[e.key];
      if (to == null) return;
      e.preventDefault(); api.seek(Math.max(0, Math.min(1, to))); update();
    });
    // touch has no hover: after a touch on the player, keep the bar up for a few seconds
    host.addEventListener("pointerdown", e => {
      if (e.pointerType === "mouse") return;
      host.classList.add("awake"); clearTimeout(wake); wake = setTimeout(() => host.classList.remove("awake"), 3000);
    });
    bar.addEventListener("click", e => e.stopPropagation());     // never reaches the video's click-to-pause
    refresh();
    return { update, refresh };
  }
  /* the bar's api for a <video>; o: { fps(), now(frame), end(), marked(frame), hold } */
  function videoBar(host, v, o) {
    const frames = () => Math.max(1, Math.round((v.duration || 0) * o.fps()));
    const b = floatBar(host, {
      playing: () => !v.paused,
      toggle: () => toggleVideo(v),
      frac: () => (v.duration ? v.currentTime / v.duration : 0),
      seek: f => { if (v.duration) seekTo(v, f * v.duration); },
      hold: o.hold,
      now: () => o.now(Math.max(0, Math.floor(v.currentTime * o.fps() + 1e-3))),
      end: o.end,
      marks: () => {
        if (!v.duration) return [];
        const n = frames(), out = [];
        let a = -1;
        for (let f = 0; f <= n; f++) {
          const m = f < n && o.marked(f);
          if (m && a < 0) a = f;
          if (!m && a >= 0) { out.push([a / n, f / n]); a = -1; }
        }
        return out;
      },
      step: () => Math.min(1, o.fps() / frames()),                 // one second of video
    });
    v.addEventListener("loadedmetadata", b.refresh);
    for (const ev of ["play", "pause", "seeked", "timeupdate"]) v.addEventListener(ev, b.update);
    return b;
  }
  /* the bar's api for a frame player (makePlayer); o: { now(k), end(), marks() } */
  function playerBar(host, player, n, o) {
    const b = floatBar(host, {
      playing: () => player.state.playing,
      toggle: () => player.toggle(),
      frac: () => player.state.k / (n - 1),
      seek: f => player.set(Math.round(f * (n - 1))),
      hold: playerHold(player),
      now: () => o.now(player.state.k),
      end: o.end,
      marks: o.marks,
      step: () => 1 / (n - 1),
    });
    player.onChange(b.update);
    host.addEventListener("click", e => { if (e.target.closest("canvas")) player.toggle(); });   // click the frames to pause or play, as on the videos
    return b;
  }

  /* ------------------------------------------------------------ in-page links
     Figures are built as they near the viewport, so a smooth scroll makes the page taller on its way and ends short of its
     target. Keep aiming until the page has settled, unless the reader takes over. */
  function goToAnchor(target) {
    const margin = parseFloat(getComputedStyle(target).scrollMarginTop) || 0;
    const desired = () => Math.min(window.scrollY + target.getBoundingClientRect().top - margin, document.documentElement.scrollHeight - window.innerHeight);
    const behavior = reduceMotion.matches ? "auto" : "smooth";
    const inputs = ["wheel", "touchstart", "keydown", "pointerdown"];
    const started = Date.now();
    let last = -1, settled = 0, timer = 0;
    const stop = () => { clearInterval(timer); for (const ev of inputs) window.removeEventListener(ev, stop); };
    for (const ev of inputs) window.addEventListener(ev, stop, { passive: true });
    window.scrollTo({ top: desired(), behavior });
    timer = setInterval(() => {
      const y = window.scrollY, moving = Math.abs(y - last) > 1;
      last = y;
      if (Date.now() - started > 10000) return stop();
      if (moving) { settled = 0; return; }
      if (Math.abs(desired() - y) > 2) { settled = 0; window.scrollTo({ top: desired(), behavior }); return; }
      if (++settled >= 6) stop();                  // on target and still for about a second
    }, 150);
  }
  document.addEventListener("click", e => {
    const a = e.target.closest('a[href^="#"]');
    const id = a && a.getAttribute("href").slice(1), target = id && document.getElementById(id);
    if (!target) return;
    e.preventDefault();
    history.pushState(null, "", "#" + id);
    goToAnchor(target);
  });

  /* ------------------------------------------------------------ hero: SuperMimic / OmniDreams / DIAMOND / LeWM toggle */
  function initHero(PR, CR, SM, DR) {
    const fig = $("#hero"), v = $("#hero-video"); if (!fig || !v) return;
    const labels = $(".panel-labels", fig), saidRow = $("[data-hero-said]", fig);
    const said = saidRow ? { real: $('[data-r="real"]', saidRow), wm: $('[data-r="wm"]', saidRow), fix: $('[data-r="fix"]', saidRow) } : null;
    const chips = { real: $('[data-score="real"]', fig), wm: $('[data-score="wm"]', fig), fix: $('[data-score="fix"]', fig) };
    const names = { real: $('[data-name="real"]', fig), wm: $('[data-name="wm"]', fig), fix: $('[data-name="fix"]', fig) };
    const s10 = PR && (PR.seeds || []).find(s => s.seed === 10);
    const e26 = CR && CR.ep26;
    const T = CR && CR.video_timing || { fps: 24, hold_per_block: 14 };
    const cubeEx = CR && (CR.examples || []).find(e => e.idx === "26");
    const pongStep = s10 ? frameMap(PR.n_steps || 100, 1, s10.inj, PR.inj_hold, (PR.n_steps || 100) - 1) : () => 0;
    const cubeBlock = cubeEx ? frameMap(CR.n_blocks || 10, T.hold_per_block, cubeEx.repaired_blocks, T.inj_hold, CR.n_blocks || 10) : () => 0;
    const modes = {
      pong: { src: "assets/pong/seed10_triptych.mp4", poster: "assets/pong/seed10_triptych.jpg", w: 984, gutter: 12, fps: (PR && PR.fps) || 10,
              names: ["Real simulator", "DIAMOND imagines", "Fix by our algorithm at step 61"],
              value: f => { const k = pongStep(f); return { real: s10.real_cum[k], wm: s10.wm_cum[k], fix: s10.fix_cum[k] }; },
              show: v => "score " + scoreStr(v), bad: (a, b) => a !== b },
      cube: { src: (cubeEx && cubeEx.video) || "assets/cube/ep26_triptych.mp4", poster: (cubeEx && cubeEx.poster) || "assets/cube/ep26_triptych.jpg", w: 696, gutter: 12, fps: T.fps,
              names: ["Real simulator", "LeWM imagines", "Fix by our algorithm at step 35"],
              value: f => { const b = cubeBlock(f); const c = e26.cost_curve; return { real: c.real[b], wm: c.wm[b], fix: c.fix[b] }; },
              show: v => "cost " + Math.round(v), bad: (a, b) => Math.abs(a - b) > 0.1 * Math.max(1, Math.abs(b)) },
      humanoid: SM && { src: SM.video.fix.src, poster: "assets/humanoid/fallgetup_triptych.jpg", w: SM.width, gutter: SM.gutter, fps: SM.fps,
              names: ["Real simulator", "World model imagines", "Fix by our algorithm at 6 chunks"],
              value: f => { const st = SM.video.fix.step, s = st[Math.min(f, st.length - 1)]; return { real: SM.cum.real[s], wm: SM.cum.wm[s], fix: SM.cum.fix[s] }; },
              show: v => "return " + v.toFixed(2), bad: (a, b) => Math.abs(a - b) > 0.05 },
      driving: DR && { src: DR.video.fix.src, poster: "assets/driving/redlight_triptych.jpg", w: DR.width, gutter: DR.gutter, fps: DR.fps,
              names: ["Real simulator", "World model imagines", `Fix by our algorithm at ${(DR.picks.fix || []).length} chunk${(DR.picks.fix || []).length === 1 ? "" : "s"}`],
              value: f => {
                const ts = DR.video.fix.t, t = ts[Math.min(f, ts.length - 1)];
                const at = k => { let m = 0; for (const [s, x] of DR.metres[k]) { if (s <= t + 1e-6) m = x; else break; } return m; };
                return { real: at("real"), wm: at("wm"), fix: at("fix") };
              },
              show: v => "moved " + v.toFixed(2) + " m", bad: (a, b) => a - b > 0.25 },
    };
    // the floating bar: where we are, the length, and which frames carry the highlight, per mode
    const smStep = f => SM.video.fix.step[Math.min(f, SM.video.fix.step.length - 1)];
    const drT = f => DR.video.fix.t[Math.min(f, DR.video.fix.t.length - 1)];
    const NP = (PR && PR.n_steps) || 100, NBK = (CR && CR.n_blocks) || 10, BS = (CR && CR.block_steps) || 5;
    const barOf = {
      pong: { now: f => `t = ${pongStep(f)}`, end: `t = ${NP - 1}`, marked: f => !!s10 && s10.inj.includes(pongStep(f)) },
      cube: { now: f => `step ${Math.min(cubeBlock(f), NBK) * BS}`, end: `step ${NBK * BS}`, marked: f => !!cubeEx && cubeEx.repaired_blocks.includes(cubeBlock(f)) },
      humanoid: SM && { now: f => `${(smStep(f) / 50).toFixed(1)} s`, end: `${SM.seconds.toFixed(1)} s`, marked: f => SM.picks.fix.includes(Math.floor(smStep(f) / SM.chunk)) },
      driving: DR && { now: f => `${drT(f).toFixed(1)} s`, end: `${DR.window[1].toFixed(1)} s`, marked: f => DR.picks.fix.some(c => drT(f) >= DR.spans[c][0] && drT(f) < DR.spans[c][1]) },
    };
    let fbar = null;
    let mode = SM ? "humanoid" : "";          // the markup starts on SuperMimic; without its data, fall back to Pong below
    const layout = () => {
      const m = modes[mode];
      labels.style.columnGap = `${(m.gutter / m.w * 100).toFixed(3)}%`;
      ["real", "wm", "fix"].forEach((k, i) => { if (names[k]) names[k].textContent = m.names[i]; });
      if (saidRow) { saidRow.style.columnGap = labels.style.columnGap; saidRow.hidden = mode !== "driving"; }
    };
    const paint = f => {
      const m = modes[mode];
      let vals; try { vals = m.value(f); } catch (e) { return; }
      for (const k in chips) {
        if (!chips[k] || vals[k] == null) continue;
        chips[k].textContent = m.show(vals[k]);
        chips[k].classList.toggle("bad", k !== "real" && m.bad(vals[k], vals.real));
      }
      if (said && mode === "driving") for (const k in said) showDecision(said[k], DR.decisions[k], drT(f), DR.green_from ?? DR.red_until);
      if (fbar) fbar.update();
    };
    const tracker = onVideoFrame(v, () => modes[mode].fps, paint);
    fbar = videoBar(barHost(v), v, {
      fps: () => modes[mode].fps, hold: videoHold(v),
      now: f => (barOf[mode] ? barOf[mode].now(f) : ""), end: () => (barOf[mode] ? barOf[mode].end : ""),
      marked: f => !!barOf[mode] && barOf[mode].marked(f),
    });
    function setMode(next) {
      if ((next === "cube" && !e26) || !modes[next] || next === mode) return;
      mode = next;
      for (const b of $$("[data-hero]", fig)) b.setAttribute("aria-pressed", String(b.dataset.hero === next));
      for (const c of $$("[data-hero-cap]", fig)) c.hidden = c.dataset.heroCap !== next;
      const m = modes[next];
      v.poster = m.poster; v.src = m.src; v.load();
      $(".media", fig).classList.toggle("pixelated", next === "pong");   // Cube frames are renders, not pixel art
      layout(); tracker.reset(); paint(0); fbar.refresh();
      updatePlayback(v);
    }
    if (!mode) setMode("pong");
    fig.addEventListener("click", e => { const b = e.target.closest("[data-hero]"); if (b) setMode(b.dataset.hero); });
    v.addEventListener("click", () => toggleVideo(v, true));          // click the frames to pause or play; the floating bar has the button
    layout(); paint(0);
    observeVideo(v);
  }

  /* ------------------------------------------------------------ counterfactual rollout diagram */
  function initHybrid() {
    const host = $("#hybrid-diagram .viz"); if (!host) return;
    const T = 16, W = 760, H = 176, x0 = 140, cw = (W - x0 - 8) / T;
    const z = [0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 1, 0, 0, 0, 0];
    const s = svg(host, W, H, "Three rows of 16 time steps: the observed real trajectory, the world-model rollout, and a counterfactual rollout that takes the world-model transition where the mask z is 1 and the observed real transition elsewhere.");
    const rows = [
      { y: 8, label: ["real  τ"], fill: () => C.real },
      { y: 46, label: ["world model"], fill: () => C.wm },
      { y: 110, label: ["counterfactual  σ", "z"], fill: t => (z[t] ? C.wm : C.real) },
    ];
    for (const r of rows) {
      text(s, 0, r.y + 18, r.label.length > 1 ? r.label : r.label[0], { class: "mono", fill: C.ink2 });
      for (let t = 0; t < T; t++) el("rect", { x: x0 + t * cw + 1, y: r.y, width: cw - 2, height: 26, rx: 4, fill: r.fill(t) }, s);
    }
    text(s, 0, 96, "mask  z", { class: "mono", fill: C.ink2 });
    for (let t = 0; t < T; t++) {
      const cx = x0 + t * cw + cw / 2;
      text(s, cx, 96, String(z[t]), { "text-anchor": "middle", class: "mono", fill: z[t] ? C.ink : C.mutedText, "font-weight": z[t] ? 600 : 400 });
      if (z[t]) {
        el("line", { x1: cx, x2: cx, y1: 74, y2: 82, stroke: C.wm, "stroke-width": 1.5 }, s);
        el("line", { x1: cx, x2: cx, y1: 101, y2: 108, stroke: C.wm, "stroke-width": 1.5 }, s);
      }
    }
    text(s, x0, 160, "f(z) = return of the real rollout − return of the counterfactual rollout", { class: "mono", fill: C.ink2 });
    text(s, W - 8, 160, "t →", { "text-anchor": "end", class: "mono", fill: C.mutedText });
  }

  /* ------------------------------------------------------------ Recursive-phi live demo (toy game) */
  function initRecursiveDemo() {
    const host = $("#rdemo"); if (!host) return;
    const T = 1860, CAUSAL = [536, 1311], GAIN = 3, M = 1500, EPS = 1e-9;
    const box = $(".rdemo-svg", host), readout = $(".readout", host), playBtn = $('[data-act="play"]', host);
    let B = 2, rounds = [], shown = 0, timer = null, touched = false;

    function shapleyBlocks(blocks) {      // exact block Shapley of the additive toy game, by enumeration
      const n = blocks.length, v = blocks.map(b => GAIN * CAUSAL.filter(c => c >= b[0] && c < b[1]).length);
      const phi = new Array(n).fill(0);
      const fact = [1]; for (let i = 1; i <= n; i++) fact[i] = fact[i - 1] * i;
      if (n <= 14) {
        for (let mask = 0; mask < (1 << n); mask++) {
          let sz = 0; for (let j = 0; j < n; j++) if (mask >> j & 1) sz++;
          for (let j = 0; j < n; j++) if (!(mask >> j & 1)) phi[j] += fact[sz] * fact[n - sz - 1] / fact[n] * v[j];
        }
      } else for (let j = 0; j < n; j++) phi[j] = v[j];
      return phi;
    }
    function run() {
      rounds = [];
      const active = new Uint8Array(T).fill(1);
      const R = Math.ceil(Math.log(T) / Math.log(B));
      let total = 0;
      for (let r = 0; r < R; r++) {
        const nb = Math.min(Math.pow(B, r + 1), T);
        const all = []; for (let b = 0; b < nb; b++) all.push([Math.floor(b * T / nb), Math.floor((b + 1) * T / nb)]);
        const act = all.filter(b => { for (let t = b[0]; t < b[1]; t++) if (active[t]) return true; return false; });
        const phi = shapleyBlocks(act);
        const n = act.length, full = Math.pow(2, n), used = Math.min(full, M);
        total += used;
        const blocks = act.map((b, j) => ({ a: b[0], b: b[1], Phi: phi[j], per: Math.abs(phi[j]) / (b[1] - b[0]) }));
        for (const bl of blocks) if (bl.per < EPS) for (let t = bl.a; t < bl.b; t++) active[t] = 0;
        rounds.push({ r, nb, blocks, n, used, exact: full <= M, total });
      }
    }
    function draw() {
      const W = 760, rowH = 18, top = 22, H = top + rounds.length * rowH + 56, x0 = 40, x1 = W - 172;
      const x = lin(0, T, x0, x1);
      const s = svg(box, W, H, `Recursive-phi rounds on a ${T}-step toy trajectory with two pivotal errors.`, "group");
      text(s, x0, 12, "t = 0", { class: "mono", fill: C.mutedText });
      text(s, x1, 12, `t = ${T}`, { class: "mono", fill: C.mutedText, "text-anchor": "end" });
      text(s, x1 + 12, 12, "active · coalitions", { class: "mono", fill: C.mutedText });
      rounds.forEach((rd, i) => {
        const y = top + i * rowH, vis = i < shown;
        el("rect", { x: x0, y: y + 3, width: x1 - x0, height: rowH - 6, rx: 3, fill: vis ? "#ecebe6" : "#f3f2ee" }, s);
        text(s, 0, y + rowH / 2 + 4, `r = ${rd.r}`, { class: "mono", fill: vis ? C.ink2 : "#77766f" });
        if (!vis) return;
        for (const bl of rd.blocks) {
          const w = Math.max(2.5, x(bl.b) - x(bl.a)), on = bl.per >= EPS;
          const op = on ? 0.35 + 0.65 * Math.min(1, Math.sqrt(bl.per / GAIN)) : 1;
          const r = el("rect", { x: x(bl.a), y: y + 3, width: w, height: rowH - 6, rx: 2, fill: on ? C.fix : "#d6d4cb", "fill-opacity": op, stroke: C.surface, "stroke-width": 1 }, s);
          r.addEventListener("pointermove", e => tip(e, `round ${rd.r} · steps ${bl.a}–${bl.b - 1}`, [{ value: `Φ = ${bl.Phi.toFixed(2)}`, label: on ? "kept, split next round" : "pruned → φ = 0" }]));
          r.addEventListener("pointerleave", untip);
        }
        text(s, x1 + 12, y + rowH / 2 + 4, `${rd.n} · ${rd.used.toLocaleString()}${rd.exact ? "" : " (sampled)"}`, { class: "mono", fill: C.ink2 });
      });
      if (shown === rounds.length) {
        const y = top + rounds.length * rowH + 8;
        el("line", { x1: x0, x2: x1, y1: y + 14, y2: y + 14, stroke: C.axis }, s);
        for (const c of CAUSAL) {
          bar(s, x(c) - 3, y + 14, 6, 12, 2, { fill: C.fix });
          text(s, x(c), y + 34, ["φ", String(c), ` = ${GAIN}`], { "text-anchor": "middle", fill: C.ink });
        }
        text(s, x1 + 12, y + 18, "every other φ = 0", { class: "mono", fill: C.ink2 });
      }
      const rd = rounds[Math.max(0, shown - 1)];
      readout.textContent = "";
      const b1 = document.createElement("b"); b1.textContent = `round ${shown} / ${rounds.length}`;
      const sup = document.createElement("sup"); sup.textContent = String(T);
      readout.append(b1, document.createTextNode(` · rollouts so far ${shown ? rd.total.toLocaleString() : 0} · exact Flat-φ would need 2`), sup);
      $('[data-act="step"]', host).disabled = shown >= rounds.length;
    }
    function setPlayLabel(on) { playBtn.textContent = on ? "❚❚ Pause" : "▶ Run"; playBtn.setAttribute("aria-pressed", String(on)); }
    function stop() { if (timer) { clearInterval(timer); timer = null; } setPlayLabel(false); readout.setAttribute("aria-live", "polite"); }
    host.addEventListener("click", e => {
      const a = e.target.closest("[data-act]"); if (!a) return;
      const act = a.getAttribute("data-act");
      if (e.isTrusted) touched = true;
      if (act === "step") { stop(); shown = Math.min(rounds.length, shown + 1); draw(); }
      if (act === "reset") { stop(); shown = 0; draw(); }
      if (act === "play") {
        if (timer) { stop(); return; }
        if (shown >= rounds.length) shown = 0;
        setPlayLabel(true); readout.setAttribute("aria-live", "off");
        timer = setInterval(() => { shown++; draw(); if (shown >= rounds.length) stop(); }, reduceMotion.matches ? 60 : 520);
      }
    });
    $('[data-act="B"]', host).addEventListener("change", e => { touched = true; stop(); B = +e.target.value; run(); shown = 0; draw(); });
    run(); shown = 0; draw(); setPlayLabel(false);
    if (io && !reduceMotion.matches) {
      const o = new IntersectionObserver(es => {
        if (touched) { o.disconnect(); return; }
        if (es.some(x => x.isIntersecting)) { o.disconnect(); playBtn.click(); }
      }, { threshold: 0.6 });
      o.observe(host);
    } else { shown = rounds.length; draw(); }
  }

  /* ------------------------------------------------------------ generic frame player */
  function makePlayer(root, opts) {
    const state = { k: 0, playing: false, raf: 0, acc: 0, last: 0, hold: 0, dwelt: 0, userPaused: false };
    const dwellAt = k => (opts.dwell ? opts.dwell(k) : 0);
    const listeners = [], notify = () => { for (const f of listeners) f(); };
    function set(k) { state.k = Math.max(0, Math.min(opts.n - 1, k)); state.dwelt = 0; opts.draw(state.k); notify(); }
    function frame(ts) {
      if (!state.playing) return;
      if (!state.last) state.last = ts;
      const dt = Math.min(0.25, (ts - state.last) / 1000); state.last = ts;
      if (state.k >= opts.n - 1) {
        state.hold += dt;
        if (state.hold > (opts.endHold || 1.4)) { state.hold = 0; set(0); }
      } else if (state.dwelt < dwellAt(state.k)) {
        state.dwelt += dt;                                 // paused on an injection
      } else {
        state.acc += dt * opts.fps;
        while (state.acc >= 1 && state.k < opts.n - 1) {   // one step at a time, so a pause is never skipped
          state.acc -= 1; set(state.k + 1);
          if (dwellAt(state.k)) { state.acc = 0; break; }
        }
      }
      state.raf = requestAnimationFrame(frame);
    }
    function play(on) {
      if (on && state.playing) return;                     // one animation loop only
      state.playing = on;
      if (on) { state.last = 0; state.acc = 0; state.raf = requestAnimationFrame(frame); } else cancelAnimationFrame(state.raf);
      notify();
    }
    const userStop = () => { state.userPaused = true; play(false); };
    const toggle = () => { play(!state.playing); state.userPaused = !state.playing; };   // the floating bar's button
    if (io && !reduceMotion.matches) {
      new IntersectionObserver(es => {
        for (const x of es) {
          if (x.isIntersecting && !state.userPaused && !state.playing) play(true);
          else if (!x.isIntersecting && state.playing) play(false);
        }
      }, { threshold: 0.4 }).observe(root);
    }
    play(false);
    return { set, play, state, userStop, toggle, onChange: f => listeners.push(f) };
  }

  /* keep the playhead visible when the timeline scrolls horizontally (phones) */
  function follow(scroller, px) {
    if (!scroller || scroller.scrollWidth <= scroller.clientWidth + 2) return;
    if (!scroller.dataset.guarded) {                       // a user's own scroll wins for a few seconds
      scroller.dataset.guarded = "1";
      const mark = () => { scroller.dataset.userAt = String(Date.now()); };
      for (const ev of ["touchstart", "wheel", "pointerdown"]) scroller.addEventListener(ev, mark, { passive: true });
    }
    if (Date.now() - (+scroller.dataset.userAt || 0) < 4000) return;
    const l = scroller.scrollLeft, w = scroller.clientWidth;
    if (px < l + 24 || px > l + w - 24) scroller.scrollLeft = Math.max(0, px - w / 2);
  }

  /* ------------------------------------------------------------ DIAMOND Pong case study */
  async function initPongCase(PR, LW) {
    const root = $("#pong-case"); if (!root || !PR || !LW) return;
    const s10 = (LW.pong.seeds || []).find(s => s.seed === 10);
    const r10 = (PR.seeds || []).find(s => s.seed === 10);
    const single = PR.seed10_single || {}, sp = PR.seed10_sprites || {};
    const N = PR.n_steps || 100, IMG = 64;
    const src = { real: sp.real || "assets/pong/seed10_real.png", free: sp.free || "assets/pong/seed10_free.png" };
    for (const t of ["61", "70", "4"]) src["inj" + t] = (single[t] && single[t].sprite) || `assets/pong/seed10_inj${t}.png`;
    const imgs = {};
    await Promise.all(Object.entries(src).map(([k, u]) => loadImg(u).then(i => { imgs[k] = i; }).catch(() => {})));
    const cv = {}; for (const c of $$("canvas[data-c]", root)) { cv[c.dataset.c] = c.getContext("2d"); cv[c.dataset.c].imageSmoothingEnabled = false; }
    const chip = { real: $('[data-s="real"]', root), free: $('[data-s="free"]', root), inj: $('[data-s="inj"]', root) };
    const injLabel = $("[data-injlabel]", root), scroller = $(".tl-svg", root);
    let inj = "61";
    const cum = { real: r10.real_cum, free: r10.wm_cum, inj61: single["61"] ? single["61"].cum : r10.fix_cum,
                  inj70: single["70"] && single["70"].cum, inj4: single["4"] && single["4"].cum };
    const realRet = r10.real_return, wmRet = r10.wm_return;
    const sign = Math.sign(realRet - wmRet) || -1;
    const g = s10.phi.map(p => p * sign);
    const imagined = (() => { for (let k = 0; k < N; k++) if (cum.free[k] !== (k ? cum.free[k - 1] : 0)) return k; return 66; })();
    const fe = s10.frame_err || [], le = s10.latent_err || [];

    // laid out like the other case studies: the score so far, phi per step, then the two one-step prediction errors
    const W = 800, H = 336, x0 = 58, x1 = 790, aTop = 16, aBot = 92, pTop = 112, pBase = 164, eTop = 182, eBase = 228, lTop = 246, lBase = 292, axY = 310;
    const xs = lin(-0.5, N - 0.5, x0, x1), bw = (x1 - x0) / N, bx = k => xs(k - 0.5) + 0.5, bwid = Math.max(1, bw - 1);
    const s = svg(scroller, W, H, "Score so far in the real game, in DIAMOND's imagination and with the injected step, with phi, frame prediction error and latent prediction error per step below.", "group");
    const allCum = [].concat(cum.real, cum.free, ...["inj61", "inj70", "inj4"].map(k => cum[k] || []));
    const lo = Math.min(0, ...allCum), hi = Math.max(1, ...allCum), yc = lin(lo, hi, aBot, aTop + 16);
    for (let v = lo; v <= hi; v++) { el("line", { x1: x0, x2: x1, y1: yc(v), y2: yc(v), class: "gridline" }, s); text(s, x0 - 8, yc(v) + 4, scoreStr(v), { "text-anchor": "end", class: "mono", fill: C.mutedText }); }
    text(s, 0, aTop - 6, "score", { class: "mono", fill: C.ink2 });
    const bands = el("g", {}, s);
    const stepPath = arr => arr.map((v, k) => (k ? `V${yc(v).toFixed(1)}` : `M${xs(-0.5).toFixed(1)},${yc(v).toFixed(1)}`) + `H${xs(k + 0.5).toFixed(1)}`).join("");
    el("path", { d: stepPath(cum.real), fill: "none", stroke: C.real, "stroke-width": 2, "stroke-linejoin": "round" }, s);
    el("path", { d: stepPath(cum.free), fill: "none", stroke: C.wm, "stroke-width": 2, "stroke-linejoin": "round" }, s);
    const injPath = el("path", { fill: "none", stroke: C.fix, "stroke-width": 2, "stroke-linejoin": "round", "stroke-dasharray": "6 3" }, s);

    // phi in the direction of the gap: sampled, so the bars have no scale in points
    const pm = Math.max(...g.map(Math.abs)) || 1, yp = lin(0, pm, pBase, pTop);
    text(s, 0, pTop + 10, "φ̂", { fill: C.ink2, "font-size": 14 });
    el("line", { x1: x0, x2: x1, y1: pBase, y2: pBase, stroke: C.axis }, s);
    g.forEach((v, k) => {
      if (v > 0) bar(s, bx(k), pBase, bwid, pBase - yp(v), 1, { fill: C.fix });
      else if (v < 0) bar(s, bx(k), pBase, bwid, -Math.min(10, pBase - yp(-v)), 1, { fill: C.neg });
    });
    // one-step prediction errors from the real state: on frames ("pred error") and on latents
    const short = m => (m >= 10 ? String(Math.round(m)) : m >= 1 ? m.toFixed(1) : m.toPrecision(1));
    const errRow = (vals, top, base, lines) => {
      const m = Math.max(...vals) || 1, y = lin(0, m, base, top);
      text(s, 0, top + 22, lines[0], { class: "mono", fill: C.ink2 });
      text(s, 0, top + 36, lines[1], { class: "mono", fill: C.ink2 });
      text(s, x0 - 8, top + 8, short(m), { "text-anchor": "end", class: "mono", fill: C.mutedText });
      text(s, x0 - 8, base + 3, "0", { "text-anchor": "end", class: "mono", fill: C.mutedText });
      el("line", { x1: x0, x2: x1, y1: base, y2: base, stroke: C.axis }, s);
      vals.forEach((e, k) => { if (e > 0) bar(s, bx(k), base, bwid, base - y(e), 1, { fill: C.base }); });
    };
    errRow(fe, eTop, eBase, ["pred", "error"]);
    errRow(le, lTop, lBase, ["latent", "error"]);
    for (let k = 0; k < N; k++) {          // tooltips per step
      const hb = el("rect", { x: xs(k - 0.5), y: pTop - 4, width: bw, height: lBase - pTop + 6, fill: "transparent", class: "tl-hit" }, s);
      hb.addEventListener("pointermove", e => tip(e, `step ${k}`, [
        { value: g[k] ? (g[k] > 0 ? "toward" : "against") : "0", label: "φ̂, relative to the gap", color: g[k] ? C.fix : null },
        { value: fe[k] != null ? fe[k].toPrecision(2) : "–", label: "frame prediction error", color: C.base },
        { value: le[k] != null ? le[k].toFixed(2) : "–", label: "latent prediction error", color: C.base }]));
      hb.addEventListener("pointerleave", untip);
    }
    for (const k of [0, 25, 50, 75, 99]) text(s, xs(k), axY + 4, String(k), { "text-anchor": "middle", class: "mono", fill: C.mutedText });
    text(s, x1, axY + 22, "step t", { "text-anchor": "end", class: "mono", fill: C.mutedText });
    const ix = xs(imagined);
    el("line", { x1: ix, x2: ix, y1: aTop - 4, y2: lBase, stroke: C.wm, "stroke-dasharray": "3 3" }, s);
    text(s, ix + 6, aTop + 4, "imagined point", { class: "mono", fill: C.ink2 });
    const head = el("line", { y1: aTop - 8, y2: lBase + 2, stroke: C.ink, "stroke-width": 1.5, "pointer-events": "none" }, s);

    let player = null;
    // pause and highlight only for steps phi picked, not the prediction-error rankers' picks
    const phiPicks = new Set((r10.inj || []).map(String));
    const isPhiInjection = k => phiPicks.has(inj) && k === +inj;
    function draw(k) {
      for (const key of ["real", "free"]) if (imgs[key] && cv[key]) cv[key].drawImage(imgs[key], k * IMG, 0, IMG, IMG, 0, 0, IMG, IMG);
      const ik = "inj" + inj;
      if (imgs[ik] && cv.inj) cv.inj.drawImage(imgs[ik], k * IMG, 0, IMG, IMG, 0, 0, IMG, IMG);
      if (cv.inj) cv.inj.canvas.classList.toggle("inj-now", isPhiInjection(k));
      const v = { real: cum.real[k], free: cum.free[k], inj: cum[ik] ? cum[ik][k] : NaN };
      for (const key in chip) {
        if (!chip[key]) continue;
        chip[key].textContent = Number.isFinite(v[key]) ? scoreStr(v[key]) : "–";
        chip[key].classList.toggle("bad", key !== "real" && v[key] !== v.real);
      }
      head.setAttribute("x1", xs(k)); head.setAttribute("x2", xs(k));
      follow(scroller, xs(k) / W * scroller.scrollWidth);
    }
    player = makePlayer(root, { n: N, fps: PR.fps || 10, draw, dwell: k => (isPhiInjection(k) ? INJ_DWELL : 0) });
    const pbar = playerBar($(".screens", root), player, N, {
      now: k => `t = ${k}`, end: () => `t = ${N - 1}`,
      marks: () => (phiPicks.has(inj) ? [[(+inj - 0.5) / (N - 1), (+inj + 0.5) / (N - 1)]] : []),
    });
    // scrub anywhere on the chart, as on the others
    chartScrub(s, W, x0, x1, fr => player.set(Math.max(0, Math.min(N - 1, Math.round(fr * N - 0.5)))), playerHold(player));
    function setInj(t) {
      inj = t;
      for (const b of $$("[data-inj]", root)) b.setAttribute("aria-pressed", String(b.dataset.inj === t));
      injLabel.innerHTML = t === "61" ? FIX_BY.sampled : FIX_BY.error;
      injPath.setAttribute("d", cum["inj" + t] ? stepPath(cum["inj" + t]) : "");
      while (bands.firstChild) bands.firstChild.remove();
      el("rect", { x: xs(+t - 0.5), y: aTop - 4, width: bw, height: lBase - aTop + 4, fill: C.fix, "fill-opacity": 0.14 }, bands);
      draw(player.state.k); pbar.refresh();
      follow(scroller, xs(+t) / W * scroller.scrollWidth);
    }
    root.addEventListener("click", e => { const b = e.target.closest("[data-inj]"); if (b) setInj(b.dataset.inj); });
    setInj("61");
    player.set(0);
    follow(scroller, xs(55) / W * scroller.scrollWidth);
  }

  /* ------------------------------------------------------------ LeWM Cube case study */
  /* ------------------------------------------------------------ SuperMimic case study: a video in the player, with a synced timeline */
  const HUMANOID_CASES = {
    fall: {
      root: "#humanoid-case", yMax: 0.85,
      alt: "Cumulative return of the real rollout, the world model and the world model with six real chunks, with phi and prediction error per chunk below.",
      fall: SM => ({ step: SM.fall_step.real, label: "real fall", color: C.real }),
    },
  };

  function initHumanoidCase(SM, cfg) {
    const root = $(cfg.root); if (!root || !SM) return;
    const v = $("video", root), scroller = $(".tl-svg", root), injLabel = $("[data-injlabel]", root);
    const chip = { real: $('[data-s="real"]', root), wm: $('[data-s="wm"]', root), inj: $('[data-s="inj"]', root) };
    const labels = $(".panel-labels", root);
    labels.style.columnGap = `${(SM.gutter / SM.width * 100).toFixed(3)}%`;
    const HZ = 50, CS = SM.chunk, T = SM.players, N = SM.steps, SEC = SM.seconds;
    const chunkSpan = c => [c * CS / HZ, (c + 1) * CS / HZ];
    let inj = "fix";
    const stepOf = f => { const st = SM.video[inj].step; return st[Math.min(Math.max(0, f), st.length - 1)]; };

    const W = 800, H = 312, x0 = 58, x1 = 790, aTop = 16, aBot = 112, pTop = 130, pBase = 186, eTop = 204, eBase = 258, axY = 276;
    const xs = lin(0, SEC, x0, x1);
    const s = svg(scroller, W, H, cfg.alt, "group");
    const yc = lin(0, cfg.yMax, aBot, aTop);
    for (const t of [0, 0.2, 0.4, 0.6, 0.8].filter(t => t <= cfg.yMax)) { el("line", { x1: x0, x2: x1, y1: yc(t), y2: yc(t), class: "gridline" }, s); text(s, x0 - 8, yc(t) + 4, t.toFixed(1), { "text-anchor": "end", class: "mono", fill: C.mutedText }); }
    text(s, 0, aTop - 6, "return", { class: "mono", fill: C.ink2 });
    const bands = el("g", {}, s);
    const pathOf = arr => { let d = ""; for (let k = 0; k < N; k += 8) d += `${k ? "L" : "M"}${xs(k / HZ).toFixed(1)},${yc(arr[k]).toFixed(1)}`; return d; };
    el("path", { d: pathOf(SM.cum.real), fill: "none", stroke: C.real, "stroke-width": 2, "stroke-linejoin": "round" }, s);
    el("path", { d: pathOf(SM.cum.wm), fill: "none", stroke: C.wm, "stroke-width": 2, "stroke-linejoin": "round" }, s);
    const injPath = el("path", { fill: "none", stroke: C.fix, "stroke-width": 2, "stroke-linejoin": "round", "stroke-dasharray": "6 3" }, s);

    // phi in the direction of the gap: sampled estimates have no scale in return, so bars are relative to the largest
    const dir = Math.sign(SM.y.real - SM.y.wm) || 1, gd = SM.phi.map(p => p * dir);
    const pm = Math.max(...gd.map(Math.abs)) || 1, yp = lin(0, pm, pBase, pTop);
    const bw = xs(CS / HZ) - xs(0);
    text(s, 0, pTop + 10, "φ̂", { fill: C.ink2, "font-size": 14 });
    el("line", { x1: x0, x2: x1, y1: pBase, y2: pBase, stroke: C.axis }, s);
    gd.forEach((g, c) => {
      const bx = xs(chunkSpan(c)[0]) + 0.5, w = Math.max(1, bw - 1);
      if (g >= 0) bar(s, bx, pBase, w, pBase - yp(g), 1, { fill: C.fix });
      else bar(s, bx, pBase, w, -Math.min(10, pBase - yp(-g)), 1, { fill: C.neg });
    });
    const em = Math.max(...SM.chunk_error_m) * 1e3 || 1, ye = lin(0, em, eBase, eTop);
    text(s, 0, eTop + 26, "pred", { class: "mono", fill: C.ink2 });       // "pred error", over two lines to clear the bars
    text(s, 0, eTop + 40, "error", { class: "mono", fill: C.ink2 });
    text(s, x0 - 8, eTop + 8, `${Math.round(em)}`, { "text-anchor": "end", class: "mono", fill: C.mutedText });
    text(s, x0 - 8, eBase + 3, "0 mm", { "text-anchor": "end", class: "mono", fill: C.mutedText });
    el("line", { x1: x0, x2: x1, y1: eBase, y2: eBase, stroke: C.axis }, s);
    SM.chunk_error_m.forEach((e, c) => { if (e > 0) bar(s, xs(chunkSpan(c)[0]) + 0.5, eBase, Math.max(1, bw - 1), eBase - ye(e * 1e3), 1, { fill: C.base }); });
    for (let c = 0; c < T; c++) {          // tooltips per chunk
      const a = chunkSpan(c);
      const hb = el("rect", { x: xs(a[0]), y: pTop - 4, width: bw, height: eBase - pTop + 6, fill: "transparent", class: "tl-hit" }, s);
      hb.addEventListener("pointermove", e => tip(e, `${a[0].toFixed(2)}–${a[1].toFixed(2)} s`, [
        { value: `${Math.round(SM.chunk_error_m[c] * 1e3)} mm`, label: "prediction error after this chunk", color: C.base },
        { value: (gd[c] >= 0 ? "toward" : "against"), label: "φ̂, relative to the gap", color: C.fix }]));
      hb.addEventListener("pointerleave", untip);
    }
    for (let t = 0; t <= SEC; t += 5) text(s, xs(t), axY + 4, String(t), { "text-anchor": "middle", class: "mono", fill: C.mutedText });
    text(s, x1, axY + 22, "seconds", { "text-anchor": "end", class: "mono", fill: C.mutedText });
    const fall = cfg.fall(SM), fallX = xs(fall.step / HZ);
    el("line", { x1: fallX, x2: fallX, y1: aTop - 4, y2: eBase, stroke: fall.color, "stroke-dasharray": "3 3" }, s);
    text(s, fallX + 6, aTop + 4, fall.label, { class: "mono", fill: C.ink2 });
    const head = el("line", { y1: aTop - 8, y2: eBase + 2, stroke: C.ink, "stroke-width": 1.5, "pointer-events": "none" }, s);

    const paint = f => {
      const st = stepOf(f), k = Math.min(st, N - 1), t = st / HZ, third = SM.cum[inj][k];
      const fellBy = fell => fell != null && st >= fell;
      const say = (cum, fell) => fellBy(fell) ? `${cum.toFixed(2)} · fell` : `return ${cum.toFixed(2)}`;
      chip.real.textContent = say(SM.cum.real[k], SM.fall_step.real);
      chip.wm.textContent = say(SM.cum.wm[k], SM.fall_step.wm);
      chip.inj.textContent = say(third, SM.fall_step[inj]);
      chip.wm.classList.toggle("bad", Math.abs(SM.cum.wm[k] - SM.cum.real[k]) > 0.05);
      chip.inj.classList.toggle("bad", Math.abs(third - SM.cum.real[k]) > 0.05);
      head.setAttribute("x1", xs(t)); head.setAttribute("x2", xs(t));
      follow(scroller, xs(t) / W * scroller.scrollWidth);
      if (vb) vb.update();
    };
    let vb = null;
    const tracker = onVideoFrame(v, SM.fps, paint);
    const seek = t => {                    // first video frame at or after this time
      const st = SM.video[inj].step, want = t * HZ;
      let f = st.findIndex(x => x >= want); if (f < 0) f = st.length - 1;
      if (v.readyState >= 1) seekTo(v, (f + 0.01) / SM.fps);
    };
    function setInj(which, keep) {
      const t = keep ? stepOf(Math.floor(v.currentTime * SM.fps)) / HZ : 0, wasPaused = v.paused;
      inj = which;
      for (const b of $$("[data-inj]", root)) b.setAttribute("aria-pressed", String(b.dataset.inj === which));
      injLabel.innerHTML = which === "fix" ? FIX_BY.sampled : FIX_BY.error;
      injPath.setAttribute("d", pathOf(SM.cum[which]));
      while (bands.firstChild) bands.firstChild.remove();
      for (const c of SM.picks[which]) { const a = chunkSpan(c); el("rect", { x: xs(a[0]), y: aTop - 4, width: bw, height: eBase - aTop + 4, fill: C.fix, "fill-opacity": 0.14 }, bands); }
      const src = SM.video[which].src;
      if (v.dataset.loaded) {
        v.src = src; v.load();
        v.addEventListener("loadedmetadata", () => { seek(t); if (wasPaused) v.pause(); else updatePlayback(v); }, { once: true });
      }
      tracker.reset(); paint(0);
    }
    root.addEventListener("click", e => { const b = e.target.closest("[data-inj]"); if (b) setInj(b.dataset.inj, true); });
    v.addEventListener("click", () => toggleVideo(v, true));
    // scrub anywhere on the chart, and with the bar floating over the video
    const hold = videoHold(v);
    chartScrub(s, W, x0, x1, fr => seek(fr * SEC), hold);
    vb = videoBar(barHost(v), v, {
      fps: () => SM.fps, hold, now: f => `${(stepOf(f) / HZ).toFixed(1)} s`, end: () => `${SEC.toFixed(1)} s`,
      marked: f => inj === "fix" && SM.picks.fix.includes(Math.floor(stepOf(f) / CS)),
    });
    setInj("fix");
    v.preload = "auto"; v.src = SM.video.fix.src; v.dataset.loaded = "1";   // near the viewport by now: load it, so that scrubbing works before playing
    observeVideo(v);
  }

  /* ------------------------------------------------------------ driving case study: Alpamayo at a red light, NuRec as the real world, OmniDreams as the model */
  function initDrivingCase(DR) {
    const root = $("#driving-case"); if (!root || !DR) return;
    const v = $("video", root), scroller = $(".tl-svg", root), injLabel = $("[data-injlabel]", root);
    const chip = { real: $('[data-s="real"]', root), wm: $('[data-s="wm"]', root), inj: $('[data-s="inj"]', root) };
    const said = { real: $('[data-r="real"]', root), wm: $('[data-r="wm"]', root), inj: $('[data-r="inj"]', root) };
    for (const row of $$(".panel-labels", root)) row.style.columnGap = `${(DR.gutter / DR.width * 100).toFixed(3)}%`;
    const [W0, SEC] = DR.window, T = DR.players, span = c => [DR.spans[c][0], Math.min(DR.spans[c][1], SEC)];
    let inj = "fix";
    const timeOf = f => { const t = DR.video[inj].t; return t[Math.min(Math.max(0, f), t.length - 1)]; };
    const last = (list, t, at) => { let r = null; for (const x of list) { if (at(x) <= t + 1e-6) r = x; else break; } return r; };
    const metresAt = (k, t) => { const p = last(DR.metres[k], t, x => x[0]); return p ? p[1] : 0; };

    const W = 800, H = 312, x0 = 58, x1 = 790, aTop = 16, aBot = 112, pTop = 130, pBase = 186, eTop = 204, eBase = 258, axY = 276;
    const xs = lin(0, SEC, x0, x1);
    const s = svg(scroller, W, H, "Metres moved since 1 s in the real drive, the imagined drive and the imagined drive with two real chunks, with exact phi and prediction error per chunk below.", "group");
    const yMax = Math.ceil(Math.max(...DR.metres.wm.map(p => p[1])) + 0.25), yc = lin(0, yMax, aBot, aTop);
    for (let m = 0; m <= yMax; m++) { el("line", { x1: x0, x2: x1, y1: yc(m), y2: yc(m), class: "gridline" }, s); text(s, x0 - 8, yc(m) + 4, m ? String(m) : "0 m", { "text-anchor": "end", class: "mono", fill: C.mutedText }); }
    text(s, 0, aTop - 6, "moved", { class: "mono", fill: C.ink2 });
    el("rect", { x: x0, y: aTop - 4, width: xs(W0) - x0, height: aBot - aTop + 4, fill: C.grid, "fill-opacity": 0.45 }, s);
    text(s, (x0 + xs(W0)) / 2, aBot - 6, "not scored", { "text-anchor": "middle", class: "mono", fill: C.mutedText, "font-size": 11 });
    const bands = el("g", {}, s);
    const pathOf = trace => trace.map(([t, m], i) => `${i ? "L" : "M"}${xs(t).toFixed(1)},${yc(m).toFixed(1)}`).join("");
    el("path", { d: pathOf(DR.metres.real), fill: "none", stroke: C.real, "stroke-width": 2, "stroke-linejoin": "round" }, s);
    el("path", { d: pathOf(DR.metres.wm), fill: "none", stroke: C.wm, "stroke-width": 2, "stroke-linejoin": "round" }, s);
    const injPath = el("path", { fill: "none", stroke: C.fix, "stroke-width": 2, "stroke-linejoin": "round", "stroke-dasharray": "6 3" }, s);

    // exact phi, in metres: how much each chunk being imagined adds to the creep, averaged over the seeds
    // the drive shown is debugged with its own phi and prediction error when the data says so (rank "seed"), else the means over seeds
    const own = DR.rank === "seed";
    const PHI = own ? DR.phi_seed : DR.phi, ERR = own ? DR.errors_seed : DR.errors, ALONE = own ? DR.alone_seed : DR.alone, ONE = own ? DR.one_real_seed : DR.one_real;
    const pm = Math.max(...PHI.map(Math.abs)) || 1, yp = lin(0, pm, pBase, pTop);
    text(s, 0, pTop + 10, "φ", { fill: C.ink2, "font-size": 14 });
    text(s, x0 - 8, pTop + 8, `${pm.toFixed(2)}`, { "text-anchor": "end", class: "mono", fill: C.mutedText });
    text(s, x0 - 8, pBase + 3, "0 m", { "text-anchor": "end", class: "mono", fill: C.mutedText });
    el("line", { x1: x0, x2: x1, y1: pBase, y2: pBase, stroke: C.axis }, s);
    const em = Math.max(...ERR), ye = lin(0, em, eBase, eTop);
    text(s, 0, eTop + 32, "error", { class: "mono", fill: C.ink2 });
    text(s, x0 - 8, eTop + 8, em.toFixed(1), { "text-anchor": "end", class: "mono", fill: C.mutedText });
    text(s, x0 - 8, eBase + 3, "0", { "text-anchor": "end", class: "mono", fill: C.mutedText });
    el("line", { x1: x0, x2: x1, y1: eBase, y2: eBase, stroke: C.axis }, s);
    for (let c = 0; c < T; c++) {
      const [a, b] = span(c), bx = xs(a) + 1, w = Math.max(1, xs(b) - xs(a) - 2), p = PHI[c];
      if (p >= 0) bar(s, bx, pBase, w, pBase - yp(p), 2, { fill: C.fix });
      else bar(s, bx, pBase, w, -Math.min(10, pBase - yp(-p)), 2, { fill: C.neg });
      bar(s, bx, eBase, w, eBase - ye(ERR[c]), 2, { fill: C.base });
      const hb = el("rect", { x: xs(a), y: pTop - 4, width: xs(b) - xs(a), height: eBase - pTop + 6, fill: "transparent", class: "tl-hit" }, s);
      hb.addEventListener("pointermove", e => tip(e, `${DR.spans[c][0].toFixed(2)}–${DR.spans[c][1].toFixed(2)} s`, [
        { value: `${p.toFixed(2)} m`, label: own ? "φ, this drive" : "φ, mean over seeds", color: p >= 0 ? C.fix : C.neg },
        { value: ERR[c].toFixed(1), label: "prediction error, mean pixel difference out of 255", color: C.base },
        { value: `${ALONE[c].toFixed(2)} m`, label: "only this chunk imagined", color: C.wm },
        { value: `${ONE[c].toFixed(2)} m`, label: "only this chunk real", color: C.real }]));
      hb.addEventListener("pointerleave", untip);
    }
    for (let t = 0; t <= SEC; t++) text(s, xs(t), axY + 4, String(t), { "text-anchor": "middle", class: "mono", fill: C.mutedText });
    text(s, x1, axY + 22, "seconds", { "text-anchor": "end", class: "mono", fill: C.mutedText });
    const greenAt = DR.green_from ?? DR.red_until ?? SEC;  // NuRec's light is green from here (its red fades from red_until), as the decision colours
    if (greenAt < SEC) {
      el("line", { x1: xs(greenAt), x2: xs(greenAt), y1: aTop - 4, y2: eBase, stroke: C.real, "stroke-dasharray": "3 3" }, s);
      text(s, xs(W0) + 8, aTop + 4, "NuRec's light is red", { class: "mono", fill: C.ink2 });
      text(s, xs(greenAt) + 6, aTop + 4, "turns green", { class: "mono", fill: C.ink2 });
    } else text(s, xs(W0) + 8, aTop + 4, "NuRec's light is red throughout", { class: "mono", fill: C.ink2 });
    const head = el("line", { y1: aTop - 8, y2: eBase + 2, stroke: C.ink, "stroke-width": 1.5, "pointer-events": "none" }, s);

    const paint = f => {
      const t = timeOf(f), third = inj;
      const m = { real: metresAt("real", t), wm: metresAt("wm", t), inj: metresAt(third, t) };
      for (const k of ["real", "wm", "inj"]) {
        chip[k].textContent = `moved ${m[k].toFixed(2)} m`;
        showDecision(said[k], DR.decisions[k === "inj" ? third : k], t, DR.green_from ?? DR.red_until);
      }
      chip.wm.classList.toggle("bad", m.wm - m.real > 0.25);
      chip.inj.classList.toggle("bad", m.inj - m.real > 0.25);
      head.setAttribute("x1", xs(t)); head.setAttribute("x2", xs(t));
      follow(scroller, xs(t) / W * scroller.scrollWidth);
      if (vb) vb.update();
    };
    let vb = null;
    const tracker = onVideoFrame(v, DR.fps, paint);
    const seek = t => {
      const ts = DR.video[inj].t;
      let f = ts.findIndex(x => x >= t - 1e-6); if (f < 0) f = ts.length - 1;
      if (v.readyState >= 1) seekTo(v, (f + 0.01) / DR.fps);
    };
    function setInj(which, keep) {
      const t = keep ? timeOf(Math.floor(v.currentTime * DR.fps)) : 0, wasPaused = v.paused;
      inj = which;
      for (const b of $$("[data-inj]", root)) b.setAttribute("aria-pressed", String(b.dataset.inj === which));
      injLabel.innerHTML = which === "fix" ? FIX_BY.exact : FIX_BY.error;
      injPath.setAttribute("d", pathOf(DR.metres[which]));
      while (bands.firstChild) bands.firstChild.remove();
      for (const c of DR.picks[which]) { const [a, b] = span(c); el("rect", { x: xs(a), y: aTop - 4, width: xs(b) - xs(a), height: eBase - aTop + 4, fill: C.fix, "fill-opacity": 0.14 }, bands); }
      if (v.dataset.loaded) {
        v.src = DR.video[which].src; v.load();
        v.addEventListener("loadedmetadata", () => { seek(t); if (wasPaused) v.pause(); else updatePlayback(v); }, { once: true });
      }
      tracker.reset(); paint(0);
    }
    root.addEventListener("click", e => { const b = e.target.closest("[data-inj]"); if (b) setInj(b.dataset.inj, true); });
    v.addEventListener("click", () => toggleVideo(v, true));
    // scrub anywhere on the chart, and with the bar floating over the video
    const hold = videoHold(v);
    chartScrub(s, W, x0, x1, fr => seek(fr * SEC), hold);
    vb = videoBar(barHost(v), v, {
      fps: () => DR.fps, hold, now: f => `${timeOf(f).toFixed(1)} s`, end: () => `${SEC.toFixed(1)} s`,
      marked: f => inj === "fix" && DR.picks.fix.some(c => { const [a, b] = span(c); return timeOf(f) >= a && timeOf(f) < b; }),
    });
    setInj("fix");
    v.defaultPlaybackRate = v.playbackRate = 0.6;   // slower, so each decision's text can be read; a src swap keeps the default rate
    v.preload = "auto"; v.src = DR.video.fix.src; v.dataset.loaded = "1";
    observeVideo(v);
  }

  async function initCubeCase(CR, LW) {
    const root = $("#cube-case"); if (!root || !CR || !CR.ep26) return;
    const E = CR.ep26, NB = (CR.n_blocks || 10) + 1, BS = CR.block_steps || 5, IMG = 224;
    const strips = E.strips || {};
    const src = { real: strips.real || "assets/cube/ep26_real.jpg", wm: strips.wm || "assets/cube/ep26_wm.jpg",
                  fix: strips.fix || "assets/cube/ep26_fix.jpg", pe: strips.pe || "assets/cube/ep26_pe.jpg" };
    const imgs = {};
    await Promise.all(Object.entries(src).map(([k, u]) => loadImg(u).then(i => { imgs[k] = i; }).catch(() => {})));
    const cv = {}; for (const c of $$("canvas[data-c]", root)) cv[c.dataset.c] = c.getContext("2d");
    const chip = { real: $('[data-s="real"]', root), wm: $('[data-s="wm"]', root), inj: $('[data-s="inj"]', root) };
    const injLabel = $("[data-injlabel]", root), scroller = $(".tl-svg", root);
    const cc = E.cost_curve || {};
    const ep = LW && LW.cube && LW.cube.ep26;
    const phi = ep ? ep.phi : null;
    let inj = imgs.fix ? "fix" : "pe";
    for (const k of ["fix", "pe"]) if (!imgs[k]) { const b = $(`[data-inj="${k}"]`, root); if (b) b.disabled = true; }
    const injStep = { fix: E.fix_step ?? 35, pe: E.pe_step ?? 0 };

    const W = 800, H = 312, x0 = 50, x1 = 700, cTop = 16, cBot = 124, pTop = 150, pBase = 200, eTop = 218, eBase = 262, axY = 282;
    const xs = lin(0, (NB - 1) * BS, x0, x1);
    const s = svg(scroller, W, H, "Goal cost per step for the real rollout, LeWM's imagination and LeWM with one injected block, with exact phi and latent prediction error per block below.", "group");
    const lerr = ep && ep.err;                                // latent prediction error per block, from the real state
    const all = [].concat(cc.real || [], cc.wm || [], cc.fix || [], cc.pe || []).filter(Number.isFinite);
    const cmax = Math.max(450, ...all);
    const yc = lin(0, cmax, cBot, cTop);
    for (const v of niceTicks(0, cmax, 4)) { el("line", { x1: x0, x2: x1, y1: yc(v), y2: yc(v), class: "gridline" }, s); text(s, x0 - 8, yc(v) + 4, String(v), { "text-anchor": "end", class: "mono", fill: C.mutedText }); }
    text(s, 0, cTop - 4, "goal cost", { class: "mono", fill: C.ink2 });
    const dPath = (arr, from) => arr.slice(from).map((v, i) => `${i ? "L" : "M"}${xs((i + from) * BS).toFixed(1)},${yc(v).toFixed(1)}`).join("");
    if (cc.real) el("path", { d: dPath(cc.real, 0), fill: "none", stroke: C.real, "stroke-width": 2, "stroke-linejoin": "round" }, s);
    if (cc.wm) el("path", { d: dPath(cc.wm, 0), fill: "none", stroke: C.wm, "stroke-width": 2, "stroke-linejoin": "round" }, s);
    const injPath = el("path", { fill: "none", stroke: C.fix, "stroke-width": 2, "stroke-linejoin": "round", "stroke-dasharray": "6 3" }, s);
    const branch = el("circle", { r: 4, fill: C.fix, stroke: C.surface, "stroke-width": 2 }, s);
    const lbl = {};
    const endLbls = [];
    if (cc.real) endLbls.push({ key: "real", v: cc.real[NB - 1], str: `${Math.round(cc.real[NB - 1])} real` });
    if (cc.wm) endLbls.push({ key: "wm", v: cc.wm[NB - 1], str: `${Math.round(cc.wm[NB - 1])} LeWM` });
    endLbls.push({ key: "inj", v: 0, str: "" });
    for (const l of endLbls) lbl[l.key] = text(s, x1 + 10, 0, l.str, { class: "mono", fill: C.ink });
    function placeEnd(injV) {
      const items = endLbls.map(l => ({ key: l.key, y: yc(l.key === "inj" ? injV : l.v) + 4 })).sort((a, b) => a.y - b.y);
      for (let i = 1; i < items.length; i++) if (items[i].y - items[i - 1].y < 14) items[i].y = items[i - 1].y + 14;
      for (const it of items) lbl[it.key].setAttribute("y", it.y);
    }
    text(s, 0, pTop + 8, "φ", { fill: C.ink2, "font-size": 14 });
    el("line", { x1: x0, x2: x1, y1: pBase, y2: pBase, stroke: C.axis }, s);
    const injBand = el("rect", { y: cTop - 4, height: eBase - cTop + 6, fill: C.fix, "fill-opacity": 0.08 }, s);
    if (lerr) {                                               // the latent error row, as in the other case studies
      const em = Math.max(...lerr) || 1, ye = lin(0, em, eBase, eTop);
      text(s, 0, eTop + 22, "latent", { class: "mono", fill: C.ink2 });
      text(s, 0, eTop + 36, "error", { class: "mono", fill: C.ink2 });
      text(s, x0 - 8, eTop + 8, em >= 10 ? String(Math.round(em)) : em.toFixed(1), { "text-anchor": "end", class: "mono", fill: C.mutedText });
      text(s, x0 - 8, eBase + 3, "0", { "text-anchor": "end", class: "mono", fill: C.mutedText });
      el("line", { x1: x0, x2: x1, y1: eBase, y2: eBase, stroke: C.axis }, s);
      lerr.forEach((e, b) => bar(s, xs(b * BS) + 3, eBase, xs(BS) - xs(0) - 6, eBase - ye(e), 3, { fill: C.base }));
    }
    if (phi) {
      const gap = (E.real_cost ?? ep.real_cost) - (E.wm_cost ?? ep.wm_free);   // > 0: real cost above prediction
      const gdir = phi.map(p => -p * Math.sign(gap || 1));                      // phi is in return units (= −cost)
      const pm = Math.max(...gdir.map(Math.abs)) || 1, yp = lin(0, pm, pBase, pTop);
      gdir.forEach((v, b) => {
        const bx = xs(b * BS) + 3, w = xs(BS) - xs(0) - 6;
        if (v >= 0) bar(s, bx, pBase, w, pBase - yp(v), 3, { fill: C.fix });
        else bar(s, bx, pBase, w, -Math.min(8, pBase - yp(-v)), 2, { fill: C.neg });
        const hb = el("rect", { x: bx - 2, y: pTop - 4, width: w + 4, height: eBase - pTop + 6, fill: "transparent" }, s);
        const rows = [{ value: (phi[b] >= 0 ? "+" : "−") + Math.abs(phi[b]).toFixed(1), label: v >= 0 ? "exact φ, toward the gap (return units)" : "exact φ, against the gap", color: C.fix }];
        if (lerr) rows.push({ value: lerr[b].toFixed(1), label: "latent prediction error", color: C.base });
        hb.addEventListener("pointermove", e => tip(e, `step ${b * BS} · 5-step block`, rows));
        hb.addEventListener("pointerleave", untip);
      });
    }
    for (let t = 0; t <= (NB - 1) * BS; t += 10) text(s, xs(t), axY + 4, String(t), { "text-anchor": "middle", class: "mono", fill: C.mutedText });
    text(s, x1, axY + 22, "env step", { "text-anchor": "end", class: "mono", fill: C.mutedText });
    const head = el("line", { y1: cTop - 6, y2: eBase + 2, stroke: C.ink, "stroke-width": 1.5, "pointer-events": "none" }, s);

    // pause and highlight only for the block phi picked, not the prediction-error ranker's pick
    const isPhiInjection = k => inj === "fix" && k === Math.round(injStep.fix / BS);
    function draw(k) {
      for (const key of ["real", "wm"]) if (imgs[key] && cv[key]) cv[key].drawImage(imgs[key], k * IMG, 0, IMG, IMG, 0, 0, IMG, IMG);
      if (imgs[inj] && cv.inj) cv.inj.drawImage(imgs[inj], k * IMG, 0, IMG, IMG, 0, 0, IMG, IMG);
      if (cv.inj) cv.inj.canvas.classList.toggle("inj-now", isPhiInjection(k));
      const v = { real: cc.real && cc.real[k], wm: cc.wm && cc.wm[k], inj: cc[inj] && cc[inj][k] };
      for (const key in chip) if (chip[key]) chip[key].textContent = Number.isFinite(v[key]) ? `cost ${Math.round(v[key])}` : "cost –";
      head.setAttribute("x1", xs(k * BS)); head.setAttribute("x2", xs(k * BS));
      follow(scroller, xs(k * BS) / W * scroller.scrollWidth);
    }
    // the hero's Cube video's pace: a block every hold_per_block frames, phi's block held inj_hold frames longer, the last frame final_hold
    const VT = Object.assign({ fps: 24, hold_per_block: 14, inj_hold: 30, final_hold: 36 }, CR.video_timing);
    const player = makePlayer(root, { n: NB, fps: VT.fps / VT.hold_per_block, draw, endHold: VT.final_hold / VT.fps,
                                      dwell: k => (isPhiInjection(k) ? VT.inj_hold / VT.fps : 0) });
    // scrub anywhere on the chart, and with the bar floating over the frames
    chartScrub(s, W, x0, x1, fr => player.set(Math.round(fr * (NB - 1))), playerHold(player));
    const fixK = Math.round(injStep.fix / BS);
    const pbar = playerBar($(".screens", root), player, NB, {
      now: k => `step ${k * BS}`, end: () => `step ${(NB - 1) * BS}`,
      marks: () => (inj === "fix" ? [[(fixK - 0.5) / (NB - 1), (fixK + 0.5) / (NB - 1)]] : []),
    });
    function setInj(which) {
      inj = which;
      for (const b of $$("[data-inj]", root)) b.setAttribute("aria-pressed", String(b.dataset.inj === which));
      injLabel.innerHTML = which === "fix" ? FIX_BY.exact : FIX_BY.error;
      const arr = cc[which];
      if (arr) {
        // the injected rollout equals LeWM's own until the injected step; draw it from that branch point
        const from = Math.max(0, Math.min(NB - 1, Math.round(injStep[which] / BS)));
        injPath.setAttribute("d", dPath(arr, from));
        branch.setAttribute("cx", xs(from * BS)); branch.setAttribute("cy", yc(arr[from]));
        lbl.inj.textContent = `${Math.round(arr[NB - 1])} injected`;
        placeEnd(arr[NB - 1]);
      }
      injBand.setAttribute("x", xs(injStep[which])); injBand.setAttribute("width", xs(BS) - xs(0));
      draw(player.state.k); pbar.refresh();
    }
    root.addEventListener("click", e => { const b = e.target.closest("[data-inj]"); if (b && !b.disabled) setInj(b.dataset.inj); });
    setInj(inj);
    player.set(0);
  }

  /* ------------------------------------------------------------ gap-growth chart */
  function initGapChart(LW) {
    const card = $("#gap-chart"); if (!card || !LW) return;
    const G = LW.pong.gap48;
    const cs = [0].concat(G.curve_steps), mean = [0].concat(G.mean_curve), sd = [0].concat(G.std_curve);
    const ss = [0].concat(G.seed_steps), seeds = (G.per_seed || []).map(p => [0].concat(p.diff));
    const N = cs[cs.length - 1];
    const W = 560, H = 304, x0 = 44, x1 = 500, y0 = 262, y1 = 16;
    const s = svg($(".viz", card), W, H, "Mean over-prediction of DIAMOND versus horizon over 48 seeds: about +0.6 points after 100 steps rising to +23.9 after 2000, with one-standard-deviation band and per-seed curves.");
    const ymax = Math.max(30, ...seeds.flat(), ...mean.map((m, i) => m + sd[i])), ymin = Math.min(-2, ...seeds.flat());
    const x = lin(0, N, x0, x1), y = lin(ymin, ymax, y0, y1);
    for (const v of niceTicks(ymin, ymax, 5)) {
      el("line", { x1: x0, x2: x1, y1: y(v), y2: y(v), class: v === 0 ? null : "gridline", stroke: v === 0 ? C.axis : null }, s);
      text(s, x0 - 8, y(v) + 4, v > 0 ? "+" + v : String(v).replace("-", "−"), { "text-anchor": "end", class: "mono", fill: C.mutedText });
    }
    for (const t of [0, 500, 1000, 1500, 2000]) if (t <= N) text(s, x(t), y0 + 18, String(t), { "text-anchor": "middle", class: "mono", fill: C.mutedText });
    text(s, x1, y0 + 36, "steps", { "text-anchor": "end", class: "mono", fill: C.mutedText });
    const line = (xsArr, ysArr) => ysArr.map((v, i) => `${i ? "L" : "M"}${x(xsArr[i]).toFixed(1)},${y(v).toFixed(1)}`).join("");
    for (const c of seeds) el("path", { d: line(ss, c), fill: "none", stroke: C.wm, "stroke-opacity": 0.16, "stroke-width": 1 }, s);
    const band = line(cs, mean.map((m, i) => m + sd[i])) + mean.map((_, i) => i).reverse().map(i => `L${x(cs[i]).toFixed(1)},${y(mean[i] - sd[i]).toFixed(1)}`).join("") + "Z";
    el("path", { d: band, fill: C.wm, "fill-opacity": 0.12, stroke: "none" }, s);
    el("path", { d: line(cs, mean), fill: "none", stroke: C.wm, "stroke-width": 2.2, "stroke-linejoin": "round" }, s);
    const last = mean[mean.length - 1];
    el("circle", { cx: x(N), cy: y(last), r: 4.5, fill: C.wm, stroke: C.surface, "stroke-width": 2 }, s);
    text(s, x(N) - 8, y(last) - 12, fmt(last, 1) + " points", { "text-anchor": "end", class: "lbl-strong", fill: C.ink });
    const ch = el("g", { style: "display:none" }, s);
    const chl = el("line", { y1: y1, y2: y0, stroke: C.ink, "stroke-width": 1 }, ch);
    const chd = el("circle", { r: 4.5, fill: C.wm, stroke: C.surface, "stroke-width": 2 }, ch);
    const hit = el("rect", { x: x0, y: y1, width: x1 - x0, height: y0 - y1, fill: "transparent" }, s);
    hit.addEventListener("pointermove", e => {
      const r = s.getBoundingClientRect(); const px = (e.clientX - r.left) / r.width * W;
      const tt = Math.max(0, Math.min(N, (px - x0) / (x1 - x0) * N));
      let j = 0; for (let i = 0; i < cs.length; i++) if (Math.abs(cs[i] - tt) < Math.abs(cs[j] - tt)) j = i;
      ch.style.display = ""; chl.setAttribute("x1", x(cs[j])); chl.setAttribute("x2", x(cs[j]));
      chd.setAttribute("cx", x(cs[j])); chd.setAttribute("cy", y(mean[j]));
      tip(e, `after ${cs[j]} steps · 48 seeds`, [{ value: fmt(mean[j], 1) + " ± " + sd[j].toFixed(1), label: "predicted − real score", color: C.wm }]);
    });
    hit.addEventListener("pointerleave", () => { ch.style.display = "none"; untip(); });
    const tw = $("#gap-table");
    if (tw && G.horizons) {
      const t = document.createElement("table"); t.className = "data";
      const hd = t.createTHead().insertRow();
      for (const h of ["Horizon (steps)", "Predicted − real (mean ± s.d.)", "Seeds over-predicting"]) { const th = document.createElement("th"); th.textContent = h; hd.appendChild(th); }
      const tb = t.createTBody();
      for (const h of G.horizons) { const r = tb.insertRow(); r.insertCell().textContent = h.h; r.insertCell().textContent = `${fmt(h.mean, 1)} ± ${h.std.toFixed(1)}`; r.insertCell().textContent = `${h.n_over} / ${G.n_seeds}`; }
      tw.appendChild(t);
    }
  }

  /* ------------------------------------------------------------ long-horizon video */
  function initLong(PL) {
    const v = $("#long-video"); if (!v || !PL) return;
    observeVideo(v);
    v.addEventListener("click", () => toggleVideo(v, true));
    const N = PL.n_steps, rc = PL.real_cum, wc = PL.wm_cum;
    const chips = { real: $('[data-long="real"]'), wm: $('[data-long="wm"]') };
    const W = 560, H = 124, x0 = 34, x1 = 446, y0 = 102, y1 = 10;
    const s = svg($("[data-long-viz]"), W, H, `Cumulative score over ${N} steps: real ends at ${scoreStr(rc[N - 1])}, DIAMOND at ${scoreStr(wc[N - 1])}.`);
    const lo = Math.min(0, ...rc, ...wc), hi = Math.max(1, ...rc, ...wc);
    const x = lin(0, N - 1, x0, x1), y = lin(lo, hi, y0, y1);
    for (const t of niceTicks(lo, hi, 3)) { el("line", { x1: x0, x2: x1, y1: y(t), y2: y(t), class: "gridline" }, s); text(s, x0 - 6, y(t) + 4, String(t).replace("-", "−"), { "text-anchor": "end", class: "mono", fill: C.mutedText }); }
    const stride = Math.max(1, Math.floor(N / 400));
    const pth = arr => { let d = ""; for (let i = 0; i < N; i += stride) d += `${i ? "L" : "M"}${x(i).toFixed(1)},${y(arr[i]).toFixed(1)}`; return d + `L${x(N - 1).toFixed(1)},${y(arr[N - 1]).toFixed(1)}`; };
    el("path", { d: pth(rc), fill: "none", stroke: C.real, "stroke-width": 2 }, s);
    el("path", { d: pth(wc), fill: "none", stroke: C.wm, "stroke-width": 2 }, s);
    text(s, x1 + 8, y(wc[N - 1]) + 4, `DIAMOND ${scoreStr(wc[N - 1])}`, { class: "mono", fill: C.ink });
    text(s, x1 + 8, y(rc[N - 1]) + 4, `real ${scoreStr(rc[N - 1])}`, { class: "mono", fill: C.ink });
    const head = el("line", { y1: y1 - 4, y2: y0, stroke: C.ink, "stroke-width": 1 }, s);
    const dR = el("circle", { r: 4, fill: C.real, stroke: C.surface, "stroke-width": 2 }, s);
    const dW = el("circle", { r: 4, fill: C.wm, stroke: C.surface, "stroke-width": 2 }, s);
    onVideoFrame(v, PL.fps || 30, f => {
      const k = Math.min(N - 1, f);
      if (chips.real) chips.real.textContent = scoreStr(rc[k]);
      if (chips.wm) { chips.wm.textContent = scoreStr(wc[k]); chips.wm.classList.toggle("bad", wc[k] !== rc[k]); }
      head.setAttribute("x1", x(k)); head.setAttribute("x2", x(k));
      dR.setAttribute("cx", x(k)); dR.setAttribute("cy", y(rc[k]));
      dW.setAttribute("cx", x(k)); dW.setAttribute("cy", y(wc[k]));
    });
  }

  /* ------------------------------------------------------------ galleries */
  function railNav(rail) {
    const wrap = rail.closest(".rail-wrap");
    const prev = $('[data-rail="prev"]', wrap), next = $('[data-rail="next"]', wrap);
    const step = () => (rail.firstElementChild ? rail.firstElementChild.getBoundingClientRect().width + 16 : 300);
    prev.addEventListener("click", () => rail.scrollBy({ left: -step(), behavior: reduceMotion.matches ? "auto" : "smooth" }));
    next.addEventListener("click", () => rail.scrollBy({ left: step(), behavior: reduceMotion.matches ? "auto" : "smooth" }));
    const upd = () => { prev.disabled = rail.scrollLeft <= 8; next.disabled = rail.scrollLeft + rail.clientWidth >= rail.scrollWidth - 8; };
    rail.addEventListener("scroll", upd, { passive: true }); window.addEventListener("resize", upd); setTimeout(upd, 300);
    const fold = rail.closest("details");                  // a closed fold has no width, so measure again on opening
    if (fold) fold.addEventListener("toggle", upd);
    // posters load only when the rail approaches the viewport
    whenNear(rail, () => { for (const v of $$("video[data-poster]", rail)) { v.poster = v.dataset.poster; v.removeAttribute("data-poster"); } }, "600px 0px");
  }
  function card(cls, videoSrc, poster, labels, title, score, desc, chips, aria) {
    const c = document.createElement("article"); c.className = "case " + cls;
    const lab = document.createElement("div"); lab.className = "plabels"; lab.style.gridTemplateColumns = `repeat(${labels.length}, 1fr)`;
    for (const [k, t] of labels) { const sp = document.createElement("span"); const i = document.createElement("i"); i.className = "key " + k; sp.append(i, document.createTextNode(t)); lab.appendChild(sp); }
    const vd = document.createElement("div"); vd.className = "vid";
    const v = document.createElement("video"); v.muted = true; v.loop = true; v.playsInline = true; v.preload = "none"; v.setAttribute("playsinline", "");
    if (poster) v.dataset.poster = poster;
    v.src = videoSrc; v.setAttribute("aria-label", aria); v.title = "Click to pause or play";
    v.addEventListener("click", () => toggleVideo(v, true));
    vd.append(lab, v);
    const b = document.createElement("div"); b.className = "body";
    const ttl = document.createElement("div"); ttl.className = "ttl"; const tb = document.createElement("b"); tb.textContent = title; const sc = document.createElement("span"); sc.className = "score"; sc.textContent = score; ttl.append(tb, sc);
    const d = document.createElement("div"); d.className = "desc"; d.textContent = desc;
    b.append(ttl, d);
    if (chips && chips.length) { const ch = document.createElement("div"); ch.className = "inj"; for (const x of chips) { const s = document.createElement("span"); s.textContent = x; ch.appendChild(s); } b.appendChild(ch); }
    c.append(vd, b);
    observeVideo(v);
    return c;
  }
  function initPongRail(PR) {
    const rail = $("#pong-rail"); if (!rail || !PR) return;
    const seeds = (PR.seeds || []).slice().sort((a, b) => a.kmin_dir - b.kmin_dir || a.seed - b.seed);
    for (const s of seeds) {
      const n = s.inj.length;
      rail.appendChild(card("pong", s.video, s.poster, [["wm", "DIAMOND"], ["real", "real"], ["fix", "repaired"]],
        `seed ${s.seed}`, `real ${scoreStr(s.real_return)} · DIAMOND ${scoreStr(s.wm_return)}`,
        `Real score restored with ${n} injected real ${n === 1 ? "step" : "steps"}, ranked by φ̂ in the direction of the gap.`,
        s.inj.map(t => `t = ${t}`), `Pong seed ${s.seed}: DIAMOND imagination, real game, and DIAMOND with ${n} real steps injected.`));
    }
    railNav(rail);
  }
  function initTypes(ST) {
    const rail = $("#types-rail"), wrap = $("#types-table"); if (!ST) return;
    const title = r => r.condition ? `${r.type} · ${r.condition}` : r.type;
    const fellText = f => f > 0.5 ? `, falls ${Math.round(f * 100)}%` : "";
    if (rail) {
      for (const r of ST.rows.filter(x => x.video)) {
        const lab = [["wm", "imagines"], ["real", "real"], ["fix", `+ ${r.k} real`]];
        rail.appendChild(card("humanoid", r.video, r.poster, lab, title(r), `real ${r.y_real.toFixed(2)} · imagined ${r.y_wm.toFixed(2)}`,
          `${r.run}, seed ${r.seed}, ${r.clip}. With ${r.k} real ${r.k === 1 ? "chunk" : "chunks"} of ${r.players}, ranked by φ̂ in the direction of the gap, the return is ${r.y_fix.toFixed(2)}, closing ${Math.min(100, Math.round(r.gap_closed * 100))}% of the gap.`, [],
          `${title(r)}: the world model imagining, the real simulator, and the world model with ${r.k} real chunks.`));
      }
      railNav(rail);
    }
    if (wrap) {
      const t = document.createElement("table"); t.className = "data";
      const hd = t.createTHead().insertRow();
      for (const h of ["Type", "Model, seed, clip", "Real", "Imagined", '<span class="sym">φ̂</span> by direction', '<span class="sym">φ̂</span> by size', "Prediction error", "Earliest first"]) { const th = document.createElement("th"); th.innerHTML = h; hd.appendChild(th); }
      const tb = t.createTBody();
      for (const r of ST.rows) {
        const row = tb.insertRow();
        const best = Math.min(r.phi_dir, r.phi_abs, r.pred_error, r.earliest);
        for (const v of [title(r), `${r.run} ${r.seed}, ${r.clip}`, r.y_real.toFixed(2) + fellText(r.fell_real), r.y_wm.toFixed(2) + fellText(r.fell_wm)]) row.insertCell().textContent = v;
        for (const v of [r.phi_dir, r.phi_abs, r.pred_error, r.earliest]) { const c = row.insertCell(); c.textContent = v; if (v === best) c.className = "best"; }
      }
      wrap.appendChild(t);
    }
  }
  // ids "x{b}.{i}" are extra planner rollouts: batch b, environment i
  const cubeName = idx => { const m = /^x(\d+)\.(\d+)$/.exec(idx); return m ? `extra batch ${m[1]} · env ${m[2]}` : `episode ${idx}`; };
  function initCubeRail(CR, LW) {
    const rail = $("#cube-rail"); if (!rail || !CR) return;
    const byIdx = {}; if (LW) for (const c of LW.cube.cands) byIdx[c.idx] = c;
    const ex = (CR.examples || []).slice().sort((a, b) => (a.kmin_abs ?? 9) - (b.kmin_abs ?? 9));
    for (const e of ex) {
      const k = e.kmin_abs ?? (byIdx[e.idx] && byIdx[e.idx].kmin_abs);
      const tri = /triptych/.test(e.video || "");
      const labels = tri ? [["wm", "LeWM"], ["real", "real"], ["fix", "repaired"]] : [["wm", "LeWM imagines"], ["real", "real"]];
      rail.appendChild(card("cube", e.video, e.poster, labels, cubeName(e.idx),
        `goal cost: real ${Math.round(e.real_cost)} · LeWM ${Math.round(e.wm_cost)}`,
        k != null ? `Fails in the simulator; LeWM predicts success. Repaired with ${k} real ${k === 1 ? "block" : "blocks"} out of 10, ranked by exact |φ|.` : "",
        (e.repaired_steps || []).map(t => `step ${t}`), `Cube ${cubeName(e.idx)}: LeWM's imagined rollout, real rollout${tri ? ", and LeWM with the top-ranked real blocks injected" : ""}.`));
    }
    railNav(rail);
  }

  /* ------------------------------------------------------------ injections-needed dot plots */
  function dotPlot(card, rows, xmax, unit, geo) {
    if (!card) return;   // without its card, $(".viz", null) would find the first .viz on the page
    const g0 =Object.assign({ rowH: 66, r: 4.4, dy: 9 }, geo || {});
    const W = 560, rowH = g0.rowH, top = 10, x0 = 118, x1 = 540, H = top + rows.length * rowH + 42;
    const s = svg($(".viz", card), W, H, `Dot plot, one dot per episode: ${rows.map(r => `${r.name} ${r.mean.toFixed(1)} ± ${r.sd.toFixed(1)}`).join("; ")} ${unit}.`);
    const x = lin(0, xmax, x0, x1);
    for (const v of niceTicks(0, xmax, 5)) { el("line", { x1: x(v), x2: x(v), y1: top, y2: top + rows.length * rowH, class: "gridline" }, s); text(s, x(v), top + rows.length * rowH + 16, String(v), { "text-anchor": "middle", class: "mono", fill: C.mutedText }); }
    text(s, x1, top + rows.length * rowH + 34, unit, { "text-anchor": "end", class: "mono", fill: C.mutedText });
    rows.forEach((r, i) => {
      const yb = top + i * rowH + rowH - 14;
      text(s, 0, yb - 16, r.name, { class: r.ours ? "lbl-strong" : null, fill: r.ours ? C.ink : C.ink2 });
      text(s, 0, yb - 1, `${r.mean.toFixed(1)} ± ${r.sd.toFixed(1)}`, { class: "mono", fill: C.mutedText });
      const counts = {};
      const dots = r.vals.map((v, j) => { const c = counts[v] = (counts[v] || 0) + 1; return { v, c, id: r.ids[j] }; });
      const maxStack = Math.max(...Object.values(counts));
      const dy = Math.min(g0.dy, (rowH - 22) / Math.max(1, maxStack - 1));
      for (const d of dots) {
        const cx = x(d.v), cy = yb - (d.c - 1) * dy;
        el("circle", { cx, cy, r: g0.r, fill: r.ours ? C.fix : C.muted, stroke: C.surface, "stroke-width": g0.r > 4 ? 2 : 1.2 }, s);
        const hitc = el("circle", { cx, cy, r: Math.max(12, g0.r + 6), fill: "transparent" }, s);
        const u = unit.split(" ")[0], word = d.v === 1 ? u.replace(/s$/, "") : u;
        hitc.addEventListener("pointermove", e => tip(e, r.name, [{ value: `${d.v} ${word}`, label: `${r.idlabel(d.id)}` }]));
        hitc.addEventListener("pointerleave", untip);
      }
      el("line", { x1: x(r.mean), x2: x(r.mean), y1: yb + 6, y2: yb - rowH + 26, stroke: C.ink, "stroke-width": 2, "stroke-linecap": "round" }, s);
    });
  }
  function msd(a) { const m = a.reduce((p, c) => p + c, 0) / a.length; const v = a.reduce((p, c) => p + (c - m) * (c - m), 0) / (a.length - 1); return [m, Math.sqrt(v)]; }
  function initDotPlots(LW) {
    if (!LW) return;
    const P = LW.pong.seeds, Q = LW.cube.cands;
    const mk = (name, vals, ids, ours, idlabel) => { const [m, s] = msd(vals); return { name, vals, ids, ours, mean: m, sd: s, idlabel }; };
    const seed = id => `seed ${id}`;
    const pr = [mk("Recursive-φ", P.map(s => s.kmin_dir), P.map(s => s.seed), true, seed),
                mk("Frame error", P.map(s => s.kmin_frame), P.map(s => s.seed), false, seed),
                mk("Latent error", P.map(s => s.kmin_latent), P.map(s => s.seed), false, seed)];
    const pmax = Math.max(10, ...pr.flatMap(r => r.vals));
    dotPlot($("#inj-pong"), pr, Math.ceil(pmax / 5) * 5, "steps injected");
    const cr = [mk("Recursive-φ", Q.map(c => c.kmin_abs), Q.map(c => c.idx), true, cubeName),
                mk("Latent error", Q.map(c => c.kmin_prederr), Q.map(c => c.idx), false, cubeName)];
    dotPlot($("#inj-cube"), cr, 10, "blocks injected", { rowH: 132, r: 3.3, dy: 7.2 });
  }

  /* ------------------------------------------------------------ Atari sim-to-sim charts (paper Table 1) */
  function initAtari() {
    const L = [100, 300, 500, 1000, 3000];
    const series = [
      { name: "Recursive-φ", gap: [100, 100, 100, 100, 100], cost: [28, 34, 132, 148, 156], color: C.fix, w: 2.4 },
      { name: "Flat-φ", gap: [100, 100, 10, 0, 0], cost: [750, 4200, null, null, null], color: C.ink2, w: 1.8 },
      { name: "SHAP", gap: [100, 20, 0, 0, 0], cost: [1020, null, null, null, null], color: C.muted, w: 1.8, dash: "5 4" },
      { name: "LIME", gap: [0, 0, 0, 0, 0], cost: [null, null, null, null, null], color: "#b9b7ae", w: 1.8, dash: "2 3" },
    ];
    const draw = (card, key, ylog) => {
      if (!card) return;
      const W = 360, H = 232, x0 = 44, x1 = 268, y0 = 188, y1 = 12;   // drawn for half the column: the two charts sit side by side
      const s = svg($(".viz", card), W, H, key === "gap" ? "Transfer gap explained versus trajectory length: Recursive-phi 100% at every length; Flat-phi falls to 10% at L=500 and 0 after; SHAP 20% at L=300 and 0 after; LIME 0 everywhere." : "Rollouts needed versus trajectory length, log scale: Recursive-phi 28 to 156; Flat-phi 750 and 4200 then over the cap; SHAP 1020 then over the cap; LIME never within the cap.");
      const xi = lin(0, L.length - 1, x0, x1);
      const y = ylog ? log(10, 10000, y0, y1) : lin(0, 100, y0, y1);
      const ticks = ylog ? [10, 100, 1000, 10000] : [0, 25, 50, 75, 100];
      for (const v of ticks) { el("line", { x1: x0, x2: x1, y1: y(v), y2: y(v), class: "gridline" }, s); text(s, x0 - 8, y(v) + 4, ylog ? (v >= 1000 ? v / 1000 + "k" : String(v)) : v + "%", { "text-anchor": "end", class: "mono", fill: C.mutedText }); }
      L.forEach((l, i) => text(s, xi(i), y0 + 18, String(l), { "text-anchor": "middle", class: "mono", fill: C.mutedText }));
      text(s, x1, y0 + 36, "trajectory length L", { "text-anchor": "end", class: "mono", fill: C.mutedText });
      if (ylog) { el("line", { x1: x0, x2: x1, y1: y(5000), y2: y(5000), stroke: C.ink2, "stroke-dasharray": "3 3" }, s); text(s, x1, y(5000) - 5, "5k cap", { "text-anchor": "end", class: "mono", fill: C.ink2 }); }
      series.forEach((sr, si) => {
        const vals = sr[key], off = key === "gap" ? (si - 1.5) * 2.2 : 0;
        let d = "", pen = false;
        vals.forEach((v, i) => { if (v == null) { pen = false; return; } d += `${pen ? "L" : "M"}${xi(i).toFixed(1)},${(y(v) + off).toFixed(1)}`; pen = true; });
        if (d) el("path", { d, fill: "none", stroke: sr.color, "stroke-width": sr.w, "stroke-dasharray": sr.dash, "stroke-linejoin": "round" }, s);
        let li = -1;
        vals.forEach((v, i) => {
          if (v == null) return; li = i;
          el("circle", { cx: xi(i), cy: y(v) + off, r: 4, fill: sr.color, stroke: C.surface, "stroke-width": 2 }, s);
          const hc = el("circle", { cx: xi(i), cy: y(v) + off, r: 11, fill: "transparent" }, s);
          hc.addEventListener("pointermove", e => tip(e, `L = ${L[i]}`, [{ value: key === "gap" ? `${v}%` : `${v.toLocaleString()} rollouts`, label: sr.name, color: sr.color, dash: !!sr.dash }]));
          hc.addEventListener("pointerleave", untip);
        });
        if (sr.name === "Recursive-φ" && li >= 0) text(s, xi(li) + 10, y(vals[li]) + off + 4, sr.name, { class: "lbl-strong", fill: C.ink });
      });
      if (ylog) text(s, xi(4), y(5000) + 16, "LIME: never within cap", { "text-anchor": "end", class: "mono", fill: C.mutedText });
    };
    draw($("#atari-gap"), "gap", false);
    draw($("#atari-cost"), "cost", true);
  }

  /* ------------------------------------------------------------ misc */
  function initMisc() {
    for (const b of $$("[data-copy]")) b.addEventListener("click", async () => {
      const code = document.getElementById(b.dataset.copy);
      try { await navigator.clipboard.writeText(code.textContent); b.textContent = "Copied"; }
      catch (e) { const sel = document.getSelection(); sel.removeAllRanges(); sel.selectAllChildren(code); b.textContent = "Selected"; }
      setTimeout(() => (b.textContent = "Copy"), 1600);
    });
    for (const b of $$("[data-table]")) b.addEventListener("click", () => {
      const t = document.getElementById(b.dataset.table); t.hidden = !t.hidden;
      b.textContent = t.hidden ? "Show as table" : "Hide table"; b.setAttribute("aria-expanded", String(!t.hidden));
    });
    for (const a of $$('a[aria-disabled="true"]')) a.addEventListener("click", e => e.preventDefault());
    // 4.1's full episode gets the floating bar too, in video time: its caption points at 0:30 and 1:05
    const ep = $("#episode-video");
    if (ep) {
      const mmss = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
      const eb = videoBar(barHost(ep), ep, { fps: () => 30, hold: videoHold(ep), now: f => mmss(f / 30), end: () => (ep.duration ? mmss(ep.duration) : ""), marked: () => false });
      onVideoFrame(ep, 30, eb.update);
    }
    for (const v of $$("video[data-autoplay-visible]")) { observeVideo(v); if (!v.closest("#hero") && v.id !== "long-video") v.addEventListener("click", () => toggleVideo(v, true)); }
  }

  /* ------------------------------------------------------------ boot */
  async function boot() {
    renderMath();
    initMisc();
    initHybrid();
    initRecursiveDemo();
    initAtari();
    const [PR, LW, CR, PL, SM, ST, DR] = await Promise.all([
      getJSON("assets/data/pong_render.json").catch(() => null),
      getJSON("assets/data/learned_wm.json").catch(() => null),
      getJSON("assets/data/cube_render.json").catch(() => null),
      getJSON("assets/data/pong_long.json").catch(() => null),
      getJSON("assets/data/supermimic_case.json").catch(() => null),
      getJSON("assets/data/supermimic_types.json").catch(() => null),
      getJSON("assets/data/driving_case.json").catch(() => null),
    ]);
    const safe = (f, ...a) => { try { const r = f(...a); if (r && r.catch) r.catch(e => console.error(f.name, e)); } catch (e) { console.error(f.name, e); } };
    safe(initHero, PR, CR, SM, DR);
    whenNear($("#pong-case"), () => safe(initPongCase, PR, LW));
    whenNear($("#cube-case"), () => safe(initCubeCase, CR, LW));
    whenNear($("#humanoid-case"), () => safe(initHumanoidCase, SM, HUMANOID_CASES.fall));
    whenNear($("#driving-case"), () => safe(initDrivingCase, DR));
    safe(initGapChart, LW);
    safe(initLong, PL);
    safe(initPongRail, PR);
    safe(initCubeRail, CR, LW);
    safe(initTypes, ST);
    safe(initDotPlots, LW);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot); else boot();
})();
