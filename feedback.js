// feedback.js — when you leave the library, you can rate your time in Nook and
// leave a comment. Only Nook's admin can read it (Admin → Feedback).
(() => {
  let rating = 0;
  const box = $("fbBox"), send = $("fbSend"), note = $("fbNote");
  const faces = [...document.querySelectorAll(".fb-faces button")];
  const recent = () => Date.now() - store.get("fbAt", 0) < 3 * 24 * 3600 * 1000; // asked again after 3 days

  function reset() {
    rating = 0;
    faces.forEach((b) => b.setAttribute("aria-pressed", "false"));
    $("fbText").value = "";
    send.disabled = true;
    send.textContent = "Send feedback";
    note.textContent = "";
  }

  // show the form on the leave screen (signed-in students only, not every single time)
  document.addEventListener("nook:leave", () => {
    $("fbThanks").hidden = true;
    reset();
    box.hidden = !Net.online || recent();
  });

  faces.forEach((b) => b.addEventListener("click", () => {
    rating = Number(b.dataset.r);
    faces.forEach((f) => f.setAttribute("aria-pressed", String(f === b)));
    send.disabled = false;
    send.classList.add("primary");
  }));

  send.addEventListener("click", async () => {
    if (!rating) return;
    send.disabled = true;
    send.textContent = "Sending…";
    try {
      const res = await Net.sendFeedback(rating, $("fbText").value.trim(), (typeof look !== "undefined" && look.name) || "");
      if (res.ok) {
        store.set("fbAt", Date.now());
        box.hidden = true;
        $("fbThanks").hidden = false;
        return;
      }
      note.textContent = res.reason === "limit" ? "You’ve sent a lot of feedback today. Thank you!" : "Couldn’t send that. Try again later.";
    } catch {
      note.textContent = "Couldn’t send that. Check your internet and try again.";
    }
    send.disabled = false;
    send.textContent = "Send feedback";
  });
})();
