// whiteboard.js — a shared whiteboard at each group table. Everyone sitting at the
// table sees the same board and can draw, write and erase on it live, like
// explaining something in one notebook in the middle of the table.
// Nothing is saved on the server: when the last person leaves the table, the board is gone
// (anyone can press "Save as image" first).
(() => {
  const layer = $("wbLayer"), btn = $("wbBtn");
  let tableId = null, board = null, unread = false, lastToast = 0;
  const isOpen = () => !layer.hidden;
  const meId = () => Net.me || "me";

  function ensureBoard() {
    if (board) return board;
    board = Board.create($("wbBoard"), {
      paper: "dots",
      label: "Shared whiteboard",
      me: meId,
      fileName: () => "nook-whiteboard",
      confirmClear: () => confirmOnce(),
    });
    board.on("op", (op) => { if (tableId) Net.tableSend("wb", op); });
    return board;
  }
  // clearing wipes it for everyone, so ask once
  let clearAsked = 0;
  function confirmOnce() {
    if (Date.now() - clearAsked < 4000) return true;
    clearAsked = Date.now();
    toast("This clears the board for everyone at the table. Press clear again to confirm.", 4000);
    return false;
  }

  function mates() {
    const t = World.myTable();
    return t ? t.mates.filter((m) => m.real).map((m) => m.name) : [];
  }
  function showWho() {
    const m = mates();
    $("wbWho").textContent = m.length
      ? "Drawing together with " + m.join(", ") + ". Everyone at this table sees it live."
      : Net.online ? "Everyone who sits at this table will see this board live." : "Sign in with your IUB email to draw together with others.";
  }
  function setUnread(v) {
    unread = v;
    btn.classList.toggle("has-new", v);
  }

  function open() {
    ensureBoard();
    layer.hidden = false;
    World.hold("whiteboard", true);
    setUnread(false);
    showWho();
    requestAnimationFrame(() => board.fit());
  }
  function close() {
    if (board) board.commitText();
    layer.hidden = true;
    World.hold("whiteboard", false);
  }

  function enter(t) {
    tableId = t.id;
    btn.hidden = false;
    ensureBoard().clear();
    setUnread(false);
  }
  function exit() {
    if (!tableId) return;
    tableId = null;
    btn.hidden = true;
    close();
    if (board) board.clear();
  }

  World.on("sit", () => {
    const t = World.myTable();
    if (t && t.kind === "group") enter(t); else exit();
  });
  World.on("stand", exit);

  // when you join a table's channel, ask the others what's already on the board
  Net.on("tableReady", (id) => {
    if (id !== tableId) return;
    Net.tableSend("wb?", { want: true });
  });

  // someone asked: one person answers (whoever's random wait runs out first)
  let answerTimer = null, answered = false;
  function answer() {
    if (!board || !board.size) return;
    answered = false;
    clearTimeout(answerTimer);
    answerTimer = setTimeout(() => {
      if (answered) return;
      const all = board.items();
      // send in pieces so each message stays small
      let chunk = [], size = 0;
      const send = () => { if (chunk.length) Net.tableSend("wb=", { items: chunk }); chunk = []; size = 0; };
      for (const it of all) {
        const s = JSON.stringify(it).length;
        if (size + s > 60000) send();
        chunk.push(it); size += s;
      }
      send();
    }, 150 + Math.random() * 700);
  }

  Net.on("tool", (m) => {
    if (!tableId || m.table !== tableId) return;
    if (!["wb", "wb?", "wb="].includes(m.kind)) return;
    // only people actually sitting at this table count
    if (World.tableOf(m.from) !== tableId) return;
    ensureBoard();
    if (m.kind === "wb?") { answer(); return; }
    if (m.kind === "wb=") { answered = true; board.merge(m.data && m.data.items); return; }
    board.apply(m.data, m.from);
    if (m.data && m.data.o === "clear") toast(`${World.nameOf(m.from)} cleared the whiteboard.`);
    if (!isOpen() && m.data && m.data.o === "add") {
      setUnread(true);
      if (Date.now() - lastToast > 30000) {
        lastToast = Date.now();
        toast(`${World.nameOf(m.from)} is drawing on the whiteboard. Open it from Chat → Whiteboard.`, 5000);
      }
    }
  });

  btn.addEventListener("click", open);
  $("wbClose").addEventListener("click", close);
  layer.addEventListener("pointerdown", (e) => { if (e.target === layer) close(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && isOpen() && !e.target.closest(".board-text")) close(); });
  setInterval(() => { if (isOpen()) showWho(); }, 2000);

  window.Whiteboard = { open, close };
})();
