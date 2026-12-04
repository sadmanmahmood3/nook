# Nook — IUB Study Lounge

A cozy virtual library for IUB students. Make an avatar, walk in, pick a desk, and study with a focus timer and ambient sound.

## Features
- A 2D library drawn live on a canvas: a reading hall (12 desks), a glass-walled café corner (6 tables for two, its own sounds) and group tables (4 tables for six). The camera follows you and a mini map shows everyone
- Your own avatar (name, skin tone, hairstyle including hijab, outfit)
- Walk with arrow keys / WASD and press E to sit (computer), or use the joystick and Sit button (phone). Tapping also works
- People can't walk through each other: you step around anyone standing in your way
- Table chat: sit at a café table or group table to chat with the people at that table. Messages float above your head and aren't saved. The reading hall stays a quiet zone
- Tap anyone in the library to wave at them 👋 (bots and the librarian wave back)
- The librarian checks on you: she walks over after a long table chat or a long game, and tells you to take a real break after studying for an hour straight
- Feedback when you leave: a quick rating and comment, readable in Admin → Feedback
- Shared whiteboard at group tables: everyone at the table draws, writes and erases on the same board live (pen, highlighter, text, eraser, undo, save as image)
- Table games: Tic-tac-toe and Four in a row with someone at your table, or against the computer
- Focus mode: blurs the library around you and opens your own notebook (pages you can write and draw on, saved on your device). Press F or tap Focus mode
- AI study helper: ask study questions or send a photo of one. Answers come from Google Gemini through a small Cloudflare function that keeps the key secret and limits each student to 25 questions a day
- Your timer shows above your head while you study
- Share study material: PDFs, Word, slides, sheets, images, text, zip (up to 10 MB) or quick notes, with everyone or one person. People who shared something get a paper stack on their desk
- Bot students and a wandering librarian (real students arrive in Phase 2)
- Pomodoro timer with two separate clocks: 15 / 25 / 50 / 90 minute focus sessions and 5 / 10 / 15 minute breaks. Switching between the Focus and Break tabs never pauses or resets anything; starting a break pauses your focus and keeps its time. When a break runs out, a "Time's up!" pop-up calls you back to studying (even mid-game), with one "1 more minute" snooze Taking a break in the middle of a focus session keeps its time: after the break you resume where you stopped
- Four scenes: Morning, Rainy, Night, Café change the light and the view outside
- Ambient sound mixer: rain (with drips and distant thunder), birds, wind, crickets, café, library and lo-fi keys. All sounds are generated with the Web Audio API, so there are no audio files (a rain recording you have the rights to can be added as `sounds/rain.mp3`)
- Today's task list
- Daily focus minutes, sessions and day streak
- Keyboard: arrows/WASD walk, `E` sit/stand, `Space` start/pause timer, `R` reset, `Enter` chat with your table, `F` focus mode
- Saves settings, avatar, tasks and stats in the browser (localStorage)

## Run it
Open `index.html` in a browser. No install or build step needed.

## Files
| File | What it does |
|---|---|
| `index.html` | Page structure |
| `style.css` | Look and layout; colours change per scene |
| `world.js` | Draws the library, characters and lighting; handles walking and sitting |
| `config.js` | Supabase project address and public key |
| `net.js` | Talks to Supabase: sign-in, presence, movement, shared files |
| `online.js` | Connects the library to the network (falls back to solo mode) |
| `supabase/iub-login.sql` | IUB-only access: security rules for @iub.edu.bd accounts and the sign-up check. Run after setup.sql |
| `supabase/moderation.sql` | Reports, admins, blocking and cleanup. Run after iub-login.sql |
| `supabase/visits.sql` | Visit history for the admin's Visitors tab (kept 90 days). Run after moderation.sql |
| `admin.js` | The admin panel (only shown to admins): reports, blocked people, visitors, storage |
| `supabase/setup.sql` | Database tables, file bucket and security rules. Run once in the Supabase SQL Editor |
| `audio.js` | Generates the ambient sounds and the end-of-session chime |
| `app.js` | Timer, scenes, avatar editor, sound mixer, tasks, stats |
| `controls.js` | Keyboard, joystick and Sit button |
| `share.js` | Sharing files and notes, the shared files panel and viewer |
| `chat.js` | Table chat: the chat panel, messages and speech bubbles |
| `board.js` | The drawing surface used by the whiteboard and the notebook |
| `whiteboard.js` | The shared whiteboard at group tables |
| `games.js` | Tic-tac-toe and Four in a row |
| `people.js` | Tap a person to wave at them |
| `librarian.js` | When the librarian walks over to check on you |
| `feedback.js` | The feedback form when you leave |
| `guide.js` | The round "i" button: a quick guide to everything you can do in Nook |
| `supabase/feedback.sql` | Stores feedback (admins only can read it). Run after moderation.sql |
| `breaktime.js` | The "Time's up" pop-up when a break ends, and the break countdown in the games window |
| `notebook.js` | Focus mode and the personal notebook |
| `ai.js` | The AI study helper panel |
| `functions/api/ask.js` | Runs on Cloudflare: checks the student, then asks Gemini. Needs a `GEMINI_API_KEY` secret in Cloudflare |
| `supabase/ai.sql` | Daily question limit for the AI helper. Run after moderation.sql |

## Roadmap
- [x] Phase 1: Library, avatars, timer, ambient sounds
- [x] Phase 2: Live library with Supabase: see other students walk, sit and study in real time; files and notes really reach the people they're shared with
- [x] Phase 3a: Sign in with an IUB Google account (@iub.edu.bd only, checked on the server); solo mode for everyone else
- [x] Phase 3b: Report button (files hide after 3 reports), admin panel (reports, blocking, storage, cleanup), 30-day auto-cleanup
- [ ] Later: per-room live channels and automatic "Library 2" for big crowds, streak leaderboard
- [ ] Phase 4: Deploy on Netlify, polish, test on phones

## Tech
HTML, CSS, JavaScript (no frameworks), Canvas 2D, Web Audio API, Supabase (Postgres, Realtime, Storage, row level security), Cloudflare Pages Functions, Google Gemini API.

Built by Sadman Mahmood.

## License
Copyright © 2026 Sadman Mahmood. All rights reserved.
You can read this code to learn from it or to review my work, but you can't copy, reuse, modify or host it without my written permission. See [LICENSE](LICENSE). For permission, contact iubnook@gmail.com.
