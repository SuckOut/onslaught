/**
 * Onslaught — armored combat, modern high-res, local & online co-op.
 */
import { BattleCityGame } from "./game/game.js";
import { Renderer } from "./game/renderer.js";
import { InputManager, codeLabel } from "./game/input.js";
import { GameAudio } from "./game/audio.js";
import { NetClient, defaultWsUrl } from "./net/client.js";
import { PLAYER_COLORS } from "./game/constants.js";

// ── DOM ────────────────────────────────────────────────────────────────
const canvas = document.getElementById("game");
const els = {
  score: document.getElementById("stat-score"),
  stage: document.getElementById("stat-stage"),
  enemies: document.getElementById("stat-enemies"),
  lives: document.getElementById("stat-lives"),
  players: document.getElementById("stat-players"),
  menu: document.getElementById("menu-screen"),
  lobby: document.getElementById("lobby-screen"),
  pause: document.getElementById("pause-screen"),
  gameover: document.getElementById("gameover-screen"),
  endTitle: document.getElementById("end-title"),
  endSub: document.getElementById("end-sub"),
  roomCode: document.getElementById("room-code"),
  lobbyList: document.getElementById("lobby-list"),
  lobbyStatus: document.getElementById("lobby-status"),
  btnSolo: document.getElementById("btn-solo"),
  btnLocal2: document.getElementById("btn-local2"),
  btnHost: document.getElementById("btn-host"),
  btnJoin: document.getElementById("btn-join"),
  btnStartMp: document.getElementById("btn-start-mp"),
  btnLeaveLobby: document.getElementById("btn-leave-lobby"),
  btnResume: document.getElementById("btn-resume"),
  btnMenu: document.getElementById("btn-menu"),
  btnAgain: document.getElementById("btn-again"),
  btnHome: document.getElementById("btn-home"),
  btnResetKeys: document.getElementById("btn-reset-keys"),
  bindGridP1: document.getElementById("bind-grid-p1"),
  bindGridP2: document.getElementById("bind-grid-p2"),
  rebindHint: document.getElementById("rebind-hint"),
  joinCode: document.getElementById("join-code"),
  playerName: document.getElementById("player-name"),
  wsUrl: document.getElementById("ws-url"),
  netBadge: document.getElementById("net-badge"),
  chatPanel: document.getElementById("chat-panel"),
  chatLog: document.getElementById("chat-log"),
  chatForm: document.getElementById("chat-form"),
  chatInput: document.getElementById("chat-input"),
  btnChatToggle: document.getElementById("btn-chat-toggle"),
};

const input = new InputManager();
const renderer = new Renderer(canvas);
const audio = new GameAudio();
const net = new NetClient();

/** @type {BattleCityGame | null} */
let game = null;
let mode = "menu"; // menu | lobby | playing | paused | gameover
let netMode = "solo"; // solo | local2 | host | client
let localSlot = 0;
let remoteInputs = {};
let lastStateSend = 0;
let name = "Commander";
let lastStageIndex = 0;
let lastPlayerCount = 1;
let pauseWasDown = false;
let menuMusicStarted = false;

// ── Screens ────────────────────────────────────────────────────────────
function show(el) {
  el.classList.remove("hidden");
}
function hide(el) {
  el.classList.add("hidden");
}
function hideAllOverlays() {
  hide(els.menu);
  hide(els.lobby);
  hide(els.pause);
  hide(els.gameover);
}

function setNetBadge(text, ok) {
  els.netBadge.textContent = text;
  els.netBadge.classList.toggle("ok", !!ok);
  els.netBadge.classList.toggle("warn", !ok && text !== "OFFLINE");
}

async function ensureMenuMusic() {
  await audio.unlock({ testBeep: false });
  if (mode === "menu" || mode === "lobby") {
    audio.startMenuMusic();
    menuMusicStarted = true;
  }
}

function stopMenuForGameplay() {
  audio.stopMenuMusic();
}

// ── Controls UI ────────────────────────────────────────────────────────
const P1_ACTIONS = ["up", "down", "left", "right", "fire", "fireAlt", "pause"];
const P2_ACTIONS = ["up", "down", "left", "right", "fire", "fireAlt"];
const ACTION_LABELS = {
  up: "Move Up",
  down: "Move Down",
  left: "Move Left",
  right: "Move Right",
  fire: "Fire",
  fireAlt: "Fire (alt)",
  pause: "Pause",
};

