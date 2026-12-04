/* Minimal SVG + tooltip helpers shared by the page's charts and players. */
(function () {
  const NS = "http://www.w3.org/2000/svg";

  function el(tag, attrs, parent) {
    const n = document.createElementNS(NS, tag);
    if (attrs) for (const k in attrs) if (attrs[k] !== undefined && attrs[k] !== null) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  }
  // text with optional subscript: str may be [main, sub] to render main<sub>sub</sub> via tspans
  function text(parent, x, y, str, attrs) {
    const t = el("text", Object.assign({ x, y }, attrs || {}), parent);
    if (Array.isArray(str)) {
      t.appendChild(document.createTextNode(str[0]));
      const s = el("tspan", { "baseline-shift": "sub", "font-size": "75%" }, t); s.textContent = str[1];
      if (str[2]) t.appendChild(document.createTextNode(str[2]));
    } else t.textContent = str;
    return t;
  }
  // role "img" for static charts, "group" for SVGs with focusable / interactive children
  function svg(container, w, h, label, role) {
    container.textContent = "";
    return el("svg", { viewBox: `0 0 ${w} ${h}`, class: "vz", role: role || "img", "aria-label": label || "" }, container);
  }
  const lin = (d0, d1, r0, r1) => {
    const f = v => r0 + (v - d0) / (d1 - d0 || 1) * (r1 - r0);
    f.inv = p => d0 + (p - r0) / (r1 - r0 || 1) * (d1 - d0);
    return f;
  };
  const log = (d0, d1, r0, r1) => {
    const a = Math.log10(d0), b = Math.log10(d1);
    return v => r0 + (Math.log10(v) - a) / (b - a) * (r1 - r0);
  };
  function niceTicks(lo, hi, n) {
    const span = hi - lo || 1, step0 = span / (n || 5);
    const mag = Math.pow(10, Math.floor(Math.log10(step0)));
    const err = step0 / mag;
    const step = (err >= 7.5 ? 10 : err >= 3.5 ? 5 : err >= 1.5 ? 2 : 1) * mag;
    const out = [];
    for (let v = Math.ceil(lo / step) * step; v <= hi + 1e-9; v += step) out.push(+v.toFixed(10));
    return out;
  }
  // bar with rounded data end, square at the baseline; negative h draws downward
  function bar(parent, x, y0, w, h, r, attrs) {
    r = Math.max(0, Math.min(r, Math.abs(h), w / 2));
    let d;
    if (h >= 0) {
      const yt = y0 - h;
      d = `M${x},${y0}V${yt + r}Q${x},${yt} ${x + r},${yt}H${x + w - r}Q${x + w},${yt} ${x + w},${yt + r}V${y0}Z`;
    } else {
      const yb = y0 - h;
      d = `M${x},${y0}V${yb - r}Q${x},${yb} ${x + r},${yb}H${x + w - r}Q${x + w},${yb} ${x + w},${yb - r}V${y0}Z`;
    }
    return el("path", Object.assign({ d }, attrs || {}), parent);
  }

  // ---- tooltip (textContent only; not a live region) ----
  const tipEl = () => document.getElementById("tip");
  function tip(evt, header, rows) {
    const t = tipEl(); if (!t) return;
    t.textContent = "";
    if (header) { const h = document.createElement("div"); h.className = "hd"; h.textContent = header; t.appendChild(h); }
    for (const r of rows) {
      const row = document.createElement("div"); row.className = "row";
      if (r.color) { const k = document.createElement("i"); k.className = "k"; k.style.borderColor = r.color; if (r.dash) k.style.borderTopStyle = "dashed"; row.appendChild(k); }
      const v = document.createElement("span"); v.className = "tv"; v.textContent = r.value; row.appendChild(v);
      if (r.label) { const l = document.createElement("span"); l.textContent = r.label; l.style.color = "#52514e"; row.appendChild(l); }
      t.appendChild(row);
    }
    const x = (evt.clientX ?? 0), y = (evt.clientY ?? 0);
    t.classList.add("on");
    const bw = t.offsetWidth, bh = t.offsetHeight;
    let left = x + 14, top = y + 14;
    if (left + bw > window.innerWidth - 8) left = x - bw - 14;
    if (top + bh > window.innerHeight - 8) top = y - bh - 14;
    t.style.left = Math.max(8, left) + "px"; t.style.top = Math.max(8, top) + "px";
  }
  function untip() { const t = tipEl(); if (t) t.classList.remove("on"); }
  function tipAt(node, header, rows) {
    const r = node.getBoundingClientRect();
    tip({ clientX: r.left + r.width / 2, clientY: r.top }, header, rows);
  }

  const fmt = (v, d) => (v > 0 ? "+" : v < 0 ? "−" : "") + Math.abs(v).toFixed(d ?? 0);

  window.VZ = { el, text, svg, lin, log, niceTicks, bar, tip, untip, tipAt, fmt };
})();
