// games.js — quick two-player games at café and group tables: Tic-tac-toe and
// Four in a row. Two people at the table play; everyone else at the table can watch.
// With nobody to play, you can play against the computer.
(() => {
  const layer = $("gameLayer"), btn = $("gameBtn"), boardEl = $("gameBoard");
  const GAMES = {
    ttt: { name: "Tic-tac-toe", cells: 9 },
    c4: { name: "Four in a row", cells: 42, cols: 7, rows: 6 },
  };
  const BOT = { id: "bot", name: "Computer" };
  let tableId = null;
  let st = null;
  let vsBot = false, botTimer = null, lastFrom = "";
  let lastInvite = 0;
  const me = () => Net.me || "me";
  const isOpen = () => !layer.hidden;

  function fresh(g, keep) {
    return {
      g, cells: Array(GAMES[g].cells).fill(""),
      x: keep ? keep.x : null, o: keep ? keep.o : null,
      start: "x", turn: "x", win: null, line: [],
      score: keep ? keep.score : { x: 0, o: 0 },
      seq: (keep ? keep.seq : st ? st.seq : 0) + 1,
    };
  }
  st = fresh("ttt");

  // ---------- rules ----------
  const TTT_LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
  function winner(g, c) {
    if (g === "ttt") {
      for (const l of TTT_LINES) if (c[l[0]] && c[l[0]] === c[l[1]] && c[l[1]] === c[l[2]]) return { side: c[l[0]], line: l };
      return c.every(Boolean) ? { side: "draw", line: [] } : null;
    }
    const { cols, rows } = GAMES.c4;
    const at = (r, k) => (r >= 0 && r < rows && k >= 0 && k < cols ? c[r * cols + k] : "");
    for (let r = 0; r < rows; r++) for (let k = 0; k < cols; k++) {
      const s = at(r, k);
      if (!s) continue;
      for (const [dr, dk] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
        const line = [0, 1, 2, 3].map((n) => [r + dr * n, k + dk * n]);
        if (line.every(([rr, kk]) => at(rr, kk) === s)) return { side: s, line: line.map(([rr, kk]) => rr * cols + kk) };
      }
    }
    return c.every(Boolean) ? { side: "draw", line: [] } : null;
  }
  // c4: the cell a disc dropped in this column lands on
  function drop(c, col) {
    const { cols, rows } = GAMES.c4;
    for (let r = rows - 1; r >= 0; r--) if (!c[r * cols + col]) return r * cols + col;
    return -1;
  }
  const legal = (g, c) => (g === "ttt" ? c.map((v, i) => (v ? -1 : i)).filter((i) => i >= 0)
    : [...Array(GAMES.c4.cols).keys()].filter((k) => drop(c, k) >= 0));
  function place(g, c, move, side) {
    const n = c.slice();
    const i = g === "ttt" ? move : drop(c, move);
    if (i < 0 || n[i]) return null;
    n[i] = side;
    return n;
  }

  // ---------- the computer (good enough to be fun, not unbeatable) ----------
  function botMove() {
    const g = st.g, c = st.cells, side = st.turn, other = side === "x" ? "o" : "x";
    const moves = legal(g, c);
    const wins = (s) => moves.find((m) => { const n = place(g, c, m, s); return n && winner(g, n) && winner(g, n).side === s; });
    let m = wins(side);
    if (m === undefined) m = wins(other);
    if (m === undefined && Math.random() < 0.85) {
      if (g === "ttt") m = [4, 0, 2, 6, 8].find((i) => moves.includes(i));
      else {
        // prefer the middle, but don't hand the other player a win on top
        const safe = moves.filter((k) => {
          const n = place(g, c, k, side);
          const above = drop(n, k);
          if (above < 0) return true;
          const n2 = n.slice(); n2[above] = other;
          return !(winner(g, n2) && winner(g, n2).side === other);
        });
        const pool = safe.length ? safe : moves;
        pool.sort((a, b) => Math.abs(a - 3) - Math.abs(b - 3) + (Math.random() - 0.5) * 2.5);
        m = pool[0];
      }
    }
    if (m === undefined) m = moves[Math.floor(Math.random() * moves.length)];
    return m;
  }

  // ---------- who is who ----------
  const atTable = (p) => p && (p.id === me() || p.id === BOT.id || (tableId && World.tableOf(p.id) === tableId));
  const player = (side) => (atTable(st[side]) ? st[side] : null);
  const mySide = () => (player("x") && st.x.id === me() ? "x" : player("o") && st.o.id === me() ? "o" : null);

  // ---------- changes ----------
  function commit(next) {
    st = next;
    document.dispatchEvent(new CustomEvent("nook:gamemove"));
    if (!vsBot && tableId) { lastFrom = me(); Net.tableSend("game", { st }); }
    render();
    if (vsBot && !st.win && st.turn === "o") {
      clearTimeout(botTimer);
      botTimer = setTimeout(() => { if (vsBot && !st.win && st.turn === "o") move(botMove(), true); }, 550);
    }
  }
  function take(side) {
    if (player(side) || mySide()) return;
    const next = { ...st, seq: st.seq + 1, [side]: { id: me(), name: World.nameOf("me") } };
    commit(next);
  }
  function move(m, byBot) {
    if (st.win) return;
    const side = st.turn;
    const p = player(side);
    if (!p) return;
    if (byBot ? p.id !== BOT.id : p.id !== me()) return;
    if (!byBot && !player(side === "x" ? "o" : "x")) { toast("Waiting for someone to join the game."); return; }
    const cells = place(st.g, st.cells, m, side);
    if (!cells) return;
    const w = winner(st.g, cells);
    const next = { ...st, cells, seq: st.seq + 1, turn: side === "x" ? "o" : "x", win: w ? w.side : null, line: w ? w.line : [] };
    if (w && w.side !== "draw") next.score = { ...st.score, [w.side]: st.score[w.side] + 1 };
    commit(next);
  }
  function again() {
    const start = st.start === "x" ? "o" : "x";
    commit({ ...fresh(st.g, st), start, turn: start });
  }
  function switchGame(g) {
    if (g === st.g) return;
    const keep = { x: st.x, o: st.o, score: { x: 0, o: 0 }, seq: st.seq };
    commit(fresh(g, keep));
  }
  function setBot(on) {
    vsBot = on;
    clearTimeout(botTimer);
    if (on) {
      st = { ...fresh(st.g), x: { id: me(), name: "You" }, o: BOT };
      render();
    } else {
      st = fresh(st.g);
      if (tableId) Net.tableSend("game?", {});
      render();
    }
  }

  // ---------- drawing ----------
  function nameOf(p) { return !p ? "" : p.id === me() ? "You" : p.name || "Someone"; }
  function render() {
    const g = GAMES[st.g];
    document.querySelectorAll("#gameTabs .seg").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.game === st.g)));
    $("gameBotBtn").textContent = vsBot ? "Play with your table" : "Play the computer";
    $("gameBotBtn").hidden = !tableId && vsBot; // always offer the computer; offer the table only when at one

    // seats
    for (const side of ["x", "o"]) {
      const slot = $("seat-" + side);
      slot.innerHTML = "";
      const mark = document.createElement("span");
      mark.className = "mark " + side;
      mark.textContent = st.g === "ttt" ? side.toUpperCase() : "";
      slot.append(mark);
      const p = player(side);
      if (p) {
        const n = document.createElement("strong");
        n.textContent = nameOf(p);
        slot.append(n);
        const s = document.createElement("span");
        s.className = "score";
        s.textContent = st.score[side];
        slot.append(s);
      } else if (!mySide() && !vsBot) {
        const b = document.createElement("button");
        b.type = "button"; b.className = "btn small primary-soft";
        b.textContent = "Play";
        b.addEventListener("click", () => take(side));
        slot.append(b);
      } else {
        const w = document.createElement("span");
        w.className = "waiting";
        w.textContent = "Waiting…";
        slot.append(w);
      }
      slot.classList.toggle("turn", !st.win && st.turn === side && !!player("x") && !!player("o"));
    }

    // status
    const mine = mySide();
    let s;
    if (st.win === "draw") s = "It’s a draw.";
    else if (st.win) s = player(st.win) ? (player(st.win).id === me() ? "You win! 🎉" : `${nameOf(player(st.win))} wins.`) : "Game over.";
    else if (!player("x") || !player("o")) s = mine ? "Waiting for someone at your table to press Play." : "Press Play to join a game.";
    else if (st.turn === mine) s = "Your turn.";
    else s = `${nameOf(player(st.turn))}’s turn.`;
    $("gameStatus").textContent = s;
    $("gameAgain").hidden = !st.win || (!mine && !vsBot);

    // board
    boardEl.className = "game-board " + st.g;
    boardEl.innerHTML = "";
    const canPlay = !st.win && mine && st.turn === mine && player("x") && player("o");
    if (st.g === "ttt") {
      st.cells.forEach((v, i) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "cell" + (v ? " " + v : "") + (st.line.includes(i) ? " won" : "");
        b.textContent = v ? v.toUpperCase() : "";
        b.setAttribute("aria-label", v ? v.toUpperCase() : `Empty square ${i + 1}`);
        b.disabled = !canPlay || !!v;
        b.addEventListener("click", () => move(i));
        boardEl.append(b);
      });
    } else {
      for (let k = 0; k < g.cols; k++) {
        const col = document.createElement("button");
        col.type = "button";
        col.className = "col";
        col.setAttribute("aria-label", `Drop in column ${k + 1}`);
        col.disabled = !canPlay || drop(st.cells, k) < 0;
        col.addEventListener("click", () => move(k));
        for (let r = 0; r < g.rows; r++) {
          const i = r * g.cols + k, v = st.cells[i];
          const d = document.createElement("span");
          d.className = "disc" + (v ? " " + v : "") + (st.line.includes(i) ? " won" : "");
          col.append(d);
        }
        boardEl.append(col);
      }
    }
  }

  // ---------- open / close ----------
  function open() {
    layer.hidden = false;
    World.hold("games", true);
    btn.classList.remove("has-new");
    if (!tableId && !vsBot) setBot(true);
    render();
  }
  function close() { layer.hidden = true; World.hold("games", false); }

  function enter(t) {
    tableId = t.id;
    btn.hidden = false;
    vsBot = false;
    st = fresh("ttt");
    render();
  }
  function exit() {
    if (!tableId) return;
    tableId = null;
    btn.hidden = true;
    clearTimeout(botTimer);
    vsBot = false;
    close();
  }
  World.on("sit", () => {
    const t = World.myTable();
    if (t && t.chat) enter(t); else exit();
  });
  World.on("stand", exit);
  Net.on("tableReady", (id) => { if (id === tableId) Net.tableSend("game?", {}); });

  let answerTimer = null;
  Net.on("tool", (m) => {
    if (!tableId || m.table !== tableId || !["game", "game?"].includes(m.kind)) return;
    if (World.tableOf(m.from) !== tableId) return;
    if (m.kind === "game?") {
      if (vsBot || st.seq <= 1) return;
      clearTimeout(answerTimer);
      answerTimer = setTimeout(() => Net.tableSend("game", { st }), 100 + Math.random() * 500);
      return;
    }
    if (vsBot) return;
    const n = m.data && m.data.st;
    if (!valid(n)) return;
    // newest state wins; ties go to the lower id so everyone agrees
    if (n.seq < st.seq || (n.seq === st.seq && m.from > lastFrom && lastFrom)) return;
    const before = st;
    st = n; lastFrom = m.from;
    document.dispatchEvent(new CustomEvent("nook:gamemove"));
    render();
    // someone is looking for an opponent
    const waiting = (player("x") && !player("o")) || (!player("x") && player("o"));
    if (waiting && !mySide() && !isOpen() && (!before.x || !before.o || before.seq < n.seq) && Date.now() - lastInvite > 20000) {
      lastInvite = Date.now();
      btn.classList.add("has-new");
      toast(`${World.nameOf(m.from)} wants to play ${GAMES[st.g].name}. Open Chat → Games to join.`, 5000);
    }
    if (mySide() && !isOpen() && st.turn === mySide() && !st.win) btn.classList.add("has-new");
  });
  function valid(n) {
    if (!n || !GAMES[n.g] || !Array.isArray(n.cells) || n.cells.length !== GAMES[n.g].cells) return false;
    if (!n.cells.every((v) => v === "" || v === "x" || v === "o")) return false;
    if (!["x", "o"].includes(n.turn) || !Number.isFinite(n.seq)) return false;
    for (const s of ["x", "o"]) if (n[s] && (typeof n[s].id !== "string" || n[s].id === BOT.id)) return false;
    n.line = Array.isArray(n.line) ? n.line.filter(Number.isInteger) : [];
    n.score = { x: Math.max(0, n.score && n.score.x | 0), o: Math.max(0, n.score && n.score.o | 0) };
    if (n.x) n.x = { id: n.x.id, name: String(n.x.name || "").slice(0, 24) };
    if (n.o) n.o = { id: n.o.id, name: String(n.o.name || "").slice(0, 24) };
    return true;
  }

  btn.addEventListener("click", open);
  $("gameClose").addEventListener("click", close);
  $("gameAgain").addEventListener("click", again);
  $("gameBotBtn").addEventListener("click", () => setBot(!vsBot));
  document.querySelectorAll("#gameTabs .seg").forEach((b) => b.addEventListener("click", () => {
    if (vsBot) { st = { ...fresh(b.dataset.game), x: { id: me(), name: "You" }, o: BOT }; render(); }
    else switchGame(b.dataset.game);
  }));
  layer.addEventListener("pointerdown", (e) => { if (e.target === layer) close(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && isOpen()) close(); });
  setInterval(() => { if (isOpen()) render(); }, 2000); // notice when a player leaves the table

  window.Games = { open, close };
})();