function renderBindGrid(container, player, actions) {
  container.innerHTML = "";
  for (const action of actions) {
    const row = document.createElement("div");
    row.className = "bind-row";
    const label = document.createElement("span");
    label.className = "bind-label";
    label.textContent = ACTION_LABELS[action] || action;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "bind-key";
    btn.dataset.player = player;
    btn.dataset.action = action;
    btn.textContent = codeLabel(input.getBinding(player, action));
    btn.addEventListener("click", () => beginRebind(btn, player, action));
    row.appendChild(label);
    row.appendChild(btn);
    container.appendChild(row);
  }
}

function refreshBindButtons() {
  renderBindGrid(els.bindGridP1, "p1", P1_ACTIONS);
  renderBindGrid(els.bindGridP2, "p2", P2_ACTIONS);
  els.rebindHint.textContent = "Click a key, then press a new key. Esc cancels.";
}

function beginRebind(btn, player, action) {
  // cancel other listening states
  document.querySelectorAll(".bind-key.listening").forEach((el) => {
    el.classList.remove("listening");
    el.textContent = codeLabel(
      input.getBinding(el.dataset.player, el.dataset.action)
    );
  });
  btn.classList.add("listening");
  btn.textContent = "…";
  els.rebindHint.textContent = `Press a key for ${ACTION_LABELS[action]} (${player.toUpperCase()})… Esc cancels.`;
  ensureMenuMusic();

  input.listenFor(player, action, (code) => {
    btn.classList.remove("listening");
    if (code) {
      btn.textContent = codeLabel(code);
      els.rebindHint.textContent = `Bound ${ACTION_LABELS[action]} → ${codeLabel(code)}`;
    } else {
      btn.textContent = codeLabel(input.getBinding(player, action));
      els.rebindHint.textContent = "Rebind cancelled.";
    }
    // Refresh all labels in case of display sync
    setTimeout(() => {
      if (!input.isListening()) {
        refreshBindButtons();
        els.rebindHint.textContent = "Click a key, then press a new key. Esc cancels.";
      }
    }, 600);
  });
}

// ── Game start helpers ─────────────────────────────────────────────────
async function startCampaign({ playerCount = 1, stageIndex = 0, modeName = "solo" } = {}) {
  try {
    await audio.unlock({ testBeep: true });
    stopMenuForGameplay();

    if (net.connected) {
      try {
        net.leave();
      } catch (_) {
        /* ignore */
      }
    }

    netMode = modeName;
    localSlot = 0;
    remoteInputs = {};
    lastStageIndex = stageIndex;
    lastPlayerCount = playerCount;

    game = new BattleCityGame({
      playerCount,
      stageIndex,
      preview: false,
      onEvent: onGameEvent,
    });

    if (playerCount >= 2) {
      game.players.forEach((p, i) => {
        p.name = PLAYER_COLORS[i % PLAYER_COLORS.length].name;
      });
    }

    mode = "playing";
    hideAllOverlays();
    setNetBadge(modeName === "local2" ? "LOCAL 2P" : "OFFLINE", modeName === "local2");
    updateHud();
    canvas.setAttribute("tabindex", "0");
    canvas.focus({ preventScroll: true });
    last = performance.now();
    pauseWasDown = false;
  } catch (err) {
    console.error("Failed to start campaign", err);
    alert("Could not start game:\n" + (err && err.message ? err.message : err));
  }
}

async function startSolo() {
  await startCampaign({ playerCount: 1, stageIndex: 0, modeName: "solo" });
}

async function startLocal2() {
  // Lock in clean split controls so remaps can't confuse P1/P2
  input.applyLocal2Defaults();
  refreshBindButtons();
  await startCampaign({ playerCount: 2, stageIndex: 0, modeName: "local2" });
}

/** Restart the current stage (Redeploy) */
async function redeploy() {
  const stage = game?.stageIndex ?? lastStageIndex ?? 0;
  const count = game?.playerCount ?? lastPlayerCount ?? 1;
  const modeName = netMode === "local2" ? "local2" : netMode === "solo" ? "solo" : "solo";
  // Online games: restart local solo for simplicity if host, else home
  if (netMode === "host" || netMode === "client") {
    await startCampaign({ playerCount: count, stageIndex: stage, modeName: "solo" });
    return;
  }
  await startCampaign({ playerCount: count, stageIndex: stage, modeName });
}

