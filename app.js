// app.js — timer, scenes, avatar, sound mixer, tasks and stats.
// Saved data stays in this browser (localStorage). Phase 2 moves the shared parts to Firebase.

// ---------- storage helpers (never crash if storage is blocked) ----------
const store = {
  get(key, fallback) {
    try {
      const v = localStorage.getItem("nook:" + key);
      return v === null ? fallback : JSON.parse(v);
    } catch { return fallback; }
  },
  set(key, value) {
    try { localStorage.setItem("nook:" + key, JSON.stringify(value)); } catch { /* ignore */ }
  },
};

const $ = (id) => document.getElementById(id);

// ---------- toast messages ----------
let toastTimer = null;
function toast(text, ms = 3200) {
  $("toast").textContent = text;
  clearTimeout(toastTimer);
  if (ms) toastTimer = setTimeout(() => { $("toast").textContent = ""; }, ms);
}

// ---------- scenes ----------
// Each scene comes with its own sound mix (0..1 per layer)
const SCENE_MIX = {
  morning: { birds: 0.5, wind: 0.2, rain: 0, crickets: 0, cafe: 0, brown: 0.45, lofi: 0.4 },
  rain:    { rain: 0.8, wind: 0.15, birds: 0, crickets: 0, cafe: 0, brown: 0.3, lofi: 0.25 },
  night:   { crickets: 0.45, wind: 0.2, rain: 0, birds: 0, cafe: 0, brown: 0.35, lofi: 0.45 },
  cafe:    { cafe: 0.7, brown: 0.1, rain: 0, birds: 0, wind: 0, crickets: 0, lofi: 0.3 },
};
const SCENE_LINES = {
  morning: "Fresh start. One task at a time.",
  rain: "Rain outside, focus inside.",
  night: "Quiet hours. Good time to go deep.",
  cafe: "Busy café, quiet mind.",
};

const settings = store.get("settings", { scene: "morning", focusLen: 25, mix: null });
if (![5, 10, 15].includes(settings.breakLen)) settings.breakLen = 5;

function setScene(scene, applyMix = true) {
  settings.scene = scene;
  document.documentElement.dataset.scene = scene;
  const css = getComputedStyle(document.documentElement);
  World.set(scene, css.getPropertyValue("--accent").trim(), css.getPropertyValue("--accent-ink").trim());
  document.querySelectorAll(".chip").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.scene === scene)));
  if (applyMix) {
    settings.mix = { ...SCENE_MIX[scene] };
    renderMixer();
  }
  if (!timer.running && World.seated) $("status").textContent = SCENE_LINES[scene];
  store.set("settings", settings);
}

// ---------- sound ----------
function renderMixer() {
  const mixer = $("mixer");
  mixer.innerHTML = "";
  for (const name in Sound.layers) {
    const v = settings.mix[name] ?? 0;
    const row = document.createElement("div");
    row.className = "mix-row";
    row.innerHTML = `
      <label for="vol-${name}">${Sound.layers[name].label}</label>
      <input type="range" id="vol-${name}" min="0" max="100" step="1" value="${Math.round(v * 100)}">
      <output for="vol-${name}">${Math.round(v * 100)}</output>`;
    const input = row.querySelector("input");
    const out = row.querySelector("output");
    input.style.setProperty("--fill", input.value + "%");
    input.addEventListener("input", () => {
      const val = input.value / 100;
      settings.mix[name] = val;
      applyRoomSound();
      out.textContent = input.value;
      input.style.setProperty("--fill", input.value + "%");
      store.set("settings", settings);
    });
    mixer.appendChild(row);
  }
  applyRoomSound();
}

// Sound is on by default. Browsers only allow audio after the visitor's first
// click or key press, so it starts then. Turning it off is remembered.
let soundWanted = settings.sound !== false;

function showSound(on) {
  $("soundToggle").setAttribute("aria-pressed", String(on));
  $("soundLabel").textContent = on ? "Sound on" : "Sound off";
  $("mixNote").textContent = on ? "Mix your own background" : "Turn sound on to listen";
}

