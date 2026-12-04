// net.js — everything that talks to Supabase: sign-in, who is in the library,
// movement, and shared files. If Supabase can't be reached, Nook keeps working solo.
const Net = (() => {
  const cfg = window.NOOK_CONFIG || {};
  const BUCKET = "materials";
  let sb = null;
  let me = null;
  let room = null;
  let online = false;
  let state = {};          // what others see about you (avatar, desk, timer, position)
  let trackTimer = null;
  const handlers = {};

  const on = (name, fn) => { (handlers[name] = handlers[name] || []).push(fn); };
  const emit = (name, arg) => (handlers[name] || []).forEach((fn) => fn(arg));

  const DOMAIN = String(cfg.domain || "iub.edu.bd").toLowerCase();
  let user = null;
  let admin = false;

  function client() {
    if (!sb) sb = window.supabase.createClient(cfg.url, cfg.key);
    return sb;
  }
  const configured = () => cfg.url && cfg.key && !cfg.key.startsWith("PASTE_") && window.supabase;
  const isAllowed = (email) => String(email || "").toLowerCase().endsWith("@" + DOMAIN);

  // returns { status: "online" | "login" | "offline", error? }
  async function start(initial) {
    if (!configured()) return { status: "offline" };
    try {
      const { data: { session } } = await client().auth.getSession();
      if (!session) return { status: "login" };
      if (!isAllowed(session.user.email)) {
        const email = session.user.email;
        await sb.auth.signOut();
        return { status: "login", error: email ? `${email} isn’t an IUB address. Pick your @${DOMAIN} account.` : null };
      }
      user = session.user;
      me = user.id;
      const { data: st } = await sb.rpc("my_status");
      if (st && st.blocked) return { status: "blocked" };
      admin = !!(st && st.admin);
      state = { ...initial, id: me };
      joinRoom();
      await loadShares();
      watchShares();
      online = true;
      return { status: "online" };
    } catch (err) {
      console.warn("Nook is running offline:", err);
      return { status: "offline" };
    }
  }

  // Google sign-in; hd= asks Google to show IUB accounts first
  async function signIn() {
    const { error } = await client().auth.signInWithOAuth({
      provider: "google",
      options: {
        redirectTo: location.origin + location.pathname,
        queryParams: { hd: DOMAIN, prompt: "select_account" },
      },
    });
    if (error) throw error;
  }
  async function signOut() {
    try { await client().auth.signOut(); } catch { /* ignore */ }
  }

  // ---------- the library room: presence + movement ----------
  function joinRoom() {
    room = sb.channel("library-main", {
      config: { private: true, presence: { key: me }, broadcast: { self: false } },
    });

    room.on("presence", { event: "sync" }, () => {
      const people = [];
      const all = room.presenceState();
      for (const key in all) {
        if (key === me) continue;
        const metas = all[key];
        if (metas && metas.length) people.push(metas[metas.length - 1]);
      }
      emit("people", people);
    });

    room.on("broadcast", { event: "pos" }, ({ payload }) => {
      if (payload && payload.id !== me) emit("pos", payload);
    });
    room.on("broadcast", { event: "wave" }, ({ payload }) => {
      if (payload && typeof payload.from === "string" && payload.from !== me) emit("wave", { from: payload.from, to: String(payload.to || "") });
    });

    room.subscribe(async (status) => {
      if (status === "SUBSCRIBED") {
        await room.track(state);
        emit("status", "online");
        visitBegin();
      } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
        emit("status", "offline");
      }
    });
  }

  // ---------- visit history (only admins can see it) ----------
  // When you're in the library, Nook notes that you're here once a minute.
  // If the visits table isn't set up yet (supabase/visits.sql), this quietly does nothing.
  let visitId = null, visitTimer = null;
  const myName = () => String((state && state.look && state.look.name) || "").slice(0, 40);
  async function visitStart() {
    try {
      const { data, error } = await sb.rpc("visit_start", { n: myName() });
      if (!error && data) visitId = data;
    } catch { /* not set up yet */ }
  }
  async function visitPing() {
    if (!visitId) return visitStart();
    try {
      const { data, error } = await sb.rpc("visit_ping", { v: visitId, n: myName() });
      if (!error && data === false) { visitId = null; await visitStart(); }
    } catch { /* offline for a moment */ }
  }
  function visitBegin() {
    if (visitTimer) return;
    visitStart();
    visitTimer = setInterval(() => { if (room) visitPing(); }, 60000);
  }
  function visitEnd() {
    if (!visitTimer) return;
    clearInterval(visitTimer);
    visitTimer = null;
    if (visitId) visitPing(); // note the time you left
  }

  // change what others see about you (sent at most ~3 times a second)
  function update(partial) {
    state = { ...state, ...partial };
    if (!room) return;
    clearTimeout(trackTimer);
    trackTimer = setTimeout(() => { if (room) room.track(state); }, 300);
  }

  function sendPos(x, y, moving) {
    if (!room) return;
    room.send({ type: "broadcast", event: "pos", payload: { id: me, x: Math.round(x), y: Math.round(y), m: moving } });
  }

  // ---------- table chat ----------
  // Each café and group table has its own live channel. Messages go only to the
  // people sitting at that table and are never saved: when you stand up, they're gone.
  let table = null, tableId = null;
  function joinTable(id) {
    if (!sb || !me) return;
    if (tableId === id && table) return;
    leaveTable();
    tableId = id;
    table = sb.channel("nook-table-" + id, { config: { private: true, broadcast: { self: false } } });
    table.on("broadcast", { event: "msg" }, ({ payload }) => {
      if (!payload || payload.from === me || typeof payload.text !== "string") return;
      emit("chat", { id: String(payload.id || ""), from: String(payload.from || ""), text: payload.text.slice(0, 300), at: Date.now(), table: id });
    });
    // whiteboard strokes, game moves and "what did I miss?" requests
    table.on("broadcast", { event: "tool" }, ({ payload }) => {
      if (!payload || payload.from === me || typeof payload.kind !== "string") return;
      emit("tool", { from: String(payload.from || ""), kind: payload.kind, data: payload.data, table: id });
    });
    table.subscribe((status) => {
      emit("chatStatus", status === "SUBSCRIBED" ? "ready" : status === "CHANNEL_ERROR" || status === "TIMED_OUT" ? "error" : "wait");
      if (status === "SUBSCRIBED") emit("tableReady", id);
    });
  }
  function leaveTable() {
    if (table) sb.removeChannel(table);
    table = null; tableId = null;
  }
  // feedback when leaving (only admins can read it)
  async function sendFeedback(rating, comment, name) {
    if (!sb) throw new Error("offline");
    const { data, error } = await sb.rpc("send_feedback", { n_rating: rating, n_comment: comment, n_name: name });
    if (error) throw error;
    return data || { ok: false };
  }

  // wave at someone (everyone sees you wave; they get a little message)
  function wave(to) {
    if (!room) return false;
    room.send({ type: "broadcast", event: "wave", payload: { from: me, to } }).catch(() => {});
    return true;
  }

  // send a whiteboard / game message to everyone at your table
  function tableSend(kind, data) {
    if (!table) return false;
    table.send({ type: "broadcast", event: "tool", payload: { from: me, kind, data } }).catch(() => {});
    return true;
  }
  // proof of who you are, for Nook's own server functions (the AI helper)
  async function token() {
    if (!sb) return null;
    const { data: { session } } = await sb.auth.getSession();
    return session ? session.access_token : null;
  }

  async function sendChat(text) {
    if (!table) throw new Error("not at a table");
    const msg = { id: crypto.randomUUID(), from: me, text: String(text).slice(0, 300) };
    const res = await table.send({ type: "broadcast", event: "msg", payload: msg });
    if (res !== "ok") throw new Error("not sent");
    return msg;
  }

  // ---------- shared files and notes ----------
  async function loadShares() {
    const { data, error } = await sb.from("shares").select("*").order("created_at", { ascending: false }).limit(100);
    if (error) { console.warn("Could not load shared files:", error); return; }
    emit("shares", data);
  }

  function watchShares() {
    sb.channel("shares-feed", { config: { private: true } })
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "shares" }, (p) => emit("share", p.new))
      .on("postgres_changes", { event: "DELETE", schema: "public", table: "shares" }, (p) => emit("unshare", p.old && p.old.id))
      .subscribe();
  }

  async function shareNote({ name, text, toId, toName, fromName }) {
    const { data, error } = await sb.from("shares")
      .insert({ kind: "note", name, note: text, to_id: toId, to_name: toName, from_name: fromName })
      .select().single();
    if (error) throw error;
    return data;
  }

  async function shareFile({ file, mime, toId, toName, fromName }) {
    const id = crypto.randomUUID();
    const safeName = file.name.replace(/[^\w.\- ()]+/g, "_").slice(-100);
    const path = `${me}/${id}/${safeName}`;
    const up = await sb.storage.from(BUCKET).upload(path, file, { contentType: mime, upsert: false });
    if (up.error) throw up.error;
    const { data, error } = await sb.from("shares")
      .insert({ id, kind: "file", name: file.name.slice(0, 120), path, size: file.size, mime, to_id: toId, to_name: toName, from_name: fromName })
      .select().single();
    if (error) {
      await sb.storage.from(BUCKET).remove([path]);
      throw error;
    }
    return data;
  }

  async function download(path) {
    const { data, error } = await sb.storage.from(BUCKET).download(path);
    if (error) throw error;
    return data;
  }

  async function unshare(id, path) {
    if (path) await sb.storage.from(BUCKET).remove([path]);
    const { error } = await sb.from("shares").delete().eq("id", id);
    if (error) throw error;
  }

  // leave the room (others stop seeing you) and come back later
  async function leave() {
    if (!room) return;
    visitEnd();
    leaveTable();
    const r = room;
    room = null;
    try { await r.untrack(); } catch { /* ignore */ }
    sb.removeChannel(r);
  }
  function rejoin() {
    if (!sb || room) return;
    joinRoom();
  }

  // ---------- reports and cleanup ----------
  async function report(shareId, reason) {
    const { error } = await sb.from("reports").insert({ share_id: shareId, reason });
    if (error && error.code !== "23505") throw error; // 23505 = already reported
  }

  // delete your own shares older than 30 days
  async function cleanupMine() {
    const cutoff = new Date(Date.now() - 30 * 864e5).toISOString();
    const { data } = await sb.from("shares").select("id, path").eq("from_id", me).lt("created_at", cutoff);
    if (!data || !data.length) return;
    const paths = data.map((r) => r.path).filter(Boolean);
    if (paths.length) await sb.storage.from(BUCKET).remove(paths);
    await sb.from("shares").delete().in("id", data.map((r) => r.id));
  }

  // ---------- admin ----------
  const Admin = {
    async reports() {
      const { data, error } = await sb.from("reports")
        .select("id, reason, created_at, sender_email, share_id, shares(id, kind, name, note, path, size, mime, from_name, created_at, hidden)")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data;
    },
    async dismiss(shareId) {
      const { error } = await sb.from("reports").delete().eq("share_id", shareId);
      if (error) throw error;
      await sb.from("shares").update({ hidden: false }).eq("id", shareId);
    },
    remove: (id, path) => unshare(id, path),
    async blocked() {
      const { data, error } = await sb.from("blocked").select("*").order("created_at", { ascending: false });
      if (error) throw error;
      return data;
    },
    async block(email, reason) {
      const { error } = await sb.from("blocked").insert({ email: String(email).toLowerCase(), reason });
      if (error && error.code !== "23505") throw error;
    },
    async unblock(email) {
      const { error } = await sb.from("blocked").delete().eq("email", email);
      if (error) throw error;
    },
    async visitors(days) {
      const { data, error } = await sb.rpc("admin_visitors", { n_days: days });
      if (error) throw error;
      return data || [];
    },
    async recentVisits(n) {
      const { data, error } = await sb.rpc("admin_recent_visits", { n_limit: n });
      if (error) throw error;
      return data || [];
    },
    async feedback() {
      const { data, error } = await sb.rpc("admin_feedback", { n_limit: 300 });
      if (error) throw error;
      return data || [];
    },
    async deleteFeedback(id) {
      const { error } = await sb.rpc("admin_delete_feedback", { n_id: id });
      if (error) throw error;
    },
    async aiUsage(days) {
      const { data, error } = await sb.rpc("admin_ai_usage", { n_days: days });
      if (error) throw error;
      return data || [];
    },
    async storage() {
      const { data, error } = await sb.rpc("storage_used");
      if (error) throw error;
      return data;
    },
    async cleanupOld() {
      const { data, error } = await sb.rpc("old_share_paths", { n_days: 30 });
      if (error) throw error;
      const paths = (data || []).map((r) => r.path).filter(Boolean);
      for (let i = 0; i < paths.length; i += 100) await sb.storage.from(BUCKET).remove(paths.slice(i, i + 100));
      const res = await sb.rpc("delete_old_shares", { n_days: 30 });
      if (res.error) throw res.error;
      return res.data;
    },
  };

  return {
    start, on, update, sendPos, leave, rejoin, joinTable, leaveTable, sendChat, tableSend, token, wave, sendFeedback, signIn, signOut, report, cleanupMine, Admin,
    get admin() { return admin; },
    get user() { return user; },
    get domain() { return DOMAIN; },
    shareNote, shareFile, download, unshare,
    get online() { return online; },
    get me() { return me; },
  };
})();
