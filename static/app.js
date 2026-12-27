(() => {
  "use strict";

  const STORAGE_API = "butterfly_effect_sim_api_v1";
  const STORAGE_ARCHIVES = "butterfly_effect_archives_v1";
  const STORAGE_PROFILE = "butterfly_effect_profile_v1";
  const STORAGE_SOUND = "butterfly_effect_sound_v1";

  const GREEK_LINES = ["α", "β", "γ", "δ", "ε", "ζ", "η", "θ", "ι", "κ", "λ", "μ"];
  const NODE_W = 178;
  const NODE_H = 88;
  const COL_GAP = 56;
  const ROW_GAP = 28;

  const ACHIEVEMENTS = [
    { id: "first_flap", label: "初扇蝶翼" },
    { id: "nat_20", label: "天命20点" },
    { id: "forker", label: "平行观测者" },
    { id: "resonator", label: "天赋共鸣师" },
    { id: "chaos_max", label: "混沌满溢" },
    { id: "survivor", label: "终局见证者" },
  ];

  const RANDOM_WILD_ACTIONS = [
    "对着天花板通风口吹响口哨，严肃宣布『B组外援可以空降了』",
    "一本正经掏出一枚硬币立在桌边，声称谁先把它吹倒谁就是今天赢家",
    "突然双手合十鞠躬九十度，用播音腔播报一段『感谢各位配合年度反诈演练』",
    "把手里能摸到的最普通道具举过头顶，低声吟唱一段完全听不懂的中二咒语",
    "趁所有人愣住时默默掏出手机前置，对着空气比了个耶并喊『茄子』",
    "压低声音跟旁边那位最严肃的人耳语：『别回头，你已经被我拉进神秘周四群了』",
  ];

  // ============================================================
  // State
  // ============================================================
  const state = {
    mode: "offline",
    narratorId: "laplace",
    maxTurns: 5,
    bridgeStatus: { hub_running: false, connected: false, message: "检测中…" },
    narrators: [],
    talentsPool: [],
    scenarios: [],
    endingsCatalog: [],
    selectedScenario: null,
    draftTalents: [],
    lockedSlots: [false, false, false],
    rerollsLeft: 3,
    phase: "draft", // draft | play
    theaterView: "stage", // stage | chronicle
    openingCollapsed: false,
    interventions: { reroll: 1, force_talent: 1, chaos_boost: 1 },
    armedIntervention: "none", // none | force_talent | chaos_boost
    forcedTalentId: "",
    codexTab: "talents",
    codexRarityFilter: "ALL",
    isBusy: false,
    soundOn: true,
    apiConfig: { provider: "openai_compat", base_url: "https://api.deepseek.com/v1", model: "deepseek-chat", api_key: "" },
    profile: { totalTurns: 0, endingsCount: 0, unlocked: [], unlockedEndings: [] },
    archives: [],
    // Causal Tree State
    nodesById: {},
    rootId: null,
    currentNodeId: null,
    selectedNodeId: null,
    branchSeq: 0,
    nodeSeq: 0,
    lastResult: null,
    lastTriggeredTalentId: "",
    // Tree Viewport Camera
    cam: { x: 24, y: 24, zoom: 1 },
    dragging: false,
    dragStart: { x: 0, y: 0, camX: 0, camY: 0 },
  };

  const $ = (id) => document.getElementById(id);

  // ============================================================
  // Utilities
  // ============================================================
  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function trunc(str, n) {
    const s = String(str ?? "").trim();
    return s.length > n ? s.slice(0, n) + "…" : s;
  }

  function loadJson(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback;
    }
  }

  function saveJson(key, val) {
    try {
      localStorage.setItem(key, JSON.stringify(val));
    } catch {
      // ignore quota errors
    }
  }

  function showToast(msg, tone = "cyan") {
    const stack = $("toastStack");
    const el = document.createElement("div");
    el.className = `toast-item${tone === "gold" ? " gold" : ""}`;
    el.textContent = msg;
    stack.appendChild(el);
    while (stack.children.length > 2) stack.removeChild(stack.firstChild);
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transform = "translateY(6px)";
      el.style.transition = "opacity 0.25s, transform 0.25s";
      setTimeout(() => el.remove(), 260);
    }, 2200);
  }

  function showAlert(msg) {
    $("alertText").textContent = msg;
    $("alertBanner").classList.remove("hidden");
  }

  function hideAlert() {
    $("alertBanner").classList.add("hidden");
  }

  function lineName(idx) {
    const sym = GREEK_LINES[idx % GREEK_LINES.length];
    const lap = Math.floor(idx / GREEK_LINES.length);
    return lap > 0 ? `世界线 ${sym}-${lap + 1}` : `世界线 ${sym}`;
  }

  function rarityColor(rarity) {
    const r = String(rarity || "R").toUpperCase();
    if (r === "SSR") return "#fbbf24";
    if (r === "SR") return "#c084fc";
    if (r === "CURSE") return "#fb7185";
    return "#22d3ee";
  }

  function tierColor(tier) {
    if (tier === "crit_success") return "#fbbf24";
    if (tier === "success") return "#22d3ee";
    if (tier === "twist") return "#a855f7";
    if (tier === "backfire") return "#f43f5e";
    return "#64748b";
  }

  function reducedMotion() {
    return window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }

  // ============================================================
  // Web Audio API Synthesizer (8 Sounds, Zero External Files)
  // ============================================================
  let audioCtx = null;
  function getAudio() {
    if (!state.soundOn) return null;
    if (!audioCtx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      audioCtx = new AC();
    }
    if (audioCtx.state === "suspended") {
      audioCtx.resume().catch(() => {});
    }
    return audioCtx;
  }

  function playTone(freq, dur, type = "sine", vol = 0.08, delay = 0, freqEnd = null) {
    const ctx = getAudio();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (freqEnd !== null) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + dur);
    }
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + dur);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + dur + 0.02);
  }

  const sfx = {
    cardFlip() {
      playTone(420, 0.09, "triangle", 0.06, 0, 680);
      playTone(620, 0.11, "sine", 0.05, 0.06, 880);
    },
    talentLock() {
      playTone(880, 0.12, "sine", 0.07, 0, 1175);
    },
    diceRoll() {
      for (let i = 0; i < 6; i++) {
        playTone(260 + i * 55 + Math.random() * 60, 0.055, "square", 0.035, i * 0.065);
      }
    },
    critSuccess() {
      playTone(523.25, 0.25, "triangle", 0.08, 0);
      playTone(659.25, 0.25, "triangle", 0.08, 0.08);
      playTone(783.99, 0.28, "triangle", 0.09, 0.16);
      playTone(1046.5, 0.45, "sine", 0.1, 0.24);
    },
    normalHit() {
      playTone(392, 0.14, "triangle", 0.06, 0, 480);
      playTone(523.25, 0.18, "sine", 0.05, 0.1);
    },
    backfire() {
      playTone(320, 0.22, "sawtooth", 0.06, 0, 150);
      playTone(210, 0.34, "sawtooth", 0.06, 0.16, 95);
    },
    branchWarp() {
      playTone(280, 0.24, "sine", 0.07, 0, 920);
      playTone(460, 0.26, "triangle", 0.05, 0.09, 1200);
    },
    finaleFanfare() {
      [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, idx) => {
        playTone(f, idx === 4 ? 0.6 : 0.22, "triangle", 0.08, idx * 0.1);
      });
    },
  };

  // ============================================================
  // Inline Vector SVG Assets (Talents, DMs, Ending Crests)
  // ============================================================
  function talentIconSvg(category, rarity) {
    const col = rarityColor(rarity);
    const paths = {
      bird: `<path d="M4 15c3-1 5-4 6-7 2-3 5-3 7-1l3 1-2.5 1.8c-.6 4-4 7.2-8.5 7.2-2.2 0-3.8-.8-5-2Z" fill="${col}" fill-opacity="0.22" stroke="${col}" stroke-width="1.6" stroke-linejoin="round"/><circle cx="14.5" cy="8.5" r="1" fill="${col}"/>`,
      time: `<circle cx="12" cy="12" r="8" fill="${col}" fill-opacity="0.16" stroke="${col}" stroke-width="1.6"/><path d="M12 7v5l3.5 2" stroke="${col}" stroke-width="1.7" stroke-linecap="round"/>`,
      bluff: `<path d="M4 10c0-3 3.5-5.5 8-5.5s8 2.5 8 5.5c0 2.5-2.6 4.7-6.2 5.3L10 18.5v-3.2C6.4 14.7 4 12.6 4 10Z" fill="${col}" fill-opacity="0.18" stroke="${col}" stroke-width="1.6"/><circle cx="9" cy="10" r="1.1" fill="${col}"/><circle cx="15" cy="10" r="1.1" fill="${col}"/>`,
      noodle: `<path d="M4 12h16c0 4.2-3.2 7-8 7s-8-2.8-8-7Z" fill="${col}" fill-opacity="0.2" stroke="${col}" stroke-width="1.6"/><path d="M8 9c0-2 1-2 1-4M12 9c0-2 1-2 1-4M16 9c0-2 1-2 1-4" stroke="${col}" stroke-width="1.5" stroke-linecap="round"/>`,
      cat: `<path d="M5 10 6.5 4.5 10.5 7.5h3l4-3L19 10c0 5-3 8.5-7 8.5S5 15 5 10Z" fill="${col}" fill-opacity="0.2" stroke="${col}" stroke-width="1.6" stroke-linejoin="round"/><circle cx="9.5" cy="12" r="1" fill="${col}"/><circle cx="14.5" cy="12" r="1" fill="${col}"/>`,
      magnet: `<path d="M6 6v6a6 6 0 0 0 12 0V6h-3.5v6a2.5 2.5 0 0 1-5 0V6H6Z" fill="${col}" fill-opacity="0.2" stroke="${col}" stroke-width="1.6" stroke-linejoin="round"/><path d="M6 9h3.5M14.5 9H18" stroke="${col}" stroke-width="1.6"/>`,
      wifi: `<path d="M4 9.5a11.5 11.5 0 0 1 16 0M7 13a7 7 0 0 1 10 0M10 16.5a2.8 2.8 0 0 1 4 0" fill="none" stroke="${col}" stroke-width="1.7" stroke-linecap="round"/><circle cx="12" cy="19" r="1.2" fill="${col}"/>`,
      dance: `<circle cx="12" cy="5.5" r="2.2" fill="${col}" fill-opacity="0.3" stroke="${col}" stroke-width="1.5"/><path d="M12 8v5l-3.5 5M12 13l4 5M7 11l5-1 5-2" stroke="${col}" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>`,
      electric: `<path d="M13 3 5.5 13H11l-1 8 8.5-11H13V3Z" fill="${col}" fill-opacity="0.25" stroke="${col}" stroke-width="1.6" stroke-linejoin="round"/>`,
      luck: `<path d="M12 4a3 3 0 0 1 3 3c0 1.4-.9 2.5-2 2.9 1.6-.4 3.5.3 4.2 1.8a3 3 0 0 1-4.2 3.8L12 18l-1-2.5a3 3 0 0 1-4.2-3.8c.7-1.5 2.6-2.2 4.2-1.8-1.1-.4-2-1.5-2-2.9a3 3 0 0 1 3-3Z" fill="${col}" fill-opacity="0.22" stroke="${col}" stroke-width="1.5"/>`,
      dream: `<path d="M17.5 14.5A6.8 6.8 0 0 1 9.5 6.5a7 7 0 1 0 8 8Z" fill="${col}" fill-opacity="0.24" stroke="${col}" stroke-width="1.6" stroke-linejoin="round"/><circle cx="16.5" cy="7" r="1" fill="${col}"/>`,
      plant: `<path d="M12 20v-8M12 12C8 12 6 9 6 5.5 9.5 5.5 12 8 12 12ZM12 12c4 0 6-3 6-6.5-3.5 0-6 2.5-6 6.5Z" fill="${col}" fill-opacity="0.22" stroke="${col}" stroke-width="1.6" stroke-linejoin="round"/>`,
      spicy: `<path d="M12 3c3 3.2 5.5 6 5.5 9.5a5.5 5.5 0 0 1-11 0C6.5 9.5 9 7 12 3Z" fill="${col}" fill-opacity="0.24" stroke="${col}" stroke-width="1.6"/>`,
      mirror: `<rect x="5" y="4" width="14" height="16" rx="7" fill="${col}" fill-opacity="0.18" stroke="${col}" stroke-width="1.6"/><path d="M9 10 13 6M10 15l5-5" stroke="${col}" stroke-width="1.5" stroke-linecap="round"/>`,
      grandma: `<path d="M12 20s-6.5-4.3-6.5-9.5A3.8 3.8 0 0 1 12 8a3.8 3.8 0 0 1 6.5 2.5C18.5 15.7 12 20 12 20Z" fill="${col}" fill-opacity="0.24" stroke="${col}" stroke-width="1.6"/>`,
      rain: `<path d="M6.5 13h11a3.5 3.5 0 0 0 .5-6.9 4.8 4.8 0 0 0-9.2-.7A3.2 3.2 0 0 0 6.5 13Z" fill="${col}" fill-opacity="0.2" stroke="${col}" stroke-width="1.6"/><path d="M8.5 16l-1 3M12.5 16l-1 3M16.5 16l-1 3" stroke="${col}" stroke-width="1.6" stroke-linecap="round"/>`,
    };
    return `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true">${paths[category] || paths.magnet}</svg>`;
  }

  function dmAvatarSvg(id, tier = "neutral") {
    const eyes = (x1, x2, y, col) => {
      if (tier === "crit_success") {
        return `<path d="M${x1 - 3} ${y}h6M${x1} ${y - 3}v6M${x2 - 3} ${y}h6M${x2} ${y - 3}v6" stroke="#fde047" stroke-width="1.8" stroke-linecap="round"/>`;
      }
      if (tier === "backfire") {
        return `<circle cx="${x1}" cy="${y}" r="2.7" fill="#fff"/><circle cx="${x1}" cy="${y}" r="1.1" fill="#0f172a"/><circle cx="${x2}" cy="${y}" r="2.7" fill="#fff"/><circle cx="${x2}" cy="${y}" r="1.1" fill="#0f172a"/>`;
      }
      return `<circle cx="${x1}" cy="${y}" r="1.7" fill="${col}"/><circle cx="${x2}" cy="${y}" r="1.7" fill="${col}"/>`;
    };
    const mouth = (y, col) => {
      if (tier === "crit_success") return `<path d="M18 ${y - 1}c2 4.5 10 4.5 12 0Z" fill="#fde047" fill-opacity="0.7" stroke="#fde047" stroke-width="1.4"/>`;
      if (tier === "backfire") return `<ellipse cx="24" cy="${y + 1}" rx="3.4" ry="4" fill="#0f172a" stroke="${col}" stroke-width="1.6"/>`;
      if (tier === "twist") return `<path d="M19 ${y + 1}q3-2.5 5 0t5-1" stroke="${col}" stroke-width="1.7" stroke-linecap="round" fill="none"/>`;
      return `<path d="M19 ${y}c2 2.2 8 2.2 10 0" stroke="${col}" stroke-width="1.8" stroke-linecap="round" fill="none"/>`;
    };
    const extra = tier === "twist"
      ? `<path d="M36 11c2 3 3 5 0 6.5s-2-3.5 0-6.5Z" fill="#38bdf8" opacity="0.9"/>`
      : tier === "backfire"
      ? `<path d="M37 6l-3 5h3l-2 5" stroke="#fb7185" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`
      : tier === "crit_success"
      ? `<circle cx="9" cy="10" r="1.8" fill="#fde047"/><circle cx="39" cy="9" r="1.6" fill="#67e8f9"/>`
      : "";

    if (id === "old_k") {
      return `<svg viewBox="0 0 48 48" fill="none"><rect width="48" height="48" fill="#1b140d"/><circle cx="24" cy="22" r="12" fill="#f59e0b" fill-opacity="0.22" stroke="#fbbf24" stroke-width="2"/><path d="M14 14l5-6 5 4 5-4 5 6" stroke="#fde047" stroke-width="2" stroke-linejoin="round"/>${eyes(19.5, 28.5, 22, "#fef08a")}${mouth(28, "#fbbf24")}<path d="M11 44c2-8 24-8 26 0" fill="#78350f" stroke="#f59e0b" stroke-width="1.6"/>${extra}</svg>`;
    }
    if (id === "moira") {
      return `<svg viewBox="0 0 48 48" fill="none"><rect width="48" height="48" fill="#160d29"/><polygon points="24,4 37,16 11,16" fill="#a855f7" fill-opacity="0.35" stroke="#d8b4fe" stroke-width="1.8"/><circle cx="24" cy="24" r="9.5" fill="#7e22ce" fill-opacity="0.35" stroke="#c084fc" stroke-width="2"/>${eyes(20.5, 27.5, 23.5, "#fde047")}${mouth(29, "#e9d5ff")}<path d="M11 44c2-9 24-9 26 0" fill="#4c1d95" stroke="#c084fc" stroke-width="1.6"/>${extra}</svg>`;
    }
    return `<svg viewBox="0 0 48 48" fill="none"><rect width="48" height="48" fill="#091929"/><circle cx="24" cy="22" r="11" fill="#0891b2" fill-opacity="0.22" stroke="#22d3ee" stroke-width="2"/><rect x="15" y="19" width="18" height="6" rx="3" fill="#0f172a" stroke="#67e8f9" stroke-width="1.6"/>${eyes(20, 28, 22, "#22d3ee")}${mouth(29, "#67e8f9")}<path d="M12 44c2-8 22-8 24 0" fill="#164e63" stroke="#22d3ee" stroke-width="1.6"/>${extra}</svg>`;
  }

  function endingCrestSvg(type) {
    const color = type === "cosmic" ? "#22d3ee" : type === "crown" ? "#fbbf24" : type === "paradox" ? "#a855f7" : type === "fame" ? "#f472b6" : "#fb7185";
    return `<svg viewBox="0 0 96 96" fill="none">
      <circle cx="48" cy="48" r="42" stroke="${color}" stroke-opacity="0.35" stroke-width="1.8" stroke-dasharray="6 5"/>
      <polygon points="48,10 80,29 80,67 48,86 16,67 16,29" fill="${color}" fill-opacity="0.14" stroke="${color}" stroke-width="2.2"/>
      <path d="M48 48C42 32 27 28 24 38c-2 8 8 14 19 14-8 3-14 11-9 19 4 6 12 2 14-11Zm0 0c6-16 21-20 24-10 2 8-8 14-19 14 8 3 14 11 9 19-4 6-12 2-14-11Z" fill="${color}" fill-opacity="0.65" stroke="#fff" stroke-width="1.3"/>
      <circle cx="48" cy="48" r="5" fill="#fef08a"/>
    </svg>`;
  }

  // ============================================================
  // Profile & Achievements
  // ============================================================
  function recordUnlockedEnding(ending) {
    if (!ending?.ending_id) return;
    state.profile.unlockedEndings = state.profile.unlockedEndings || [];
    if (!state.profile.unlockedEndings.includes(ending.ending_id)) {
      state.profile.unlockedEndings.push(ending.ending_id);
      saveJson(STORAGE_PROFILE, state.profile);
      showToast(`图鉴解锁新结局：${ending.ending_title}`, "gold");
    }
  }

  function syncStatusDots() {
    const db = $("dotBridge");
    const da = $("dotApi");
    if (db) db.classList.toggle("hidden", !state.bridgeStatus?.connected);
    if (da) da.classList.toggle("hidden", !state.apiConfig?.api_key);
  }

  function unlockAchievement(id, title) {
    if (state.profile.unlocked.includes(id)) return;
    state.profile.unlocked.push(id);
    saveJson(STORAGE_PROFILE, state.profile);
    renderProfile();
    showToast(`解锁勋章：${title}`, "gold");
  }

  function renderProfile() {
    $("profileStats").textContent = `推演 ${state.profile.totalTurns} 幕 · 结局 ${state.profile.endingsCount}`;
    const grid = $("badgeGrid");
    grid.innerHTML = ACHIEVEMENTS.map((a) => {
      const ok = state.profile.unlocked.includes(a.id);
      return `<div class="badge-pill${ok ? " unlocked" : ""}" title="${ok ? "已解锁" : "未解锁"}：${esc(a.label)}">${ok ? "★ " : ""}${esc(a.label)}</div>`;
    }).join("");
  }

  // ============================================================
  // Tree Helpers
  // ============================================================
  function getActivePath(nodeId = state.currentNodeId) {
    const path = [];
    let cur = nodeId ? state.nodesById[nodeId] : null;
    while (cur) {
      path.unshift(cur);
      cur = cur.parentId ? state.nodesById[cur.parentId] : null;
    }
    return path;
  }

  function getActivePathSet(nodeId = state.currentNodeId) {
    return new Set(getActivePath(nodeId).map((n) => n.id));
  }

  function getBranchCount() {
    const ids = Object.keys(state.nodesById);
    if (!ids.length) return 1;
    let leaves = 0;
    for (const id of ids) {
      if (!state.nodesById[id].children.length) leaves++;
    }
    return Math.max(1, leaves);
  }

  function createRootNode(scenario) {
    state.nodesById = {};
    state.branchSeq = 0;
    state.nodeSeq = 1;
    const initStats = {
      absurdity: scenario.initial_stats?.absurdity ?? 18,
      legend: scenario.initial_stats?.legend ?? 12,
      sanity: scenario.initial_stats?.sanity ?? 76,
      luck: scenario.initial_stats?.luck ?? 54,
    };
    const root = {
      id: "n0",
      parentId: null,
      children: [],
      depth: 0,
      turnIndex: 0,
      branchId: 0,
      branchLabel: lineName(0),
      nodeTitle: trunc(scenario.title, 13),
      actionText: "【初始条件】命运齿轮开始转动",
      dice: null,
      triggeredTalent: null,
      butterflyChain: [{ stage: "微澜", text: scenario.opening_scene }],
      headline: `《观测开始》${scenario.title}`,
      dmComment: "",
      statDeltas: { absurdity: 0, legend: 0, sanity: 0, luck: 0 },
      stats: initStats,
      amplification: "1 : 1",
      nextDilemma: scenario.opening_scene,
      suggestedActions: [...(scenario.starter_suggestions || [])],
      isFinale: false,
      ending: null,
      mode: state.mode,
      isRealAi: false,
    };
    state.nodesById[root.id] = root;
    state.rootId = root.id;
    state.currentNodeId = root.id;
    state.selectedNodeId = root.id;
    state.lastResult = null;
    state.lastTriggeredTalentId = "";
  }

  // Guaranteed non-overlapping left-to-right tree layout
  function computeTreeLayout() {
    if (!state.rootId || !state.nodesById[state.rootId]) return { nodes: [], edges: [], width: 0, height: 0 };

    const leafCounts = {};
    function countLeaves(id) {
      const node = state.nodesById[id];
      if (!node || !node.children.length) {
        leafCounts[id] = 1;
        return 1;
      }
      let sum = 0;
      for (const cid of node.children) sum += countLeaves(cid);
      leafCounts[id] = Math.max(1, sum);
      return leafCounts[id];
    }
    countLeaves(state.rootId);

    const pos = {};
    let maxDepth = 0;
    function assign(id, topRow) {
      const node = state.nodesById[id];
      if (!node) return;
      maxDepth = Math.max(maxDepth, node.depth);
      const span = leafCounts[id];
      const y = (topRow + span / 2) * (NODE_H + ROW_GAP) - NODE_H / 2;
      const x = node.depth * (NODE_W + COL_GAP);
      pos[id] = { x, y };
      let cursor = topRow;
      for (const cid of node.children) {
        assign(cid, cursor);
        cursor += leafCounts[cid];
      }
    }
    assign(state.rootId, 0);

    const nodes = Object.keys(pos).map((id) => ({ node: state.nodesById[id], x: pos[id].x, y: pos[id].y }));
    const edges = [];
    for (const item of nodes) {
      for (const cid of item.node.children) {
        if (pos[cid]) {
          edges.push({
            from: item.node.id,
            to: cid,
            x1: item.x + NODE_W,
            y1: item.y + NODE_H / 2,
            x2: pos[cid].x,
            y2: pos[cid].y + NODE_H / 2,
          });
        }
      }
    }
    const totalLeaves = leafCounts[state.rootId];
    const width = (maxDepth + 1) * (NODE_W + COL_GAP) - COL_GAP;
    const height = totalLeaves * (NODE_H + ROW_GAP) - ROW_GAP;
    return { nodes, edges, width: Math.max(NODE_W, width), height: Math.max(NODE_H, height), pos };
  }

  function applyCamera() {
    $("treeWorld").setAttribute("transform", `translate(${state.cam.x.toFixed(1)}, ${state.cam.y.toFixed(1)}) scale(${state.cam.zoom.toFixed(3)})`);
    $("zoomReadout").textContent = `${Math.round(state.cam.zoom * 100)}%`;
  }

  function fitTree() {
    const layout = computeTreeLayout();
    if (!layout.nodes.length) return;
    const vp = $("treeViewport").getBoundingClientRect();
    if (!vp.width || !vp.height) return;
    const pad = 24;
    const zx = (vp.width - pad * 2) / layout.width;
    const zy = (vp.height - pad * 2) / layout.height;
    state.cam.zoom = Math.max(0.42, Math.min(1.0, Math.min(zx, zy)));
    state.cam.x = (vp.width - layout.width * state.cam.zoom) / 2;
    state.cam.y = (vp.height - layout.height * state.cam.zoom) / 2;
    applyCamera();
  }

  function autoFrameTree(focusId = state.currentNodeId) {
    if (Object.keys(state.nodesById).length <= 10) fitTree();
    else focusNode(focusId);
  }

  function focusNode(nodeId = state.currentNodeId) {
    const layout = computeTreeLayout();
    const p = layout.pos?.[nodeId];
    if (!p) return;
    const vp = $("treeViewport").getBoundingClientRect();
    if (!vp.width || !vp.height) return;
    state.cam.x = vp.width / 2 - (p.x + NODE_W / 2) * state.cam.zoom;
    state.cam.y = vp.height / 2 - (p.y + NODE_H / 2) * state.cam.zoom;
    applyCamera();
  }

  function renderTree() {
    const layout = computeTreeLayout();
    const hasNodes = layout.nodes.length > 0;
    $("treeEmptyHint").classList.toggle("hidden", hasNodes);

    const nodeCount = layout.nodes.length;
    const branches = getBranchCount();
    const cur = state.nodesById[state.currentNodeId];
    $("treeNodeCount").textContent = `节点 ${nodeCount}`;
    $("treeBranchCount").textContent = `世界线 ${branches}`;
    $("treeAmpBadge").textContent = cur?.amplification || "1 : 1";

    const activeSet = getActivePathSet(state.currentNodeId);
    const edgesLayer = $("treeEdgesLayer");
    const nodesLayer = $("treeNodesLayer");

    if (!hasNodes) {
      edgesLayer.innerHTML = "";
      nodesLayer.innerHTML = "";
      return;
    }

    let edgesHtml = "";
    for (const e of layout.edges) {
      const mx = (e.x1 + e.x2) / 2;
      const d = `M ${e.x1} ${e.y1} C ${mx} ${e.y1}, ${mx} ${e.y2}, ${e.x2} ${e.y2}`;
      const isActive = activeSet.has(e.from) && activeSet.has(e.to);
      if (isActive) {
        edgesHtml += `<path class="edge-glow" d="${d}" />`;
      }
      edgesHtml += `<path class="edge-path${isActive ? " active-line" : ""}" d="${d}" />`;
      if (isActive && !reducedMotion()) {
        edgesHtml += `<path class="edge-flow" d="${d}" />`;
      }
    }
    edgesLayer.innerHTML = edgesHtml;
    renderBranchStrip();

    let nodesHtml = "";
    for (const item of layout.nodes) {
      const n = item.node;
      const isAct = activeSet.has(n.id);
      const isCur = n.id === state.currentNodeId;
      const isSel = n.id === state.selectedNodeId;
      const accent = n.depth === 0 ? "#22d3ee" : n.isFinale ? "#fde047" : tierColor(n.dice?.tier);
      const cls = `tree-node${isAct ? " is-active" : ""}${isSel ? " is-selected" : ""}`;
      const turnTag = n.depth === 0 ? "ORIGIN" : `ACT ${n.turnIndex}`;
      const diceTag = n.dice ? `D20·${n.dice.total_roll}` : (n.isFinale ? "END" : "START");
      const talentButterfly = n.triggeredTalent
        ? `<g transform="translate(${NODE_W - 22}, 8)"><title>触发天赋：${esc(n.triggeredTalent.name)}</title><path d="M7 7C5 2 1 1 0 4.5c-.5 2 2 3.5 5 3.5-2 1-3.5 3-2 5 1 1.5 3 .5 4-2.5 1 3 3 4 4 2.5 1.5-2 0-4-2-5 3 0 5.5-1.5 5-3.5C13 1 9 2 7 7Z" fill="#fde047"/></g>`
        : "";
      const crown = n.isFinale ? `<text x="${NODE_W - 12}" y="76" text-anchor="end" font-size="10" font-weight="900" fill="#fde047">${esc(n.ending?.rank || "END")}</text>` : "";
      const actLabel = n.depth === 0 ? "初始事件" : trunc(n.actionText, 12);
      // Top stat delta pill
      let topDelta = "";
      if (n.depth > 0 && n.statDeltas) {
        const pairs = [["荒诞", n.statDeltas.absurdity], ["传奇", n.statDeltas.legend], ["理智", n.statDeltas.sanity], ["气运", n.statDeltas.luck]];
        pairs.sort((a, b) => Math.abs(b[1] || 0) - Math.abs(a[1] || 0));
        if (pairs[0][1]) topDelta = `${pairs[0][0]}${pairs[0][1] > 0 ? "+" : ""}${pairs[0][1]}`;
      }

      nodesHtml += `
        <g class="${cls}" data-node-id="${esc(n.id)}" transform="translate(${item.x}, ${item.y})" role="button" tabindex="0" aria-label="第${n.turnIndex}幕：${esc(n.nodeTitle)}">
          <rect class="node-bg" width="${NODE_W}" height="${NODE_H}" rx="10" ry="10" />
          <rect x="0" y="0" width="5" height="${NODE_H}" rx="3" fill="${accent}" />
          <rect x="5" y="1" width="${NODE_W - 6}" height="24" rx="8" fill="rgba(255,255,255,0.035)" />
          <text x="13" y="17" font-family="Consolas, monospace" font-size="9.5" font-weight="800" fill="${accent}">${turnTag} · ${esc(n.branchLabel.replace("世界线 ", ""))}</text>
          ${talentButterfly}
          <text x="13" y="42" font-size="12.2" font-weight="800" fill="#f8fafc">${esc(trunc(n.nodeTitle, 11))}</text>
          <text x="13" y="59" font-size="10" fill="#94a3b8">${esc(actLabel)}</text>
          <rect x="13" y="65" width="${diceTag.length * 6.5 + 10}" height="16" rx="4" fill="rgba(15,23,46,0.9)" stroke="${accent}" stroke-opacity="0.55" stroke-width="1"/>
          <text x="18" y="76" font-family="Consolas, monospace" font-size="9.2" font-weight="800" fill="${accent}">${esc(diceTag)}</text>
          ${topDelta && !n.isFinale ? `<text x="${NODE_W - 12}" y="76" text-anchor="end" font-family="Consolas, monospace" font-size="9.2" font-weight="700" fill="#cbd5e1">${esc(topDelta)}</text>` : ""}
          ${isCur && !n.isFinale && !topDelta ? `<text x="${NODE_W - 12}" y="76" text-anchor="end" font-size="9.5" font-weight="700" fill="#fde047">当前</text>` : ""}
          ${crown}
        </g>`;
    }
    nodesLayer.innerHTML = nodesHtml;

    nodesLayer.querySelectorAll(".tree-node").forEach((el) => {
      el.addEventListener("click", (ev) => {
        ev.stopPropagation();
        selectNode(el.getAttribute("data-node-id"));
      });
      el.addEventListener("keydown", (ev) => {
        if (ev.key === "Enter" || ev.key === " ") {
          ev.preventDefault();
          selectNode(el.getAttribute("data-node-id"));
        }
      });
    });

    applyCamera();
  }

  function selectNode(nodeId) {
    const n = state.nodesById[nodeId];
    if (!n) return;
    state.selectedNodeId = nodeId;
    renderTree();
    renderInspector(n);
  }

  function renderInspector(n) {
    if (!n) {
      $("inspectorEmpty").classList.remove("hidden");
      $("inspectorBody").classList.add("hidden");
      return;
    }
    $("inspectorEmpty").classList.add("hidden");
    $("inspectorBody").classList.remove("hidden");
    $("inspTurnBadge").textContent = n.depth === 0 ? "开局原点" : `第 ${n.turnIndex} 幕`;
    $("inspLineTag").textContent = n.branchLabel;
    $("inspNodeTitle").textContent = n.nodeTitle;
    $("inspDiceTag").textContent = n.dice ? `${n.dice.formula} · ${n.dice.label}` : "初始状态";
    $("inspAction").textContent = n.actionText;
    $("inspHeadline").textContent = n.headline;
    $("inspChain").innerHTML = (n.butterflyChain || []).map((c) => `<li><em>${esc(c.stage)}</em>${esc(trunc(c.text, 56))}</li>`).join("");

    $("btnForkHere").disabled = n.isFinale && n.depth >= state.maxTurns + 2;
    $("btnJumpNode").disabled = n.id === state.currentNodeId;
  }

  // ============================================================
  // Left Panel Rendering
  // ============================================================
  function renderSideScenario() {
    const sc = state.selectedScenario;
    if (!sc) return;
    $("sideScenarioTag").textContent = sc.tag || "日常异变";
    $("sideScenarioDiff").textContent = sc.difficulty || "★★☆";
    $("sideScenarioTitle").textContent = sc.title;
    $("sideScenarioDesc").textContent = sc.opening_scene;
  }

  function renderBranchStrip() {
    const strip = $("branchStrip");
    if (!strip) return;
    const leaves = Object.values(state.nodesById).filter((n) => !n.children.length);
    if (leaves.length <= 1) {
      strip.classList.add("hidden");
      strip.innerHTML = "";
      return;
    }
    strip.classList.remove("hidden");
    const activeSet = getActivePathSet(state.currentNodeId);
    strip.innerHTML = leaves.map((leaf) => {
      const isCur = activeSet.has(leaf.id);
      const tag = leaf.isFinale ? `${leaf.ending?.rank || "END"}终局` : `第${leaf.turnIndex}幕`;
      return `<button type="button" class="br-pill${isCur ? " active" : ""}" data-branch-leaf="${esc(leaf.id)}">${esc(leaf.branchLabel)} · ${esc(tag)}</button>`;
    }).join("");
    strip.querySelectorAll("[data-branch-leaf]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const lid = btn.getAttribute("data-branch-leaf");
        const target = state.nodesById[lid];
        if (!target) return;
        state.currentNodeId = target.id;
        state.selectedNodeId = target.id;
        renderNodeInTheater(target, false);
        renderTree();
        autoFrameTree(target.id);
        sfx.talentLock();
      });
    });
  }

  function renderEquippedTalents() {
    const list = $("equippedTalentsList");
    const pickingForce = state.armedIntervention === "force_talent";
    if (pickingForce && !state.draftTalents.some((t) => t.id === state.forcedTalentId)) {
      state.forcedTalentId = state.draftTalents[0]?.id || "";
    }
    list.innerHTML = state.draftTalents.map((t) => {
      const res = t.id && t.id === state.lastTriggeredTalentId;
      const isForceTarget = pickingForce && t.id === state.forcedTalentId;
      const kws = (t.keywords || []).slice(0, 3).map((k) => `<span>${esc(k)}</span>`).join("");
      return `
        <div class="eq-talent rarity-${esc(t.rarity)}${res ? " resonated" : ""}${pickingForce ? " pickable" : ""}${isForceTarget ? " force-target" : ""}" data-eq-id="${esc(t.id)}" title="${pickingForce ? "点击指定此天赋作为强制觉醒目标" : ""}">
          <div class="eq-icon">${talentIconSvg(t.category, t.rarity)}</div>
          <div class="eq-meta">
            <div class="eq-name-row">
              <span class="eq-name">${esc(t.name)}${isForceTarget ? '<span class="force-tag">觉醒目标</span>' : ""}</span>
              <span class="rarity-pill ${esc(t.rarity)}">${esc(t.rarity)}</span>
            </div>
            <div class="eq-desc">${esc(t.desc)}</div>
            ${kws ? `<div class="eq-kws">${kws}</div>` : ""}
          </div>
        </div>`;
    }).join("");
    if (pickingForce) {
      list.querySelectorAll("[data-eq-id]").forEach((el) => {
        el.addEventListener("click", () => {
          state.forcedTalentId = el.getAttribute("data-eq-id") || "";
          sfx.talentLock();
          renderEquippedTalents();
          showToast("已锁定本轮强制觉醒目标天赋！", "gold");
        });
      });
    }
  }

  function renderGauges(stats, deltas = null, amp = "1 : 1") {
    const s = stats || { absurdity: 16, legend: 12, sanity: 76, luck: 54 };
    const map = [
      ["Absurd", s.absurdity, deltas?.absurdity],
      ["Legend", s.legend, deltas?.legend],
      ["Sanity", s.sanity, deltas?.sanity],
      ["Luck", s.luck, deltas?.luck],
    ];
    for (const [k, val, d] of map) {
      $(`val${k}`).textContent = String(val);
      $(`bar${k}`).style.width = `${Math.max(0, Math.min(100, val))}%`;
      const dEl = $(`delta${k}`);
      if (d === undefined || d === null || d === 0) {
        dEl.textContent = "";
        dEl.className = "g-delta";
      } else {
        dEl.textContent = d > 0 ? `+${d}` : String(d);
        dEl.className = `g-delta ${d > 0 ? "pos" : "neg"}`;
      }
    }
    $("sideAmpVal").textContent = amp;
  }

  // ============================================================
  // Phase A: Draft Altar Rendering & Controls
  // ============================================================
  function drawRandomTalents(onlyUnlocked = false) {
    if (!state.talentsPool.length) return;
    const pickedIds = new Set();
    if (onlyUnlocked) {
      state.draftTalents.forEach((t, i) => {
        if (state.lockedSlots[i] && t?.id) pickedIds.add(t.id);
      });
    }
    const available = state.talentsPool.filter((t) => !pickedIds.has(t.id));
    const shuffled = [...available].sort(() => Math.random() - 0.5);
    let cursor = 0;

    for (let i = 0; i < 3; i++) {
      if (onlyUnlocked && state.lockedSlots[i] && state.draftTalents[i]) continue;
      if (shuffled[cursor]) {
        state.draftTalents[i] = { ...shuffled[cursor] };
        cursor++;
      }
    }
  }

  function renderScenarioPills() {
    const wrap = $("scenarioPills");
    wrap.innerHTML = state.scenarios.map((sc) => {
      const act = state.selectedScenario?.id === sc.id;
      return `<button type="button" class="sc-pill${act ? " active" : ""}" data-sc-id="${esc(sc.id)}">${esc(sc.title)}</button>`;
    }).join("");
    wrap.querySelectorAll(".sc-pill").forEach((btn) => {
      btn.addEventListener("click", () => {
        const sc = state.scenarios.find((s) => s.id === btn.getAttribute("data-sc-id"));
        if (!sc) return;
        state.selectedScenario = sc;
        renderScenarioPills();
        renderSideScenario();
        renderGauges(sc.initial_stats, null, "1 : 1");
        $("draftOpeningPreview").textContent = sc.opening_scene;
        sfx.talentLock();
      });
    });
    if (state.selectedScenario) {
      $("draftOpeningPreview").textContent = state.selectedScenario.opening_scene;
    }
  }

  function renderDraftCards(animateUnlocked = false) {
    const row = $("draftCardsRow");
    row.innerHTML = state.draftTalents.map((t, idx) => {
      const locked = state.lockedSlots[idx];
      const flip = animateUnlocked && !locked ? " flip-anim" : "";
      return `
        <button type="button" class="t-card rarity-${esc(t.rarity)}${locked ? " locked" : ""}${flip}" data-slot="${idx}" aria-pressed="${locked}" title="点击锁定或解锁此天赋">
          <div class="t-card-top">
            <span class="rarity-pill ${esc(t.rarity)}">${esc(t.rarity)}</span>
            <span class="t-lock-chip">${locked ? "已锁定" : "点此锁定"}</span>
          </div>
          <div class="t-card-icon">${talentIconSvg(t.category, t.rarity)}</div>
          <div class="t-card-name">${esc(t.name)}</div>
          <div class="t-card-desc">${esc(t.desc)}</div>
          <div class="kw-row">${(t.keywords || []).slice(0, 4).map((k) => `<span class="kw-chip">${esc(k)}</span>`).join("")}</div>
          <div class="t-card-bonus">共鸣检定 +${t.dice_bonus || 3}${t.rarity === "CURSE" ? " · 双刃剑" : ""}</div>
        </button>`;
    }).join("");

    row.querySelectorAll(".t-card").forEach((el) => {
      el.addEventListener("click", () => {
        const i = Number(el.getAttribute("data-slot"));
        state.lockedSlots[i] = !state.lockedSlots[i];
        sfx.talentLock();
        renderDraftCards(false);
      });
    });

    $("rerollLeft").textContent = String(state.rerollsLeft);
    $("btnRerollTalents").disabled = state.rerollsLeft <= 0 || state.lockedSlots.every(Boolean);
    renderEquippedTalents();
  }

  // ============================================================
  // Phase B: Simulation Theater Rendering
  // ============================================================
  function syncModeBadge(isRealAi, mode) {
    const label = isRealAi
      ? (mode === "bridge" ? "Edge Gemini 真 AI" : "自定义 API 真 AI")
      : "本地推演引擎（非真 AI）";
    for (const id of ["resultModeBadge", "finaleModeBadge"]) {
      const el = $(id);
      if (!el) continue;
      el.textContent = label;
      el.classList.toggle("real-ai", !!isRealAi);
    }
  }

  function renderSuggestions(list) {
    const row = $("suggestionRow");
    row.innerHTML = (list || []).map((s) =>
      `<button type="button" class="sug-pill" title="${esc(s)}" data-sug="${esc(s)}">${esc(s)}</button>`
    ).join("");
    row.querySelectorAll(".sug-pill").forEach((btn) => {
      btn.addEventListener("click", () => {
        $("actionInput").value = btn.getAttribute("data-sug") || "";
        updateActionCharCount();
        $("actionInput").focus();
      });
    });
  }

  function updateActionCharCount() {
    $("actionCharCount").textContent = `${$("actionInput").value.length} / 240`;
  }

  function renderInterventions() {
    const cur = state.nodesById[state.currentNodeId];
    $("cntReroll").textContent = String(state.interventions.reroll);
    $("cntForce").textContent = String(state.interventions.force_talent);
    $("cntChaos").textContent = String(state.interventions.chaos_boost);
    $("btnIntvReroll").disabled = state.interventions.reroll <= 0 || !cur || cur.depth < 1 || state.isBusy;
    $("btnIntvForce").disabled = state.interventions.force_talent <= 0 || !cur || cur.isFinale;
    $("btnIntvChaos").disabled = state.interventions.chaos_boost <= 0 || !cur || cur.isFinale;
    $("btnIntvForce").classList.toggle("armed", state.armedIntervention === "force_talent");
    $("btnIntvChaos").classList.toggle("armed-chaos", state.armedIntervention === "chaos_boost");
  }

  function renderChronicle() {
    const path = getActivePath(state.currentNodeId);
    const list = $("chronicleList");
    if (!path.length) {
      list.innerHTML = "";
      return;
    }
    list.innerHTML = path.map((n) => {
      if (n.depth === 0) {
        return `<div class="chron-card"><div class="chron-top"><strong>ORIGIN · ${esc(n.nodeTitle)}</strong><span>初始事件</span></div><p>${esc(state.selectedScenario?.opening_scene || "")}</p></div>`;
      }
      const storm = n.butterflyChain?.[2]?.text || n.headline || "";
      return `<div class="chron-card"><div class="chron-top"><strong>第 ${n.turnIndex} 幕 · ${esc(n.nodeTitle)}</strong><span>${esc(n.dice?.formula || "")}</span></div><p><b>操作：</b>${esc(n.actionText)}<br/><b>风暴：</b>${esc(storm)}</p></div>`;
    }).join("");
  }

  function syncTheaterView() {
    const isChron = state.theaterView === "chronicle";
    $("btnViewStage").classList.toggle("active", !isChron);
    $("btnViewStage").setAttribute("aria-selected", String(!isChron));
    $("btnViewChronicle").classList.toggle("active", isChron);
    $("btnViewChronicle").setAttribute("aria-selected", String(isChron));
    $("chronicleView").classList.toggle("hidden", !isChron);
    if (isChron) {
      $("diceStage").classList.add("hidden");
      $("dominoStack").classList.add("hidden");
      $("headlineBar").classList.add("hidden");
      $("dmBox").classList.add("hidden");
      renderChronicle();
    } else {
      const cur = state.nodesById[state.currentNodeId];
      if (cur && cur.depth >= 1) {
        $("diceStage").classList.remove("hidden");
        $("dominoStack").classList.remove("hidden");
        $("headlineBar").classList.remove("hidden");
        $("dmBox").classList.remove("hidden");
      }
    }
  }

  function renderCodex(tab = state.codexTab || "talents") {
    state.codexTab = tab;
    document.querySelectorAll("[data-codex-tab]").forEach((b) => b.classList.toggle("active", b.getAttribute("data-codex-tab") === tab));
    $("codexFilters").classList.toggle("hidden", tab !== "talents");
    document.querySelectorAll("[data-cf]").forEach((b) => b.classList.toggle("active", b.getAttribute("data-cf") === state.codexRarityFilter));
    const endUnlocked = new Set(state.profile.unlockedEndings || []);
    $("codexEndCount").textContent = String(endUnlocked.size);
    $("codexBadgeCount").textContent = String(state.profile.unlocked.length);
    const grid = $("codexContent");

    if (tab === "talents") {
      const f = state.codexRarityFilter;
      const items = f === "ALL" ? state.talentsPool : state.talentsPool.filter((t) => String(t.rarity).toUpperCase() === f);
      grid.innerHTML = items.map((t) => `
        <div class="codex-card unlocked">
          <div class="codex-card-top"><h4>${esc(t.name)}</h4><span class="rarity-pill ${esc(t.rarity)}">${esc(t.rarity)}</span></div>
          <p>${esc(t.desc)}</p>
          <div class="codex-kws">${(t.keywords || []).slice(0, 4).map((k) => `<span>${esc(k)}</span>`).join("")}</div>
        </div>`).join("");
    } else if (tab === "endings") {
      grid.innerHTML = state.endingsCatalog.map((e) => {
        const ok = endUnlocked.has(e.id);
        return `
          <div class="codex-card ${ok ? "unlocked" : "locked"}">
            <div class="codex-card-top"><h4>${ok ? esc(e.title) : "？？？ 未解锁结局"}</h4><span class="rarity-pill ${ok ? "SSR" : "R"}">${ok ? "已收集" : "未达成"}</span></div>
            <p>${ok ? "已记录至你的世界线图鉴！" : `线索：${esc(e.unlock_hint)}`}</p>
          </div>`;
      }).join("");
    } else {
      grid.innerHTML = ACHIEVEMENTS.map((a) => {
        const ok = state.profile.unlocked.includes(a.id);
        return `
          <div class="codex-card ${ok ? "unlocked" : "locked"}">
            <div class="codex-card-top"><h4>${ok ? "★ " : ""}${esc(a.label)}</h4><span class="rarity-pill ${ok ? "SSR" : "R"}">${ok ? "已点亮" : "未解锁"}</span></div>
            <p>${ok ? "你已达成此观测者成就。" : "继续探索推演、触发天赋或分叉平行世界线即可解锁。"}</p>
          </div>`;
      }).join("");
    }
  }

  function renderNodeInTheater(node, animate = false) {
    if (!node) return;
    $("turnChip").textContent = `第 ${node.turnIndex} / ${state.maxTurns} 幕`;
    $("lineChip").textContent = node.branchLabel;
    $("hudBranchText").textContent = `${node.branchLabel} · 节点 ${Object.keys(state.nodesById).length}`;
    $("theaterOpeningText").textContent = state.selectedScenario?.opening_scene || "";
    $("theaterOpeningSummary").textContent = state.selectedScenario?.title || "";
    state.openingCollapsed = node.depth >= 1;
    $("theaterOpeningCard").classList.toggle("collapsed", state.openingCollapsed);
    $("theaterOpeningCaret").textContent = state.openingCollapsed ? "展开" : "收起";
    $("btnToggleOpening").setAttribute("aria-expanded", String(!state.openingCollapsed));
    $("btnForceSettle").disabled = node.turnIndex < 1 || node.isFinale;
    syncModeBadge(node.isRealAi, node.mode);
    renderGauges(node.stats, node.statDeltas, node.amplification);
    renderInterventions();

    const nar = state.narrators.find((x) => x.id === state.narratorId) || state.narrators[0];
    if (nar) {
      $("dmAvatarBox").innerHTML = dmAvatarSvg(nar.id, node.depth === 0 ? "neutral" : (node.dice?.tier || "neutral"));
      $("dmNameLabel").textContent = nar.display_name;
      $("dmStyleLabel").textContent = nar.style_tag;
    }

    state.lastTriggeredTalentId = node.triggeredTalent?.id || "";
    renderEquippedTalents();

    if (node.depth === 0) {
      $("diceStage").classList.add("hidden");
      $("dominoStack").classList.add("hidden");
      $("headlineBar").classList.add("hidden");
      $("dmBox").classList.add("hidden");
    } else {
      const ds = $("diceStage");
      ds.className = `dice-stage tier-${node.dice?.tier || "twist"}`;
      $("d20Number").textContent = String(node.dice?.total_roll ?? "?");
      $("diceVerdict").textContent = node.dice?.label || "命运已定";
      $("diceFormula").textContent = node.dice?.formula || "";
      $("diceActionEcho").textContent = `你的操作：${node.actionText}`;
      const tb = $("talentTrigBadge");
      if (node.triggeredTalent) {
        tb.textContent = `天赋共鸣：${node.triggeredTalent.name} (+${node.triggeredTalent.bonus})`;
        tb.classList.remove("hidden");
      } else {
        tb.classList.add("hidden");
      }

      $("dominoStack").classList.remove("hidden");
      const chain = node.butterflyChain || [];
      [0, 1, 2].forEach((i) => {
        const card = $(`dominoCard${i + 1}`);
        $(`dominoText${i + 1}`).textContent = chain[i]?.text || "";
        if (animate && !reducedMotion()) {
          card.classList.add("step-hidden");
          setTimeout(() => card.classList.remove("step-hidden"), 220 + i * 260);
        } else {
          card.classList.remove("step-hidden");
        }
      });

      $("headlineBar").classList.remove("hidden");
      $("headlineText").textContent = node.headline || "";
      $("dmBox").classList.remove("hidden");
      $("dmCommentText").textContent = node.dmComment || "";
    }

    $("dilemmaText").textContent = node.nextDilemma || "";
    $("dilemmaBadge").textContent = node.isFinale ? "世界线已收束 · 终局达成" : (node.depth === 0 ? "开局危机 · 等你扇动第一下翅膀" : "蝴蝶新变局 · 请继续出手");
    $("finaleCtaInline").classList.toggle("hidden", !node.isFinale);
    $("btnFlap").disabled = !!node.isFinale;
    $("actionInput").disabled = !!node.isFinale;
    renderSuggestions(node.suggestedActions);
    renderInspector(node);
    renderInterventions();
    if (state.theaterView === "chronicle") syncTheaterView();
  }

  function startSimulation() {
    if (!state.selectedScenario) return;
    hideAlert();
    state.phase = "play";
    state.theaterView = "stage";
    state.interventions = { reroll: 1, force_talent: 1, chaos_boost: 1 };
    state.armedIntervention = "none";
    state.maxTurns = 5;
    $("draftStage").classList.add("hidden");
    $("playStage").classList.remove("hidden");
    createRootNode(state.selectedScenario);
    renderSideScenario();
    renderNodeInTheater(state.nodesById[state.rootId], false);
    renderTree();
    setTimeout(fitTree, 60);
    sfx.cardFlip();
    showToast("蝴蝶已就位，自由输入你的第一步骚操作！");
    $("actionInput").focus();
  }

  function resetToDraft() {
    hideAlert();
    state.phase = "draft";
    state.rerollsLeft = 3;
    state.lockedSlots = [false, false, false];
    state.lastTriggeredTalentId = "";
    state.nodesById = {};
    state.rootId = null;
    state.currentNodeId = null;
    state.selectedNodeId = null;
    $("playStage").classList.add("hidden");
    $("draftStage").classList.remove("hidden");
    $("hudBranchText").textContent = "世界线 α · 筹备中";
    drawRandomTalents(false);
    renderScenarioPills();
    renderDraftCards(true);
    renderSideScenario();
    renderGauges(state.selectedScenario?.initial_stats, null, "1 : 1");
    renderTree();
    renderInspector(null);
    sfx.cardFlip();
  }

  function playDiceAnimation(finalNum, onDone) {
    if (reducedMotion()) {
      $("d20Number").textContent = String(finalNum);
      onDone();
      return;
    }
    const wrap = $("d20Wrap");
    const numEl = $("d20Number");
    wrap.classList.add("rolling");
    sfx.diceRoll();
    let ticks = 0;
    const timer = setInterval(() => {
      ticks++;
      numEl.textContent = String(1 + Math.floor(Math.random() * 20));
      if (ticks >= 10) {
        clearInterval(timer);
        wrap.classList.remove("rolling");
        numEl.textContent = String(finalNum);
        onDone();
      }
    }, 52);
  }

  async function submitAction() {
    if (state.isBusy) return;
    hideAlert();
    const curNode = state.nodesById[state.currentNodeId];
    if (!curNode || curNode.isFinale) return;

    const actionText = $("actionInput").value.trim();
    if (!actionText) {
      showAlert("先输入一个离谱操作，或点上方灵感胶囊再扇动蝴蝶翅膀！");
      $("actionInput").focus();
      return;
    }

    state.isBusy = true;
    $("btnFlap").disabled = true;
    $("flapSpinner").classList.remove("hidden");
    $("flapIcon").classList.add("hidden");
    $("flapText").textContent = "推演中…";

    const path = getActivePath(curNode.id);
    const historyPayload = path.slice(1).map((n) => ({
      turn_index: n.turnIndex,
      node_title: n.nodeTitle,
      action_text: n.actionText,
      summary: (n.butterflyChain?.[2]?.text || n.headline || "").slice(0, 90),
    }));

    const usedIntervention = state.armedIntervention;
    const payload = {
      mode: state.mode,
      narrator_id: state.narratorId,
      scenario: state.selectedScenario,
      talents: state.draftTalents,
      history_path: historyPayload,
      action_text: actionText,
      turn_index: curNode.turnIndex + 1,
      max_turns: state.maxTurns,
      current_stats: curNode.stats,
      intervention: usedIntervention,
      forced_talent_id: usedIntervention === "force_talent" ? (state.forcedTalentId || state.draftTalents[0]?.id || "") : "",
      api_config: state.mode === "api" ? state.apiConfig : undefined,
    };

    try {
      const resp = await fetch("/api/act", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        showAlert(data.error || "推演失败，请检查网络或切换运行模式。");
        return;
      }

      // Create new causal node (fork new Greek worldline label if parent already has children!)
      const isFork = curNode.children.length > 0;
      let bId = curNode.branchId;
      let bLabel = curNode.branchLabel;
      if (isFork) {
        state.branchSeq++;
        bId = state.branchSeq;
        bLabel = lineName(bId);
        unlockAchievement("forker", "平行观测者");
      }

      const newId = `n${state.nodeSeq++}`;
      const newNode = {
        id: newId,
        parentId: curNode.id,
        children: [],
        depth: curNode.depth + 1,
        turnIndex: data.turn_index,
        branchId: bId,
        branchLabel: bLabel,
        nodeTitle: data.node_title,
        actionText,
        dice: data.dice,
        triggeredTalent: data.triggered_talent,
        butterflyChain: data.butterfly_chain,
        headline: data.headline,
        dmComment: data.dm_comment,
        statDeltas: data.stat_deltas,
        stats: data.stats,
        amplification: data.amplification || "1 : 1,000",
        nextDilemma: data.next_dilemma,
        suggestedActions: data.suggested_actions || [],
        isFinale: !!data.is_finale,
        ending: data.ending || null,
        mode: data.mode,
        isRealAi: !!data.is_real_ai,
      };

      curNode.children.push(newId);
      state.nodesById[newId] = newNode;
      state.currentNodeId = newId;
      state.selectedNodeId = newId;
      state.lastResult = data;
      $("actionInput").value = "";
      updateActionCharCount();

      // Update observer profile & achievements
      state.profile.totalTurns++;
      saveJson(STORAGE_PROFILE, state.profile);
      unlockAchievement("first_flap", "初扇蝶翼");
      if (data.dice?.base_roll === 20 || data.dice?.tier === "crit_success") unlockAchievement("nat_20", "天命20点");
      if (data.triggered_talent) unlockAchievement("resonator", "天赋共鸣师");
      if (data.stats?.absurdity >= 85) unlockAchievement("chaos_max", "混沌满溢");
      if (usedIntervention !== "none" && state.interventions[usedIntervention] > 0) {
        state.interventions[usedIntervention]--;
      }
      state.armedIntervention = "none";
      if (data.is_finale) {
        state.profile.endingsCount++;
        saveJson(STORAGE_PROFILE, state.profile);
        recordUnlockedEnding(data.ending);
        unlockAchievement("survivor", "终局见证者");
      }
      renderProfile();

      // Show theater with D20 spin -> staggered domino reveal
      renderNodeInTheater(newNode, true);
      renderTree();
      setTimeout(() => autoFrameTree(newId), 80);
      $("theaterScroll").scrollTop = 0;

      playDiceAnimation(data.dice?.total_roll ?? 12, () => {
        if (data.dice?.tier === "crit_success") sfx.critSuccess();
        else if (data.dice?.tier === "backfire") sfx.backfire();
        else sfx.normalHit();

        if (isFork) showToast(`已开辟新分支：${bLabel}`, "gold");
        if (data.triggered_talent) showToast(`天赋共鸣：${data.triggered_talent.name} (+${data.triggered_talent.bonus})`, "gold");
        if (data.is_finale && data.ending) {
          setTimeout(() => openFinaleModal(newNode), 650);
        }
      });
    } catch {
      showAlert("无法连接本地服务（http://127.0.0.1:8791），请确认 server.py 正在运行。");
    } finally {
      state.isBusy = false;
      $("flapSpinner").classList.add("hidden");
      $("flapIcon").classList.remove("hidden");
      $("flapText").textContent = "扇动翅膀";
      const curAfter = state.nodesById[state.currentNodeId];
      $("btnFlap").disabled = !!(curAfter && curAfter.isFinale);
    }
  }

  async function forceSettle() {
    const cur = state.nodesById[state.currentNodeId];
    if (!cur || cur.turnIndex < 1 || cur.isFinale || state.isBusy) return;
    hideAlert();
    state.isBusy = true;
    $("btnForceSettle").disabled = true;
    try {
      const path = getActivePath(cur.id).slice(1).map((n) => ({
        turn_index: n.turnIndex,
        node_title: n.nodeTitle,
        action_text: n.actionText,
      }));
      const resp = await fetch("/api/settle", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: state.mode,
          narrator_id: state.narratorId,
          scenario: state.selectedScenario,
          talents: state.draftTalents,
          history_path: path,
          current_stats: cur.stats,
          turn_index: cur.turnIndex,
          api_config: state.mode === "api" ? state.apiConfig : undefined,
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.ok) {
        showAlert(data.error || "收束终局失败，请稍后重试。");
        return;
      }
      cur.isFinale = true;
      cur.ending = data.ending;
      cur.nextDilemma = "世界线已被你提前收束，终局档案已生成！";
      cur.suggestedActions = [];
      state.profile.endingsCount++;
      saveJson(STORAGE_PROFILE, state.profile);
      recordUnlockedEnding(data.ending);
      unlockAchievement("survivor", "终局见证者");
      renderProfile();
      renderNodeInTheater(cur, false);
      renderTree();
      openFinaleModal(cur);
    } catch {
      showAlert("请求失败，请检查本地服务状态。");
    } finally {
      state.isBusy = false;
    }
  }

  function forkFromSelected() {
    const target = state.nodesById[state.selectedNodeId];
    if (!target) return;
    hideAlert();
    state.currentNodeId = target.id;
    // Allow branching even from a finished non-root node if user clicks fork
    if (target.isFinale) {
      showToast("该节点已是终局，已切换至其父节点准备分叉", "gold");
      if (target.parentId) state.currentNodeId = target.parentId;
    }
    const active = state.nodesById[state.currentNodeId];
    renderNodeInTheater(active, false);
    renderTree();
    autoFrameTree(active.id);
    sfx.branchWarp();
    showToast(`已定位至「${active.nodeTitle}」，下次操作将分叉新平行世界线！`, "gold");
    $("actionInput").focus();
  }

  function jumpToSelected() {
    const target = state.nodesById[state.selectedNodeId];
    if (!target) return;
    state.currentNodeId = target.id;
    renderNodeInTheater(target, false);
    renderTree();
    autoFrameTree(target.id);
    sfx.talentLock();
  }

  function exportTreeSvg() {
    const layout = computeTreeLayout();
    if (!layout.nodes.length) {
      showToast("请先开启推演生成因果树后再导出 SVG");
      return;
    }
    const pad = 36;
    const W = Math.round(layout.width + pad * 2);
    const H = Math.round(layout.height + pad * 2 + 40);
    const activeSet = getActivePathSet(state.currentNodeId);
    let inner = `<rect width="${W}" height="${H}" fill="#060a18"/>`;
    inner += `<text x="${pad}" y="26" fill="#67e8f9" font-family="Consolas, monospace" font-size="14" font-weight="bold">BUTTERFLY EFFECT CAUSAL TREE · ${esc(state.selectedScenario?.title || "")}</text>`;
    inner += `<g transform="translate(${pad}, ${pad + 18})">`;
    for (const e of layout.edges) {
      const isAct = activeSet.has(e.from) && activeSet.has(e.to);
      const mx = (e.x1 + e.x2) / 2;
      const d = `M ${e.x1} ${e.y1} C ${mx} ${e.y1}, ${mx} ${e.y2}, ${e.x2} ${e.y2}`;
      if (isAct) inner += `<path d="${d}" fill="none" stroke="rgba(250,204,21,0.3)" stroke-width="7" stroke-linecap="round"/>`;
      inner += `<path d="${d}" fill="none" stroke="${isAct ? "#fde047" : "rgba(148,163,184,0.45)"}" stroke-width="${isAct ? 2.6 : 1.8}"/>`;
    }
    for (const item of layout.nodes) {
      const n = item.node;
      const isAct = activeSet.has(n.id);
      const accent = n.depth === 0 ? "#22d3ee" : n.isFinale ? "#fde047" : tierColor(n.dice?.tier);
      const turnTag = n.depth === 0 ? "ORIGIN" : `ACT ${n.turnIndex}`;
      const diceTag = n.dice ? `D20·${n.dice.total_roll}` : (n.isFinale ? "END" : "START");
      inner += `<g transform="translate(${item.x}, ${item.y})">`;
      inner += `<rect width="${NODE_W}" height="${NODE_H}" rx="10" fill="${isAct ? "#162244" : "#0c1224"}" stroke="${isAct ? "#fde047" : accent}" stroke-width="${isAct ? 2.2 : 1.4}"/>`;
      inner += `<rect x="0" y="0" width="5" height="${NODE_H}" rx="3" fill="${accent}"/>`;
      inner += `<text x="13" y="18" font-family="Consolas, monospace" font-size="10" font-weight="bold" fill="${accent}">${turnTag} · ${esc(n.branchLabel.replace("世界线 ", ""))}</text>`;
      inner += `<text x="13" y="42" font-family="Microsoft YaHei, sans-serif" font-size="12.5" font-weight="bold" fill="#f8fafc">${esc(trunc(n.nodeTitle, 11))}</text>`;
      inner += `<text x="13" y="60" font-family="Microsoft YaHei, sans-serif" font-size="10" fill="#94a3b8">${esc(n.depth === 0 ? "初始事件" : trunc(n.actionText, 12))}</text>`;
      inner += `<text x="13" y="77" font-family="Consolas, monospace" font-size="9.5" font-weight="bold" fill="${accent}">${esc(diceTag)}</text>`;
      inner += `</g>`;
    }
    inner += `</g>`;
    const svgDoc = `<?xml version="1.0" encoding="UTF-8"?><svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${inner}</svg>`;
    const blob = new Blob([svgDoc], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `butterfly-tree-${Date.now()}.svg`;
    a.click();
    URL.revokeObjectURL(url);
    showToast("因果树已导出为高清 SVG 矢量图！", "gold");
  }

  // ============================================================
  // Finale, Archives & Report Copy
  // ============================================================
  function openModal(id) { $(id).classList.remove("hidden"); }
  function closeModal(id) { $(id).classList.add("hidden"); }

  function openFinaleModal(node) {
    const end = node?.ending;
    if (!end) return;
    $("finaleCrestBox").innerHTML = endingCrestSvg(end.crest_type);
    $("finaleRankSeal").textContent = end.rank;
    $("finaleAmpSeal").textContent = `蝴蝶放大倍率 ${end.amplification}`;
    $("finaleTitleText").textContent = end.ending_title;
    $("finaleHeadlineText").textContent = end.final_headline;
    $("finaleEpilogueText").textContent = end.epilogue;
    syncModeBadge(node.isRealAi, node.mode);
    const s = node.stats || {};
    $("finaleStatsStrip").innerHTML = `
      <div class="f-stat"><span>荒诞度</span><strong>${s.absurdity ?? 0}</strong></div>
      <div class="f-stat"><span>传奇度</span><strong>${s.legend ?? 0}</strong></div>
      <div class="f-stat"><span>理智 SAN</span><strong>${s.sanity ?? 0}</strong></div>
      <div class="f-stat"><span>气运值</span><strong>${s.luck ?? 0}</strong></div>
    `;
    sfx.finaleFanfare();
    openModal("finaleModal");
  }

  function buildReportText() {
    const cur = state.nodesById[state.currentNodeId];
    if (!cur) return "";
    const path = getActivePath(cur.id);
    const talents = state.draftTalents.map((t) => `[${t.rarity}] ${t.name}`).join("、");
    const lines = [
      "🦋《蝴蝶效应·荒诞人生模拟器》观测战报",
      `剧本：${state.selectedScenario?.title || ""}`,
      `天赋：${talents}`,
      `世界线：${cur.branchLabel}（共 ${Object.keys(state.nodesById).length} 节点 / ${getBranchCount()} 分支）`,
      `模式：${cur.isRealAi ? "真 AI 推演" : "本地推演引擎（非真 AI）"}`,
      "",
      "【因果轨迹】",
    ];
    path.slice(1).forEach((n) => {
      lines.push(`- 第${n.turnIndex}幕「${n.nodeTitle}」(${n.dice?.formula || ""})：${n.actionText}`);
      if (n.headline) lines.push(`  快报：${n.headline}`);
    });
    if (cur.ending) {
      lines.push("", `【终局评级 ${cur.ending.rank}】${cur.ending.ending_title}`, `放大倍率：${cur.ending.amplification}`, cur.ending.final_headline, cur.ending.epilogue);
    }
    return lines.join("\n");
  }

  function saveCurrentArchive() {
    if (!state.rootId) {
      showAlert("请先开启一局推演后再保存到档案馆。");
      return;
    }
    const cur = state.nodesById[state.currentNodeId];
    const snap = {
      id: `arch_${Date.now()}`,
      savedAt: new Date().toLocaleString("zh-CN"),
      title: state.selectedScenario?.title || "未命名世界线",
      endingTitle: cur?.ending?.ending_title || `进行中（第 ${cur?.turnIndex || 0} 幕）`,
      rank: cur?.ending?.rank || "LIVE",
      nodeCount: Object.keys(state.nodesById).length,
      branchCount: getBranchCount(),
      scenario: state.selectedScenario,
      talents: state.draftTalents,
      nodesById: state.nodesById,
      rootId: state.rootId,
      currentNodeId: state.currentNodeId,
      branchSeq: state.branchSeq,
      nodeSeq: state.nodeSeq,
    };
    state.archives.unshift(snap);
    if (state.archives.length > 25) state.archives = state.archives.slice(0, 25);
    saveJson(STORAGE_ARCHIVES, state.archives);
    renderArchiveCount();
    renderArchivesList();
    showToast("已保存整棵因果树至世界线档案馆！", "gold");
  }

  function renderArchiveCount() {
    $("archiveCount").textContent = String(state.archives.length);
  }

  function renderArchivesList() {
    const wrap = $("archiveList");
    if (!state.archives.length) {
      wrap.innerHTML = `<div class="archive-empty">档案馆还是空的。开启一局推演并点击「保存当前因果树」，即可随时回溯对比不同世界线！</div>`;
      return;
    }
    wrap.innerHTML = state.archives.map((a) => `
      <div class="archive-item">
        <div class="arch-meta">
          <h4>[${esc(a.rank)}] ${esc(a.title)} — ${esc(a.endingTitle)}</h4>
          <p>${esc(a.savedAt)} · 节点 ${a.nodeCount} · 世界线 ${a.branchCount} 条</p>
        </div>
        <div class="arch-btns">
          <button type="button" class="mini-btn mini-btn-gold" data-load-arch="${esc(a.id)}">读取</button>
          <button type="button" class="mini-btn mini-btn-danger" data-del-arch="${esc(a.id)}">删除</button>
        </div>
      </div>`).join("");

    wrap.querySelectorAll("[data-load-arch]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const a = state.archives.find((x) => x.id === btn.getAttribute("data-load-arch"));
        if (!a) return;
        state.selectedScenario = a.scenario;
        state.draftTalents = a.talents || [];
        state.nodesById = JSON.parse(JSON.stringify(a.nodesById));
        state.rootId = a.rootId;
        state.currentNodeId = a.currentNodeId;
        state.selectedNodeId = a.currentNodeId;
        state.branchSeq = a.branchSeq || 0;
        state.nodeSeq = a.nodeSeq || 1;
        state.phase = "play";
        $("draftStage").classList.add("hidden");
        $("playStage").classList.remove("hidden");
        renderSideScenario();
        renderNodeInTheater(state.nodesById[state.currentNodeId], false);
        renderTree();
        setTimeout(fitTree, 60);
        closeModal("archiveModal");
        showToast("世界线已成功回档，可继续分叉探索！");
      });
    });

    wrap.querySelectorAll("[data-del-arch]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.archives = state.archives.filter((x) => x.id !== btn.getAttribute("data-del-arch"));
        saveJson(STORAGE_ARCHIVES, state.archives);
        renderArchiveCount();
        renderArchivesList();
      });
    });
  }

  // ============================================================
  // 1080x1400 Canvas Collector Poster (Renders REAL Branching Tree!)
  // ============================================================
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function wrapCanvasText(ctx, text, x, y, maxW, lineH, maxLines = 4) {
    const chars = Array.from(String(text || ""));
    const noStart = new Set(["，", "。", "！", "？", "：", "；", "、", "）", "』", "》"]);
    let line = "";
    let row = 0;
    for (let i = 0; i < chars.length; i++) {
      const ch = chars[i];
      const test = line + ch;
      if (ctx.measureText(test).width > maxW && line && !noStart.has(ch)) {
        if (row + 1 >= maxLines) {
          ctx.fillText(line.slice(0, -1) + "…", x, y + row * lineH);
          return row + 1;
        }
        ctx.fillText(line, x, y + row * lineH);
        line = ch;
        row++;
      } else {
        line = test;
      }
    }
    if (line) {
      ctx.fillText(line, x, y + row * lineH);
      return row + 1;
    }
    return row;
  }

  function drawPoster() {
    const canvas = $("posterCanvas");
    const ctx = canvas.getContext("2d");
    const W = 1080, H = 1400;

    // Background gradient
    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, "#091126");
    bg.addColorStop(0.5, "#0d102b");
    bg.addColorStop(1, "#050712");
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Subtle atmospheric glows
    const g1 = ctx.createRadialGradient(200, 180, 20, 200, 180, 420);
    g1.addColorStop(0, "rgba(34,211,238,0.2)");
    g1.addColorStop(1, "transparent");
    ctx.fillStyle = g1;
    ctx.fillRect(0, 0, W, H);

    const g2 = ctx.createRadialGradient(880, 240, 20, 880, 240, 380);
    g2.addColorStop(0, "rgba(251,191,36,0.16)");
    g2.addColorStop(1, "transparent");
    ctx.fillStyle = g2;
    ctx.fillRect(0, 0, W, H);

    // Outer frame
    const frameGrad = ctx.createLinearGradient(0, 0, W, H);
    frameGrad.addColorStop(0, "#22d3ee");
    frameGrad.addColorStop(0.5, "#a855f7");
    frameGrad.addColorStop(1, "#fbbf24");
    ctx.strokeStyle = frameGrad;
    ctx.lineWidth = 4;
    roundRect(ctx, 28, 28, W - 56, H - 56, 26);
    ctx.stroke();

    const cur = state.nodesById[state.currentNodeId];
    const stats = cur?.stats || state.selectedScenario?.initial_stats || { absurdity: 0, legend: 0, sanity: 0, luck: 0 };
    const end = cur?.ending;
    const isReal = !!cur?.isRealAi;

    // Header
    ctx.strokeStyle = "rgba(253, 224, 71, 0.72)";
    ctx.lineWidth = 3;
    [[44, 44, 1, 1], [W - 44, 44, -1, 1], [44, H - 44, 1, -1], [W - 44, H - 44, -1, -1]].forEach(([cx, cy, dx, dy]) => {
      ctx.beginPath();
      ctx.moveTo(cx + dx * 28, cy);
      ctx.lineTo(cx, cy);
      ctx.lineTo(cx, cy + dy * 28);
      ctx.stroke();
    });

    ctx.fillStyle = "#67e8f9";
    ctx.font = "bold 20px Consolas, monospace";
    ctx.fillText("QUANTUM BUTTERFLY CAUSAL OBSERVATORY · v2.2", 64, 86);

    ctx.fillStyle = isReal ? "#6ee7b7" : "#cbd5e1";
    ctx.font = "bold 18px sans-serif";
    ctx.textAlign = "right";
    ctx.fillText(isReal ? "真 AI 推演档案" : "本地推演引擎（非真 AI）", W - 64, 86);
    ctx.textAlign = "left";

    ctx.fillStyle = "#f8fafc";
    ctx.font = "bold 44px 'Microsoft YaHei UI', sans-serif";
    ctx.fillText("蝴蝶效应·荒诞人生模拟器", 64, 142);

    // Ending Badge Card
    roundRect(ctx, 64, 174, W - 128, 172, 18);
    ctx.fillStyle = "rgba(18, 28, 58, 0.85)";
    ctx.fill();
    ctx.strokeStyle = "rgba(251, 191, 36, 0.55)";
    ctx.lineWidth = 2;
    ctx.stroke();

    roundRect(ctx, 92, 206, 114, 108, 16);
    const rg = ctx.createLinearGradient(92, 206, 206, 314);
    rg.addColorStop(0, "#f59e0b");
    rg.addColorStop(1, "#fde047");
    ctx.fillStyle = rg;
    ctx.fill();
    ctx.fillStyle = "#0f172a";
    ctx.font = "900 44px Consolas, monospace";
    ctx.textAlign = "center";
    ctx.fillText(end?.rank || "LIVE", 149, 276);
    ctx.textAlign = "left";

    ctx.fillStyle = "#fef3c7";
    ctx.font = "bold 32px 'Microsoft YaHei UI', sans-serif";
    ctx.fillText(trunc(end?.ending_title || state.selectedScenario?.title || "世界线观测中", 18), 232, 246);

    ctx.fillStyle = "#67e8f9";
    ctx.font = "bold 20px Consolas, monospace";
    ctx.fillText(`放大倍率 ${cur?.amplification || "1 : 1"}  ·  节点 ${Object.keys(state.nodesById).length}  ·  世界线 ${getBranchCount()} 条`, 232, 284);

    ctx.fillStyle = "#cbd5e1";
    ctx.font = "19px 'Microsoft YaHei UI', sans-serif";
    wrapCanvasText(ctx, `开局：${state.selectedScenario?.title || ""}`, 232, 318, 740, 26, 1);

    // 3 Talents Strip
    ctx.fillStyle = "#94a3b8";
    ctx.font = "bold 18px 'Microsoft YaHei UI', sans-serif";
    ctx.fillText("装备怪诞天赋", 64, 388);
    state.draftTalents.forEach((t, i) => {
      const tx = 64 + i * 324;
      roundRect(ctx, tx, 404, 304, 72, 12);
      ctx.fillStyle = "rgba(15, 23, 46, 0.9)";
      ctx.fill();
      ctx.strokeStyle = rarityColor(t.rarity);
      ctx.lineWidth = 1.8;
      ctx.stroke();
      const rBadge = `[${t.rarity}]`;
      ctx.fillStyle = rarityColor(t.rarity);
      ctx.font = "bold 15px Consolas, monospace";
      ctx.fillText(rBadge, tx + 14, 434);
      const rW = ctx.measureText(rBadge).width;
      ctx.fillStyle = "#f8fafc";
      ctx.font = "bold 19px 'Microsoft YaHei UI', sans-serif";
      ctx.fillText(trunc(t.name, 9), tx + 22 + rW, 435);
      ctx.fillStyle = "#94a3b8";
      ctx.font = "15px 'Microsoft YaHei UI', sans-serif";
      ctx.fillText(trunc(t.desc, 16), tx + 16, 461);
    });

    // 4 Worldline Gauges
    const gMeta = [
      ["荒诞度 ABS", stats.absurdity, "#c084fc"],
      ["传奇度 LGD", stats.legend, "#fbbf24"],
      ["理智值 SAN", stats.sanity, "#34d399"],
      ["气运值 LCK", stats.luck, "#22d3ee"],
    ];
    gMeta.forEach(([label, val, col], i) => {
      const gx = 64 + (i % 2) * 488;
      const gy = 516 + Math.floor(i / 2) * 58;
      ctx.fillStyle = "#e2e8f0";
      ctx.font = "bold 18px 'Microsoft YaHei UI', sans-serif";
      ctx.fillText(label, gx, gy);
      ctx.textAlign = "right";
      ctx.fillStyle = col;
      ctx.font = "bold 20px Consolas, monospace";
      ctx.fillText(`${val}/100`, gx + 464, gy);
      ctx.textAlign = "left";
      roundRect(ctx, gx, gy + 12, 464, 16, 8);
      ctx.fillStyle = "rgba(4, 8, 20, 0.9)";
      ctx.fill();
      const fw = Math.max(8, (464 * Math.max(0, Math.min(100, val))) / 100);
      roundRect(ctx, gx, gy + 12, fw, 16, 8);
      ctx.fillStyle = col;
      ctx.fill();
    });

    // REAL LIVE CAUSAL TREE BOX
    ctx.fillStyle = "#fde68a";
    ctx.font = "bold 21px 'Microsoft YaHei UI', sans-serif";
    ctx.fillText("实况蝴蝶效应因果树（含全部平行分支）", 64, 658);

    const boxX = 64, boxY = 676, boxW = W - 128, boxH = 384;
    roundRect(ctx, boxX, boxY, boxW, boxH, 16);
    ctx.fillStyle = "rgba(6, 10, 24, 0.92)";
    ctx.fill();
    ctx.strokeStyle = "rgba(34, 211, 238, 0.42)";
    ctx.lineWidth = 2;
    ctx.stroke();

    const layout = computeTreeLayout();
    if (layout.nodes.length) {
      const pad = 28;
      const scale = Math.min((boxW - pad * 2) / layout.width, (boxH - pad * 2) / layout.height, 0.96);
      const ox = boxX + (boxW - layout.width * scale) / 2;
      const oy = boxY + (boxH - layout.height * scale) / 2;
      const activeSet = getActivePathSet(state.currentNodeId);

      // Edges
      for (const e of layout.edges) {
        const isAct = activeSet.has(e.from) && activeSet.has(e.to);
        const x1 = ox + e.x1 * scale, y1 = oy + e.y1 * scale;
        const x2 = ox + e.x2 * scale, y2 = oy + e.y2 * scale;
        const mx = (x1 + x2) / 2;
        if (isAct) {
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.bezierCurveTo(mx, y1, mx, y2, x2, y2);
          ctx.strokeStyle = "rgba(253,224,71,0.28)";
          ctx.lineWidth = 7;
          ctx.stroke();
        }
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.bezierCurveTo(mx, y1, mx, y2, x2, y2);
        ctx.strokeStyle = isAct ? "#fde047" : "rgba(148,163,184,0.45)";
        ctx.lineWidth = isAct ? 3.2 : 1.9;
        ctx.stroke();
      }
      // Nodes
      for (const item of layout.nodes) {
        const n = item.node;
        const nx = ox + item.x * scale, ny = oy + item.y * scale;
        const nw = NODE_W * scale, nh = NODE_H * scale;
        const accent = n.depth === 0 ? "#22d3ee" : n.isFinale ? "#fde047" : tierColor(n.dice?.tier);
        roundRect(ctx, nx, ny, nw, nh, Math.max(4, 10 * scale));
        ctx.fillStyle = activeSet.has(n.id) ? "rgba(22, 34, 68, 0.96)" : "rgba(12, 18, 36, 0.9)";
        ctx.fill();
        ctx.strokeStyle = activeSet.has(n.id) ? "#fde047" : accent;
        ctx.lineWidth = activeSet.has(n.id) ? 2.2 : 1.3;
        ctx.stroke();
        ctx.fillStyle = "#f8fafc";
        ctx.font = `bold ${Math.max(10, Math.round(13.5 * scale))}px 'Microsoft YaHei UI', sans-serif`;
        ctx.fillText(trunc(n.nodeTitle, 10), nx + 8 * scale, ny + nh * 0.45);
        ctx.fillStyle = accent;
        ctx.font = `bold ${Math.max(9, Math.round(10 * scale))}px Consolas, monospace`;
        ctx.fillText(n.depth === 0 ? "ORIGIN" : `ACT${n.turnIndex} D${n.dice?.total_roll ?? "?"}`, nx + 8 * scale, ny + nh * 0.78);
      }
    } else {
      ctx.fillStyle = "#64748b";
      ctx.font = "22px 'Microsoft YaHei UI', sans-serif";
      ctx.textAlign = "center";
      ctx.fillText("开启推演后，这里将自动渲染你的专属因果树图谱", W / 2, boxY + boxH / 2);
      ctx.textAlign = "left";
    }

    // Headline + Epilogue Footer Card
    roundRect(ctx, 64, 1090, W - 128, 224, 16);
    ctx.fillStyle = "rgba(16, 24, 52, 0.88)";
    ctx.fill();
    ctx.strokeStyle = "rgba(168, 85, 247, 0.42)";
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = "#f59e0b";
    ctx.font = "bold 20px 'Microsoft YaHei UI', sans-serif";
    ctx.fillText("荒诞头条与终局判词", 92, 1130);

    ctx.fillStyle = "#fef3c7";
    ctx.font = "bold 22px 'Microsoft YaHei UI', sans-serif";
    wrapCanvasText(ctx, end?.final_headline || cur?.headline || "《观测记录》每一只蝴蝶都值得被记住", 92, 1168, W - 184, 30, 2);

    const rawEpi = end?.epilogue || cur?.dmComment || "点击右侧因果树任意节点即可分叉平行世界线，见证完全不同的荒诞人生结局。";
    const sigSplit = rawEpi.split(/\s*——\s*/);
    const epiBody = sigSplit[0] || rawEpi;
    const epiSig = sigSplit.length > 1 ? `—— ${sigSplit.slice(1).join(" · ")}` : "";
    ctx.fillStyle = "#cbd5e1";
    ctx.font = "19px 'Microsoft YaHei UI', sans-serif";
    wrapCanvasText(ctx, epiBody, 92, 1230, W - 184, 28, 3);
    if (epiSig) {
      ctx.fillStyle = "#fde68a";
      ctx.font = "bold 17px 'Microsoft YaHei UI', sans-serif";
      ctx.textAlign = "right";
      ctx.fillText(epiSig, W - 92, 1298);
      ctx.textAlign = "left";
    }

    // Bottom Stamp
    ctx.fillStyle = "#64748b";
    ctx.font = "16px Consolas, monospace";
    ctx.textAlign = "center";
    ctx.fillText(`Butterfly Effect Simulator v2.2  ·  ${new Date().toLocaleDateString("zh-CN")}`, W / 2, 1348);
    ctx.textAlign = "left";
  }

  // ============================================================
  // Event Binding
  // ============================================================
  function bindEvents() {
    $("btnAlertClose").addEventListener("click", hideAlert);

    $("narratorSelect").addEventListener("change", (e) => {
      state.narratorId = e.target.value;
      const cur = state.nodesById[state.currentNodeId];
      if (cur) renderNodeInTheater(cur, false);
    });

    document.querySelectorAll(".mode-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        const mode = btn.getAttribute("data-mode");
        state.mode = mode;
        document.querySelectorAll(".mode-btn").forEach((b) => {
          const active = b.getAttribute("data-mode") === mode;
          b.classList.toggle("active", active);
          b.setAttribute("aria-selected", String(active));
        });
        syncModeBadge(mode !== "offline", mode);
        if (mode === "api" && !state.apiConfig.api_key) {
          showToast("请先点击右上角「API」填写密钥");
          openModal("apiModal");
        } else if (mode === "bridge" && !state.bridgeStatus.connected) {
          showToast("提醒：未检测到 Edge Gemini 页面，推演时需先手动打开登录");
        }
      });
    });

    $("btnSoundToggle").addEventListener("click", () => {
      state.soundOn = !state.soundOn;
      saveJson(STORAGE_SOUND, state.soundOn);
      $("icoSoundOn").classList.toggle("hidden", !state.soundOn);
      $("icoSoundOff").classList.toggle("hidden", state.soundOn);
      $("btnSoundToggle").setAttribute("aria-pressed", String(state.soundOn));
      $("soundLabel").textContent = state.soundOn ? "音效" : "静音";
      if (state.soundOn) sfx.talentLock();
    });

    // Draft Stage Controls
    $("btnRandomScenario").addEventListener("click", () => {
      if (!state.scenarios.length) return;
      const others = state.scenarios.filter((s) => s.id !== state.selectedScenario?.id);
      state.selectedScenario = others[Math.floor(Math.random() * others.length)] || state.scenarios[0];
      renderScenarioPills();
      renderSideScenario();
      renderGauges(state.selectedScenario.initial_stats, null, "1 : 1");
      sfx.cardFlip();
    });

    $("btnRerollTalents").addEventListener("click", () => {
      if (state.rerollsLeft <= 0) return;
      state.rerollsLeft--;
      drawRandomTalents(true);
      renderDraftCards(true);
      sfx.cardFlip();
    });

    $("btnStartGame").addEventListener("click", startSimulation);
    $("btnQuickStart").addEventListener("click", () => {
      if (state.scenarios.length) {
        state.selectedScenario = state.scenarios[Math.floor(Math.random() * state.scenarios.length)];
      }
      state.lockedSlots = [false, false, false];
      drawRandomTalents(false);
      renderSideScenario();
      renderEquippedTalents();
      startSimulation();
    });

    $("btnResetGame").addEventListener("click", resetToDraft);

    // Theater Controls
    $("actionInput").addEventListener("input", updateActionCharCount);
    $("actionInput").addEventListener("keydown", (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
        e.preventDefault();
        submitAction();
      }
    });
    $("btnFlap").addEventListener("click", submitAction);
    $("btnForceSettle").addEventListener("click", forceSettle);
    $("btnRandomAction").addEventListener("click", () => {
      $("actionInput").value = RANDOM_WILD_ACTIONS[Math.floor(Math.random() * RANDOM_WILD_ACTIONS.length)];
      updateActionCharCount();
      $("actionInput").focus();
    });
    $("btnViewStage").addEventListener("click", () => { state.theaterView = "stage"; syncTheaterView(); });
    $("btnViewChronicle").addEventListener("click", () => { state.theaterView = "chronicle"; syncTheaterView(); });
    $("btnToggleOpening").addEventListener("click", () => {
      state.openingCollapsed = !state.openingCollapsed;
      $("theaterOpeningCard").classList.toggle("collapsed", state.openingCollapsed);
      $("theaterOpeningCaret").textContent = state.openingCollapsed ? "展开" : "收起";
      $("btnToggleOpening").setAttribute("aria-expanded", String(!state.openingCollapsed));
    });
    $("btnCopyChronicle").addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(buildReportText());
        showToast("已复制全幕编年史文本！", "gold");
      } catch {
        showToast("剪贴板受限，请手动复制");
      }
    });
    $("btnRerollDm").addEventListener("click", async () => {
      const cur = state.nodesById[state.currentNodeId];
      if (!cur || cur.depth < 1) return;
      try {
        const resp = await fetch("/api/reroll_dm", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            narrator_id: state.narratorId,
            tier: cur.dice?.tier || "twist",
            formula: cur.dice?.formula || "D20",
            label: cur.dice?.label || "",
            node_title: cur.nodeTitle,
            talent_name: cur.triggeredTalent?.name || "",
            prev_comment: cur.dmComment || "",
          }),
        });
        const data = await resp.json();
        if (resp.ok && data.ok) {
          cur.dmComment = data.dm_comment;
          $("dmCommentText").textContent = data.dm_comment;
          sfx.talentLock();
        }
      } catch {
        showToast("换句锐评失败，请检查本地服务");
      }
    });
    $("btnExtendSingularity").addEventListener("click", () => {
      const cur = state.nodesById[state.currentNodeId];
      if (!cur) return;
      if (state.maxTurns >= 10) {
        showToast("已达最大奇点幕数（10 幕）！");
        return;
      }
      state.maxTurns = Math.min(10, Math.max(state.maxTurns, cur.turnIndex) + 1);
      cur.isFinale = false;
      cur.nextDilemma = "奇点被强行撕开！世界线继续向未知荒诞维度疯狂狂飙——请继续输入你的下一步骚操作！";
      if (!cur.suggestedActions?.length) {
        cur.suggestedActions = [...RANDOM_WILD_ACTIONS.slice(0, 3)];
      }
      renderNodeInTheater(cur, false);
      renderTree();
      sfx.branchWarp();
      showToast(`已突破奇点！上限扩展至 ${state.maxTurns} 幕`, "gold");
      $("actionInput").focus();
    });
    $("btnIntvForce").addEventListener("click", () => {
      if (state.interventions.force_talent <= 0) return;
      state.armedIntervention = state.armedIntervention === "force_talent" ? "none" : "force_talent";
      if (state.armedIntervention === "force_talent" && !state.forcedTalentId) {
        state.forcedTalentId = state.draftTalents[0]?.id || "";
      }
      renderInterventions();
      renderEquippedTalents();
      if (state.armedIntervention === "force_talent") showToast("已待命：点击左栏天赋可切换觉醒目标 (+2)", "gold");
    });
    $("btnIntvChaos").addEventListener("click", () => {
      if (state.interventions.chaos_boost <= 0) return;
      state.armedIntervention = state.armedIntervention === "chaos_boost" ? "none" : "chaos_boost";
      renderInterventions();
      renderEquippedTalents();
      if (state.armedIntervention === "chaos_boost") showToast("已待命：下次出手混沌风暴 ×1.6！", "gold");
    });
    $("btnIntvReroll").addEventListener("click", async () => {
      const cur = state.nodesById[state.currentNodeId];
      if (!cur || cur.depth < 1 || state.interventions.reroll <= 0 || state.isBusy) return;
      const parent = cur.parentId ? state.nodesById[cur.parentId] : null;
      if (!parent) return;
      state.isBusy = true;
      renderInterventions();
      try {
        const path = getActivePath(parent.id).slice(1).map((n) => ({
          turn_index: n.turnIndex, node_title: n.nodeTitle, action_text: n.actionText,
          summary: (n.butterflyChain?.[2]?.text || n.headline || "").slice(0, 90),
        }));
        const resp = await fetch("/api/act", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode: state.mode, narrator_id: state.narratorId, scenario: state.selectedScenario,
            talents: state.draftTalents, history_path: path, action_text: cur.actionText,
            turn_index: cur.turnIndex, max_turns: state.maxTurns, current_stats: parent.stats,
            intervention: "reroll", api_config: state.mode === "api" ? state.apiConfig : undefined,
          }),
        });
        const data = await resp.json();
        if (!resp.ok || !data.ok) { showAlert(data.error || "改命重投失败"); return; }
        state.interventions.reroll--;
        Object.assign(cur, {
          nodeTitle: data.node_title, dice: data.dice, triggeredTalent: data.triggered_talent,
          butterflyChain: data.butterfly_chain, headline: data.headline, dmComment: data.dm_comment,
          statDeltas: data.stat_deltas, stats: data.stats, amplification: data.amplification || cur.amplification,
          nextDilemma: data.next_dilemma, suggestedActions: data.suggested_actions || [],
          isFinale: !!data.is_finale, ending: data.ending || null,
        });
        renderNodeInTheater(cur, true);
        renderTree();
        sfx.critSuccess();
        showToast(`改命重投成功！${data.dice?.formula || ""}`, "gold");
      } catch {
        showAlert("改命重投请求失败，请检查本地服务。");
      } finally {
        state.isBusy = false;
        renderInterventions();
      }
    });
    $("btnOpenCodex").addEventListener("click", () => {
      renderCodex(state.codexTab || "talents");
      openModal("codexModal");
    });
    document.querySelectorAll("[data-codex-tab]").forEach((btn) => {
      btn.addEventListener("click", () => renderCodex(btn.getAttribute("data-codex-tab")));
    });
    document.querySelectorAll("[data-cf]").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.codexRarityFilter = btn.getAttribute("data-cf") || "ALL";
        renderCodex("talents");
      });
    });
    $("btnExportSvg").addEventListener("click", exportTreeSvg);
    $("btnRecheckBridge").addEventListener("click", async () => {
      $("bridgeStatusBox").textContent = "正在重新检测本地 Edge Gemini 桥接状态…";
      try {
        const resp = await fetch("/api/bridge");
        const data = await resp.json();
        if (resp.ok && data.ok && data.bridge) {
          state.bridgeStatus = data.bridge;
          $("bridgeStatusBox").textContent = data.bridge.message || "检测完成";
          syncStatusDots();
          showToast(data.bridge.connected ? "Edge 桥接已在线！" : "未检测到已登录的 Gemini 标签页");
        }
      } catch {
        $("bridgeStatusBox").textContent = "无法连接本地服务 http://127.0.0.1:8791";
      }
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        document.querySelectorAll(".modal-backdrop:not(.hidden)").forEach((m) => m.classList.add("hidden"));
      }
    });

    $("btnViewEndingInline").addEventListener("click", () => {
      const cur = state.nodesById[state.currentNodeId];
      if (cur?.ending) openFinaleModal(cur);
    });
    $("btnRewindHint").addEventListener("click", () => {
      showToast("在右侧因果树点击任意早期节点，再点「从此分叉平行宇宙」即可！", "gold");
      fitTree();
    });

    // Inspector Buttons
    $("btnForkHere").addEventListener("click", forkFromSelected);
    $("btnJumpNode").addEventListener("click", jumpToSelected);

    // Tree Pan & Zoom
    const vp = $("treeViewport");
    $("btnZoomIn").addEventListener("click", () => {
      state.cam.zoom = Math.min(1.8, state.cam.zoom + 0.16);
      applyCamera();
    });
    $("btnZoomOut").addEventListener("click", () => {
      state.cam.zoom = Math.max(0.42, state.cam.zoom - 0.16);
      applyCamera();
    });
    $("btnFitTree").addEventListener("click", fitTree);
    $("btnFocusNode").addEventListener("click", () => focusNode(state.currentNodeId));

    vp.addEventListener("pointerdown", (e) => {
      if (e.target.closest(".tree-node")) return;
      state.dragging = true;
      state.dragStart = { x: e.clientX, y: e.clientY, camX: state.cam.x, camY: state.cam.y };
      vp.classList.add("grabbing");
      vp.setPointerCapture(e.pointerId);
    });
    vp.addEventListener("pointermove", (e) => {
      if (!state.dragging) return;
      state.cam.x = state.dragStart.camX + (e.clientX - state.dragStart.x);
      state.cam.y = state.dragStart.camY + (e.clientY - state.dragStart.y);
      applyCamera();
    });
    vp.addEventListener("pointerup", () => {
      state.dragging = false;
      vp.classList.remove("grabbing");
    });
    vp.addEventListener("wheel", (e) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.1 : 0.9;
      const oldZoom = state.cam.zoom;
      const newZoom = Math.max(0.42, Math.min(1.85, oldZoom * factor));
      const rect = vp.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      state.cam.x = mx - ((mx - state.cam.x) / oldZoom) * newZoom;
      state.cam.y = my - ((my - state.cam.y) / oldZoom) * newZoom;
      state.cam.zoom = newZoom;
      applyCamera();
    }, { passive: false });
    vp.addEventListener("keydown", (e) => {
      if (e.key === "ArrowLeft") { state.cam.x += 40; applyCamera(); }
      else if (e.key === "ArrowRight") { state.cam.x -= 40; applyCamera(); }
      else if (e.key === "ArrowUp") { state.cam.y += 40; applyCamera(); }
      else if (e.key === "ArrowDown") { state.cam.y -= 40; applyCamera(); }
      else if (e.key === "+" || e.key === "=") { state.cam.zoom = Math.min(1.8, state.cam.zoom + 0.14); applyCamera(); }
      else if (e.key === "-") { state.cam.zoom = Math.max(0.42, state.cam.zoom - 0.14); applyCamera(); }
    });

    // Modals Close
    document.querySelectorAll("[data-close]").forEach((btn) => {
      btn.addEventListener("click", () => closeModal(btn.getAttribute("data-close")));
    });
    document.querySelectorAll(".modal-backdrop").forEach((bd) => {
      bd.addEventListener("click", (e) => { if (e.target === bd) bd.classList.add("hidden"); });
    });

    // API Modal
    $("btnOpenApi").addEventListener("click", () => {
      $("apiProvider").value = state.apiConfig.provider || "openai_compat";
      $("apiBaseUrl").value = state.apiConfig.base_url || "https://api.deepseek.com/v1";
      $("apiModel").value = state.apiConfig.model || "deepseek-chat";
      $("apiKeyInput").value = state.apiConfig.api_key || "";
      $("apiBaseUrlWrap").classList.toggle("hidden", $("apiProvider").value === "gemini");
      $("bridgeStatusBox").textContent = state.bridgeStatus.message || "未检测到 Edge 桥接状态";
      openModal("apiModal");
    });
    $("apiProvider").addEventListener("change", (e) => {
      $("apiBaseUrlWrap").classList.toggle("hidden", e.target.value === "gemini");
    });
    document.querySelectorAll("[data-preset]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const p = btn.getAttribute("data-preset");
        if (p === "deepseek") {
          $("apiProvider").value = "openai_compat";
          $("apiBaseUrl").value = "https://api.deepseek.com/v1";
          $("apiModel").value = "deepseek-chat";
        } else if (p === "siliconflow") {
          $("apiProvider").value = "openai_compat";
          $("apiBaseUrl").value = "https://api.siliconflow.cn/v1";
          $("apiModel").value = "Qwen/Qwen2.5-7B-Instruct";
        } else if (p === "gemini") {
          $("apiProvider").value = "gemini";
          $("apiModel").value = "gemini-2.5-flash";
        }
        $("apiBaseUrlWrap").classList.toggle("hidden", $("apiProvider").value === "gemini");
      });
    });
    $("btnSaveApi").addEventListener("click", () => {
      state.apiConfig = {
        provider: $("apiProvider").value,
        base_url: $("apiBaseUrl").value.trim(),
        model: $("apiModel").value.trim(),
        api_key: $("apiKeyInput").value.trim(),
      };
      saveJson(STORAGE_API, state.apiConfig);
      syncStatusDots();
      closeModal("apiModal");
      showToast("API 配置已保存至本机浏览器（不写入后端）", "gold");
    });
    $("btnClearApiKey").addEventListener("click", () => {
      state.apiConfig.api_key = "";
      $("apiKeyInput").value = "";
      saveJson(STORAGE_API, state.apiConfig);
      syncStatusDots();
      showToast("已清空本地保存的 API Key");
    });

    // Finale Modal Actions
    $("btnCopyReport").addEventListener("click", async () => {
      const txt = buildReportText();
      try {
        await navigator.clipboard.writeText(txt);
        showToast("已复制完整因果战报到剪贴板！", "gold");
      } catch {
        showToast("剪贴板授权受限，请手动复制终局文本");
      }
    });
    $("btnSaveArchive").addEventListener("click", saveCurrentArchive);
    $("btnForkFromFinale").addEventListener("click", () => {
      closeModal("finaleModal");
      fitTree();
      showToast("点击右侧因果树任意早期节点 → 从此分叉平行宇宙！", "gold");
    });
    $("btnFinalePoster").addEventListener("click", () => {
      closeModal("finaleModal");
      drawPoster();
      openModal("posterModal");
    });

    // Poster Modal
    $("btnOpenPoster").addEventListener("click", () => {
      drawPoster();
      openModal("posterModal");
    });
    $("btnRedrawPoster").addEventListener("click", drawPoster);
    $("btnDownloadPoster").addEventListener("click", () => {
      const link = document.createElement("a");
      link.download = `butterfly-effect-${Date.now()}.png`;
      link.href = $("posterCanvas").toDataURL("image/png");
      link.click();
      showToast("高清 PNG 因果海报已下载！", "gold");
    });

    // Archive Modal
    $("btnOpenArchives").addEventListener("click", () => {
      renderArchivesList();
      openModal("archiveModal");
    });
    $("btnQuickSaveArchive").addEventListener("click", saveCurrentArchive);
    $("btnExportArchives").addEventListener("click", () => {
      if (!state.archives.length) { showToast("暂无可导出的存档"); return; }
      const blob = new Blob([JSON.stringify(state.archives, null, 2)], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `butterfly-worldlines-${Date.now()}.json`;
      a.click();
      URL.revokeObjectURL(url);
    });

    // Custom Scenario Modal
    $("btnOpenCustomScenario").addEventListener("click", () => openModal("customScenarioModal"));
    $("btnSaveCustomScenario").addEventListener("click", () => {
      const title = $("customScTitle").value.trim();
      const opening = $("customScOpening").value.trim();
      if (!title || !opening) { showToast("请填写剧本标题与开局危机描写"); return; }
      const custom = {
        id: `custom_${Date.now()}`,
        title,
        tag: $("customScTag").value.trim() || "玩家自创",
        difficulty: "★★☆",
        opening_scene: opening,
        initial_stats: { absurdity: 22, legend: 14, sanity: 74, luck: 55 },
        domain_nouns: ["在场众人", title.slice(0, 6), "围观群众", "热心路人", "全场焦点", "同城热搜"],
        starter_suggestions: [
          "面不改色假装刚才的一切全是我精心策划的开场秀",
          "把眼前最离谱的道具举起来，宣布今天其实有神秘隐藏规则",
          "深吸一口气，先用最礼貌的九十度鞠躬把对方整不会",
        ],
      };
      state.scenarios.unshift(custom);
      state.selectedScenario = custom;
      renderScenarioPills();
      renderSideScenario();
      renderGauges(custom.initial_stats, null, "1 : 1");
      closeModal("customScenarioModal");
      if (state.phase === "play") startSimulation();
      showToast("已套用你的原创剧本！", "gold");
    });

    // Custom Talent Modal
    $("btnOpenCustomTalent").addEventListener("click", () => openModal("customTalentModal"));
    $("btnSaveCustomTalent").addEventListener("click", () => {
      const name = $("customTlName").value.trim();
      const desc = $("customTlDesc").value.trim();
      if (!name || !desc) { showToast("请填写天赋名称和效果描述"); return; }
      const rarity = $("customTlRarity").value;
      const bonusMap = { SSR: 4, SR: 3, R: 2, CURSE: 3 };
      const kws = $("customTlKeywords").value.split(/[,，、\s]+/).map((s) => s.trim()).filter(Boolean);
      const customT = {
        id: `ctl_${Date.now()}`,
        name,
        rarity,
        category: "magnet",
        desc,
        dice_bonus: bonusMap[rarity] || 3,
        keywords: kws.length ? kws : [name.slice(0, 2)],
      };
      let slot = state.lockedSlots.findIndex((lk) => !lk);
      if (slot === -1) slot = 2;
      state.draftTalents[slot] = customT;
      state.lockedSlots[slot] = true;
      renderDraftCards(false);
      closeModal("customTalentModal");
      showToast(`已装备原创天赋【${name}】！`, "gold");
    });
  }

  // ============================================================
  // Bootstrap
  // ============================================================
  async function init() {
    state.apiConfig = { ...state.apiConfig, ...loadJson(STORAGE_API, {}) };
    state.archives = loadJson(STORAGE_ARCHIVES, []);
    state.profile = { totalTurns: 0, endingsCount: 0, unlocked: [], ...loadJson(STORAGE_PROFILE, {}) };
    const savedSound = loadJson(STORAGE_SOUND, true);
    state.soundOn = savedSound !== false;
    if (!state.soundOn) {
      $("icoSoundOn").classList.add("hidden");
      $("icoSoundOff").classList.remove("hidden");
      $("soundLabel").textContent = "静音";
      $("btnSoundToggle").setAttribute("aria-pressed", "false");
    }

    renderArchiveCount();
    renderProfile();
    bindEvents();

    try {
      const resp = await fetch("/api/status");
      const data = await resp.json();
      if (!resp.ok || !data.ok) throw new Error(data.error || "加载失败");

      state.maxTurns = data.max_turns || 5;
      state.bridgeStatus = data.bridge || state.bridgeStatus;
      state.narrators = data.narrators || [];
      state.talentsPool = data.talents || [];
      state.scenarios = data.scenarios || [];
      state.endingsCatalog = data.endings_catalog || [];

      $("narratorSelect").innerHTML = state.narrators.map((n) =>
        `<option value="${esc(n.id)}">${esc(n.display_name)}</option>`
      ).join("");
      state.narratorId = state.narrators[0]?.id || "laplace";
      state.selectedScenario = state.scenarios[0] || null;

      drawRandomTalents(false);
      renderScenarioPills();
      renderDraftCards(true);
      renderSideScenario();
      renderGauges(state.selectedScenario?.initial_stats, null, "1 : 1");
      renderTree();
      syncStatusDots();
    } catch (err) {
      showAlert(`初始化失败：${err.message || "无法连接后端服务 http://127.0.0.1:8791"}`);
    }
  }

  init();
})();