// each part of the library sounds a little different
function applyRoomSound() {
  const z = World.zone;
  for (const name in Sound.layers) {
    let v = settings.mix[name] ?? 0;
    if (z === "cafe") v = name === "cafe" ? Math.max(v, 0.6) : name === "brown" ? Math.max(v, 0.15) : v * 0.35;
    if (z === "group") v = name === "cafe" ? Math.max(v, 0.2) : v * 0.8;
    Sound.setVolume(name, v);
  }
}
World.on("zone", (z) => {
  applyRoomSound();
  const info = World.ZONES[z];
  if (info) toast(`${info.name}: ${info.hint}`, 5000);
});

function setSound(on) {
  soundWanted = on;
  settings.sound = on;
  store.set("settings", settings);
  if (!Sound.setEnabled(on)) {
    $("mixNote").textContent = "This browser can’t play generated sound";
    return;
  }
  showSound(on);
}
$("soundToggle").addEventListener("click", () => setSound(!soundWanted));

function startSoundOnFirstTouch() {
  const go = (e) => {
    window.removeEventListener("pointerdown", go, true);
    window.removeEventListener("keydown", go, true);
    if (e.target.closest && e.target.closest("#soundToggle")) return; // the button handles itself
    if (soundWanted) Sound.setEnabled(true);
  };
  window.addEventListener("pointerdown", go, true);
  window.addEventListener("keydown", go, true);
}
showSound(soundWanted);
if (soundWanted) startSoundOnFirstTouch();

// ---------- drawers (only one open at a time) ----------
const DRAWERS = { panel: "panelBtn", filesPanel: "filesBtn" };
function setDrawer(id, open) {
  for (const [p, b] of Object.entries(DRAWERS)) {
    const show = p === id && open;
    $(p).hidden = !show;
    $(b).setAttribute("aria-expanded", String(show));
  }
}
const drawerOpen = (id) => !$(id).hidden;
$("panelBtn").addEventListener("click", () => setDrawer("panel", !drawerOpen("panel")));
document.querySelectorAll("[data-close]").forEach((b) => b.addEventListener("click", () => setDrawer(b.dataset.close, false)));
// on phones the drawers cover the library, so tapping the library closes them
$("scene").addEventListener("pointerdown", () => {
  if (World.isTouch) setDrawer(null, false);
});

// the timer and drawers start just under the header, which can wrap onto more rows
{
  const top = document.querySelector(".top");
  const measure = () => document.documentElement.style.setProperty("--top-end", Math.round(top.getBoundingClientRect().bottom) + "px");
  new ResizeObserver(measure).observe(top);
  addEventListener("resize", measure);
  measure();
}

// ---------- compact timer on phones ----------
$("dockMore").addEventListener("click", () => {
  const compact = $("dock").classList.toggle("compact");
  $("dockMore").textContent = compact ? "More" : "Less";
  $("dockMore").setAttribute("aria-expanded", String(!compact));
});

// any pop-up card open? (then keys shouldn't move you or start the timer)
const modalOpen = () => !!document.querySelector(".avatar-card:not([hidden]), .leave-screen:not([hidden]), .tool-layer:not([hidden]), body.focus-mode #nbCard:not([hidden])");

// ---------- avatar ----------
let look = store.get("look", null);
const firstVisit = !look;
if (!look) look = { name: "", skin: 1, hair: "short", hairColor: 0, shirt: 0 };
let draft = { ...look };

function swatchRow(el, colors, key) {
  el.innerHTML = "";
  colors.forEach((c, i) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "swatch";
    b.id = `${key}-${i}`;
    b.style.background = c;
    b.setAttribute("aria-label", `${key} ${i + 1}`);
    b.setAttribute("aria-pressed", String(draft[key] === i));
    b.addEventListener("click", () => { draft[key] = i; renderAvatarCard(); });
    el.appendChild(b);
  });
}

