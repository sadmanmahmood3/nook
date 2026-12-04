// people.js — tap anyone in the library to wave at them, sitting or walking.
// Everyone nearby sees your wave; the person you waved at gets a little message.
// Bots and the librarian wave back.
(() => {
  const menu = $("personMenu");
  let target = null;
  let lastWave = 0;
  const lastTo = {};
  const BACK = ["👋", "👋 Hi!", "👋 Hey!", "👋 Hello!"];

  function close() { menu.hidden = true; target = null; }

  World.on("person", (p) => {
    target = p;
    $("pmName").textContent = p.name;
    $("pmWhat").textContent = p.librarian ? "Keeps the library running" : p.bot ? "Study buddy (bot)" : "Studying here";
    $("pmFiles").hidden = !(p.files > 0);
    $("pmFiles").textContent = `📄 Shared files (${p.files})`;
    menu.hidden = false;
    // place the menu next to the tap, inside the screen
    const r = menu.getBoundingClientRect();
    const x = Math.min(innerWidth - r.width - 8, Math.max(8, p.x - r.width / 2));
    const y = p.y - r.height - 14 < 70 ? p.y + 18 : p.y - r.height - 14;
    menu.style.left = x + "px";
    menu.style.top = y + "px";
  });

  function wave() {
    const p = target;
    close();
    if (!p) return;
    const now = Date.now();
    if (now - lastWave < 1000) { toast("Slow down a little 🙂"); return; }
    if (now - (lastTo[p.id] || 0) < 10000) { toast(`You just waved at ${p.name}. Give them a moment 🙂`); return; }
    lastWave = now; lastTo[p.id] = now;
    World.say("me", "👋");
    if (p.bot || p.librarian) {
      toast(`You waved at ${p.name}.`);
      setTimeout(() => {
        World.say(p.id, p.librarian ? "👋 Happy studying!" : BACK[Math.floor(Math.random() * BACK.length)]);
        toast(`${p.name} waved back 👋`);
      }, 900 + Math.random() * 700);
      return;
    }
    if (!Net.online) { toast("Sign in with your IUB email to wave at other students."); return; }
    Net.wave(p.id);
    toast(`You waved at ${p.name} 👋`);
  }

  // someone waved
  const lastFrom = {};
  Net.on("wave", (m) => {
    World.say(m.from, "👋");
    if (m.to !== Net.me) return;
    const now = Date.now();
    if (now - (lastFrom[m.from] || 0) < 8000) return; // no spamming
    lastFrom[m.from] = now;
    toast(`${World.nameOf(m.from)} waved at you 👋 Tap them to wave back.`, 5000);
  });

  $("pmWave").addEventListener("click", wave);
  $("pmFiles").addEventListener("click", () => { const p = target; close(); if (p) World.showFiles(p.id); });
  document.addEventListener("pointerdown", (e) => {
    if (!menu.hidden && !menu.contains(e.target)) close();
  }, true);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !menu.hidden) close(); });
})();