// ── Multiplayer ────────────────────────────────────────────────────────
async function ensureConnected() {
  if (net.connected) return;
  const url = (els.wsUrl.value || defaultWsUrl()).trim();
  setNetBadge("CONNECTING…", false);
  await net.connect(url);
  setNetBadge("ONLINE", true);
}

function startHost() {
  name = (els.playerName.value || "Commander").trim() || "Commander";
  ensureMenuMusic();
  ensureConnected()
    .then(() => {
      stopMenuForGameplay();
      netMode = "host";
      net.createRoom(name);
      mode = "lobby";
      hideAllOverlays();
      show(els.lobby);
      els.lobbyStatus.textContent = "Share the room code. Start when ready.";
      els.btnStartMp.classList.remove("hidden");
      showChat();
      clearChat();
      appendChatSystem("Room open. Comms online.");
    })
    .catch((e) => {
      setNetBadge("SERVER OFF", false);
      alert(
        "Could not connect to multiplayer server.\n\nStart it with:\n  python3 server/server.py\n\n" +
          (e.message || e)
      );
    });
}

function startJoin() {
  name = (els.playerName.value || "Commander").trim() || "Commander";
  const code = (els.joinCode.value || "").trim().toUpperCase();
  if (!code) {
    alert("Enter a room code");
    return;
  }
  ensureMenuMusic();
  ensureConnected()
    .then(() => {
      stopMenuForGameplay();
      netMode = "client";
      net.joinRoom(code, name);
      mode = "lobby";
      hideAllOverlays();
      show(els.lobby);
      els.lobbyStatus.textContent = "Waiting for host to start…";
      els.btnStartMp.classList.add("hidden");
      showChat();
      clearChat();
      appendChatSystem("Joined room. Comms online.");
    })
    .catch((e) => {
      setNetBadge("SERVER OFF", false);
      alert("Could not connect to multiplayer server.\n\n" + (e.message || e));
    });
}

function renderLobby(msg) {
  if (msg.roomId) els.roomCode.textContent = msg.roomId;
  const players = msg.players || net.players || [];
  els.lobbyList.innerHTML = players
    .map((p) => {
      const c = PLAYER_COLORS[p.slot % 4];
      return `<li style="--c:${c.body}">
        <span class="dot"></span>
        <span>${escapeHtml(p.name)}</span>
        <span class="tag">${p.isHost ? "HOST" : "P" + (p.slot + 1)}</span>
      </li>`;
    })
    .join("");
  if (net.isHost) {
    els.btnStartMp.classList.remove("hidden");
    els.lobbyStatus.textContent = `Room ${msg.roomId || net.roomId} · ${players.length}/4 — you are host`;
  } else {
    els.btnStartMp.classList.add("hidden");
    els.lobbyStatus.textContent = `Room ${msg.roomId || net.roomId} · waiting for host…`;
  }
}

function escapeHtml(s) {
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
}

async function beginMultiplayerGame(msg) {
  await audio.unlock();
  stopMenuForGameplay();
  const count = msg.playerCount || (msg.players || []).length || 1;
  localSlot = net.slot ?? 0;
  remoteInputs = {};
  lastPlayerCount = count;
  lastStageIndex = msg.stageIndex || 0;
  game = new BattleCityGame({
    playerCount: count,
    stageIndex: msg.stageIndex || 0,
    onEvent: onGameEvent,
  });
  for (const p of msg.players || []) {
    const tank = game.players.find((t) => t.slot === p.slot);
    if (tank) tank.name = p.name;
  }
  mode = "playing";
  hideAllOverlays();
  showChat();
  appendChatSystem("Mission started. Stay sharp.");
  updateHud();
}

// ── Multiplayer chat ───────────────────────────────────────────────────
function showChat() {
  if (!els.chatPanel) return;
  els.chatPanel.classList.remove("hidden");
  els.chatPanel.classList.remove("minimized");
  if (els.btnChatToggle) els.btnChatToggle.textContent = "−";
}

function hideChat() {
  if (!els.chatPanel) return;
  els.chatPanel.classList.add("hidden");
}

function clearChat() {
  if (els.chatLog) els.chatLog.innerHTML = "";
}

function appendChatSystem(text) {
  if (!els.chatLog) return;
  const line = document.createElement("div");
  line.className = "chat-line system";
  line.textContent = text;
  els.chatLog.appendChild(line);
  els.chatLog.scrollTop = els.chatLog.scrollHeight;
}