function renderAvatarCard() {
  swatchRow($("optSkin"), World.SKINS, "skin");
  swatchRow($("optHairColor"), World.HAIR_COLORS, "hairColor");
  swatchRow($("optShirt"), World.SHIRTS, "shirt");
  const hair = $("optHair");
  hair.innerHTML = "";
  const names = { short: "Short", long: "Long", bun: "Bun", hijab: "Hijab" };
  World.HAIRSTYLES.forEach((h) => {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "seg";
    b.id = "hair-" + h;
    b.textContent = names[h];
    b.setAttribute("aria-pressed", String(draft.hair === h));
    b.addEventListener("click", () => { draft.hair = h; renderAvatarCard(); });
    hair.appendChild(b);
  });
  $("hairColorLabel").textContent = draft.hair === "hijab" ? "Hijab colour" : "Hair colour";
  World.drawPreview($("avatarPreview"), { ...draft, name: draft.name || "You" });
}

function openAvatar() {
  draft = { ...look };
  $("avatarName").value = draft.name;
  $("avatarCard").hidden = false;
  $("avatarSave").textContent = firstVisitPending ? "Enter the library" : "Save";
  renderAvatarCard();
}
let firstVisitPending = firstVisit;

$("avatarName").addEventListener("input", (e) => { draft.name = e.target.value.trim(); });
$("avatarBtn").addEventListener("click", openAvatar);
$("avatarSave").addEventListener("click", () => {
  if (!draft.name) {
    $("avatarName").focus();
    $("avatarName").placeholder = "Add a name first";
    return;
  }
  if (draft.name.toLowerCase() === "ushain") {
    $("avatarName").value = "";
    draft.name = "";
    $("avatarName").placeholder = "Ushain is Nook’s host. Pick another name";
    $("avatarName").focus();
    return;
  }
  look = { ...draft };
  store.set("look", look);
  World.setLook(look);
  document.dispatchEvent(new CustomEvent("nook:look", { detail: look }));
  $("avatarCard").hidden = true;
  if (firstVisitPending) {
    firstVisitPending = false;
    toast(World.isTouch ? `Welcome, ${look.name}. Use the joystick to walk, then tap Sit next to a chair.` : `Welcome, ${look.name}. Use the arrow keys or WASD to walk. Press E next to a chair to sit.`, 6000);
  } else {
    toast("Avatar saved.");
  }
});

// ---------- sitting ----------
World.on("sit", (desk) => {
  $("standBtn").hidden = false;
  $("status").textContent = timer.running ? $("status").textContent : "Your seat is ready. Press Start when ready.";
  toast(`You sat at ${desk.label}.`);
  renderTimer();
});
World.on("stand", () => {
  $("standBtn").hidden = true;
  if (!timer.running) $("status").textContent = "Tap an empty chair to sit down.";
  renderTimer();
});
World.on("taken", (name) => toast(`${name} is sitting there. Pick an empty chair.`));
$("standBtn").addEventListener("click", () => World.standUp());

// ---------- timer ----------
// Focus and Break are two separate clocks. The Focus / Break tabs only choose which
// clock you're looking at: switching tabs never pauses or resets anything.
// Only one clock runs at a time: starting your break pauses your focus (keeping its
// time), and starting focus again ends the break.
const clocks = {
  focus: { remaining: 25 * 60, endAt: 0, running: false },
  break: { remaining: 5 * 60, endAt: 0, running: false },
};
let view = "focus";       // which clock the timer card shows
let tickHandle = null;
const ROUND = 4;
let roundDone = 0;        // focus sessions finished in this round (the dots)

// kept for the other parts of Nook that ask about "the timer"
const timer = {
  get mode() { return view; },
  get running() { return !!active(); },
  get remaining() { return left(view); },
  get done() { return roundDone; },
};

function lengthOf(mode) {
  return (mode === "focus" ? settings.focusLen : settings.breakLen) * 60;
}
function fmt(sec) {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return String(m).padStart(2, "0") + ":" + String(s).padStart(2, "0");
}
const other = (k) => (k === "focus" ? "break" : "focus");
function left(k) {
  const c = clocks[k];
  return c.running ? Math.max(0, Math.ceil((c.endAt - Date.now()) / 1000)) : c.remaining;
}
function active() {
  return clocks.focus.running ? "focus" : clocks.break.running ? "break" : null;
}

