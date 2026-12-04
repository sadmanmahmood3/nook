// audio.js — every ambient sound is generated live with the Web Audio API,
// so the project needs no audio files and has no licensing issues.
// (Optional: a rain recording you have the rights to can be added as sounds/rain.mp3.)
const Sound = (() => {
  let ctx = null;
  let master = null;
  let enabled = false;

  // Each layer: label, how loud it is at 100%, and its current volume (0..1)
  const layers = {
    rain:     { label: "Rain",     scale: 1.1,  vol: 0 },
    birds:    { label: "Birds",    scale: 0.9,  vol: 0 },
    wind:     { label: "Wind",     scale: 1.3,  vol: 0 },
    crickets: { label: "Crickets", scale: 0.6,  vol: 0 },
    cafe:     { label: "Café",     scale: 1.0,  vol: 0 },
    brown:    { label: "Library",  scale: 0.4,  vol: 0 },
    lofi:     { label: "Lo-fi keys", scale: 1.6, vol: 0 },
  };

  // ---------- helpers ----------
  function noiseBuffer(type) {
    const len = ctx.sampleRate * 4;
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0;
      for (let i = 0; i < len; i++) {
        const w = Math.random() * 2 - 1;
        if (type === "white") {
          d[i] = w;
        } else if (type === "pink") {
          // Paul Kellet's pink-noise filter
          b0 = 0.99886 * b0 + w * 0.0555179;
          b1 = 0.99332 * b1 + w * 0.0750759;
          b2 = 0.969 * b2 + w * 0.153852;
          b3 = 0.8665 * b3 + w * 0.3104856;
          b4 = 0.55 * b4 + w * 0.5329522;
          b5 = -0.7616 * b5 - w * 0.016898;
          d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
          b6 = w * 0.115926;
        } else {
          // brown noise: a random walk
          last = (last + 0.02 * w) / 1.02;
          d[i] = last * 3.5;
        }
      }
    }
    return buf;
  }

  // a few seconds of rain patter: thousands of tiny drops, each a short burst of
  // noise, some bright and some dull, at random loudness
  function rainTexture(seconds) {
    const sr = ctx.sampleRate, len = Math.floor(sr * seconds);
    const buf = ctx.createBuffer(2, len, sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      const drops = Math.floor(seconds * 420);
      for (let n = 0; n < drops; n++) {
        const at = Math.floor(Math.random() * len);
        const amp = Math.pow(Math.random(), 2.2) * 0.5;
        const dur = Math.floor(sr * (0.002 + Math.random() * 0.006));
        const dull = 0.2 + Math.random() * 0.7; // how muffled this drop is
        let y = 0;
        for (let i = 0; i < dur; i++) {
          const idx = (at + i) % len;
          y = y * dull + (Math.random() * 2 - 1) * (1 - dull);
          d[idx] += y * amp * Math.exp(-i / (dur * 0.3));
        }
      }
    }
    return buf;
  }
  // vinyl crackle: rare little clicks
  function crackleBuffer() {
    const sr = ctx.sampleRate, len = sr * 5;
    const buf = ctx.createBuffer(2, len, sr);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let n = 0; n < 90; n++) {
        const at = Math.floor(Math.random() * (len - 40));
        const a = (Math.random() * 2 - 1) * Math.random() * 0.25;
        for (let i = 0; i < 30; i++) d[at + i] += a * Math.exp(-i / 6) * (i % 2 ? -1 : 1);
      }
    }
    return buf;
  }

  function loop(buf) {
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    src.start(0, Math.random() * 3);
    return src;
  }

  function filter(type, freq, q = 0.7) {
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    return f;
  }

  function rand(a, b) { return a + Math.random() * (b - a); }

  // Runs fn() repeatedly; fn returns the delay (ms) until it should run again.
  // Only plays while sound is on and the layer is audible.
  function every(name, fn) {
    const go = () => {
      let next = 400;
      if (enabled && layers[name].vol > 0.01 && ctx.state === "running") next = fn();
      setTimeout(go, next);
    };
    go();
  }

  function panTo(node, pan) {
    if (!ctx.createStereoPanner) return node;
    const p = ctx.createStereoPanner();
    p.pan.value = pan;
    node.connect(p);
    return p;
  }

  // ---------- build the sound layers ----------
  function build() {
    const white = noiseBuffer("white");
    const pink = noiseBuffer("pink");
    const brown = noiseBuffer("brown");

    for (const name in layers) {
      const g = ctx.createGain();
      g.gain.value = 0;
      g.connect(master);
      layers[name].gain = g;
    }

    // Rain: a bed of thousands of tiny drops, louder drips on the window,
    // a trickle from the gutter and, now and then, thunder far away.
    // If a real recording is added at sounds/rain.mp3 (one you have the right to use),
    // it plays instead of the generated bed.
    {
      const out = layers.rain.gain;
      const bed = ctx.createGain();
      bed.gain.value = 1;
      bed.connect(out);
      // soft "shhh" of rain on the roof
      const shh = ctx.createGain();
      shh.gain.value = 0.32;
      loop(pink).connect(filter("highpass", 220)).connect(filter("lowpass", 2600)).connect(shh).connect(bed);
      // the patter: a few seconds of pre-made random drops, looped
      const tex = rainTexture(6);
      const patter = ctx.createGain();
      patter.gain.value = 0.9;
      loop(tex).connect(filter("lowpass", 6500)).connect(patter).connect(bed);
      // slow gusts: the rain gets a little heavier and lighter
      const gust = ctx.createOscillator();
      gust.frequency.value = 0.06;
      const gustAmt = ctx.createGain();
      gustAmt.gain.value = 0.18;
      gust.connect(gustAmt).connect(bed.gain);
      gust.start();
      // a real recording, if one has been added
      fetch("sounds/rain.mp3").then((r) => (r.ok ? r.arrayBuffer() : null)).then((data) => data && ctx.decodeAudioData(data)).then((buf) => {
        if (!buf) return;
        const g = ctx.createGain();
        g.gain.value = 1.6;
        loop(buf).connect(g).connect(out);
        bed.disconnect();
      }).catch(() => {});

      // bigger drips on the window: little "plip" sounds
      every("rain", () => {
        const t = ctx.currentTime + 0.01;
        const o = ctx.createOscillator();
        const f = rand(900, 2600);
        o.frequency.setValueAtTime(f, t);
        o.frequency.exponentialRampToValueAtTime(f * rand(1.4, 2.2), t + 0.035);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0001, t);
        env.gain.exponentialRampToValueAtTime(rand(0.02, 0.07), t + 0.004);
        env.gain.exponentialRampToValueAtTime(0.0001, t + rand(0.04, 0.09));
        o.connect(env);
        panTo(env, rand(-0.9, 0.9)).connect(out);
        o.start(t);
        o.stop(t + 0.12);
        return rand(180, 1300);
      });
      // a trickle from the gutter
      {
        const tr = ctx.createGain();
        tr.gain.value = 0;
        loop(white).connect(filter("bandpass", 1100, 4)).connect(tr);
        panTo(tr, 0.55).connect(out);
        every("rain", () => {
          tr.gain.setTargetAtTime(rand(0, 0.05), ctx.currentTime, 0.05);
          return rand(60, 180);
        });
      }
      // distant thunder, every minute or two
      let nextThunder = 25;
      every("rain", () => {
        nextThunder -= 1;
        if (nextThunder > 0) return 1000;
        nextThunder = Math.round(rand(55, 130));
        const t = ctx.currentTime + 0.05;
        const src = ctx.createBufferSource();
        src.buffer = brown;
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0001, t);
        env.gain.exponentialRampToValueAtTime(rand(0.5, 0.9), t + rand(0.6, 1.4));
        env.gain.exponentialRampToValueAtTime(0.25, t + 2.5);
        env.gain.exponentialRampToValueAtTime(0.0001, t + rand(6, 8));
        src.connect(filter("lowpass", 160, 0.5)).connect(env);
        panTo(env, rand(-0.5, 0.5)).connect(out);
        src.start(t, Math.random() * 2);
        src.stop(t + 8.5);
        return 1000;
      });
    }

    // Birds: short sweeping chirps in little phrases
    {
      const out = layers.birds.gain;
      every("birds", () => {
        let t = ctx.currentTime + 0.05;
        const base = rand(2600, 4200);
        const notes = Math.floor(rand(2, 7));
        const pan = rand(-0.9, 0.9);
        for (let i = 0; i < notes; i++) {
          const o = ctx.createOscillator();
          o.type = "sine";
          const f0 = base * rand(0.9, 1.15);
          o.frequency.setValueAtTime(f0, t);
          o.frequency.exponentialRampToValueAtTime(f0 * rand(1.2, 1.7), t + 0.07);
          const env = ctx.createGain();
          env.gain.setValueAtTime(0.0001, t);
          env.gain.exponentialRampToValueAtTime(0.18, t + 0.015);
          env.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
          o.connect(env);
          panTo(env, pan).connect(out);
          o.start(t);
          o.stop(t + 0.1);
          t += rand(0.09, 0.16);
        }
        return rand(900, 4200);
      });
    }

    // Wind: brown noise through a slowly drifting band-pass filter
    {
      const bp = filter("bandpass", 450, 0.6);
      const swell = ctx.createGain();
      swell.gain.value = 0.7;
      loop(brown).connect(bp).connect(swell).connect(layers.wind.gain);

      const lfo1 = ctx.createOscillator();
      lfo1.frequency.value = 0.07;
      const lfo1Amt = ctx.createGain();
      lfo1Amt.gain.value = 260;
      lfo1.connect(lfo1Amt).connect(bp.frequency);
      lfo1.start();

      const lfo2 = ctx.createOscillator();
      lfo2.frequency.value = 0.045;
      const lfo2Amt = ctx.createGain();
      lfo2Amt.gain.value = 0.35;
      lfo2.connect(lfo2Amt).connect(swell.gain);
      lfo2.start();
    }

    // Crickets: fast pulsed high tones from two "crickets" left and right
    {
      const out = layers.crickets.gain;
      const crickets = [{ f: 4400, pan: -0.6 }, { f: 4850, pan: 0.55 }];
      crickets.forEach((c) => {
        every("crickets", () => {
          let t = ctx.currentTime + 0.02;
          const pulses = Math.floor(rand(3, 5));
          for (let i = 0; i < pulses; i++) {
            const o = ctx.createOscillator();
            o.frequency.value = c.f * rand(0.99, 1.01);
            const env = ctx.createGain();
            env.gain.setValueAtTime(0.0001, t);
            env.gain.exponentialRampToValueAtTime(0.09, t + 0.006);
            env.gain.exponentialRampToValueAtTime(0.0001, t + 0.03);
            o.connect(env);
            panTo(env, c.pan).connect(out);
            o.start(t);
            o.stop(t + 0.035);
            t += 0.048;
          }
          return rand(380, 1100);
        });
      });
    }

    // Café: a murmur of voices (band-passed noise that rises and falls) + cup clinks
    {
      const out = layers.cafe.gain;
      const murmur = ctx.createGain();
      murmur.gain.value = 0.6;
      loop(pink).connect(filter("bandpass", 650, 0.9)).connect(murmur).connect(out);
      const low = ctx.createGain();
      low.gain.value = 0.35;
      loop(brown).connect(filter("lowpass", 220)).connect(low).connect(out);

      every("cafe", () => {
        murmur.gain.setTargetAtTime(rand(0.35, 0.9), ctx.currentTime, 0.4);
        // now and then, a cup or spoon
        if (Math.random() < 0.12) {
          const t = ctx.currentTime + 0.02;
          const pan = rand(-0.7, 0.7);
          [1, 2.76, 5.4].forEach((ratio, i) => {
            const o = ctx.createOscillator();
            o.frequency.value = 1900 * ratio;
            const env = ctx.createGain();
            env.gain.setValueAtTime(0.06 / (i + 1), t);
            env.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
            o.connect(env);
            panTo(env, pan).connect(out);
            o.start(t);
            o.stop(t + 0.5);
          });
        }
        return rand(350, 700);
      });
    }

    // Library: the quiet sound of a reading room. A soft room tone, and now and then
    // a page turning or a pencil scribbling somewhere nearby.
    {
      const out = layers.brown.gain;
      const room = ctx.createGain();
      room.gain.value = 0.55;
      loop(brown).connect(filter("lowpass", 300)).connect(room).connect(out);
      const air = ctx.createGain();
      air.gain.value = 0.05;
      loop(pink).connect(filter("lowpass", 1400)).connect(air).connect(out);
      // page turns
      every("brown", () => {
        const t = ctx.currentTime + 0.02;
        const src = ctx.createBufferSource();
        src.buffer = white;
        const bp = filter("bandpass", 1600, 1.2);
        bp.frequency.setValueAtTime(1300, t);
        bp.frequency.exponentialRampToValueAtTime(rand(3500, 5000), t + 0.3);
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0001, t);
        env.gain.exponentialRampToValueAtTime(rand(0.06, 0.12), t + 0.06);
        env.gain.exponentialRampToValueAtTime(0.0001, t + rand(0.3, 0.45));
        src.connect(bp).connect(env);
        panTo(env, rand(-0.8, 0.8)).connect(out);
        src.start(t, Math.random() * 3, 0.5);
        return rand(9000, 26000);
      });
      // pencil scribbles
      every("brown", () => {
        const t = ctx.currentTime + 0.02;
        const dur = rand(0.7, 1.8);
        const src = ctx.createBufferSource();
        src.buffer = white;
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0001, t);
        // short strokes: the sound comes and goes many times a second
        let k = t;
        while (k < t + dur) {
          env.gain.setValueAtTime(0.0001, k);
          env.gain.linearRampToValueAtTime(rand(0.012, 0.028), k + 0.03);
          env.gain.linearRampToValueAtTime(0.0001, k + rand(0.07, 0.14));
          k += rand(0.09, 0.16);
        }
        src.connect(filter("bandpass", rand(4200, 6000), 1.5)).connect(env);
        panTo(env, rand(-0.7, 0.7)).connect(out);
        src.start(t, Math.random() * 3, dur + 0.2);
        return rand(14000, 38000);
      });
    }

    // Lo-fi keys: slow, soft electric-piano chords with a little vinyl crackle.
    // Calm enough to study to; it never repeats exactly.
    {
      const out = layers.lofi.gain;
      const tone = filter("lowpass", 2400, 0.4);
      tone.connect(out);
      // a soft echo for space
      const echo = ctx.createDelay(1);
      echo.delayTime.value = 0.42;
      const fb = ctx.createGain();
      fb.gain.value = 0.28;
      const wet = ctx.createGain();
      wet.gain.value = 0.25;
      tone.connect(echo).connect(fb).connect(echo);
      echo.connect(wet).connect(out);
      // vinyl crackle
      const crackle = ctx.createGain();
      crackle.gain.value = 0.35;
      loop(crackleBuffer()).connect(filter("highpass", 900)).connect(crackle).connect(out);

      const midi = (m) => 440 * Math.pow(2, (m - 69) / 12);
      const PROGS = [
        [[53, 57, 60, 64], [52, 55, 59, 62], [50, 53, 57, 60, 64], [48, 52, 55, 59, 62]], // Fmaj7 Em7 Dm9 Cmaj9
        [[57, 60, 64, 67], [53, 57, 60, 64], [48, 52, 55, 59], [55, 59, 62, 65]],         // Am7 Fmaj7 Cmaj7 G7
        [[50, 53, 57, 60], [55, 59, 62, 65], [48, 52, 55, 59, 62], [57, 60, 64, 67]],     // Dm7 G7 Cmaj9 Am7
      ];
      const PENTA = [72, 74, 76, 79, 81, 84];
      let prog = PROGS[0], bar = 0;
      function key(f, t, len, vel, pan) {
        const o = ctx.createOscillator();
        o.type = "sine";
        o.frequency.value = f;
        const o2 = ctx.createOscillator();
        o2.type = "triangle";
        o2.frequency.value = f * 2;
        const g2 = ctx.createGain();
        g2.gain.value = 0.12;
        const env = ctx.createGain();
        env.gain.setValueAtTime(0.0001, t);
        env.gain.exponentialRampToValueAtTime(vel, t + 0.02);
        env.gain.exponentialRampToValueAtTime(vel * 0.4, t + 0.6);
        env.gain.exponentialRampToValueAtTime(0.0001, t + len);
        o.connect(env);
        o2.connect(g2).connect(env);
        panTo(env, pan).connect(tone);
        o.start(t); o2.start(t);
        o.stop(t + len + 0.05); o2.stop(t + len + 0.05);
      }
      every("lofi", () => {
        const beat = 60 / 68;
        const t = ctx.currentTime + 0.05;
        if (bar % 8 === 0) prog = PROGS[Math.floor(Math.random() * PROGS.length)];
        const chord = prog[bar % 4];
        // the chord, gently rolled
        chord.forEach((m, i) => key(midi(m), t + i * 0.035, beat * 4.2, 0.05, -0.3 + (0.6 * i) / chord.length));
        // a soft bass note
        key(midi(chord[0] - 12), t, beat * 3.5, 0.06, 0);
        // a few melody notes, not every bar
        if (Math.random() < 0.7) {
          const n = Math.floor(rand(1, 4));
          for (let i = 0; i < n; i++) {
            const when = t + beat * (1.5 + Math.floor(rand(0, 4)) * 0.5);
            key(midi(PENTA[Math.floor(Math.random() * PENTA.length)]), when, beat * 1.6, 0.035, rand(-0.4, 0.4));
          }
        }
        bar++;
        return beat * 4 * 1000;
      });
    }

    // apply any volumes set before audio started
    for (const name in layers) setVolume(name, layers[name].vol);
  }

  function ensure() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0;
      master.connect(ctx.destination);
      build();
    }
    if (ctx.state === "suspended") ctx.resume();
    return true;
  }

  function setEnabled(on) {
    if (!ensure()) return false;
    enabled = on;
    master.gain.setTargetAtTime(on ? 0.9 : 0, ctx.currentTime, 0.25);
    return true;
  }

  function setVolume(name, v) {
    const layer = layers[name];
    if (!layer) return;
    layer.vol = v;
    if (ctx && layer.gain) {
      layer.gain.gain.setTargetAtTime(v * v * layer.scale, ctx.currentTime, 0.2);
    }
  }

  // A gentle two-note chime when a session ends (plays even when ambience is off)
  function chime() {
    if (!ensure()) return;
    const t = ctx.currentTime + 0.05;
    [[659.25, 0], [987.77, 0.22], [1318.5, 0.44]].forEach(([f, dt]) => {
      const o = ctx.createOscillator();
      o.type = "triangle";
      o.frequency.value = f;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t + dt);
      env.gain.exponentialRampToValueAtTime(0.22, t + dt + 0.02);
      env.gain.exponentialRampToValueAtTime(0.0001, t + dt + 1.6);
      o.connect(env).connect(ctx.destination);
      o.start(t + dt);
      o.stop(t + dt + 1.7);
    });
  }

  return {
    layers,
    ensure,
    setEnabled,
    setVolume,
    chime,
    get enabled() { return enabled; },
  };
})();
