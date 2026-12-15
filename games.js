(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const shuffle = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const bestKey = "gather-best-2048";
  const getBest = () => { try { return +localStorage.getItem(bestKey) || 0; } catch { return 0; } };
  const setBest = (v) => { try { if (v > getBest()) localStorage.setItem(bestKey, v); } catch {} };
  const note = (el, t) => { el.innerHTML = `<p class="g-note">${t}</p>`; return () => {}; };

  /* ---------- Chess (rules by chess.js, simple AI plays black) ---------- */
  function chess(el) {
    if (!window.Chess) return note(el, "Chess could not load. Check your connection and reload the page.");
    const V = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 0 };
    const glyph = { p: "♟", n: "♞", b: "♝", r: "♜", q: "♛", k: "♚" };
    let g = new Chess(), sel = null, thinking = false, level = 2, over = "";
    const score = (c) => { let s = 0; for (const r of c.board()) for (const p of r) if (p) s += (p.color === "w" ? 1 : -1) * V[p.type]; return s; };
    function search(d, a, b) {
      if (g.in_checkmate()) return g.turn() === "w" ? -1e5 - d : 1e5 + d;
      if (g.game_over()) return 0;
      if (d === 0) return score(g);
      const white = g.turn() === "w"; let m = white ? -1e9 : 1e9;
      for (const x of g.moves()) {
        g.move(x); const v = search(d - 1, a, b); g.undo();
        if (white) { m = Math.max(m, v); a = Math.max(a, m); } else { m = Math.min(m, v); b = Math.min(b, m); }
        if (b <= a) break;
      }
      return m;
    }
    function computerMove() {
      const ms = shuffle(g.moves());
      if (level === 1) return g.move(ms[0]);
      let bestMove = ms[0], bestVal = 1e9;
      for (const x of ms) { g.move(x); const v = search(level - 1, -1e9, 1e9); g.undo(); if (v < bestVal) { bestVal = v; bestMove = x; } }
      g.move(bestMove);
    }
    function status() {
      if (g.in_checkmate()) return g.turn() === "w" ? "Checkmate. The computer wins." : "Checkmate. You win! 🎉";
      if (g.game_over()) return "It's a draw.";
      if (thinking) return "Computer is thinking…";
      return g.in_check() ? "You're in check!" : "Your move (white)";
    }
    function draw() {
      const targets = sel ? g.moves({ square: sel, verbose: true }).map((m) => m.to) : [];
      let sq = "";
      g.board().forEach((row, r) => row.forEach((p, c) => {
        const name = "abcdefgh"[c] + (8 - r);
        const cls = ["cq", (r + c) % 2 ? "dk" : "lt", name === sel ? "sel" : "", targets.includes(name) ? "tg" : ""].join(" ");
        sq += `<button class="${cls}" data-sq="${name}" aria-label="${name}">${p ? `<span class="pc ${p.color === "w" ? "cw" : "cb"}">${glyph[p.type]}</span>` : ""}</button>`;
      }));
      el.innerHTML = `<div class="g-bar"><strong>${status()}</strong><span><select id="ch-level" aria-label="Difficulty"><option value="1">Easy</option><option value="2">Medium</option></select> <button class="secondary-button" id="ch-undo">Undo</button> <button class="secondary-button" id="ch-new">New game</button></span></div><div class="chess-board">${sq}</div>`;
      $("#ch-level", el).value = level;
    }
    const onClick = (e) => {
      if ((e.target.closest("#ch-level"))) return;
      if (e.target.closest("#ch-new")) { g = new Chess(); sel = null; thinking = false; return draw(); }
      if (e.target.closest("#ch-undo")) { if (thinking) return; g.undo(); g.undo(); sel = null; return draw(); }
      const b = e.target.closest("[data-sq]"); if (!b || thinking || g.game_over() || g.turn() !== "w") return;
      const sq = b.dataset.sq, p = g.get(sq);
      if (sel && g.moves({ square: sel, verbose: true }).some((m) => m.to === sq)) {
        g.move({ from: sel, to: sq, promotion: "q" }); sel = null; thinking = !g.game_over(); draw();
        if (thinking) setTimeout(() => { computerMove(); thinking = false; draw(); }, 250);
      } else { sel = p && p.color === "w" ? sq : null; draw(); }
    };
    el.addEventListener("click", onClick);
    el.addEventListener("change", (e) => { if (e.target.id === "ch-level") level = +e.target.value; });
    draw();
    return () => el.removeEventListener("click", onClick);
  }

  /* ---------- Tic-tac-toe ---------- */
  function tictactoe(el) {
    let b = Array(9).fill(""), done = false, wins = 0, losses = 0, draws = 0;
    const L = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
    const winner = (x) => { for (const [a, c, d] of L) if (x[a] && x[a] === x[c] && x[a] === x[d]) return x[a]; return x.includes("") ? "" : "draw"; };
    function mm(x, turn) {
      const w = winner(x); if (w) return w === "O" ? 1 : w === "X" ? -1 : 0;
      let best = turn === "O" ? -2 : 2;
      x.forEach((v, i) => { if (v) return; x[i] = turn; const s = mm(x, turn === "O" ? "X" : "O"); x[i] = ""; best = turn === "O" ? Math.max(best, s) : Math.min(best, s); });
      return best;
    }
    function ai() {
      const free = b.map((v, i) => v ? -1 : i).filter((i) => i >= 0);
      if (Math.random() < 0.3) return free[Math.random() * free.length | 0];
      let bi = free[0], bs = -2;
      for (const i of shuffle(free)) { b[i] = "O"; const s = mm(b, "X"); b[i] = ""; if (s > bs) { bs = s; bi = i; } }
      return bi;
    }
    function draw() {
      const w = winner(b);
      const msg = w === "X" ? "You win! 🎉" : w === "O" ? "The computer wins." : w === "draw" ? "It's a draw." : "Your turn (X)";
      el.innerHTML = `<div class="g-bar"><strong>${msg}</strong><span>W ${wins} · L ${losses} · D ${draws} <button class="secondary-button" id="tt-new">New round</button></span></div><div class="ttt">${b.map((v, i) => `<button data-i="${i}" ${v || done ? "disabled" : ""}>${v}</button>`).join("")}</div>`;
    }
    const onClick = (e) => {
      if (e.target.closest("#tt-new")) { b = Array(9).fill(""); done = false; return draw(); }
      const t = e.target.closest("[data-i]"); if (!t || done) return;
      b[+t.dataset.i] = "X";
      if (!winner(b)) b[ai()] = "O";
      const w = winner(b);
      if (w) { done = true; if (w === "X") wins++; else if (w === "O") losses++; else draws++; }
      draw();
    };
    el.addEventListener("click", onClick); draw();
    return () => el.removeEventListener("click", onClick);
  }

  /* ---------- 2048 ---------- */
  function game2048(el) {
    let g, score = 0, lost = false;
    const spawn = () => { const e = []; g.forEach((r, i) => r.forEach((v, j) => !v && e.push([i, j]))); if (e.length) { const [i, j] = e[Math.random() * e.length | 0]; g[i][j] = Math.random() < 0.9 ? 2 : 4; } };
    const reset = () => { g = Array.from({ length: 4 }, () => Array(4).fill(0)); score = 0; lost = false; spawn(); spawn(); draw(); };
    const slide = (line) => { const a = line.filter(Boolean); for (let i = 0; i < a.length - 1; i++) if (a[i] === a[i + 1]) { a[i] *= 2; score += a[i]; a.splice(i + 1, 1); } while (a.length < 4) a.push(0); return a; };
    function move(dir) {
      if (lost) return;
      const at = (i, j) => dir === 0 ? [i, j] : dir === 2 ? [i, 3 - j] : dir === 1 ? [j, i] : [3 - j, i];
      let moved = false;
      for (let i = 0; i < 4; i++) {
        const out = slide([0, 1, 2, 3].map((j) => { const [r, c] = at(i, j); return g[r][c]; }));
        out.forEach((v, j) => { const [r, c] = at(i, j); if (g[r][c] !== v) moved = true; g[r][c] = v; });
      }
      if (!moved) return;
      spawn(); setBest(score);
      lost = !g.some((r, i) => r.some((v, j) => !v || (g[i][j + 1] === v) || (g[i + 1] && g[i + 1][j] === v)));
      draw();
    }
    function draw() {
      el.innerHTML = `<div class="g-bar"><strong>Score ${score} · Best ${Math.max(getBest(), score)}</strong><button class="secondary-button" id="g48-new">New game</button></div>
        <div class="g2048" id="g48-board">${g.flat().map((v) => `<div class="t t${v > 2048 ? "big" : v}">${v || ""}</div>`).join("")}</div>
        <p class="g-note">${lost ? "No moves left. Start a new game!" : "Use arrow keys or swipe to join matching tiles."}</p>`;
    }
    const keys = { ArrowLeft: 0, ArrowUp: 1, ArrowRight: 2, ArrowDown: 3 };
    const onKey = (e) => { if ($("#games-page").hidden || !(e.key in keys) || e.target.matches?.("input,textarea,select")) return; e.preventDefault(); move(keys[e.key]); };
    let sx, sy;
    const ts = (e) => { sx = e.touches[0].clientX; sy = e.touches[0].clientY; };
    const te = (e) => {
      if (sx == null || !e.target.closest("#g48-board")) return;
      const dx = e.changedTouches[0].clientX - sx, dy = e.changedTouches[0].clientY - sy; sx = null;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 24) return;
      move(Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 0 : 2) : (dy < 0 ? 1 : 3));
    };
    const onClick = (e) => { if (e.target.closest("#g48-new")) reset(); };
    document.addEventListener("keydown", onKey); el.addEventListener("touchstart", ts, { passive: true });
    el.addEventListener("touchend", te); el.addEventListener("click", onClick);
    reset();
    return () => { document.removeEventListener("keydown", onKey); el.removeEventListener("click", onClick); };
  }

  /* ---------- Memory match ---------- */
  function memory(el) {
    const icons = ["🐘", "🦁", "🐪", "🦜", "🐢", "🦓", "🐠", "🦋"];
    let cards, open, matched, moves, lock;
    const reset = () => { cards = shuffle([...icons, ...icons]); open = []; matched = new Set(); moves = 0; lock = false; draw(); };
    function draw() {
      const won = matched.size === 16;
      el.innerHTML = `<div class="g-bar"><strong>${won ? `You did it in ${moves} moves! 🎉` : `Moves: ${moves}`}</strong><button class="secondary-button" id="mm-new">New game</button></div><div class="mem">${cards.map((c, i) => { const up = open.includes(i) || matched.has(i); return `<button data-i="${i}" class="${up ? "up" : ""}" ${up ? "disabled" : ""} aria-label="${up ? c : "Hidden card"}">${up ? c : "?"}</button>`; }).join("")}</div>`;
    }
    const onClick = (e) => {
      if (e.target.closest("#mm-new")) return reset();
      const t = e.target.closest("[data-i]"); if (!t || lock) return;
      open.push(+t.dataset.i); draw();
      if (open.length === 2) {
        moves++; const [a, b] = open;
        if (cards[a] === cards[b]) { matched.add(a); matched.add(b); open = []; draw(); }
        else { lock = true; setTimeout(() => { open = []; lock = false; draw(); }, 800); }
      }
    };
    el.addEventListener("click", onClick); reset();
    return () => el.removeEventListener("click", onClick);
  }

  /* ---------- Sudoku ---------- */
  function sudoku(el) {
    let given, cur, sel = -1, solved = false;
    const ok = (g, i, n) => { const r = i / 9 | 0, c = i % 9; for (let k = 0; k < 81; k++) if (g[k] === n && ((k / 9 | 0) === r || k % 9 === c || (((k / 9 | 0) / 3 | 0) === (r / 3 | 0) && (k % 9 / 3 | 0) === (c / 3 | 0)))) return false; return true; };
    const fill = (g) => { const i = g.indexOf(0); if (i < 0) return true; for (const n of shuffle([1,2,3,4,5,6,7,8,9])) if (ok(g, i, n)) { g[i] = n; if (fill(g)) return true; g[i] = 0; } return false; };
    const clash = (i) => { const v = cur[i]; if (!v) return false; const r = i / 9 | 0, c = i % 9; for (let k = 0; k < 81; k++) if (k !== i && cur[k] === v && ((k / 9 | 0) === r || k % 9 === c || (((k / 9 | 0) / 3 | 0) === (r / 3 | 0) && (k % 9 / 3 | 0) === (c / 3 | 0)))) return true; return false; };
    function reset(holes = 42) {
      const full = Array(81).fill(0); fill(full);
      cur = full.slice(); shuffle([...Array(81).keys()]).slice(0, holes).forEach((i) => (cur[i] = 0));
      given = cur.map((v) => v !== 0); sel = -1; solved = false; draw();
    }
    function draw() {
      solved = cur.every((v, i) => v && !clash(i));
      el.innerHTML = `<div class="g-bar"><strong>${solved ? "Solved! 🎉" : "Fill every row, column and 3×3 box with 1–9"}</strong><span><button class="secondary-button" data-new="34">Easy</button> <button class="secondary-button" data-new="44">Medium</button> <button class="secondary-button" data-new="52">Hard</button></span></div>
        <div class="sdk">${cur.map((v, i) => `<button data-c="${i}" class="${[given[i] ? "gv" : "", i === sel ? "sel" : "", clash(i) ? "bad" : "", i % 9 === 2 || i % 9 === 5 ? "rb" : "", (i / 9 | 0) === 2 || (i / 9 | 0) === 5 ? "bb" : ""].join(" ")}">${v || ""}</button>`).join("")}</div>
        <div class="sdk-pad">${[1,2,3,4,5,6,7,8,9].map((n) => `<button data-n="${n}">${n}</button>`).join("")}<button data-n="0" aria-label="Erase">⌫</button></div>`;
    }
    const onClick = (e) => {
      const nw = e.target.closest("[data-new]"); if (nw) return reset(+nw.dataset.new);
      const c = e.target.closest("[data-c]"); if (c) { sel = +c.dataset.c; return draw(); }
      const n = e.target.closest("[data-n]"); if (n && sel >= 0 && !given[sel]) { cur[sel] = +n.dataset.n; draw(); }
    };
    el.addEventListener("click", onClick); reset();
    return () => el.removeEventListener("click", onClick);
  }

  /* ---------- Hub ---------- */
  const games = [
    { id: "chess", icon: "♞", name: "Chess", blurb: "Play white against the computer.", mount: chess },
    { id: "sudoku", icon: "▦", name: "Sudoku", blurb: "A fresh number puzzle every time.", mount: sudoku },
    { id: "2048", icon: "⬚", name: "2048", blurb: "Slide and merge tiles. Beat your best.", mount: game2048 },
    { id: "ttt", icon: "✕", name: "Tic-tac-toe", blurb: "Quick rounds against the computer.", mount: tictactoe },
    { id: "memory", icon: "✿", name: "Memory match", blurb: "Find all the matching pairs.", mount: memory },
  ];
  let cleanup = null;

  function hub(root) {
    if (cleanup) { cleanup(); cleanup = null; }
    root.innerHTML = `<header class="games-heading"><p class="eyebrow">TAKE A BREAK</p><h1>Games</h1><p>Free games to play on your own. No sign-in needed.</p></header>
      <div class="games-grid">${games.map((x) => `<button class="game-card card" data-game="${x.id}"><span class="game-icon">${x.icon}</span><strong>${x.name}</strong><span>${x.blurb}</span><span class="game-play">Play ↗</span></button>`).join("")}</div>`;
  }

  function open(root, id) {
    const game = games.find((x) => x.id === id); if (!game) return;
    root.innerHTML = `<header class="games-heading games-heading-row"><button class="secondary-button" data-back>← All games</button><h1>${game.name}</h1></header><section class="game-stage card" id="game-stage"></section>`;
    cleanup = game.mount($("#game-stage", root));
  }

  window.GatherGames = {
    render() {
      const root = $("#games-page");
      if (!root || root.dataset.ready) return;
      root.dataset.ready = "1";
      hub(root);
      root.addEventListener("click", (e) => {
        const card = e.target.closest("[data-game]"); if (card) return open(root, card.dataset.game);
        if (e.target.closest("[data-back]")) hub(root);
      });
    },
  };
})();