// tell the rest of Nook (and other students) what your timer is doing
function announceTimer() {
  const a = active();
  document.dispatchEvent(new CustomEvent("nook:timer", {
    detail: { mode: a, endAt: a ? clocks[a].endAt : null },
  }));
}

function renderTimer() {
  const a = active();
  const t = left(view);
  $("time").textContent = fmt(t);
  $("startBtn").textContent = clocks[view].running ? "Pause" : t < lengthOf(view) ? "Resume" : "Start";
  // each tab shows the other clock's time when it's running or paused part-way
  document.querySelectorAll(".mode").forEach((b) => {
    const k = b.dataset.mode;
    b.setAttribute("aria-pressed", String(k === view));
    const name = k === "focus" ? "Focus" : "Break";
    const tl = left(k);
    const show = k !== view && (clocks[k].running || tl < lengthOf(k));
    b.innerHTML = show ? `${name} <small class="mode-time${clocks[k].running ? " live" : ""}">${fmt(tl)}</small>` : name;
  });
  document.querySelectorAll(".len[data-len]").forEach((b) => b.setAttribute("aria-pressed", String(Number(b.dataset.len) === settings.focusLen)));
  document.querySelectorAll(".len[data-blen]").forEach((b) => b.setAttribute("aria-pressed", String(Number(b.dataset.blen) === settings.breakLen)));
  // the length chips follow the tab you're looking at
  $("focusLens").hidden = view !== "focus";
  $("breakLens").hidden = view === "focus";
  const dots = $("dots");
  dots.innerHTML = "";
  for (let i = 0; i < ROUND; i++) {
    const li = document.createElement("li");
    if (i < roundDone) li.className = "done";
    dots.appendChild(li);
  }
  document.title = a ? `${fmt(left(a))} · ${a === "focus" ? "Focus" : "Break"} – Nook` : "Nook Study Lounge";
  // the bubble above your head in the library
  const bubble = a === "focus" ? fmt(left("focus")) : a === "break" ? "on a break" : null;
  World.setPlayerTimer(bubble, a === "focus" && !!World.seated);
}
function say(text) { $("status").textContent = text; }