function appendChat(name, text, slot) {
  if (!els.chatLog) return;
  const line = document.createElement("div");
  line.className = "chat-line";
  const who = document.createElement("span");
  who.className = "chat-name";
  const color = PLAYER_COLORS[(slot ?? 0) % PLAYER_COLORS.length]?.body;
  if (color) who.style.color = color;
  who.textContent = name + ":";
  line.appendChild(who);
  line.appendChild(document.createTextNode(" " + text));
  els.chatLog.appendChild(line);
  // Cap log length
  while (els.chatLog.children.length > 80) {
    els.chatLog.removeChild(els.chatLog.firstChild);
  }
  els.chatLog.scrollTop = els.chatLog.scrollHeight;
}

function sendChatMessage(raw) {
  const text = String(raw || "").trim();
  if (!text || !net.connected) return;
  net.sendChat(text);
}

net.on("room", (msg) => {
  localSlot = msg.slot;
  net.isHost = msg.isHost;
  if (msg.isHost) netMode = "host";
  renderLobby(msg);
});
net.on("players", (msg) => {
  renderLobby({ ...msg, roomId: net.roomId });
});
net.on("start", (msg) => {
  beginMultiplayerGame(msg);
});
net.on("input", (msg) => {
  if (netMode !== "host") return;
  remoteInputs[msg.slot] = msg.input || {};
});
net.on("state", (state) => {
  if (netMode !== "client" || !game) return;
  game.applySnapshot(state);
  if (game.status === "gameover" && mode === "playing") {
    mode = "gameover";
    showGameOver();
  }
  updateHud();
});
net.on("error", (msg) => {
  if (msg && msg.message) alert(msg.message);
});
net.on("close", () => {
  setNetBadge("DISCONNECTED", false);
  hideChat();
});
net.on("chat", (msg) => {
  appendChat(msg.name || "Commander", msg.text || "", msg.slot);
});

function onGameEvent(ev) {
  audio.handleEvent(ev);
  if (ev.type === "gameover" && mode === "playing") {
    mode = "gameover";
    audio.setEngine(false);
    showGameOver();
  }
}

function showGameOver() {
  const reason = !game?.map?.baseAlive
    ? "The base was destroyed."
    : "All commanders eliminated.";
  els.endTitle.textContent = "MISSION FAILED";
  els.endSub.textContent = `${reason} Score ${game?.score ?? 0} · Stage ${game?.meta?.number ?? 1}`;
  show(els.gameover);
}

// ── HUD ────────────────────────────────────────────────────────────────
function updateHud() {
  if (!game) return;
  els.score.textContent = String(game.score);
  els.stage.textContent = String(game.meta?.number ?? game.stageIndex + 1);
  els.enemies.textContent = String(game.enemiesRemaining ?? 0);
  const liveStr = game.players
    .map((p) => `P${p.slot + 1}:${p.lives}`)
    .join(" ");
  els.lives.textContent = liveStr || "—";
  els.players.textContent =
    netMode === "solo" ? "1" : String(game.players.length || lastPlayerCount);
}

// ── Loop ───────────────────────────────────────────────────────────────
let last = performance.now();

