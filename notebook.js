// notebook.js — focus mode. While you're sitting, Focus mode blurs the library
// around you and opens your own notebook: pages you can write, draw and erase on.
// The notebook is private: it is saved only in this browser, never sent anywhere.
(() => {
  const layer = $("focusLayer"), card = $("nbCard"), btn = $("focusBtn");
  const MAX_PAGES = 20;
  let book = store.get("notebook", null);
  if (!book || !Array.isArray(book.pages) || !book.pages.length) book = { pages: [[]], cur: 0 };
  book.cur = Math.min(book.cur | 0, book.pages.length - 1);
  // a notebook started on a phone gets tall pages, one started on a computer gets wide ones
  if (!book.size) book.size = innerWidth < innerHeight ? { w: 1000, h: 1400 } : { w: 1600, h: 1000 };
  let board = null, saveTimer = null, on = false;

  function ensureBoard() {
    if (board) return board;
    board = Board.create($("nbBoard"), {
      paper: "lines",
      label: "My notebook",
      w: book.size.w, h: book.size.h,
      fileName: () => `nook-notebook-page-${book.cur + 1}`,
      confirmClear: () => confirmClear(),
    });
    board.load(book.pages[book.cur]);
    board.on("change", saveSoon);
    return board;
  }
  let clearAsked = 0;
  function confirmClear() {
    if (Date.now() - clearAsked < 4000) return true;
    clearAsked = Date.now();
    toast("Clear this whole page? Press clear again to confirm.", 4000);
    return false;
  }

  function saveSoon() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(save, 500);
  }
  function save() {
    if (!board) return;
    book.pages[book.cur] = board.items().map(({ by, ...it }) => it);
    try {
      localStorage.setItem("nook:notebook", JSON.stringify(book));
    } catch {
      toast("Your notebook is full on this device. Save some pages as images and clear them.", 6000);
    }
  }

  function renderPages() {
    const box = $("nbPages");
    box.innerHTML = "";
    book.pages.forEach((_, i) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "nb-page";
      b.textContent = i + 1;
      b.setAttribute("aria-label", `Page ${i + 1}`);
      b.setAttribute("aria-pressed", String(i === book.cur));
      b.addEventListener("click", () => goTo(i));
      box.append(b);
    });
    if (book.pages.length < MAX_PAGES) {
      const add = document.createElement("button");
      add.type = "button";
      add.className = "nb-page add";
      add.textContent = "+";
      add.setAttribute("aria-label", "New page");
      add.addEventListener("click", () => { save(); book.pages.push([]); goTo(book.pages.length - 1); });
      box.append(add);
    }
  }
  function goTo(i) {
    if (board) { board.commitText(); save(); }
    book.cur = i;
    ensureBoard().load(book.pages[i]);
    renderPages();
    save();
  }

  function enter() {
    if (on) return;
    if (!World.seated) { toast("Sit at a desk first, then turn on Focus mode."); return; }
    on = true;
    document.body.classList.add("focus-mode");
    World.hold("focus", true);
    layer.hidden = false;
    if (World.isTouch || innerWidth <= 760) { $("dock").classList.add("compact"); $("dockMore").textContent = "More"; }
    place();
    showNotebook(store.get("nbOpen", true));
    btn.querySelector(".fb-label").textContent = "Exit focus";
    btn.setAttribute("aria-label", "Exit focus mode");
    btn.setAttribute("aria-pressed", "true");
    // nothing else should be open over your notebook
    setDrawer(null, false);
    if (window.Whiteboard) Whiteboard.close();
    if (window.Games) Games.close();
  }
  function exit() {
    if (!on) return;
    on = false;
    if (board) { board.commitText(); save(); }
    document.body.classList.remove("focus-mode");
    World.hold("focus", false);
    layer.hidden = true;
    btn.querySelector(".fb-label").textContent = "Focus mode";
    btn.setAttribute("aria-label", "Focus mode");
    btn.setAttribute("aria-pressed", "false");
  }
  // on phones the notebook sits just under the timer
  function place() {
    if (!on) return;
    const d = $("dock").getBoundingClientRect();
    layer.style.setProperty("--nb-top", Math.round(d.bottom + 8) + "px");
  }
  addEventListener("resize", () => { place(); if (board && !card.hidden) board.fit(); });

  function showNotebook(show) {
    card.hidden = !show;
    $("nbShow").hidden = show;
    store.set("nbOpen", show);
    if (show) {
      place();
      ensureBoard();
      renderPages();
      requestAnimationFrame(() => board.fit());
    }
  }

  btn.addEventListener("click", () => (on ? exit() : enter()));
  $("focusExit").addEventListener("click", exit);
  $("nbHide").addEventListener("click", () => { if (board) board.commitText(); showNotebook(false); });
  $("nbShow").addEventListener("click", () => showNotebook(true));
  $("focusExit2").addEventListener("click", exit);

  World.on("sit", () => { btn.hidden = false; });
  World.on("stand", () => { btn.hidden = true; exit(); });

  // F turns focus mode on and off; Escape leaves it
  document.addEventListener("keydown", (e) => {
    if (e.target.closest && e.target.closest("input, textarea, select")) return;
    if (e.key === "Escape" && on) { exit(); return; }
    if ((e.key === "f" || e.key === "F") && !e.ctrlKey && !e.metaKey && !e.altKey && World.seated) {
      if (!on && modalOpen()) return;
      e.preventDefault();
      on ? exit() : enter();
    }
  });

  // a gentle hint the first time someone starts studying at a desk
  let hinted = store.get("focusHint", false);
  $("startBtn").addEventListener("click", () => {
    if (hinted || on || !World.seated || timer.mode !== "focus") return;
    hinted = true;
    store.set("focusHint", true);
    setTimeout(() => toast(World.isTouch ? "Tip: tap Focus mode to blur the room and open your notebook." : "Tip: press F for Focus mode: the room blurs and your notebook opens.", 6000), 1500);
  });
  addEventListener("pagehide", save);

  window.Notebook = { enter, exit, get on() { return on; } };
})();