let wakeLock = null;
async function keepAwake(on) {
  try {
    if (on && "wakeLock" in navigator) wakeLock = await navigator.wakeLock.request("screen");
    else if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch { /* not allowed here, that's fine */ }
}

function stopClock(k) {
  const c = clocks[k];
  if (!c.running) return;
  c.remaining = left(k);
  c.running = false;
  if (!active()) { clearInterval(tickHandle); tickHandle = null; keepAwake(false); }
}

// start (or resume) a clock; by default the one you're looking at
function start(k = view) {
  Sound.ensure(); // unlocks audio so the end chime can play
  const o = other(k);
  if (clocks[o].running) {
    stopClock(o);
    // going back to studying ends the break; starting a break just pauses focus
    if (o === "break") clocks.break.remaining = lengthOf("break");
  }
  if (left(k) <= 0) clocks[k].remaining = lengthOf(k);
  const c = clocks[k];
  c.endAt = Date.now() + c.remaining * 1000;
  c.running = true;
  view = k;
  clearInterval(tickHandle);
  tickHandle = setInterval(tick, 250);
  if (k === "focus") {
    say("Focusing. Phone face down.");
    if (!World.seated) toast("Tip: sit at a desk so others can see you studying.");
  } else {
    const fl = left("focus");
    say(fl < lengthOf("focus") ? `On a break. Your focus is paused at ${fmt(fl)}.` : "On a break. Stretch, drink water.");
  }
  keepAwake(true);
  renderTimer();
  announceTimer();
}

function pause(k = active() || view) {
  if (!clocks[k].running) return;
  stopClock(k);
  say("Paused.");
  renderTimer();
  announceTimer();
}

// look at the Focus or Break clock. Nothing stops, nothing resets.
function setView(k) {
  view = k;
  const a = active();
  if (a && a !== k) {
    say(k === "break"
      ? "Focus is still running. Press Start when you want your break."
      : `You’re on a break. Press ${left("focus") < lengthOf("focus") ? "Resume" : "Start"} to get back to focus.`);
  } else if (a === k) {
    const fl = left("focus");
    say(k === "focus" ? "Focusing. Phone face down." : fl < lengthOf("focus") ? `On a break. Your focus is paused at ${fmt(fl)}.` : "On a break. Stretch, drink water.");
  } else if (!a) {
    say(k === "focus" && left("focus") < lengthOf("focus") ? `Focus paused at ${fmt(left("focus"))}. Press Resume.` : k === "focus" ? "Ready when you are." : "Press Start for your break.");
  }
  renderTimer();
}

// start the clock you're looking at again from its full length (Reset, R key, a new length)
function resetClock(k = view) {
  stopClock(k);
  clocks[k].remaining = lengthOf(k);
  renderTimer();
  announceTimer();
}

function tick() {
  const a = active();
  if (!a) { clearInterval(tickHandle); tickHandle = null; return; }
  if (left(a) <= 0) finish(a, true);
  else renderTimer();
}

// a clock ran out (completed) or was skipped
function finish(k, completed) {
  stopClock(k);
  if (completed) Sound.chime();
  if (k === "focus") {
    if (completed) { logSession(settings.focusLen); roundDone += 1; }
    clocks.focus.remaining = lengthOf("focus");
    if (!clocks.break.running) clocks.break.remaining = lengthOf("break");
    view = "break";
    say(completed
      ? (roundDone >= ROUND ? "Four sessions done! Take a longer break if you need one." : "Session done. Take a break.")
      : "Skipped. Take a break, or start a new focus session.");
  } else {
    if (roundDone >= ROUND) roundDone = 0; // a round of 4 is done: start fresh dots
    clocks.break.remaining = lengthOf("break");
    view = "focus";
    const fl = left("focus");
    say(fl < lengthOf("focus") ? `Break’s over. ${fmt(fl)} of focus left. Press Resume.` : "Break’s over. Ready for the next one?");
    // a break that ran out (not skipped) gets the "time's up" pop-up
    if (completed) document.dispatchEvent(new CustomEvent("nook:breakover"));
  }
  renderTimer();
  announceTimer();
}

$("startBtn").addEventListener("click", () => (clocks[view].running ? pause(view) : start(view)));
$("resetBtn").addEventListener("click", () => { resetClock(view); say("Reset."); });
$("skipBtn").addEventListener("click", () => finish(view, false));
document.querySelectorAll(".mode").forEach((b) => b.addEventListener("click", () => setView(b.dataset.mode)));
document.querySelectorAll(".len[data-blen]").forEach((b) => b.addEventListener("click", () => {
  settings.breakLen = Number(b.dataset.blen);
  store.set("settings", settings);
  resetClock("break"); // your focus time stays safe
}));
document.querySelectorAll(".len[data-len]").forEach((b) => b.addEventListener("click", () => {
  settings.focusLen = Number(b.dataset.len);
  store.set("settings", settings);
  resetClock("focus"); // a new length starts a fresh session
}));
// the clocks for other parts of Nook (the break pop-up)
window.Clock = { clocks, left, active, start, pause, setView, lengthOf };
document.querySelectorAll(".chip").forEach((b) => b.addEventListener("click", () => setScene(b.dataset.scene)));

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    document.querySelectorAll(".share-card, .view-card, .report-card, .admin-card").forEach((c) => { c.hidden = true; });
  }
  if (e.target.closest("input, textarea, select") || modalOpen()) {
    if (e.key === "Escape" && !$("avatarCard").hidden && !firstVisitPending) $("avatarCard").hidden = true;
    return;
  }
  if (e.code === "Space") { e.preventDefault(); clocks[view].running ? pause(view) : start(view); }
  if (e.key === "r" || e.key === "R") resetClock(view);
});

World.on("tapAway", () => setDrawer(null, false));
World.on("blockedWay", () => toast("Someone’s in the way. Walk around them or pick another spot."));

