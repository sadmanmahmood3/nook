// ai.js — the AI study helper panel. Ask a question (or send a photo of one) and
// Nook asks Google Gemini through functions/api/ask.js. The conversation stays in
// this browser only; Nook's server keeps no copy of the questions.
(() => {
  DRAWERS.aiPanel = "aiBtn";
  const list = $("aiList"), form = $("aiForm"), input = $("aiInput"), fileIn = $("aiFile");
  const MAX_KEEP = 30;
  let history = store.get("ai", []).filter((m) => m && (m.role === "user" || m.role === "model") && typeof m.text === "string");
  let photo = null;      // { mime, data, url } waiting to be sent
  let busy = false;

  // ---------- a small, safe Markdown renderer (bold, italics, code, lists, headings) ----------
  const esc = (s) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  function inline(s) {
    return esc(s)
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
      .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>");
  }
  function md(text) {
    const out = [];
    const blocks = String(text).split(/```/);
    blocks.forEach((b, i) => {
      if (i % 2 === 1) { // code block
        const nl = b.indexOf("\n");
        const code = nl >= 0 ? b.slice(nl + 1) : b;
        out.push(`<pre><code>${esc(code.replace(/\n$/, ""))}</code></pre>`);
        return;
      }
      let listType = null;
      const close = () => { if (listType) { out.push(`</${listType}>`); listType = null; } };
      for (const raw of b.split("\n")) {
        const line = raw.trimEnd();
        let m;
        if (!line.trim()) { close(); continue; }
        if ((m = line.match(/^#{1,6}\s+(.*)/))) { close(); out.push(`<h4>${inline(m[1])}</h4>`); continue; }
        if ((m = line.match(/^\s*[-*•]\s+(.*)/))) {
          if (listType !== "ul") { close(); out.push("<ul>"); listType = "ul"; }
          out.push(`<li>${inline(m[1])}</li>`); continue;
        }
        if ((m = line.match(/^\s*\d+[.)]\s+(.*)/))) {
          if (listType !== "ol") { close(); out.push("<ol>"); listType = "ol"; }
          out.push(`<li>${inline(m[1])}</li>`); continue;
        }
        close();
        out.push(`<p>${inline(line)}</p>`);
      }
      close();
    });
    return out.join("");
  }

  // ---------- messages ----------
  function bubble(m, opts = {}) {
    const li = document.createElement("li");
    li.className = "ai-msg " + (m.role === "user" ? "me" : "ai") + (opts.cls ? " " + opts.cls : "");
    if (m.role === "user") {
      if (m.photo) { const img = document.createElement("img"); img.src = m.photo; img.alt = "Your photo"; li.append(img); }
      if (m.text) { const p = document.createElement("p"); p.textContent = m.text; li.append(p); }
      if (!m.text && m.hadPhoto && !m.photo) { const p = document.createElement("p"); p.className = "muted"; p.textContent = "(photo)"; li.append(p); }
    } else {
      const body = document.createElement("div");
      body.className = "ai-body";
      body.innerHTML = md(m.text);
      li.append(body);
      if (!opts.cls) {
        const copy = document.createElement("button");
        copy.type = "button"; copy.className = "link-btn ai-copy"; copy.textContent = "Copy";
        copy.addEventListener("click", async () => {
          try { await navigator.clipboard.writeText(m.text); copy.textContent = "Copied"; setTimeout(() => (copy.textContent = "Copy"), 1500); }
          catch { toast("Couldn’t copy. Select the text instead."); }
        });
        li.append(copy);
      }
    }
    list.append(li);
    list.scrollTop = list.scrollHeight;
    return li;
  }
  function renderAll() {
    list.innerHTML = "";
    if (!history.length) {
      const li = document.createElement("li");
      li.className = "ai-hello";
      li.innerHTML = "<strong>Hi! I’m Nook’s study helper.</strong><span>Ask me to explain a topic, check your working, or quiz you. You can also send a photo of a question.</span>";
      list.append(li);
      for (const q of ["Explain recursion with a simple example", "Quiz me on photosynthesis", "How should I study for a maths exam?"]) {
        const b = document.createElement("button");
        b.type = "button"; b.className = "chip ai-try"; b.textContent = q;
        b.addEventListener("click", () => { input.value = q; input.focus(); });
        li.append(b);
      }
      return;
    }
    history.forEach((m) => bubble(m));
  }
  function remember() {
    history = history.slice(-MAX_KEEP);
    // photos are not kept: they would fill up the browser's storage
    store.set("ai", history.map(({ photo: p, ...m }) => ({ ...m, hadPhoto: m.hadPhoto || !!p })));
  }

  // ---------- photo ----------
  fileIn.addEventListener("change", async () => {
    const f = fileIn.files && fileIn.files[0];
    fileIn.value = "";
    if (!f) return;
    if (!/^image\//.test(f.type)) { toast("Pick a photo (JPG or PNG)."); return; }
    try { photo = await shrink(f); showPhoto(); }
    catch { toast("Couldn’t read that photo."); }
  });
  async function shrink(file) {
    const url = URL.createObjectURL(file);
    try {
      const img = await new Promise((ok, bad) => { const i = new Image(); i.onload = () => ok(i); i.onerror = bad; i.src = url; });
      const s = Math.min(1, 1400 / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement("canvas");
      c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      const dataUrl = c.toDataURL("image/jpeg", 0.85);
      return { mime: "image/jpeg", data: dataUrl.split(",")[1], url: dataUrl };
    } finally { URL.revokeObjectURL(url); }
  }
  function showPhoto() {
    const box = $("aiPhoto");
    box.hidden = !photo;
    box.innerHTML = "";
    if (!photo) return;
    const img = document.createElement("img"); img.src = photo.url; img.alt = "Photo to send";
    const x = document.createElement("button"); x.type = "button"; x.className = "drawer-close"; x.textContent = "×";
    x.setAttribute("aria-label", "Remove photo");
    x.addEventListener("click", () => { photo = null; showPhoto(); });
    box.append(img, x);
  }

  // ---------- asking ----------
  async function ask(text) {
    if (busy) return;
    if (!Net.online) {
      bubble({ role: "model", text: "Sign in with your IUB email to use the study helper." }, { cls: "err" });
      return;
    }
    busy = true;
    form.querySelector("button[type=submit]").disabled = true;
    const q = { role: "user", text, ...(photo ? { photo: photo.url, hadPhoto: true } : {}) };
    const sendPhoto = photo;
    photo = null; showPhoto();
    if (!history.length) list.innerHTML = "";
    history.push(q);
    bubble(q);
    const wait = bubble({ role: "model", text: "" }, { cls: "typing" });
    wait.querySelector(".ai-body").innerHTML = "<span class='dots3'><i></i><i></i><i></i></span>";
    try {
      const token = await Net.token();
      const messages = history.slice(-12).map((m, i, a) => ({
        role: m.role, text: m.text,
        ...(i === a.length - 1 && sendPhoto ? { image: { mime: sendPhoto.mime, data: sendPhoto.data } } : {}),
      }));
      const r = await fetch("api/ask", {
        method: "POST",
        headers: { "content-type": "application/json", authorization: "Bearer " + token },
        body: JSON.stringify({ messages }),
      });
      let data = {};
      try { data = await r.json(); } catch { /* not JSON */ }
      wait.remove();
      if (r.ok && data.reply) {
        const a = { role: "model", text: data.reply };
        history.push(a);
        bubble(a);
        remember();
      } else {
        // a question that got no answer is dropped from the conversation
        history.pop();
        remember();
        bubble({ role: "model", text: data.error || (r.status === 404 ? "The study helper isn’t set up on this site yet." : "Something went wrong. Try again.") }, { cls: "err" });
        if (!text) return;
        input.value = input.value || text; // give the question back so it can be sent again
      }
      if (typeof data.left === "number") $("aiLeft").textContent = `${data.left} question${data.left === 1 ? "" : "s"} left today.`;
    } catch {
      wait.remove();
      history.pop(); remember();
      bubble({ role: "model", text: "Couldn’t reach the study helper. Check your internet and try again." }, { cls: "err" });
      input.value = input.value || text;
    } finally {
      busy = false;
      form.querySelector("button[type=submit]").disabled = false;
    }
  }

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text && !photo) return;
    input.value = "";
    autosize();
    ask(text);
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); }
    if (e.key === "Escape") input.blur();
  });
  const autosize = () => { input.style.height = "auto"; input.style.height = Math.min(140, input.scrollHeight) + "px"; };
  input.addEventListener("input", autosize);

  $("aiNew").addEventListener("click", () => {
    history = []; remember(); photo = null; showPhoto(); renderAll();
  });
  $("aiBtn").addEventListener("click", () => {
    const open = $("aiPanel").hidden;
    setDrawer("aiPanel", open);
    if (open) {
      list.scrollTop = list.scrollHeight;
      if (!World.isTouch) input.focus();
    }
  });

  renderAll();
  window.AI = { md };
})();
