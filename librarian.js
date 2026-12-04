// librarian.js — the librarian looks after everyone. She walks over and says something when:
//   • a table has been chatting for a good while  → a friendly reminder to get back to studying
//   • someone has been playing games for too long → "one last round?"
//   • someone has studied for a long time without a break → take a real break: stand up, walk, drink water
// Each student sees their own librarian, so nobody else is disturbed.
(() => {
  const MIN = 60 * 1000;
  const RULES = {
    chat:  { after: 1.5 * MIN, gap: 45 * 1000, minMsgs: 8, cooldown: 10 * MIN },
    games: { after: 10 * MIN, gap: 2 * MIN, cooldown: 15 * MIN },
    study: { after: 60 * MIN, again: 45 * MIN, resetIdle: 5 * MIN },
  };
  const LINES = {
    chat: [
      ["Great discussion! 📚", "Lovely discussion! When you’re done, don’t forget to get back to your studies 📚"],
      ["Back to the books soon? 📖", "Nice to see you all talking it through! Back to the books soon? 📖"],
    ],
    games: [
      ["One last round? 🎲", "That’s a lot of games! One last round, then back to studying? 🎲"],
      ["Books are waiting 📚", "Fun game! Your books are waiting for you when you’re done 📚"],
    ],
    study: [
      ["Time for a real break! 🚶", "You’ve been studying for a long time 💪 Stand up, stretch, drink some water and take a short walk (a real one, away from the screen!)."],
      ["Stretch and walk a bit 🚶", "Great focus! Give your eyes and back a rest: get up and walk around for a few minutes in real life."],
    ],
  };
  const pick = (k) => LINES[k][Math.floor(Math.random() * LINES[k].length)];
  const last = { chat: 0, games: 0, study: 0 };

  function nudge(kind) {
    const [short, full] = pick(kind);
    last[kind] = Date.now();
    World.librarianVisit(short);
    toast(`📚 Librarian: ${full}`, 9000);
  }

  // ----- long table chats -----
  let chatStart = 0, chatLast = 0, chatCount = 0;
  document.addEventListener("nook:chatmsg", () => {
    const now = Date.now();
    if (now - chatLast > RULES.chat.gap) { chatStart = now; chatCount = 0; }
    chatLast = now;
    chatCount++;
    if (chatCount >= RULES.chat.minMsgs && now - chatStart >= RULES.chat.after && now - last.chat > RULES.chat.cooldown && !World.librarianBusy) {
      nudge("chat");
      chatCount = 0; chatStart = now;
    }
  });

  // ----- long games -----
  let gameStart = 0, gameLast = 0;
  document.addEventListener("nook:gamemove", () => {
    const now = Date.now();
    if (now - gameLast > RULES.games.gap) gameStart = now;
    gameLast = now;
    const onBreak = window.Clock && Clock.active() === "break"; // games are fine during a break
    if (!onBreak && now - gameStart >= RULES.games.after && now - last.games > RULES.games.cooldown && !World.librarianBusy) {
      nudge("games");
      gameStart = now;
    }
  });

  // ----- studying too long without a break -----
  let studied = 0, idleSince = 0, tickAt = Date.now(), nextAt = RULES.study.after;
  setInterval(() => {
    const now = Date.now(), dt = now - tickAt;
    tickAt = now;
    const a = window.Clock ? Clock.active() : null;
    if (a === "focus") {
      studied += dt; idleSince = 0;
    } else if (a === "break") {
      studied = 0; nextAt = RULES.study.after; // a real break resets it
    } else {
      idleSince = idleSince || now;
      if (now - idleSince > RULES.study.resetIdle) { studied = 0; nextAt = RULES.study.after; }
    }
    if (studied >= nextAt && !World.librarianBusy) {
      nudge("study");
      nextAt = studied + RULES.study.again;
    }
  }, 5000);

  window.Librarian = { nudge };
})();
