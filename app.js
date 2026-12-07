const PACK_COST = 10;
const CARDS_PER_PACK = 5;
const CARDS_PER_PAGE = 8;
const STORAGE_KEY = "void_chrome_tcg_save_v1";

let ALL_CARDS = [];
let state = {
  coins: 100,
  packsOpened: 0,
  collection: {} // { cardId: count }
};

let currentPackCards = [];
let currentRevealIndex = 0;
let binderPage = 0;

// --- SOUND ENGINE (Web Audio API - keine MP3s nötig) ---
const audioCtx = new (window.AudioContext || window.webkitAudioContext)();

function playTone(freq, type = "sine", duration = 0.15, vol = 0.12) {
  if (audioCtx.state === "suspended") audioCtx.resume();
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
  gain.gain.setValueAtTime(vol, audioCtx.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
  osc.connect(gain);
  gain.connect(audioCtx.destination);
  osc.start();
  osc.stop(audioCtx.currentTime + duration);
}

function playRipSound() {
  playTone(220, "sawtooth", 0.12, 0.15);
  setTimeout(() => playTone(440, "triangle", 0.18, 0.15), 70);
}

function playCardFlipSound(rarity) {
  if (rarity === "Ultra EX") {
    playTone(523.25, "triangle", 0.25, 0.18);
    setTimeout(() => playTone(659.25, "triangle", 0.25, 0.18), 90);
    setTimeout(() => playTone(783.99, "triangle", 0.35, 0.2), 180);
    setTimeout(() => playTone(1046.5, "sine", 0.5, 0.22), 270);
  } else if (rarity === "Holo") {
    playTone(587.33, "triangle", 0.2, 0.15);
    setTimeout(() => playTone(880, "sine", 0.3, 0.16), 100);
  } else {
    playTone(360, "sine", 0.1, 0.1);
  }
}

// --- SAVE & LOAD ---
function loadSave() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) state = { ...state, ...JSON.parse(raw) };
  } catch (e) {
    console.warn("Konnte Spielstand nicht laden:", e);
  }
}

function saveGame() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  updateHUD();
}

function updateHUD() {
  const uniqueCount = Object.keys(state.collection).length;
  document.getElementById("coin-count").textContent = state.coins;
  document.getElementById("collection-count").textContent = `${uniqueCount} / ${ALL_CARDS.length}`;
  document.getElementById("pack-count").textContent = state.packsOpened;

  const canAfford = state.coins >= PACK_COST;
  document.getElementById("btn-quick-open").disabled = !canAfford;
  document.getElementById("btn-open-another").disabled = !canAfford;
}

// --- RNG / PULL RATES ---
function rollRarity(slotIndex) {
  // Letzte Karte im Pack hat erhöhte Chance auf Rare/Holo/Ultra EX
  const roll = Math.random() * 100;
  if (slotIndex === CARDS_PER_PACK - 1) {
    if (roll < 12) return "Ultra EX";
    if (roll < 38) return "Holo";
    return "Rare";
  }
  if (roll < 3) return "Ultra EX";
  if (roll < 12) return "Holo";
  if (roll < 35) return "Rare";
  return "Common";
}

function generatePack() {
  const pulled = [];
  for (let i = 0; i < CARDS_PER_PACK; i++) {
    const targetRarity = rollRarity(i);
    const pool = ALL_CARDS.filter((c) => c.rarity === targetRarity);
    const chosen = pool[Math.floor(Math.random() * pool.length)] || ALL_CARDS[0];
    const isNew = !state.collection[chosen.id];
    pulled.push({ card: chosen, isNew });
  }

  // Ins Inventar eintragen
  pulled.forEach(({ card }) => {
    state.collection[card.id] = (state.collection[card.id] || 0) + 1;
  });

  state.coins -= PACK_COST;
  state.packsOpened += 1;
  saveGame();
  return pulled;
}

// --- CARD ELEMENT BUILDER ---
function createCardElement(card, options = {}) {
  const { mini = false, isNew = false, count = 0 } = options;
  const el = document.createElement("div");
  el.className = `tcg-card ${mini ? "mini" : ""}`;
  el.dataset.rarity = card.rarity;

  el.innerHTML = `
    ${isNew ? '<div class="new-badge">NEW!</div>' : ""}
    <div class="card-top">
      <span>${card.name}</span>
      <span class="card-hp">${card.hp} HP</span>
    </div>
    <div class="card-art-box" style="background: ${card.bg}">
      <span>${card.art}</span>
    </div>
    <div class="card-info">
      <div class="card-attack">
        <span>⚔️ ${card.attack}</span>
        <span>${card.damage}</span>
      </div>
      <div class="card-desc">${card.desc}</div>
    </div>
    <div class="card-footer">
      <span>#${card.number} • ${card.type}</span>
      <span>${card.rarity}</span>
    </div>
    ${count > 1 ? `<div class="dupe-count">x${count}</div>` : ""}
  `;

  // 3D Tilt Effekt bei Mausbewegung
  el.addEventListener("mousemove", (e) => {
    const rect = el.getBoundingClientRect();
    const x = (e.clientX - rect.left) / rect.width - 0.5;
    const y = (e.clientY - rect.top) / rect.height - 0.5;
    el.style.transform = `perspective(700px) rotateY(${x * 22}deg) rotateX(${-y * 22}deg) scale(1.04)`;
  });

  el.addEventListener("mouseleave", () => {
    el.style.transform = "";
  });

  return el;
}

// --- PACK OPENING FLOW ---
function startPackOpening() {
  if (state.coins < PACK_COST) return;

  const strip = document.getElementById("pack-tear-strip");
  strip.classList.add("ripped");
  playRipSound();

  currentPackCards = generatePack();
  currentRevealIndex = 0;

  setTimeout(() => {
    strip.classList.remove("ripped");
    document.getElementById("tear-progress").style.width = "0%";
    showRevealCard();
  }, 380);
}

