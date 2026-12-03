// board.js — a drawing surface used by the group whiteboard and the focus-mode notebook.
// Pen, highlighter, eraser and text, a few colours and sizes, undo, clear and
// "save as image". Everything on the board is a list of items (strokes and text),
// so a whiteboard can send each change to the other people at the table.
//
// Board coordinates are fixed (1600 × 1000) no matter how big the screen is,
// so a drawing looks the same on a laptop and on a phone.
window.Board = (() => {
  const DW = 1600, DH = 1000; // default size (the shared whiteboard)
  const COLORS = ["#1f2430", "#d64545", "#2f6fd6", "#2e9b5f", "#e08a1e", "#8a4fd0"];
  const SIZES = { pen: [3, 6, 12], hl: [18, 28, 40], eraser: [16, 34, 60], text: [22, 32, 46] };
  const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);

  function create(host, opts = {}) {
    const BW = opts.w || DW, BH = opts.h || DH;
    const paper = opts.paper || "dots"; // "dots" (whiteboard) or "lines" (notebook)
    const items = new Map();            // id -> item, in drawing order
    let tool = "pen", color = COLORS[0], sizeIx = 1;
    let mine = [];                      // ids I drew, for undo
    let drawing = null, pending = [], flushTimer = null;
    const listeners = { op: [], change: [] };
    const fire = (k, v) => listeners[k].forEach((f) => f(v));

    // ---------- DOM ----------
    host.classList.add("board");
    const wrap = document.createElement("div");
    wrap.className = "board-paper";
    const cv = document.createElement("canvas");
    cv.className = "board-canvas";
    cv.setAttribute("aria-label", opts.label || "Drawing board");
    wrap.append(cv);
    const bar = document.createElement("div");
    bar.className = "board-tools";
    host.append(bar, wrap);
    const ctx = cv.getContext("2d");

    const btn = (label, title, fn, cls = "") => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "bt " + cls;
      b.innerHTML = label;
      b.title = title;
      b.setAttribute("aria-label", title);
      b.addEventListener("click", fn);
      return b;
    };
    const ICON = {
      pen: '<svg viewBox="0 0 24 24"><path d="M4 20l4-1L19 8l-3-3L5 16l-1 4z"/></svg>',
      hl: '<svg viewBox="0 0 24 24"><path d="M5 19h6M9 15l-2 2 2 2 2-2M9 15l8-8 3 3-8 8"/></svg>',
      eraser: '<svg viewBox="0 0 24 24"><path d="M8 20h12M4 15l9-9 6 6-7 7H8z"/></svg>',
      text: '<svg viewBox="0 0 24 24"><path d="M5 6h14M12 6v13"/></svg>',
      undo: '<svg viewBox="0 0 24 24"><path d="M9 6L4 11l5 5M4 11h10a5 5 0 010 10h-3"/></svg>',
      clear: '<svg viewBox="0 0 24 24"><path d="M5 7h14M10 11v6M14 11v6M7 7l1 13h8l1-13M9 7V4h6v3"/></svg>',
      save: '<svg viewBox="0 0 24 24"><path d="M12 4v11M7 10l5 5 5-5M5 20h14"/></svg>',
    };
    const toolBtns = {};
    for (const [t, name] of [["pen", "Pen"], ["hl", "Highlighter"], ["eraser", "Eraser"], ["text", "Text"]]) {
      toolBtns[t] = btn(ICON[t], name, () => setTool(t), "tool");
      bar.append(toolBtns[t]);
    }
    const sep = () => { const s = document.createElement("span"); s.className = "bt-sep"; bar.append(s); };
    sep();
    const colorBtns = COLORS.map((c) => {
      const b = btn("", "Colour", () => { color = c; if (tool === "eraser") setTool("pen"); paintBar(); }, "swatchbtn");
      b.style.setProperty("--c", c);
      bar.append(b);
      return b;
    });
    sep();
    const sizeBtns = [0, 1, 2].map((i) => {
      const b = btn(`<i style="--d:${5 + i * 5}px"></i>`, ["Thin", "Medium", "Thick"][i], () => { sizeIx = i; paintBar(); }, "sizebtn");
      bar.append(b);
      return b;
    });
    sep();
    bar.append(btn(ICON.undo, "Undo my last change", undo));
    if (opts.clear !== false) bar.append(btn(ICON.clear, "Clear the board", () => {
      if (!items.size) return;
      if (opts.confirmClear && !opts.confirmClear()) return;
      clear(true);
    }));
    bar.append(btn(ICON.save, "Save as image", saveImage));

    function paintBar() {
      for (const [t, b] of Object.entries(toolBtns)) b.setAttribute("aria-pressed", String(t === tool));
      colorBtns.forEach((b, i) => b.setAttribute("aria-pressed", String(COLORS[i] === color && tool !== "eraser")));
      sizeBtns.forEach((b, i) => b.setAttribute("aria-pressed", String(i === sizeIx)));
      cv.style.cursor = tool === "text" ? "text" : tool === "eraser" ? "cell" : "crosshair";
    }
    function setTool(t) { commitText(); tool = t; paintBar(); }
    paintBar();

    // ---------- sizing ----------
    let scale = 1, dpr = 1;
    function fit() {
      const r = wrap.getBoundingClientRect();
      if (!r.width || !r.height) return;
      let w = r.width, h = w * BH / BW;
      if (h > r.height) { h = r.height; w = h * BW / BH; }
      dpr = Math.min(2, window.devicePixelRatio || 1);
      cv.style.width = w + "px"; cv.style.height = h + "px";
      cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
      scale = w / BW;
      draw();
    }
    const ro = new ResizeObserver(fit);
    ro.observe(wrap);

    // ---------- drawing ----------
    function drawPaper(c, s) {
      c.fillStyle = "#fffdf8";
      c.fillRect(0, 0, BW, BH);
      if (paper === "lines") {
        c.strokeStyle = "rgba(70,110,170,0.18)"; c.lineWidth = 2;
        for (let y = 80; y < BH; y += 56) { c.beginPath(); c.moveTo(0, y); c.lineTo(BW, y); c.stroke(); }
        c.strokeStyle = "rgba(214,69,69,0.25)";
        c.beginPath(); c.moveTo(110, 0); c.lineTo(110, BH); c.stroke();
      } else {
        c.fillStyle = "rgba(31,36,48,0.13)";
        for (let x = 40; x < BW; x += 40) for (let y = 40; y < BH; y += 40) c.fillRect(x - 1.5, y - 1.5, 3, 3);
      }
    }
    function drawItem(c, it) {
      if (it.t === "x") {
        c.fillStyle = it.c;
        c.font = `600 ${it.w}px Figtree, "Segoe UI", system-ui, sans-serif`;
        c.textBaseline = "top";
        String(it.s).split("\n").forEach((ln, i) => c.fillText(ln, it.p[0], it.p[1] + i * it.w * 1.25));
        return;
      }
      const p = it.p;
      if (p.length < 2) return;
      c.strokeStyle = it.c;
      c.lineWidth = it.w;
      c.lineCap = "round"; c.lineJoin = "round";
      c.globalAlpha = it.t === "h" ? 0.32 : 1;
      c.beginPath();
      c.moveTo(p[0], p[1]);
      if (p.length === 2) c.lineTo(p[0] + 0.1, p[1]);
      for (let i = 2; i < p.length; i += 2) c.lineTo(p[i], p[i + 1]);
      c.stroke();
      c.globalAlpha = 1;
    }
    // add just the newest bit of a pen line to the canvas (no full redraw),
    // so ink appears under your finger straight away
    function inkTail(it, from) {
      if (queued) return; // a full redraw is already on its way
      const p = it.p;
      if (p.length - from < 4) return;
      ctx.setTransform(scale * dpr, 0, 0, scale * dpr, 0, 0);
      ctx.strokeStyle = it.c;
      ctx.lineWidth = it.w;
      ctx.lineCap = "round"; ctx.lineJoin = "round";
      ctx.beginPath();
      ctx.moveTo(p[from], p[from + 1]);
      for (let i = from + 2; i < p.length; i += 2) ctx.lineTo(p[i], p[i + 1]);
      ctx.stroke();
    }
    let queued = false;
    function draw() {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        ctx.setTransform(scale * dpr, 0, 0, scale * dpr, 0, 0);
        drawPaper(ctx);
        for (const it of items.values()) drawItem(ctx, it);
      });
    }

    // ---------- input ----------
    const at = (e) => {
      const r = cv.getBoundingClientRect();
      return [Math.round(((e.clientX - r.left) / r.width) * BW), Math.round(((e.clientY - r.top) / r.height) * BH)];
    };
    let ptr = null;
    cv.addEventListener("pointerdown", (e) => {
      if (opts.readOnly && opts.readOnly()) return;
      if (ptr !== null || (e.pointerType === "mouse" && e.button !== 0)) return;
      e.preventDefault();
      const [x, y] = at(e);
      if (tool === "text") { startText(x, y); return; }
      ptr = e.pointerId;
      cv.setPointerCapture(e.pointerId);
      if (tool === "eraser") { eraseAt(x, y); return; }
      const it = { id: uid(), t: tool === "hl" ? "h" : "s", c: color, w: SIZES[tool][sizeIx], p: [x, y], by: opts.me ? opts.me() : "" };
      items.set(it.id, it);
      mine.push(it.id);
      drawing = it;
      pending = [];
      emitOp({ o: "add", it: { ...it, p: [x, y] } });
      draw();
    });
    cv.addEventListener("pointermove", (e) => {
      if (e.pointerId !== ptr) return;
      const co = e.getCoalescedEvents ? e.getCoalescedEvents() : null;
      const evs = co && co.length ? co : [e]; // some browsers give an empty list
      const from = drawing ? drawing.p.length - 2 : 0;
      for (const ev of evs) {
        const [x, y] = at(ev);
        if (tool === "eraser") { eraseAt(x, y); continue; }
        if (!drawing) continue;
        const p = drawing.p;
        const lx = p[p.length - 2], ly = p[p.length - 1];
        if (Math.abs(x - lx) + Math.abs(y - ly) < 3) continue; // skip tiny wiggles
        if (p.length > 4000) continue;                             // very long strokes stop growing
        p.push(x, y);
        pending.push(x, y);
      }
      if (pending.length && !flushTimer) flushTimer = setTimeout(flush, 120);
      if (drawing && drawing.t === "s") inkTail(drawing, from); else draw();
    });
    const end = (e) => {
      if (e.pointerId !== ptr) return;
      ptr = null;
      if (drawing) { flush(); draw(); fire("change"); } // one clean redraw when the line is finished
      drawing = null;
      if (tool === "eraser" && erased.length) { emitOp({ o: "del", ids: erased }); erased = []; fire("change"); }
    };
    cv.addEventListener("pointerup", end);
    cv.addEventListener("pointercancel", end);
    cv.addEventListener("lostpointercapture", end);

    function flush() {
      clearTimeout(flushTimer); flushTimer = null;
      if (drawing && pending.length) emitOp({ o: "pts", id: drawing.id, p: pending });
      pending = [];
    }

    // eraser removes whole strokes or words it touches
    let erased = [];
    function eraseAt(x, y) {
      const r = SIZES.eraser[sizeIx] / 2;
      let hit = false;
      for (const [id, it] of items) {
        if (touches(it, x, y, r)) { items.delete(id); erased.push(id); hit = true; }
      }
      if (hit) draw();
    }
    function touches(it, x, y, r) {
      if (it.t === "x") {
        ctx.font = `600 ${it.w}px Figtree, system-ui, sans-serif`;
        const lines = String(it.s).split("\n");
        const w = Math.max(...lines.map((l) => ctx.measureText(l).width)); // in board units: the font size is in board units
        const h = lines.length * it.w * 1.25;
        return x > it.p[0] - r && x < it.p[0] + w + r && y > it.p[1] - r && y < it.p[1] + h + r;
      }
      const p = it.p, rr = r + it.w / 2;
      for (let i = 0; i < p.length; i += 2) {
        const ax = p[i], ay = p[i + 1];
        const bx = i + 2 < p.length ? p[i + 2] : ax, by = i + 3 < p.length ? p[i + 3] : ay;
        const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
        const t = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / l2)) : 0;
        const qx = ax + t * dx - x, qy = ay + t * dy - y;
        if (qx * qx + qy * qy <= rr * rr) return true;
      }
      return false;
    }

    // ---------- text ----------
    let textBox = null;
    function startText(x, y) {
      commitText();
      const ta = document.createElement("textarea");
      ta.className = "board-text";
      ta.rows = 1;
      ta.maxLength = 300;
      ta.placeholder = "Type…";
      const size = SIZES.text[sizeIx];
      ta.style.left = (cv.offsetLeft + x * scale) + "px";
      ta.style.top = (cv.offsetTop + y * scale) + "px";
      ta.style.fontSize = (size * scale) + "px";
      ta.style.color = color;
      ta.dataset.x = x; ta.dataset.y = y; ta.dataset.size = size; ta.dataset.color = color;
      wrap.append(ta);
      textBox = ta;
      ta.focus();
      setTimeout(() => { if (textBox === ta) ta.focus(); }, 0);
      ta.addEventListener("keydown", (e) => {
        if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); commitText(); }
        if (e.key === "Escape") { e.stopPropagation(); ta.value = ""; commitText(); }
      });
      ta.addEventListener("blur", () => setTimeout(commitText, 0));
    }
    function commitText() {
      const ta = textBox;
      if (!ta) return;
      textBox = null;
      const s = ta.value.trim();
      ta.remove();
      if (!s) return;
      const it = { id: uid(), t: "x", c: ta.dataset.color, w: Number(ta.dataset.size), p: [Number(ta.dataset.x), Number(ta.dataset.y)], s, by: opts.me ? opts.me() : "" };
      items.set(it.id, it);
      mine.push(it.id);
      emitOp({ o: "add", it });
      draw();
      fire("change");
    }

    // ---------- actions ----------
    function undo() {
      commitText();
      while (mine.length) {
        const id = mine.pop();
        if (items.has(id)) {
          items.delete(id);
          emitOp({ o: "del", ids: [id] });
          draw(); fire("change");
          return;
        }
      }
    }
    function clear(send) {
      items.clear(); mine = [];
      if (send) emitOp({ o: "clear" });
      draw(); fire("change");
    }
    function saveImage() {
      commitText();
      const out = document.createElement("canvas");
      out.width = BW; out.height = BH;
      const c = out.getContext("2d");
      drawPaper(c);
      for (const it of items.values()) drawItem(c, it);
      out.toBlob((blob) => {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = (opts.fileName ? opts.fileName() : "nook-board") + ".png";
        document.body.append(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 20000);
      }, "image/png");
    }
    function emitOp(op) { fire("op", op); }

    // a change from someone else at the table
    function apply(op, from) {
      if (!op || typeof op !== "object") return;
      if (op.o === "add" && op.it && typeof op.it.id === "string") {
        const it = clean(op.it, from);
        if (it) items.set(it.id, it);
      } else if (op.o === "pts" && items.has(op.id) && Array.isArray(op.p)) {
        const it = items.get(op.id);
        if (from && it.by && it.by !== from) return; // only the person who drew it can extend it
        const p = op.p.slice(0, 2000).map(num);
        if (it.p.length + p.length <= 4002) it.p.push(...p);
      } else if (op.o === "del" && Array.isArray(op.ids)) {
        op.ids.slice(0, 2000).forEach((id) => items.delete(id));
      } else if (op.o === "clear") {
        items.clear();
      } else return;
      draw();
    }
    const num = (v) => Math.max(-50, Math.min(Math.max(BW, BH) + 50, Math.round(Number(v) || 0)));
    function clean(it, from) {
      if (!["s", "h", "x"].includes(it.t)) return null;
      if (!/^#[0-9a-f]{6}$/i.test(it.c || "")) return null;
      const w = Math.max(1, Math.min(80, Number(it.w) || 4));
      const p = Array.isArray(it.p) ? it.p.slice(0, 4002).map(num) : [];
      if (p.length < 2) return null;
      const out = { id: String(it.id).slice(0, 40), t: it.t, c: it.c, w, p, by: from || String(it.by || "") };
      if (it.t === "x") out.s = String(it.s || "").slice(0, 300);
      return out;
    }
    function load(list, from) {
      items.clear(); mine = [];
      for (const raw of list || []) { const it = clean(raw, raw.by); if (it) items.set(it.id, it); }
      draw();
    }
    function merge(list) {
      for (const raw of list || []) {
        if (items.has(raw.id)) continue;
        const it = clean(raw, raw.by);
        if (it) items.set(it.id, it);
      }
      draw();
    }

    return {
      on(k, f) { listeners[k].push(f); },
      apply, load, merge,
      items: () => [...items.values()],
      get size() { return items.size; },
      clear: () => clear(false),
      fit, commitText,
      destroy() { ro.disconnect(); },
    };
  }

  return { create };
})();
