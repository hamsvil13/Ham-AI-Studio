(() => {
  "use strict";

  const ID = "hamli-ai-slot-panel";
  const STORAGE_KEY = "hamli_ai_slot_settings_v2";
  const existing = document.getElementById(ID);
  if (existing) {
    existing.remove();
    return;
  }

  const doc = document;
  const host = location.hostname.replace(/^www\./, "") || "local";
  const qs = (sel, root = doc) => root.querySelector(sel);
  const norm = (s) => (s || "").replace(/\s+/g, " ").trim();
  const meta = (n) => {
    const e = doc.querySelector(`meta[name="${n}"],meta[property="${n}"]`);
    return e?.content ? norm(e.content) : "";
  };

  // --- Pengaturan tersimpan ---
  const defaultSettings = {
    autoMonitor: false,
    autoScan: true,
    minBet: 100,
    maxBet: 5000,
    upMult: 100,
    downMult: 50,
    endGameOn: true,
    endGameLimit: 1000,
    mode: "AI Smart",
  };

  let settings = { ...defaultSettings };
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
    if (saved && typeof saved === "object") {
      settings = { ...defaultSettings, ...saved };
    }
  } catch {}

  const saveSettings = () => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
    } catch {}
  };

  // --- Utilitas angka & format Rupiah ---
  function parseMoney(raw) {
    if (typeof raw === "number" && Number.isFinite(raw)) return raw;
    const s = String(raw || "").trim();
    if (!s || /belum terdeteksi/i.test(s)) return NaN;

    let mult = 1;
    if (/\bB\b|miliar/i.test(s)) mult = 1e9;
    else if (/\bM\b|juta/i.test(s)) mult = 1e6;
    else if (/\bK\b|ribu/i.test(s)) mult = 1e3;

    let num = s.replace(/[^\d.,]/g, "");
    if (!num) return NaN;

    const lastDot = num.lastIndexOf(".");
    const lastComma = num.lastIndexOf(",");

    if (lastDot > -1 && lastComma > -1) {
      // Pemisah terakhir adalah desimal
      if (lastComma > lastDot) {
        num = num.replace(/\./g, "").replace(",", ".");
      } else {
        num = num.replace(/,/g, "");
      }
    } else if (lastComma > -1) {
      const parts = num.split(",");
      if (parts.length === 2 && parts[1].length <= 2) {
        num = parts[0] + "." + parts[1];
      } else {
        num = num.replace(/,/g, "");
      }
    } else if (lastDot > -1) {
      const parts = num.split(".");
      if (parts.length > 2 || (parts.length === 2 && parts[1].length === 3)) {
        num = num.replace(/\./g, "");
      }
    }

    const val = parseFloat(num);
    return Number.isFinite(val) ? val * mult : NaN;
  }

  function formatRp(num, withDec = false) {
    if (!Number.isFinite(num)) return "Belum terdeteksi";
    return (
      "Rp " +
      num.toLocaleString("id-ID", {
        minimumFractionDigits: withDec ? 2 : 0,
        maximumFractionDigits: withDec ? 2 : 0,
      })
    );
  }

  function isVisible(e) {
    if (!e || !e.getBoundingClientRect) return false;
    if (e.closest && e.closest("#" + ID)) return false;
    const r = e.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0) return false;
    const c = getComputedStyle(e);
    return c.display !== "none" && c.visibility !== "hidden" && c.opacity !== "0";
  }

  // --- State runtime ---
  const logs = [];
  const addLog = (msg) => {
    const t = new Date().toLocaleTimeString("id-ID", { hour12: false });
    logs.unshift(`${t} — ${msg}`);
    if (logs.length > 80) logs.pop();
  };

  let data = {
    site: host || "Belum terdeteksi",
    provider: "Belum terdeteksi",
    gameType: "Belum terdeteksi",
    game: "Belum terdeteksi",
    balance: "Belum terdeteksi",
    balanceNum: NaN,
    bet: "Belum terdeteksi",
    betNum: NaN,
    win: "Belum terdeteksi",
    rtp: "Belum terdeteksi",
    elements: 0,
    buttons: 0,
    confidence: { provider: "Rendah", game: "Rendah", gameType: "Rendah" },
    strategySignal: "Menunggu data saldo",
    strategyState: "idle", // idle | up | down | ok | end
    crossOriginIframes: 0,
  };

  let observer = null;
  let scanTimer = null;
  let lastUrl = location.href;
  let alerted = false;
  let minimized = false;
  let showLogs = false;
  let startBalance = NaN;
  let rootHost = null;
  let shadow = null;

  // --- Deteksi real-time dari DOM ---
  function inspect() {
    const title = norm(doc.title);
    const bodyText = norm(doc.body?.innerText || "").slice(0, 150000);
    const all = [...doc.querySelectorAll("body *")].filter(isVisible);

    data.elements = all.length;
    data.buttons = all.filter(
      (e) =>
        /^(BUTTON|INPUT|SELECT)$/i.test(e.tagName) ||
        e.getAttribute("role") === "button"
    ).length;

    // Cek iframe lintas domain
    let crossIframes = 0;
    doc.querySelectorAll("iframe").forEach((fr) => {
      try {
        void fr.contentDocument?.body;
      } catch {
        crossIframes++;
      }
    });
    data.crossOriginIframes = crossIframes;

    // Sumber teks inspeksi
    const scripts = [...doc.scripts].map((s) => s.src || "").join(" ");
    const iframesSrc = [...doc.querySelectorAll("iframe")]
      .map((f) => f.src || "")
      .join(" ");
    const sources = [
      location.href,
      title,
      meta("description"),
      meta("keywords"),
      meta("application-name"),
      meta("og:site_name"),
      scripts,
      iframesSrc,
      bodyText.slice(0, 15000),
    ]
      .join(" ")
      .toLowerCase();

    // 1. Nama Situs
    const appName = meta("og:site_name") || meta("application-name");
    data.site = appName ? `${appName} (${host})` : host || "Belum terdeteksi";

    // 2. Provider
    const providers = [
      ["PG Soft", /\bpgsoft\b|pg\s*soft|pocket\s*games\s*soft/],
      ["Pragmatic Play", /pragmaticplay|pragmatic\s*play/],
      ["Habanero", /\bhabanero\b/],
      ["JILI", /\bjili\b/],
      ["CQ9", /\bcq9\b/],
      ["JDB", /\bjdb\b|jdbgaming/],
      ["Play'n GO", /play.?n.?go/],
      ["Microgaming", /microgaming/],
      ["Hacksaw Gaming", /hacksaw/],
      ["Spadegaming", /spadegaming/],
      ["Live22", /live22/],
      ["NoLimit City", /nolimit\s*city|nolimitcity/],
      ["NetEnt", /\bnetent\b/],
      ["Red Tiger", /red\s*tiger|redtiger/],
      ["Yggdrasil", /yggdrasil/],
      ["Joker Gaming", /joker123|joker\s*gaming/],
      ["Evolution Gaming", /evolution\s*gaming|\bevo\b/],
      ["SBO / SBOBET", /sbobet|\bsbo\b/],
      ["IDN Play", /idn\s*play|idnpoker|idnslot/],
      ["FastSpin", /fastspin/],
      ["Spribe", /\bspribe\b/],
      ["Relax Gaming", /relax\s*gaming/],
    ];
    const foundProv = providers.find(([, re]) => re.test(sources));
    data.provider = foundProv ? foundProv[0] : "Belum terdeteksi";
    data.confidence.provider = foundProv ? "Sedang" : "Rendah";

    // 3. Jenis Game
    const gameTypes = [
      ["Slot Online", /\b(slot|slots|spin|reels|scatter|jackpot|megaways|freespin|free\s*spin)\b/i],
      ["Live Casino", /\b(live\s*casino|baccarat|roulette|blackjack|sic\s*bo|dragon\s*tiger|dealer)\b/i],
      ["Crash / Aviator", /\b(aviator|spaceman|crash\s*game|jetx|multiplier)\b/i],
      ["Tembak Ikan / Fishing", /\b(fishing|tembak\s*ikan|fish\s*hunter)\b/i],
      ["Poker / Kartu", /\b(poker|domino|qiuqiu|capsa|ceme|texas\s*hold)/i],
      ["Sportsbook", /\b(sportsbook|parlay|handicap|odds|over\/under)\b/i],
      ["Togel / Lottery", /\b(togel|lottery|keno|4d|colok|pasaran)\b/i],
      ["Arcade / Mini Game", /\b(arcade|plinko|mines|dice|limbo)\b/i],
    ];
    const foundType = gameTypes.find(([, re]) => re.test(sources));
    data.gameType = foundType ? foundType[0] : "Belum terdeteksi";
    data.confidence.gameType = foundType ? "Sedang" : "Rendah";

    // 4. Nama Permainan
    const gameMeta = meta("game-name") || meta("og:title") || meta("twitter:title");
    const candidates = [gameMeta, title];
    const gamePatterns = [
      /(?:game|playing)\s*[:\-]\s*([^|,\n]{3,55})/i,
      /(?:nama permainan|permainan)\s*[:\-]\s*([^|,\n]{3,55})/i,
    ];
    for (const re of gamePatterns) {
      const m = bodyText.match(re);
      if (m) candidates.push(m[1]);
    }
    let game = candidates
      .map(norm)
      .find(
        (x) =>
          x &&
          x.length > 2 &&
          !/^(home|login|register|daftar|masuk|casino|slot|loading|beranda)$/i.test(x)
      );
    if (game) {
      game = game.replace(/\s*[-|–]\s*(casino|slot|official|login|situs).*$/i, "").trim();
      data.game = game.slice(0, 60);
      data.confidence.game = gameMeta ? "Tinggi" : game === title ? "Sedang" : "Rendah";
    } else {
      data.game = "Belum terdeteksi";
      data.confidence.game = "Rendah";
    }

    // 5. Pencarian nilai (Balance, Bet, Win, RTP) yang diperbaiki
    const moneyRe = /(?:Rp\.?|IDR|USD|\$)?\s*\d{1,3}(?:[.,]\d{3})*(?:[.,]\d{1,2})?(?:\s*(?:K|M|B))?|(?:Rp\.?|IDR|USD|\$)?\s*\d+(?:[.,]\d+)?(?:\s*(?:K|M|B))?/i;
    const patterns = {
      balance: [/\b(balance|saldo|wallet|credit|kredit)\b/i],
      bet: [/\b(total\s*bet|bet|taruhan|stake)\b/i],
      win: [/\b(total\s*win|win|kemenangan|payout)\b/i],
      rtp: [/\b(rtp|return\s*to\s*player)\b/i],
    };

    function findValue(type) {
      const res = patterns[type];
      for (const e of all) {
        if (e.children.length > 3) continue;
        const t = norm(
          e.innerText || e.getAttribute("aria-label") || e.getAttribute("title")
        );
        if (!t || t.length > 60 || !res.some((r) => r.test(t))) continue;

        // Coba ekstrak dari teks elemen sendiri terlebih dahulu
        let target = t;
        let match =
          type === "rtp"
            ? target.match(/(\d{1,2}(?:[.,]\d{1,2})?)\s*%/)
            : target.replace(/^[a-z\s:.\-]+/i, "").match(moneyRe);

        // Jika tidak ada angka di elemen itu, cek sibling / parent dekat
        if (!match && e.nextElementSibling && isVisible(e.nextElementSibling)) {
          const sib = norm(e.nextElementSibling.innerText);
          if (sib.length <= 40) {
            match =
              type === "rtp"
                ? sib.match(/(\d{1,2}(?:[.,]\d{1,2})?)\s*%/)
                : sib.match(moneyRe);
          }
        }
        if (!match && e.parentElement && e.parentElement.innerText.length <= 80) {
          const par = norm(e.parentElement.innerText);
          const stripped = par.replace(t, "").trim();
          match =
            type === "rtp"
              ? stripped.match(/(\d{1,2}(?:[.,]\d{1,2})?)\s*%/)
              : stripped.match(moneyRe);
        }

        if (match) {
          const val = (type === "rtp" ? match[1] + "%" : match[0]).trim();
          if (type === "rtp") {
            const p = parseFloat(match[1].replace(",", "."));
            if (!Number.isFinite(p) || p <= 0 || p > 100) continue;
          }
          if (/\d/.test(val)) return val;
        }
      }
      return "Belum terdeteksi";
    }

    data.balance = findValue("balance");
    data.bet = findValue("bet");
    data.win = findValue("win");
    data.rtp = findValue("rtp");

    data.balanceNum = parseMoney(data.balance);
    data.betNum = parseMoney(data.bet);

    if (Number.isFinite(data.balanceNum) && !Number.isFinite(startBalance)) {
      startBalance = data.balanceNum;
    }

    // Evaluasi strategi otomatis berdasarkan data asli
    evaluateStrategy();

    if (location.href !== lastUrl) {
      lastUrl = location.href;
      addLog("Perubahan halaman terdeteksi: " + host);
    }
  }

  function evaluateStrategy() {
    const bal = data.balanceNum;
    if (!Number.isFinite(bal)) {
      data.strategySignal = data.crossOriginIframes > 0
        ? "Data saldo berada di iframe lintas domain"
        : "Menunggu deteksi saldo dari halaman";
      data.strategyState = "idle";
      return;
    }

    if (settings.endGameOn && settings.endGameLimit > 0 && bal <= settings.endGameLimit) {
      data.strategySignal = `BATAS SALDO TERCAPAI (${formatRp(bal)})`;
      data.strategyState = "end";
      if (!alerted) {
        alerted = true;
        addLog(`PERINGATAN END GAME: Saldo ${formatRp(bal)} ≤ batas ${formatRp(settings.endGameLimit)}`);
        playBeep();
        try {
          if (Notification?.permission === "granted") {
            new Notification("Hamli Asisten", {
              body: `Saldo mencapai batas minimum: ${formatRp(bal)}`,
            });
          }
        } catch {}
      }
      return;
    } else if (bal > settings.endGameLimit) {
      alerted = false;
    }

    if (Number.isFinite(startBalance) && startBalance > 0) {
      const upTarget = startBalance * (settings.upMult / 100);
      const downTarget = startBalance * (settings.downMult / 100);
      if (bal >= upTarget) {
        data.strategySignal = `Sinyal UP tercapai (≥ ${settings.upMult}% saldo awal)`;
        data.strategyState = "up";
        return;
      }
      if (bal <= downTarget) {
        data.strategySignal = `Sinyal DOWN tercapai (≤ ${settings.downMult}% saldo awal)`;
        data.strategyState = "down";
        return;
      }
    }

    if (Number.isFinite(data.betNum)) {
      if (data.betNum < settings.minBet) {
        data.strategySignal = `Bet (${formatRp(data.betNum)}) di bawah batas minimal`;
        data.strategyState = "down";
        return;
      }
      if (data.betNum > settings.maxBet) {
        data.strategySignal = `Bet (${formatRp(data.betNum)}) melebihi batas maksimal`;
        data.strategyState = "up";
        return;
      }
    }

    data.strategySignal = settings.autoMonitor
      ? "Monitoring aktif • Kondisi normal"
      : "Standby • Saldo terbaca normal";
    data.strategyState = "ok";
  }

  function playBeep() {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.value = 880;
      gain.gain.value = 0.08;
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      setTimeout(() => {
        osc.stop();
        ctx.close();
      }, 280);
    } catch {}
  }

  // --- SVG Ikon & Ilustrasi Cyberpunk ---
  const SVG_HOOD = `
    <svg viewBox="0 0 180 150" class="hood-art" aria-hidden="true">
      <defs>
        <linearGradient id="hGlow" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="#00ff88" stop-opacity=".95"/>
          <stop offset="100%" stop-color="#004d2a" stop-opacity=".2"/>
        </linearGradient>
        <filter id="hBlur"><feGaussianBlur stdDeviation="2.5" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
      </defs>
      <path d="M90 10 L132 42 L148 112 L166 146 L14 146 L32 112 L48 42 Z" fill="#041911" stroke="url(#hGlow)" stroke-width="2.2"/>
      <path d="M90 22 C64 22 52 50 52 84 C52 108 66 122 90 124 C114 122 128 108 128 84 C128 50 116 22 90 22 Z" fill="#020b07" stroke="#00ff88" stroke-width="1.3" opacity=".9"/>
      <path d="M62 84 Q75 76 86 84 Q75 91 62 84 Z" fill="#00ff88" filter="url(#hBlur)"/>
      <path d="M118 84 Q105 76 94 84 Q105 91 118 84 Z" fill="#00ff88" filter="url(#hBlur)"/>
      <path d="M78 108 L90 102 L102 108 L96 116 L84 116 Z" fill="#0b3a25" stroke="#00ff88" stroke-width=".9"/>
      <path d="M32 146 L58 112 L90 132 L122 112 L148 146" fill="none" stroke="#00ff88" stroke-width="1.3" opacity=".55"/>
    </svg>`;

  const SVG_COINS = `
    <svg viewBox="0 0 48 48" class="ico" aria-hidden="true">
      <defs>
        <linearGradient id="cGold" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stop-color="#fff3a1"/><stop offset="45%" stop-color="#f5b800"/><stop offset="100%" stop-color="#9e6300"/>
        </linearGradient>
      </defs>
      <ellipse cx="18" cy="36" rx="11" ry="4.5" fill="url(#cGold)" stroke="#7a4c00" stroke-width="1"/>
      <ellipse cx="18" cy="31" rx="11" ry="4.5" fill="url(#cGold)" stroke="#7a4c00" stroke-width="1"/>
      <ellipse cx="18" cy="26" rx="11" ry="4.5" fill="url(#cGold)" stroke="#7a4c00" stroke-width="1"/>
      <ellipse cx="18" cy="21" rx="11" ry="4.5" fill="#ffe77a" stroke="#9e6300" stroke-width="1"/>
      <ellipse cx="32" cy="38" rx="9" ry="3.8" fill="url(#cGold)" stroke="#7a4c00" stroke-width="1"/>
      <ellipse cx="32" cy="33" rx="9" ry="3.8" fill="url(#cGold)" stroke="#7a4c00" stroke-width="1"/>
      <ellipse cx="32" cy="28" rx="9" ry="3.8" fill="#ffe77a" stroke="#9e6300" stroke-width="1"/>
    </svg>`;

  const SVG_BOT = `
    <svg viewBox="0 0 48 48" class="ico" aria-hidden="true">
      <rect x="22" y="5" width="4" height="7" rx="2" fill="#9fe3c8"/>
      <circle cx="24" cy="5" r="3" fill="#00ff88"/>
      <rect x="9" y="13" width="30" height="24" rx="10" fill="#dff6ff" stroke="#4598b5" stroke-width="1.5"/>
      <rect x="13" y="17" width="22" height="14" rx="6" fill="#05212b"/>
      <circle cx="19" cy="24" r="3" fill="#23e5ff"/>
      <circle cx="29" cy="24" r="3" fill="#23e5ff"/>
      <rect x="5" y="21" width="4" height="9" rx="2" fill="#82c3db"/>
      <rect x="39" y="21" width="4" height="9" rx="2" fill="#82c3db"/>
    </svg>`;

  const SVG_CHART = `
    <svg viewBox="0 0 48 48" class="ico" aria-hidden="true">
      <rect x="8" y="31" width="6" height="10" rx="1" fill="#00cc66"/>
      <rect x="17" y="26" width="6" height="15" rx="1" fill="#00e676"/>
      <rect x="26" y="21" width="6" height="20" rx="1" fill="#00ff88"/>
      <rect x="35" y="16" width="6" height="25" rx="1" fill="#69ff9c"/>
      <path d="M8 26 L22 18 L30 14 L40 7 M40 7 L32 7 M40 7 L40 15" fill="none" stroke="#9dffbd" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`;

  const SVG_FLAG = `
    <svg viewBox="0 0 48 48" class="ico" aria-hidden="true">
      <line x1="12" y1="8" x2="21" y2="42" stroke="#d5e5dc" stroke-width="3" stroke-linecap="round"/>
      <path d="M13 10 Q24 5 35 12 Q38 20 40 24 Q28 19 16 24 Z" fill="#111" stroke="#b9c9c0" stroke-width="1"/>
      <path d="M14 10 L20 8 L22 14 L15 16 Z M26 8 L32 10 L33 16 L27 14 Z M21 15 L27 14 L29 20 L22 21 Z M15 17 L21 16 L22 22 L16 23 Z M33 16 L38 18 L39 23 L34 21 Z" fill="#f3f7f5"/>
    </svg>`;

  // --- CSS Cyberpunk Neon (isolasi di Shadow DOM) ---
  const CSS = `
    :host { all: initial; }
    * { box-sizing: border-box; font-family: "Segoe UI", system-ui, -apple-system, Arial, sans-serif; }
    .splash {
      position: fixed; inset: 0; z-index: 2147483647;
      background: radial-gradient(circle at center, rgba(0,40,22,.9), rgba(0,6,4,.96));
      display: flex; align-items: center; justify-content: center;
      color: #caffdc; backdrop-filter: blur(8px);
    }
    .splash-card {
      width: min(370px, 88vw); padding: 26px 24px; text-align: center;
      background: rgba(3, 18, 12, .94);
      border: 1.5px solid #00ff88;
      border-radius: 14px;
      box-shadow: 0 0 32px rgba(0,255,136,.35), inset 0 0 24px rgba(0,255,136,.08);
    }
    .splash-title { font-size: 19px; font-weight: 800; font-style: italic; letter-spacing: 1.2px; color: #00ff88; text-shadow: 0 0 12px rgba(0,255,136,.7); }
    .splash-sub { margin: 12px 0 18px; color: #9dffbd; font-size: 13px; }
    .bar { height: 8px; background: #0c2c1c; border-radius: 99px; overflow: hidden; border: 1px solid #167a47; }
    .bar-fill { height: 100%; width: 0%; background: linear-gradient(90deg,#00b85c,#00ff88,#9dffbd); transition: width .22s ease; box-shadow: 0 0 10px #00ff88; }
    .pct { margin-top: 10px; font-weight: 700; color: #00ff88; font-size: 14px; }
    .stage { margin-top: 6px; font-size: 11px; color: #7ac99c; }

    /* Main Panel */
    .wrap {
      position: fixed; z-index: 2147483647;
      top: 18px; right: 18px;
      width: min(820px, calc(100vw - 20px));
      color: #e9fff1;
      user-select: none;
    }
    .shell {
      display: grid;
      grid-template-columns: 265px 1fr;
      background: linear-gradient(155deg, rgba(2,22,14,.95), rgba(1,10,7,.96));
      border: 1.5px solid #00ff88;
      border-radius: 14px;
      box-shadow: 0 0 28px rgba(0,255,136,.38), 0 0 60px rgba(0,255,136,.12), inset 0 0 30px rgba(0,255,136,.08);
      backdrop-filter: blur(14px);
      overflow: hidden;
    }
    .wrap.min .left, .wrap.min .body, .wrap.min .drawer { display: none; }
    .wrap.min .shell { grid-template-columns: 1fr; width: 340px; margin-left: auto; }

    /* Left sidebar */
    .left {
      padding: 14px 14px 16px;
      border-right: 1px solid rgba(0,255,136,.32);
      background: radial-gradient(circle at 50% 18%, rgba(0,255,136,.16), transparent 55%), rgba(1,14,9,.75);
      display: flex; flex-direction: column; gap: 10px;
      cursor: move;
    }
    .brand { text-align: center; margin-top: -14px; position: relative; }
    .hood-art { width: 148px; height: 112px; display: block; margin: 0 auto; filter: drop-shadow(0 0 12px rgba(0,255,136,.45)); }
    .brand-h { font-size: 28px; font-weight: 900; font-style: italic; line-height: .9; letter-spacing: 1px; color: #f4fff8; text-shadow: 0 2px 0 #0b5d34, 0 0 14px rgba(0,255,136,.5); }
    .brand-h span { display: block; font-size: 24px; color: #b7ffcf; }
    .brand-sub { margin-top: 4px; font-size: 13.5px; font-weight: 900; font-style: italic; color: #2dff8e; letter-spacing: .8px; text-shadow: 0 0 10px rgba(0,255,136,.7); }
    .brand-tag { margin-top: 2px; font-size: 10px; font-style: italic; color: #a8d9bc; }

    .bal-box {
      display: flex; align-items: center; gap: 10px;
      padding: 10px 12px;
      background: rgba(2,26,15,.85);
      border: 1px solid rgba(0,255,136,.45);
      border-radius: 10px;
      box-shadow: inset 0 0 16px rgba(0,255,136,.08);
    }
    .bal-box .ico { width: 40px; height: 40px; flex-shrink: 0; }
    .bal-label { font-size: 10px; color: #a5e0be; }
    .bal-val { font-size: 17px; font-weight: 800; color: #39ff93; text-shadow: 0 0 10px rgba(0,255,136,.45); line-height: 1.15; word-break: break-word; }

    .scan-row {
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
      padding: 8px 10px;
      background: rgba(2,24,14,.85);
      border: 1px solid rgba(0,255,136,.4);
      border-radius: 10px;
    }
    .scan-lbl { display: flex; align-items: center; gap: 6px; font-size: 10.5px; font-weight: 800; color: #5dff9f; letter-spacing: .3px; }
    .dot { width: 9px; height: 9px; border-radius: 50%; background: #00ff88; box-shadow: 0 0 8px #00ff88; }
    .dot.off { background: #5a6d62; box-shadow: none; }

    .close-menu {
      margin-top: auto; width: 100%;
      padding: 10px 12px;
      display: flex; align-items: center; justify-content: center; gap: 10px;
      background: linear-gradient(180deg, rgba(8,58,34,.92), rgba(2,24,14,.95));
      border: 1.5px solid #00ff88;
      border-radius: 10px;
      color: #eafff2; font-size: 12.5px; font-weight: 700; cursor: pointer;
      box-shadow: 0 0 14px rgba(0,255,136,.25);
    }
    .close-menu:hover { background: linear-gradient(180deg, rgba(12,84,49,.95), rgba(4,34,20,.95)); }

    /* Right column */
    .right { display: flex; flex-direction: column; min-width: 0; }
    .head {
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
      padding: 9px 14px;
      background: linear-gradient(90deg, rgba(6,64,36,.95), rgba(3,28,16,.96));
      border-bottom: 1.5px solid rgba(0,255,136,.5);
      cursor: move;
    }
    .head-title { font-size: 15px; font-weight: 900; font-style: italic; color: #39ff93; letter-spacing: .7px; text-shadow: 0 0 10px rgba(0,255,136,.55); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .head-right { display: flex; align-items: center; gap: 6px; flex-shrink: 0; }
    .ver { font-size: 11px; color: #9de8bd; margin-right: 4px; }
    .win-btn {
      width: 28px; height: 22px;
      background: rgba(2,28,16,.9);
      border: 1px solid #00ff88;
      border-radius: 5px;
      color: #caffdc; font-size: 14px; font-weight: 700; line-height: 1;
      cursor: pointer; display: flex; align-items: center; justify-content: center;
    }
    .win-btn:hover { background: #0c5933; }

    .body { padding: 10px 12px 10px; display: flex; flex-direction: column; gap: 8px; }

    /* Identity strip (new requested items) */
    .id-strip {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 6px;
      padding: 7px 9px;
      background: rgba(3,24,14,.88);
      border: 1px solid rgba(0,255,136,.38);
      border-radius: 9px;
    }
    .id-item { min-width: 0; }
    .id-k { font-size: 9px; text-transform: uppercase; letter-spacing: .5px; color: #71c997; }
    .id-v { font-size: 11px; font-weight: 700; color: #f2fff7; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }

    /* Numbered cards */
    .card {
      display: flex; align-items: center; gap: 10px;
      padding: 9px 12px;
      background: linear-gradient(135deg, rgba(4,30,18,.88), rgba(2,14,9,.9));
      border: 1px solid rgba(0,255,136,.38);
      border-radius: 10px;
      box-shadow: inset 0 0 18px rgba(0,255,136,.06);
    }
    .card .ico { width: 38px; height: 38px; flex-shrink: 0; }
    .card-main { flex: 1; min-width: 0; }
    .card-top { display: flex; align-items: center; gap: 7px; }
    .num {
      width: 20px; height: 20px; border-radius: 50%; flex-shrink: 0;
      background: linear-gradient(180deg,#8dff9c,#00b857);
      color: #032212; font-size: 12px; font-weight: 900;
      display: inline-flex; align-items: center; justify-content: center;
      box-shadow: 0 0 8px rgba(0,255,136,.6);
    }
    .card-title { font-size: 14px; font-weight: 800; color: #f4fff8; }
    .card-desc { font-size: 10.5px; color: #a7d9bc; margin: 1px 0 0 27px; }
    .card-controls { margin: 6px 0 0 27px; display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }

    /* Toggle Switch */
    .toggle {
      position: relative; width: 66px; height: 28px; flex-shrink: 0;
      border-radius: 99px; cursor: pointer;
      border: 1.5px solid #00ff88;
      background: #0d2b1d;
      display: flex; align-items: center;
      padding: 0 6px;
      transition: background .2s ease;
    }
    .toggle.sm { width: 52px; height: 22px; }
    .toggle.on { background: linear-gradient(90deg, #008c45, #00d96b); box-shadow: 0 0 12px rgba(0,255,136,.45); }
    .toggle-txt { font-size: 11px; font-weight: 900; color: #fff; margin-left: 4px; }
    .toggle.sm .toggle-txt { font-size: 9px; margin-left: 2px; }
    .toggle:not(.on) .toggle-txt { margin-left: auto; margin-right: 4px; color: #8cb9a0; }
    .knob {
      position: absolute; top: 2px; left: 2px;
      width: 21px; height: 21px; border-radius: 50%;
      background: linear-gradient(180deg,#ffffff,#c8ffd9);
      box-shadow: 0 0 8px rgba(0,255,136,.7);
      transition: transform .2s ease;
    }
    .toggle.sm .knob { width: 15px; height: 15px; }
    .toggle.on .knob { transform: translateX(38px); }
    .toggle.sm.on .knob { transform: translateX(30px); }

    /* Stepper Bet Line */
    .step-group { display: flex; flex-direction: column; gap: 3px; flex: 1; min-width: 150px; }
    .step-lbl { font-size: 10px; color: #c4f2d6; font-weight: 600; }
    .stepper {
      display: flex; align-items: center; justify-content: space-between;
      background: rgba(1,16,9,.92);
      border: 1px solid rgba(0,255,136,.42);
      border-radius: 7px;
      padding: 2px;
    }
    .step-btn {
      width: 24px; height: 22px; border-radius: 5px;
      border: 1px solid #00ff88;
      background: linear-gradient(180deg,#0c8a47,#044524);
      color: #fff; font-size: 15px; font-weight: 900; line-height: 1;
      cursor: pointer; display: flex; align-items: center; justify-content: center;
    }
    .step-btn:hover { background: #00b85c; }
    .step-val {
      width: 100%; background: transparent; border: 0; color: #f1fff6;
      text-align: center; font-size: 11.5px; font-weight: 700; outline: none;
    }

    /* UP/DOWN Strategy pills */
    .strat-pill {
      display: inline-flex; align-items: center; gap: 6px;
      padding: 5px 10px;
      background: rgba(2,18,10,.9);
      border: 1px solid rgba(0,255,136,.35);
      border-radius: 7px;
      color: #eafff2; font-size: 11px; font-weight: 700;
      cursor: pointer;
    }
    .strat-pill:hover { border-color: #00ff88; }
    .strat-pill.active-up { border-color: #00ff88; box-shadow: 0 0 10px rgba(0,255,136,.45); background: rgba(0,90,45,.55); }
    .strat-pill.active-down { border-color: #ff4d4d; box-shadow: 0 0 10px rgba(255,77,77,.45); background: rgba(90,15,15,.55); }
    .tri-up { color: #2dff8e; font-size: 12px; }
    .tri-down { color: #ff4d4d; font-size: 12px; }

    /* End Game Limit input */
    .limit-wrap {
      display: inline-flex; align-items: center; gap: 6px;
      padding: 3px 8px;
      background: rgba(1,16,9,.92);
      border: 1px solid rgba(0,255,136,.45);
      border-radius: 7px;
      flex: 1; min-width: 165px;
    }
    .limit-wrap span { font-size: 11px; color: #b7eed0; font-weight: 700; }
    .limit-inp {
      flex: 1; min-width: 0; background: transparent; border: 0;
      color: #fff; font-size: 12px; font-weight: 700; outline: none;
    }
    .clr-btn { background: transparent; border: 0; color: #8ec9a8; font-size: 14px; cursor: pointer; padding: 0 2px; }
    .clr-btn:hover { color: #fff; }

    /* Footer bar */
    .footer {
      margin-top: 2px;
      padding: 7px 12px;
      background: rgba(2,24,14,.92);
      border: 1px solid rgba(0,255,136,.35);
      border-radius: 9px;
      display: flex; align-items: center; justify-content: space-between; gap: 8px;
      font-size: 11px; color: #b9e8cc;
    }
    .foot-item { display: inline-flex; align-items: center; gap: 6px; cursor: pointer; }
    .foot-item b { color: #39ff93; }
    .foot-sep { width: 1px; height: 14px; background: rgba(0,255,136,.35); }
    .signal-txt { font-size: 10px; color: #8fd7ae; margin-top: 2px; }
    .signal-txt.end { color: #ff6b6b; font-weight: 700; }
    .signal-txt.up { color: #39ff93; font-weight: 700; }

    /* Collapsible Log & Detail drawer */
    .drawer {
      border-top: 1px solid rgba(0,255,136,.32);
      background: rgba(1,14,9,.96);
      padding: 10px 14px;
      font-size: 11px;
      display: none;
    }
    .drawer.open { display: block; }
    .drawer-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px 12px; margin-bottom: 8px; }
    .d-cell { display: flex; justify-content: space-between; gap: 6px; border-bottom: 1px dashed rgba(0,255,136,.18); padding-bottom: 3px; }
    .d-cell span { color: #7bc99c; }
    .d-cell b { color: #f1fff6; text-align: right; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .log-box {
      max-height: 92px; overflow: auto;
      background: rgba(0,8,5,.8); border: 1px solid rgba(0,255,136,.25); border-radius: 6px;
      padding: 6px 8px; font-family: monospace; font-size: 10px; color: #90cfa9; white-space: pre-wrap;
    }
    .mini-actions { display: flex; gap: 6px; margin-top: 6px; justify-content: flex-end; }
    .mini-btn {
      padding: 4px 10px; font-size: 10px; font-weight: 700; border-radius: 5px;
      background: #083820; border: 1px solid #00ff88; color: #d8ffe6; cursor: pointer;
    }
    .mini-btn:hover { background: #0e5c34; }

    @media (max-width: 720px) {
      .shell { grid-template-columns: 1fr; max-height: 88vh; overflow-y: auto; }
      .left { border-right: 0; border-bottom: 1px solid rgba(0,255,136,.3); }
      .id-strip { grid-template-columns: 1fr; }
      .drawer-grid { grid-template-columns: 1fr 1fr; }
    }
  `;

  // --- Inisialisasi Shadow Host ---
  rootHost = doc.createElement("div");
  rootHost.id = ID;
  shadow = rootHost.attachShadow({ mode: "open" });
  const styleEl = doc.createElement("style");
  styleEl.textContent = CSS;
  shadow.appendChild(styleEl);

  const splash = doc.createElement("div");
  splash.className = "splash";
  splash.innerHTML = `
    <div class="splash-card">
      <div class="splash-title">HAMLI ASISTEN AI SLOT GAMING</div>
      <div class="splash-sub">Memindai halaman aktif secara otomatis...</div>
      <div class="bar"><div class="bar-fill" id="h-bar"></div></div>
      <div class="pct" id="h-pct">0%</div>
      <div class="stage" id="h-stage">Menyiapkan inspeksi</div>
    </div>`;
  shadow.appendChild(splash);
  (doc.body || doc.documentElement).appendChild(rootHost);

  const setProgress = (n, txt) => {
    const b = qs("#h-bar", shadow);
    const p = qs("#h-pct", shadow);
    const s = qs("#h-stage", shadow);
    if (b) b.style.width = n + "%";
    if (p) p.textContent = n + "%";
    if (s) s.textContent = txt;
  };

  // --- Bangun Panel Utama ---
  function buildPanel() {
    splash.remove();
    const wrap = doc.createElement("div");
    wrap.className = "wrap";
    wrap.innerHTML = `
      <div class="shell">
        <aside class="left" id="h-drag-l">
          <div class="brand">
            ${SVG_HOOD}
            <div class="brand-h">HAMLI<span>ASISTEN</span></div>
            <div class="brand-sub">AI SLOT GAMING</div>
            <div class="brand-tag">Play Smarter • Control Better</div>
          </div>

          <div class="bal-box">
            ${SVG_COINS}
            <div style="min-width:0">
              <div class="bal-label">Saldo Terdeteksi</div>
              <div class="bal-val" id="h-bal">Belum terdeteksi</div>
            </div>
          </div>

          <div class="scan-row">
            <div class="scan-lbl"><span class="dot" id="h-scan-dot"></span> AUTO SCAN REALTIME</div>
            <button type="button" class="toggle sm" id="h-tog-scan" aria-label="Toggle Auto Scan">
              <span class="toggle-txt">ON</span><span class="knob"></span>
            </button>
          </div>

          <button type="button" class="close-menu" id="h-close-menu">
            <span>🚪 Tutup Menu</span><span>▾</span>
          </button>
        </aside>

        <section class="right">
          <header class="head" id="h-drag-r">
            <div class="head-title">HAMLI ASISTEN AI SLOT GAMING</div>
            <div class="head-right">
              <span class="ver">v1.0</span>
              <button type="button" class="win-btn" id="h-min" title="Perkecil">−</button>
              <button type="button" class="win-btn" id="h-close" title="Tutup">×</button>
            </div>
          </header>

          <div class="body">
            <!-- Identitas Baru: Nama Situs, Provider, Jenis Game -->
            <div class="id-strip">
              <div class="id-item"><div class="id-k">Nama Situs</div><div class="id-v" id="h-site">—</div></div>
              <div class="id-item"><div class="id-k">Provider</div><div class="id-v" id="h-prov">—</div></div>
              <div class="id-item"><div class="id-k">Jenis Game</div><div class="id-v" id="h-type">—</div></div>
            </div>

            <!-- Kartu 1 -->
            <div class="card">
              ${SVG_BOT}
              <div class="card-main">
                <div class="card-top"><span class="num">1</span><span class="card-title">Auto Play (Monitor)</span></div>
                <div class="card-desc">Analisis sinyal & pemantauan otomatis (tidak klik spin)</div>
              </div>
              <button type="button" class="toggle" id="h-tog-auto" aria-label="Toggle Auto Monitor">
                <span class="toggle-txt">OFF</span><span class="knob"></span>
              </button>
            </div>

            <!-- Kartu 2 -->
            <div class="card">
              ${SVG_COINS}
              <div class="card-main">
                <div class="card-top"><span class="num">2</span><span class="card-title">Bet Line</span></div>
                <div class="card-desc">Atur batas pilihan bet</div>
                <div class="card-controls">
                  <div class="step-group">
                    <span class="step-lbl">Minimal Bet</span>
                    <div class="stepper">
                      <button type="button" class="step-btn" data-step="min" data-dir="-1">−</button>
                      <input type="text" class="step-val" id="h-min-bet" />
                      <button type="button" class="step-btn" data-step="min" data-dir="1">+</button>
                    </div>
                  </div>
                  <div class="step-group">
                    <span class="step-lbl">Maksimal Bet</span>
                    <div class="stepper">
                      <button type="button" class="step-btn" data-step="max" data-dir="-1">−</button>
                      <input type="text" class="step-val" id="h-max-bet" />
                      <button type="button" class="step-btn" data-step="max" data-dir="1">+</button>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <!-- Kartu 3 -->
            <div class="card">
              ${SVG_CHART}
              <div class="card-main">
                <div class="card-top"><span class="num">3</span><span class="card-title">Set Up &amp; Down</span></div>
                <div class="card-desc">Atur strategi kenaikan &amp; penurunan bet (klik untuk ubah %)</div>
                <div class="card-controls">
                  <button type="button" class="strat-pill" id="h-up-pill"><span class="tri-up">▲</span> <span id="h-up-txt">UP : ≥ 100% Saldo</span></button>
                  <button type="button" class="strat-pill" id="h-down-pill"><span class="tri-down">▼</span> <span id="h-down-txt">DOWN : ≤ 50% Saldo</span></button>
                </div>
                <div class="signal-txt" id="h-signal">Menunggu data saldo</div>
              </div>
            </div>

            <!-- Kartu 4 -->
            <div class="card">
              ${SVG_FLAG}
              <div class="card-main">
                <div class="card-top"><span class="num">4</span><span class="card-title">End Game</span></div>
                <div class="card-desc">Peringatan otomatis saat saldo mencapai batas</div>
                <div class="card-controls">
                  <span style="font-size:11px;color:#d6ffe5;font-weight:700">Batas Saldo :</span>
                  <div class="limit-wrap">
                    <span>Rp</span>
                    <input type="text" class="limit-inp" id="h-limit" placeholder="1.000" />
                    <button type="button" class="clr-btn" id="h-clr-limit" title="Hapus batas">×</button>
                  </div>
                </div>
              </div>
              <button type="button" class="toggle" id="h-tog-end" aria-label="Toggle End Game">
                <span class="toggle-txt">ON</span><span class="knob"></span>
              </button>
            </div>

            <!-- Footer -->
            <div class="footer">
              <div class="foot-item" id="h-foot-scan">🔄 <span>Scan &amp; Monitor : <b id="h-foot-state">Aktif</b></span></div>
              <div class="foot-sep"></div>
              <div class="foot-item" id="h-foot-mode">🧠 <span>Mode : <b id="h-foot-mode-val">AI Smart</b></span></div>
              <div class="foot-sep"></div>
              <div class="foot-item" id="h-foot-log">📋 <b>Log &amp; Detail</b></div>
            </div>
          </div>

          <div class="drawer" id="h-drawer">
            <div class="drawer-grid">
              <div class="d-cell"><span>Game</span><b id="d-game">—</b></div>
              <div class="d-cell"><span>Bet</span><b id="d-bet">—</b></div>
              <div class="d-cell"><span>Win</span><b id="d-win">—</b></div>
              <div class="d-cell"><span>RTP</span><b id="d-rtp">—</b></div>
              <div class="d-cell"><span>Elemen</span><b id="d-el">0</b></div>
              <div class="d-cell"><span>Kontrol</span><b id="d-btn">0</b></div>
            </div>
            <div class="log-box" id="h-logs"></div>
            <div class="mini-actions">
              <button type="button" class="mini-btn" id="h-rescan">Pindai Ulang</button>
              <button type="button" class="mini-btn" id="h-reset-start">Reset Saldo Awal</button>
            </div>
          </div>
        </section>
      </div>
    `;
    shadow.appendChild(wrap);

    // Event bindings
    const destroy = () => {
      stopObserver();
      rootHost.remove();
    };
    qs("#h-close", shadow).onclick = destroy;
    qs("#h-close-menu", shadow).onclick = destroy;

    qs("#h-min", shadow).onclick = () => {
      minimized = !minimized;
      wrap.classList.toggle("min", minimized);
      qs("#h-min", shadow).textContent = minimized ? "+" : "−";
    };

    qs("#h-tog-scan", shadow).onclick = () => {
      settings.autoScan = !settings.autoScan;
      saveSettings();
      if (settings.autoScan) {
        startObserver();
        inspect();
        addLog("Auto Scan Realtime diaktifkan.");
      } else {
        stopObserver();
        addLog("Auto Scan Realtime dijeda.");
      }
      render();
    };

    qs("#h-tog-auto", shadow).onclick = () => {
      settings.autoMonitor = !settings.autoMonitor;
      saveSettings();
      addLog(settings.autoMonitor ? "Auto Play (Monitor) diaktifkan." : "Auto Play (Monitor) dimatikan.");
      evaluateStrategy();
      render();
    };

    qs("#h-tog-end", shadow).onclick = () => {
      settings.endGameOn = !settings.endGameOn;
      alerted = false;
      saveSettings();
      addLog(settings.endGameOn ? "End Game alert diaktifkan." : "End Game alert dimatikan.");
      evaluateStrategy();
      render();
    };

    // Bet Line steppers
    shadow.querySelectorAll(".step-btn").forEach((btn) => {
      btn.onclick = () => {
        const type = btn.dataset.step;
        const dir = Number(btn.dataset.dir);
        const step = type === "min" ? 100 : 500;
        if (type === "min") {
          settings.minBet = Math.max(0, settings.minBet + dir * step);
          if (settings.minBet > settings.maxBet) settings.maxBet = settings.minBet;
        } else {
          settings.maxBet = Math.max(settings.minBet, settings.maxBet + dir * step);
        }
        saveSettings();
        evaluateStrategy();
        render();
      };
    });

    qs("#h-min-bet", shadow).onchange = (e) => {
      const v = parseMoney(e.target.value);
      if (Number.isFinite(v) && v >= 0) {
        settings.minBet = Math.round(v);
        if (settings.minBet > settings.maxBet) settings.maxBet = settings.minBet;
        saveSettings();
      }
      evaluateStrategy();
      render();
    };

    qs("#h-max-bet", shadow).onchange = (e) => {
      const v = parseMoney(e.target.value);
      if (Number.isFinite(v) && v >= settings.minBet) {
        settings.maxBet = Math.round(v);
        saveSettings();
      }
      evaluateStrategy();
      render();
    };

    // UP / DOWN strategy threshold editors
    qs("#h-up-pill", shadow).onclick = () => {
      const inp = prompt("Masukkan target UP (% terhadap saldo awal):", String(settings.upMult));
      const v = parseFloat(inp);
      if (Number.isFinite(v) && v > 0) {
        settings.upMult = v;
        saveSettings();
        evaluateStrategy();
        render();
      }
    };
    qs("#h-down-pill", shadow).onclick = () => {
      const inp = prompt("Masukkan target DOWN (% terhadap saldo awal):", String(settings.downMult));
      const v = parseFloat(inp);
      if (Number.isFinite(v) && v > 0) {
        settings.downMult = v;
        saveSettings();
        evaluateStrategy();
        render();
      }
    };

    // End Game limit
    qs("#h-limit", shadow).onchange = (e) => {
      const v = parseMoney(e.target.value);
      settings.endGameLimit = Number.isFinite(v) && v >= 0 ? Math.round(v) : 0;
      alerted = false;
      saveSettings();
      evaluateStrategy();
      render();
    };
    qs("#h-clr-limit", shadow).onclick = () => {
      settings.endGameLimit = 0;
      alerted = false;
      saveSettings();
      evaluateStrategy();
      render();
    };

    // Footer controls
    qs("#h-foot-scan", shadow).onclick = () => qs("#h-tog-scan", shadow).click();
    qs("#h-foot-mode", shadow).onclick = () => {
      settings.mode = settings.mode === "AI Smart" ? "Manual" : "AI Smart";
      saveSettings();
      render();
    };
    qs("#h-foot-log", shadow).onclick = () => {
      showLogs = !showLogs;
      qs("#h-drawer", shadow).classList.toggle("open", showLogs);
    };
    qs("#h-rescan", shadow).onclick = () => {
      inspect();
      addLog("Pemindaian ulang manual selesai.");
      render();
    };
    qs("#h-reset-start", shadow).onclick = () => {
      startBalance = Number.isFinite(data.balanceNum) ? data.balanceNum : NaN;
      alerted = false;
      addLog("Acuan saldo awal di-reset.");
      evaluateStrategy();
      render();
    };

    // Drag & Drop yang akurat (desktop & touch)
    let dragging = false, dx = 0, dy = 0;
    const startDrag = (e) => {
      if (e.target.closest("button,input")) return;
      const rect = wrap.getBoundingClientRect();
      dragging = true;
      dx = e.clientX - rect.left;
      dy = e.clientY - rect.top;
      wrap.style.left = rect.left + "px";
      wrap.style.top = rect.top + "px";
      wrap.style.right = "auto";
      e.currentTarget.setPointerCapture(e.pointerId);
    };
    const moveDrag = (e) => {
      if (!dragging) return;
      const maxX = Math.max(0, window.innerWidth - 100);
      const maxY = Math.max(0, window.innerHeight - 40);
      wrap.style.left = Math.min(maxX, Math.max(0, e.clientX - dx)) + "px";
      wrap.style.top = Math.min(maxY, Math.max(0, e.clientY - dy)) + "px";
    };
    const stopDrag = () => { dragging = false; };

    ["#h-drag-l", "#h-drag-r"].forEach((sel) => {
      const h = qs(sel, shadow);
      h.addEventListener("pointerdown", startDrag);
      h.addEventListener("pointermove", moveDrag);
      h.addEventListener("pointerup", stopDrag);
      h.addEventListener("pointercancel", stopDrag);
    });

    render();
  }

  function setToggle(sel, isOn) {
    const el = qs(sel, shadow);
    if (!el) return;
    el.classList.toggle("on", !!isOn);
    const txt = qs(".toggle-txt", el);
    if (txt) txt.textContent = isOn ? "ON" : "OFF";
  }

  function render() {
    if (!qs("#h-bal", shadow)) return;

    const balDisplay = Number.isFinite(data.balanceNum)
      ? formatRp(data.balanceNum, true)
      : data.balance;
    qs("#h-bal", shadow).textContent = balDisplay;

    // Identitas situs baru
    qs("#h-site", shadow).textContent = data.site;
    qs("#h-site", shadow).title = data.site;
    qs("#h-prov", shadow).textContent =
      data.provider + (data.provider !== "Belum terdeteksi" ? ` (${data.confidence.provider})` : "");
    qs("#h-type", shadow).textContent = data.gameType;

    // Toggle switches
    setToggle("#h-tog-scan", settings.autoScan);
    setToggle("#h-tog-auto", settings.autoMonitor);
    setToggle("#h-tog-end", settings.endGameOn);
    qs("#h-scan-dot", shadow).classList.toggle("off", !settings.autoScan);

    // Bet line inputs (hindari menimpa saat sedang diketik)
    const minEl = qs("#h-min-bet", shadow);
    const maxEl = qs("#h-max-bet", shadow);
    if (shadow.activeElement !== minEl) minEl.value = formatRp(settings.minBet);
    if (shadow.activeElement !== maxEl) maxEl.value = formatRp(settings.maxBet);

    // Strategy pills
    qs("#h-up-txt", shadow).textContent = `UP : ≥ ${settings.upMult}% Saldo`;
    qs("#h-down-txt", shadow).textContent = `DOWN : ≤ ${settings.downMult}% Saldo`;
    qs("#h-up-pill", shadow).classList.toggle("active-up", data.strategyState === "up");
    qs("#h-down-pill", shadow).classList.toggle("active-down", data.strategyState === "down");

    const sig = qs("#h-signal", shadow);
    sig.textContent = data.strategySignal;
    sig.className = "signal-txt " + (data.strategyState === "end" ? "end" : data.strategyState === "up" ? "up" : "");

    // End game limit
    const limEl = qs("#h-limit", shadow);
    if (shadow.activeElement !== limEl) {
      limEl.value = settings.endGameLimit > 0 ? settings.endGameLimit.toLocaleString("id-ID") : "";
    }

    // Footer
    qs("#h-foot-state", shadow).textContent = settings.autoScan ? "Aktif" : "Jeda";
    qs("#h-foot-mode-val", shadow).textContent = settings.mode;

    // Drawer detail & log
    qs("#d-game", shadow).textContent = data.game;
    qs("#d-bet", shadow).textContent = data.bet;
    qs("#d-win", shadow).textContent = data.win;
    qs("#d-rtp", shadow).textContent = data.rtp;
    qs("#d-el", shadow).textContent = String(data.elements);
    qs("#d-btn", shadow).textContent = String(data.buttons);
    qs("#h-logs", shadow).textContent = logs.slice(0, 20).join("\n") || "Belum ada log.";
  }

  // --- Observer otomatis (mengabaikan perubahan dari panel sendiri) ---
  function scheduleScan() {
    if (!settings.autoScan) return;
    clearTimeout(scanTimer);
    scanTimer = setTimeout(() => {
      inspect();
      render();
    }, 900);
  }

  function startObserver() {
    stopObserver();
    if (!doc.body) return;
    observer = new MutationObserver((mutations) => {
      const external = mutations.some((m) => !rootHost.contains(m.target));
      if (external) scheduleScan();
    });
    observer.observe(doc.body, { subtree: true, childList: true, characterData: true });
  }

  function stopObserver() {
    if (observer) {
      observer.disconnect();
      observer = null;
    }
    clearTimeout(scanTimer);
  }

  // --- Start ---
  async function start() {
    const stages = [
      [15, "Memeriksa nama situs & URL aktif"],
      [40, "Mendeteksi provider & jenis game"],
      [65, "Membaca saldo, bet, win, dan RTP"],
      [88, "Menyiapkan strategi & peringatan otomatis"],
      [100, "Selesai"],
    ];
    for (const [n, txt] of stages) {
      if (n === 40 || n === 65) inspect();
      setProgress(n, txt);
      await new Promise((r) => setTimeout(r, 420));
    }
    addLog(`Inspeksi awal selesai: ${data.site} | ${data.provider} | ${data.gameType}`);
    if (data.crossOriginIframes > 0) {
      addLog(`Catatan: ditemukan ${data.crossOriginIframes} iframe lintas domain (tidak bisa dibaca browser).`);
    }
    buildPanel();
    if (settings.autoScan) startObserver();
  }

  start().catch((e) => {
    addLog("Kesalahan inspeksi: " + (e?.message || e));
    buildPanel();
  });
})();