function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;

  if (mode === "playing" && game) {
    // Pause edge-detect (custom key)
    const pauseDown = input.isPausePressed();
    if (pauseDown && !pauseWasDown && (netMode === "solo" || netMode === "local2")) {
      mode = "paused";
      show(els.pause);
      audio.setEngine(false);
      pauseWasDown = pauseDown;
      renderer.render(game);
      requestAnimationFrame(frame);
      return;
    }
    pauseWasDown = pauseDown;

    if (netMode === "solo" || netMode === "local2" || netMode === "host") {
      const inputs = {};
      if (netMode === "solo") {
        // Solo: only P1 bindings (WASD + Space/F) — never arrows
        inputs[0] = input.getSlot(0);
      } else if (netMode === "local2") {
        // Strict split — each tank reads only its own key set
        inputs[0] = input.getSlot(0); // WASD + Space/F
        inputs[1] = input.getSlot(1); // Arrows + Enter/Shift
      } else {
        inputs[localSlot] = input.getSlot(0);
        for (const [slot, inp] of Object.entries(remoteInputs)) {
          inputs[Number(slot)] = inp;
        }
      }
      game.setInputs(inputs);
      game.update(dt);

      const localPlayer = game.players.find((p) => p.slot === localSlot);
      // Engine if either local tank moves in 2P
      const anyMoving =
        netMode === "local2"
          ? game.players.some((p) => p.alive && p.moving)
          : !!(localPlayer && localPlayer.alive && localPlayer.moving);
      audio.setEngine(anyMoving);

      if (netMode === "host" && net.connected) {
        lastStateSend += dt;
        if (lastStateSend >= 1 / 20) {
          lastStateSend = 0;
          net.sendState(game.getSnapshot());
        }
      }

      if (game.status === "gameover" && mode === "playing") {
        mode = "gameover";
        showGameOver();
      }
    } else if (netMode === "client") {
      if (net.connected) net.sendInput(input.getSlot(0));
    }

    renderer.render(game);
    updateHud();
  } else if (mode === "paused" && game) {
    audio.setEngine(false);
    const pauseDown = input.isPausePressed();
    if (pauseDown && !pauseWasDown) {
      mode = "playing";
      hide(els.pause);
      last = performance.now();
    }
    pauseWasDown = pauseDown;
    renderer.render(game);
  } else if (mode === "menu" || mode === "lobby") {
    audio.setEngine(false);
    if (!game || !game.preview) {
      game = new BattleCityGame({ preview: true, stageIndex: 0 });
    }
    game.time += dt;
    renderer.render(game);
  } else if (game) {
    audio.setEngine(false);
    renderer.render(game);
  }

  requestAnimationFrame(frame);
}

// ── UI bindings ────────────────────────────────────────────────────────
els.btnSolo.addEventListener("click", startSolo);
els.btnLocal2.addEventListener("click", startLocal2);
els.btnHost.addEventListener("click", startHost);
els.btnJoin.addEventListener("click", startJoin);
els.btnStartMp.addEventListener("click", () => {
  if (net.isHost) net.startGame({ stageIndex: 0 });
});
els.btnLeaveLobby.addEventListener("click", () => {
  net.leave();
  goMenu();
});
els.btnResume.addEventListener("click", () => {
  mode = "playing";
  hide(els.pause);
  last = performance.now();
  pauseWasDown = true; // avoid instant re-pause
});
els.btnMenu.addEventListener("click", () => {
  goMenu();
});
els.btnAgain.addEventListener("click", () => {
  redeploy();
});
els.btnHome.addEventListener("click", () => {
  goMenu();
});
els.btnResetKeys.addEventListener("click", () => {
  input.resetDefaults();
  refreshBindButtons();
  els.rebindHint.textContent = "Controls reset to defaults.";
});

function goMenu() {
  if (net.connected) net.leave();
  audio.setEngine(false);
  mode = "menu";
  game = null;
  netMode = "solo";
  hideAllOverlays();
  hideChat();
  show(els.menu);
  setNetBadge("OFFLINE", false);
  ensureMenuMusic();
}

// Chat UI
if (els.chatForm) {
  els.chatForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const v = els.chatInput.value;
    els.chatInput.value = "";
    sendChatMessage(v);
  });
}
if (els.btnChatToggle) {
  els.btnChatToggle.addEventListener("click", () => {
    els.chatPanel.classList.toggle("minimized");
    els.btnChatToggle.textContent = els.chatPanel.classList.contains("minimized")
      ? "+"
      : "−";
  });
}
// Don't let chat typing fire game keys
if (els.chatInput) {
  els.chatInput.addEventListener("keydown", (e) => {
    e.stopPropagation();
  });
  els.chatInput.addEventListener("keyup", (e) => {
    e.stopPropagation();
  });
}

// Unlock audio + start menu bed on first interaction with the menu
els.menu.addEventListener(
  "pointerdown",
  () => {
    ensureMenuMusic();
  },
  { once: false }
);

window.addEventListener("keydown", (e) => {
  if (mode === "playing" || mode === "menu") {
    // soft unlock without re-test spam: only unlock context
    if (mode === "playing") audio.unlock();
  }
});

canvas.addEventListener("pointerdown", () => {
  if (mode === "playing") audio.unlock();
});

// defaults
els.wsUrl.value = defaultWsUrl();
setNetBadge("OFFLINE", false);
refreshBindButtons();
show(els.menu);
requestAnimationFrame(frame);
