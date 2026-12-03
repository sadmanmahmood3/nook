// breaktime.js — when a break runs out, a friendly "Time's up!" pop-up calls you back
// to studying, even in the middle of a game. While you're on a break, the Games
// window shows how much break time is left.
(() => {
  const layer = $("breakLayer");
  let snoozed = false;   // "1 more minute" works once per break
  let warned = false;    // the 30-second heads-up, once per break

  const TITLES = ["Time’s up!", "Break’s over!", "Recess is over!", "Ding ding ding!"];
  const LINES = [
    "Time to get back to your studies.",
    "Your books are missing you.",
    "Brain break done. Brain on.",
    "Back to it. You’ve got this.",
    "Future you will thank you.",
  ];
  const GAME_LINES = [
    "Good game! Now back to your studies.",
    "The board can wait. Your books can’t.",
    "Game paused. Grades loading…",
  ];
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  const isOpen = () => !layer.hidden;
  const gameOpen = () => !$("gameLayer").hidden;

  function show() {
    const inGame = gameOpen();
    $("boTitle").textContent = pick(TITLES);
    $("boLine").textContent = inGame ? pick(GAME_LINES) : pick(LINES);
    const fl = Clock.left("focus"), part = fl < Clock.lengthOf("focus");
    const left = part ? `${fmt(fl)} of focus left` : `${settings.focusLen} minute focus`;
    $("boGo").textContent = part ? "Back to studying" : "Start focusing";
    $("boMeta").textContent = `Next: ${left}.`;
    $("boSnooze").hidden = snoozed;
    layer.hidden = false;
    layer.classList.remove("ring");
    void layer.offsetWidth; // restart the wobble
    layer.classList.add("ring");
    if (navigator.vibrate) navigator.vibrate([180, 90, 180]);
    $("boGo").focus();
  }
  function close() { layer.hidden = true; }

  function backToWork() {
    close();
    if (window.Games) Games.close();
    if (window.Whiteboard) Whiteboard.close();
    if (Clock.active() !== "focus") Clock.start("focus");
    toast("Focus started. You’ve got this!", 3000);
  }

  // one more minute of break, keeping your paused focus time safe
  function snooze() {
    close();
    snoozed = true;
    Clock.clocks.break.remaining = 60; // focus keeps its paused time
    Clock.start("break");
    $("status").textContent = "One more minute. Make it count!";
    toast("Okay, one more minute!", 2500);
  }

  document.addEventListener("nook:breakover", show);
  $("boGo").addEventListener("click", backToWork);
  $("boSnooze").addEventListener("click", snooze);
  $("boClose").addEventListener("click", close);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && isOpen()) close(); });

  // break countdown inside the Games window, and a heads-up near the end
  const pill = $("gameBreak");
  setInterval(() => {
    const a = Clock.active();
    if (a !== "break") {
      pill.hidden = true;
      if (a === "focus") { snoozed = false; warned = false; }
      return;
    }
    const bl = Clock.left("break");
    pill.hidden = false;
    pill.textContent = `Break ${fmt(bl)}`;
    pill.classList.toggle("ending", bl <= 30);
    if (bl <= 30 && bl > 0 && !warned && gameOpen()) {
      warned = true;
      toast("30 seconds of break left. Finish your move!", 4000);
    }
  }, 500);
})();