// ---------- leaving and coming back ----------
$("leaveBtn").addEventListener("click", () => {
  pause();
  World.standUp();
  setDrawer(null, false);
  if (soundWanted) Sound.setEnabled(false);
  $("leaveScreen").hidden = false;
  $("status").textContent = "Tap an empty chair to sit down.";
  document.dispatchEvent(new CustomEvent("nook:leave"));
});
$("enterBtn").addEventListener("click", () => {
  $("leaveScreen").hidden = true;
  if (soundWanted) Sound.setEnabled(true);
  document.dispatchEvent(new CustomEvent("nook:enter"));
  toast(`Welcome back${look.name ? ", " + look.name : ""}.`);
});

// ---------- stats ----------
function todayKey(d = new Date()) {
  return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
}

function logSession(minutes) {
  const days = store.get("days", {});
  const k = todayKey();
  days[k] = days[k] || { min: 0, sessions: 0 };
  days[k].min += minutes;
  days[k].sessions += 1;
  store.set("days", days);
  renderStats();
}

function streak(days) {
  let count = 0;
  const d = new Date();
  if (!days[todayKey(d)]) d.setDate(d.getDate() - 1);
  while (days[todayKey(d)] && days[todayKey(d)].min > 0) {
    count += 1;
    d.setDate(d.getDate() - 1);
  }
  return count;
}

function renderStats() {
  const days = store.get("days", {});
  const today = days[todayKey()] || { min: 0, sessions: 0 };
  const h = Math.floor(today.min / 60), m = today.min % 60;
  $("statMin").textContent = h ? `${h}h ${m}m` : `${m} min`;
  $("statSessions").textContent = today.sessions;
  $("statStreak").textContent = streak(days);
}

// ---------- tasks ----------
let tasks = store.get("tasks", null);
if (!tasks) {
  tasks = [
    { id: 1, text: "Example: Read chapter 3 notes", done: true },
    { id: 2, text: "Example: Finish CSE 451 SRS draft", done: false },
  ];
}

function saveTasks() { store.set("tasks", tasks); renderTasks(); }

function renderTasks() {
  const list = $("taskList");
  list.innerHTML = "";
  if (!tasks.length) {
    const li = document.createElement("li");
    li.className = "empty";
    li.textContent = "Nothing yet. Add what you want to finish today.";
    list.appendChild(li);
  }
  for (const t of tasks) {
    const li = document.createElement("li");
    if (t.done) li.className = "done";
    const box = document.createElement("input");
    box.type = "checkbox";
    box.id = "task-" + t.id;
    box.checked = t.done;
    box.addEventListener("change", () => { t.done = box.checked; saveTasks(); });
    const label = document.createElement("label");
    label.className = "task-text";
    label.htmlFor = box.id;
    label.textContent = t.text;
    const del = document.createElement("button");
    del.type = "button";
    del.className = "del";
    del.setAttribute("aria-label", "Delete task: " + t.text);
    del.textContent = "×";
    del.addEventListener("click", () => { tasks = tasks.filter((x) => x.id !== t.id); saveTasks(); });
    li.append(box, label, del);
    list.appendChild(li);
  }
  const open = tasks.filter((t) => !t.done).length;
  $("taskCount").textContent = tasks.length ? `${open} left` : "";
}

$("taskForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const input = $("taskInput");
  const text = input.value.trim();
  if (!text) return;
  tasks.push({ id: Date.now(), text, done: false });
  input.value = "";
  saveTasks();
});

// ---------- start up ----------
World.setLook(look.name ? look : { ...look, name: "You" });
World.start();
const savedMix = settings.mix;
setScene(settings.scene || "morning", !savedMix);
if (savedMix) { settings.mix = savedMix; renderMixer(); }
clocks.focus.remaining = lengthOf("focus");
clocks.break.remaining = lengthOf("break");
renderTimer();
renderTasks();
renderStats();
if (firstVisit) openAvatar();
else toast(World.isTouch ? "Use the joystick to walk. Tap Sit next to a chair." : "Arrow keys or WASD to walk. Press E next to a chair to sit.", 5000);
