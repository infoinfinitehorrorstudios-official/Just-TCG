// === DEINE SUPABASE DATEN EINTRAGEN ===
const SUPABASE_URL = "https://rsuugasuidvwfkmqmtni.supabase.co";
const SUPABASE_ANON_KEY = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InJzdXVnYXN1aWR2d2ZrbXFtdG5pIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY2NzY0MzUsImV4cCI6MjExMjI1MjQzNX0.-l2Nz0SfAQvr2t_8BCBWvA4d8482DkindaJNMjhQVQo";
// =======================================

const sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const PACK_COST = 10;
const CARDS_PER_PACK = 5;
const CARDS_PER_PAGE = 8;

const ALL_CARDS = window.TCG_CARDS || [];
const CARD_MAP = Object.fromEntries(ALL_CARDS.map((c) => [c.id, c]));

let isOpeningPack = false;
let state = {
  coins: 0,
  packsOpened: 0,
  collection: {}
};

let currentPackCards = [];
let currentRevealIndex = 0;
let binderPage = 0;

// --- SOUND ENGINE ---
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
  if (rarity === "Secret" || rarity === "Ultra Rare") {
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

// --- DISCORD AUTH & SERVER PROFILE ---
function updateUserUI(user) {
  const label = document.getElementById("user-label");
  const avatar = document.getElementById("user-avatar");
  const loginBtn = document.getElementById("btn-discord-login");
  const logoutBtn = document.getElementById("btn-logout");

  if (!user) {
    label.textContent = "Gast";
    avatar.classList.add("hidden");
    loginBtn.classList.remove("hidden");
    logoutBtn.classList.add("hidden");
    return;
  }

  const meta = user.user_metadata || {};
  const isDiscord = user.app_metadata?.provider === "discord" || Boolean(meta.provider_id);
  const name =
    meta.custom_claims?.global_name ||
    meta.full_name ||
    meta.user_name ||
    (isDiscord ? "Discord User" : "Gast");

  label.textContent = name;

  if (meta.avatar_url) {
    avatar.src = meta.avatar_url;
    avatar.classList.remove("hidden");
  } else {
    avatar.classList.add("hidden");
  }

  if (isDiscord) {
    loginBtn.classList.add("hidden");
    logoutBtn.classList.remove("hidden");
  } else {
    loginBtn.classList.remove("hidden");
    logoutBtn.classList.add("hidden");
  }
}

async function loadProfileFromServer(userId) {
  const { data: profile, error } = await sb
    .from("profiles")
    .select("coins, packs_opened, collection")
    .eq("user_id", userId)
    .single();

  if (error) {
    console.error("Profil-Fehler:", error);
    return;
  }

  state.coins = profile.coins;
  state.packsOpened = profile.packs_opened;
  state.collection = profile.collection || {};
  updateHUD();
}

async function initAuthAndProfile() {
  let { data: { session } } = await sb.auth.getSession();

  if (!session) {
    const { data, error } = await sb.auth.signInAnonymously();
    if (error) {
      alert("Auth-Fehler: " + error.message);
      return;
    }
    session = data.session;
  }

  updateUserUI(session.user);
  await loadProfileFromServer(session.user.id);

  sb.auth.onAuthStateChange(async (_event, newSession) => {
    if (newSession?.user) {
      updateUserUI(newSession.user);
      await loadProfileFromServer(newSession.user.id);
    } else {
      const { data } = await sb.auth.signInAnonymously();
      if (data?.session?.user) {
        updateUserUI(data.session.user);
        await loadProfileFromServer(data.session.user.id);
      }
    }
  });
}

async function loginWithDiscord() {
  const { error } = await sb.auth.signInWithOAuth({
    provider: "discord",
    options: { redirectTo: window.location.href }
  });
  if (error) alert("Discord-Login fehlgeschlagen: " + error.message);
}

async function logoutDiscord() {
  const { error } = await sb.auth.signOut();
  if (error) alert("Logout-Fehler: " + error.message);
}

function getDuplicateCount() {
  return Object.values(state.collection).reduce((sum, count) => sum + Math.max(0, count - 1), 0);
}

function updateHUD() {
  const uniqueCount = Object.keys(state.collection).length;
  document.getElementById("coin-count").textContent = state.coins;
  document.getElementById("collection-count").textContent = `${uniqueCount} / ${ALL_CARDS.length}`;
  document.getElementById("pack-count").textContent = state.packsOpened;

  const canAfford = state.coins >= PACK_COST && !isOpeningPack;
  document.getElementById("btn-quick-open").disabled = !canAfford;
  document.getElementById("btn-open-another").disabled = !canAfford;

  const dupes = getDuplicateCount();
  document.getElementById("dupe-total-count").textContent = dupes;
  document.getElementById("btn-sell-dupes").disabled = dupes === 0;
}

// --- COLLECTIBLE CARD ELEMENT ---
function createCardElement(card, options = {}) {
  const { mini = false, isNew = false, count = 0 } = options;
  const el = document.createElement("div");
  el.className = `tcg-card ${mini ? "mini" : ""}`;
  el.dataset.rarity = card.rarity;

  el.innerHTML = `
    ${isNew ? '<div class="new-badge">NEW!</div>' : ""}
    <div class="card-top">
      <span>${card.name}</span>
      <span class="card-rarity-pill">${card.rarity}</span>
    </div>
    <div class="card-art-box" style="background: ${card.bg}">
      <img class="card-art-img" src="${card.imageUrl}" alt="${card.name}" loading="lazy" />
      <span class="card-fallback-emoji hidden">${card.fallbackArt || "🃏"}</span>
    </div>
    <div class="card-lore-box">“${card.lore}”</div>
    <div class="card-footer">
      <span>#${card.number} / ${String(ALL_CARDS.length).padStart(3, "0")}</span>
      <span>Illus. ${card.artist}</span>
    </div>
    ${count > 1 ? `<div class="dupe-count">x${count}</div>` : ""}
  `;

  const img = el.querySelector(".card-art-img");
  const fallback = el.querySelector(".card-fallback-emoji");
  img.addEventListener("error", () => {
    img.classList.add("hidden");
    fallback.classList.remove("hidden");
  });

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

// --- SERVER-SIDE PACK OPENING ---
async function startPackOpening() {
  if (state.coins < PACK_COST || isOpeningPack) return;
  isOpeningPack = true;
  updateHUD();

  const strip = document.getElementById("pack-tear-strip");
  strip.classList.add("ripped");
  playRipSound();

  const { data, error } = await sb.rpc("open_pack");

  if (error) {
    strip.classList.remove("ripped");
    document.getElementById("tear-progress").style.width = "0%";
    isOpeningPack = false;
    updateHUD();
    alert("Server lehnt ab: " + error.message);
    return;
  }

  state.coins = data.coins;
  state.packsOpened = data.packsOpened;
  state.collection = data.collection;

  currentPackCards = data.pulled.map((entry) => ({
    card: CARD_MAP[entry.cardId],
    isNew: entry.isNew
  }));
  currentRevealIndex = 0;

  setTimeout(() => {
    strip.classList.remove("ripped");
    document.getElementById("tear-progress").style.width = "0%";
    isOpeningPack = false;
    updateHUD();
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

// --- DRAG TO TEAR ---
function setupPackTearDrag() {
  const strip = document.getElementById("pack-tear-strip");
  const progress = document.getElementById("tear-progress");
  let dragging = false;
  let startX = 0;

  const onStart = (clientX) => {
    if (state.coins < PACK_COST || isOpeningPack) return;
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

// --- BINDER & INSPECT ---
function inspectCard(card) {
  const overlay = document.getElementById("inspect-overlay");
  const stage = document.getElementById("inspect-stage");
  stage.innerHTML = "";
  stage.appendChild(createCardElement(card));
  overlay.classList.remove("hidden");
}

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

  updateHUD();
  grid.innerHTML = "";

  const start = binderPage * CARDS_PER_PAGE;
  const pageCards = ALL_CARDS.slice(start, start + CARDS_PER_PAGE);

  pageCards.forEach((card) => {
    const ownedCount = state.collection[card.id] || 0;
    if (ownedCount > 0) {
      const cardEl = createCardElement(card, { mini: true, count: ownedCount });
      cardEl.addEventListener("click", () => inspectCard(card));
      grid.appendChild(cardEl);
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
  await initAuthAndProfile();
  setupPackTearDrag();

  document.getElementById("btn-discord-login").addEventListener("click", loginWithDiscord);
  document.getElementById("btn-logout").addEventListener("click", logoutDiscord);
  document.getElementById("btn-quick-open").addEventListener("click", startPackOpening);

  document.getElementById("btn-daily-coins").addEventListener("click", async () => {
    const { data, error } = await sb.rpc("claim_daily_coins");
    if (error) {
      alert(error.message);
      return;
    }
    state.coins = data.coins;
    playTone(660, "triangle", 0.14, 0.14);
    setTimeout(() => playTone(880, "sine", 0.2, 0.14), 90);
    updateHUD();
    alert("Tägliche Belohnung abgeholt: +100 🪙!");
  });

  document.getElementById("btn-sell-dupes").addEventListener("click", async () => {
    const { data, error } = await sb.rpc("sell_duplicates");
    if (error) {
      alert(error.message);
      return;
    }
    state.coins = data.coins;
    state.collection = data.collection;
    playTone(740, "triangle", 0.16, 0.15);
    renderBinder();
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
  document.getElementById("btn-close-inspect").addEventListener("click", () => {
    document.getElementById("inspect-overlay").classList.add("hidden");
  });
}

init();
