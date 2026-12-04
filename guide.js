// guide.js — the round "i" button next to the Nook name.
// It opens a short list of everything students can do in the library.
// The button gently pulses until someone opens the guide for the first time.
(() => {
  const $ = (id) => document.getElementById(id);
  const card = $("guideCard"), btn = $("infoBtn");
  if (!card || !btn) return;

  let seen = false;
  try { seen = localStorage.getItem("nook.guideSeen") === "1"; } catch (e) {}
  if (!seen) btn.classList.add("new");

  function open() {
    card.hidden = false;
    card.scrollTop = 0;
    btn.classList.remove("new");
    try { localStorage.setItem("nook.guideSeen", "1"); } catch (e) {}
    $("guideOk").focus({ preventScroll: true });
  }
  function close() { card.hidden = true; btn.focus(); }

  btn.addEventListener("click", () => (card.hidden ? open() : close()));
  $("guideClose").addEventListener("click", close);
  $("guideOk").addEventListener("click", close);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !card.hidden) close(); });
  // tap anywhere outside the guide to close it
  document.addEventListener("pointerdown", (e) => {
    if (!card.hidden && !card.contains(e.target) && e.target !== btn) close();
  });
})();