function showRevealCard() {
  const overlay = document.getElementById("reveal-overlay");
  const stage = document.getElementById("reveal-stage");
  overlay.classList.remove("hidden");
  stage.innerHTML = "";

  const item = currentPackCards[currentRevealIndex];
  document.getElementById("reveal-counter").textContent =
    `Karte ${currentRevealIndex + 1} / ${CARDS_PER_PACK}`;

  playCardFlipSound(item.card.rarity);

  const cardEl = createCardElement(item.card, { isNew: item.isNew });
  cardEl.addEventListener("click", () => {
    currentRevealIndex++;
    if (currentRevealIndex < currentPackCards.length) {
      showRevealCard();
    } else {
      showSummaryScreen();
    }
  });

  stage.appendChild(cardEl);
}

function showSummaryScreen() {
  document.getElementById("reveal-overlay").classList.add("hidden");
  const summary = document.getElementById("summary-overlay");
  const grid = document.getElementById("summary-grid");
  grid.innerHTML = "";

  currentPackCards.forEach(({ card, isNew }) => {
    grid.appendChild(createCardElement(card, { mini: true, isNew }));
  });

  summary.classList.remove("hidden");
  updateHUD();
}

// --- DRAG TO TEAR INTERACTION ---
function setupPackTearDrag() {
  const strip = document.getElementById("pack-tear-strip");
  const progress = document.getElementById("tear-progress");
  let dragging = false;
  let startX = 0;

  const onStart = (clientX) => {
    if (state.coins < PACK_COST) return;
    dragging = true;
    startX = clientX;
  };

  const onMove = (clientX) => {
    if (!dragging) return;
    const delta = Math.max(0, clientX - startX);
    const pct = Math.min(100, (delta / 160) * 100);
    progress.style.width = `${pct}%`;

    if (pct >= 100) {
      dragging = false;
      startPackOpening();
    }
  };

  const onEnd = () => {
    if (!dragging) return;
    dragging = false;
    progress.style.width = "0%";
  };

  strip.addEventListener("mousedown", (e) => onStart(e.clientX));
  window.addEventListener("mousemove", (e) => onMove(e.clientX));
  window.addEventListener("mouseup", onEnd);

  strip.addEventListener("touchstart", (e) => onStart(e.touches[0].clientX), { passive: true });
  window.addEventListener("touchmove", (e) => onMove(e.touches[0].clientX), { passive: true });
  window.addEventListener("touchend", onEnd);
}

// --- BINDER / ALBUM ---
function renderBinder() {
  const grid = document.getElementById("binder-grid");
  const totalPages = Math.ceil(ALL_CARDS.length / CARDS_PER_PAGE);
  binderPage = Math.max(0, Math.min(binderPage, totalPages - 1));

  const uniqueCount = Object.keys(state.collection).length;
  document.getElementById("binder-progress-text").textContent =
    `${uniqueCount} / ${ALL_CARDS.length}`;
  document.getElementById("binder-page-label").textContent =
    `Seite ${binderPage + 1} / ${totalPages}`;

  document.getElementById("btn-prev-page").disabled = binderPage === 0;
  document.getElementById("btn-next-page").disabled = binderPage >= totalPages - 1;

  grid.innerHTML = "";
  const start = binderPage * CARDS_PER_PAGE;
  const pageCards = ALL_CARDS.slice(start, start + CARDS_PER_PAGE);

  pageCards.forEach((card) => {
    const ownedCount = state.collection[card.id] || 0;
    if (ownedCount > 0) {
      grid.appendChild(createCardElement(card, { mini: true, count: ownedCount }));
    } else {
      const slot = document.createElement("div");
      slot.className = "empty-slot";
      slot.innerHTML = `
        <div class="slot-number">${card.number} / ${String(ALL_CARDS.length).padStart(3, "0")}</div>
        <div>???</div>
      `;
      grid.appendChild(slot);
    }
  });
}

function flipBinderPage(dir) {
  const book = document.getElementById("binder-book");
  book.classList.add("page-flip");
  playTone(280, "sine", 0.08, 0.08);
  setTimeout(() => {
    binderPage += dir;
    renderBinder();
    book.classList.remove("page-flip");
  }, 160);
}

// --- INIT ---
async function init() {
  const res = await fetch("./cards.json");
  ALL_CARDS = await res.json();
  loadSave();
  updateHUD();
  setupPackTearDrag();

  document.getElementById("btn-quick-open").addEventListener("click", startPackOpening);
  document.getElementById("btn-free-coins").addEventListener("click", () => {
    state.coins += 50;
    playTone(660, "sine", 0.12, 0.12);
    saveGame();
  });

  document.getElementById("btn-skip-reveal").addEventListener("click", showSummaryScreen);
  document.getElementById("btn-summary-ok").addEventListener("click", () => {
    document.getElementById("summary-overlay").classList.add("hidden");
  });
  document.getElementById("btn-open-another").addEventListener("click", () => {
    document.getElementById("summary-overlay").classList.add("hidden");
    startPackOpening();
  });

  document.getElementById("btn-open-binder").addEventListener("click", () => {
    renderBinder();
    document.getElementById("binder-overlay").classList.remove("hidden");
  });
  document.getElementById("btn-close-binder").addEventListener("click", () => {
    document.getElementById("binder-overlay").classList.add("hidden");
  });
  document.getElementById("btn-prev-page").addEventListener("click", () => flipBinderPage(-1));
  document.getElementById("btn-next-page").addEventListener("click", () => flipBinderPage(1));
}

init();
