const {lessons, chars, words} = DATA;
const {groups: sGroups, lex, items: sents} = SENT;
const {topics, items: vocab} = VOCAB;
const C = Object.fromEntries(chars.map(c => [c.c, c]));
const W = Object.fromEntries(words.map(w => [w.id, w]));
const ST = Object.fromEntries(sents.map(s => [s.id, s]));
const V = Object.fromEntries(vocab.map(v => [v.zh, v]));
const DAY = 864e5, INTERVALS = [0, 1, 2, 4, 8, 16, 32, 64];
// words: fewer repeats than school items, and a fast right answer skips a box
const V_INTERVALS = [0, 1, 3, 7, 16, 35, 90], V_KNOWN_BOX = 4, V_ROUND = 5, V_REVIEWS = 8, V_FAST_MS = 2500, V_DAY_MAX = 20, V_BUFFER = 10;
const NEW_PER_SESSION = 5;
const SCHOOL_H = 16, PAST_APP_H = 2, IDLE_MS = 60e3; // hours in class; estimated app hours before the timer existed; idle cutoff
const NEW_SENT_ROUND = 5, NEW_SENT_DAY = 15, MIX_WINDOW = 30, TRIP = new Date(2027, 2, 20);

// ---------- state ----------
const S = Object.assign({srs: {}, xp: 0, streak: 0, last: "", today: "", done: 0, best: 0, ach: {}, crowns: {},
  freeze: 0, chest: "", maxCombo: 0, perfects: 0, mute: false, speedRuns: 0, drawn: 0, drawPerfect: 0, noListenUntil: 0, studySecs: 0, speed: 1},
  JSON.parse(localStorage.getItem("hanzi-kscx01") || "{}"));
// one-time fix: drop items saved by the old bug (marked learned but never tested => due still 0)
if (!S.fixUntested) { for (const k in S.srs) if (S.srs[k].due === 0) delete S.srs[k]; S.fixUntested = 1; localStorage.setItem("hanzi-kscx01", JSON.stringify(S)); }
// merge a backup/other state into S (keeps the better of both, never loses progress)
function mergeState(o) {
  for (const k in o.srs || {}) { const a = S.srs[k], b = o.srs[k]; if (!a || b.box > a.box || (b.box === a.box && b.due > a.due)) S.srs[k] = b; }
  for (const k of ["xp", "best", "maxCombo", "perfects", "speedRuns", "drawn", "drawPerfect", "freeze", "noListenUntil", "studySecs"]) S[k] = Math.max(S[k] || 0, o[k] || 0);
  for (const k of ["ach", "crowns"]) S[k] = Object.assign({}, o[k], S[k]);
  for (const k of ["last", "chest"]) if ((o[k] || "") > (S[k] || "")) S[k] = o[k];
  if (o.last === S.last) S.streak = Math.max(S.streak, o.streak);
  if (o.today === S.today) S.done = Math.max(S.done, o.done);
}
// one-time restore of progress lost by a stale tab overwrite (re-applies itself if a stale tab overwrites again)
if (typeof RESTORE !== "undefined" && !S.restored1) { mergeState(RESTORE); S.restored1 = 1; localStorage.setItem("hanzi-kscx01", JSON.stringify(S)); }
const save = () => localStorage.setItem("hanzi-kscx01", JSON.stringify(S));
// multiple tabs (new tab + app window): adopt changes saved by other tabs so a stale tab never overwrites progress
window.addEventListener("storage", e => {
  if (e.key !== "hanzi-kscx01" || !e.newValue) return;
  const o = JSON.parse(e.newValue);
  if (!o.restored1 || !o.streakPerAnswer) { mergeState(o); S.restored1 = 1; save(); return; } // written by an old, not-refreshed tab: merge, don't trust
  for (const k in S) if (!(k in o)) delete S[k]; Object.assign(S, o);
});
const localDay = date => date.toLocaleDateString("sv");
function dayStr(off = 0) {
  const date = new Date();
  date.setDate(date.getDate() + off);
  return localDay(date);
}
function rollDay() { if (S.today !== dayStr()) { S.today = dayStr(); S.done = 0; save(); } }
function liveStreak() {
  if (S.last === dayStr() || S.last === dayStr(-1)) return S.streak;
  if (S.last === dayStr(-2) && S.freeze > 0) return S.streak;
  return 0;
}
// answer log for later analysis: [unix secs, item key, exercise type, 1 = right / 0 = wrong / 2 = "neviem"], separate key so tab merging stays simple
const LOG_KEY = "hanzi-kscx01-log", LOG_MAX = 30000;
function restoreStreak() {
  const days = new Set();
  if (S.last) days.add(S.last);
  if (S.today && S.done > 0) days.add(S.today);
  try {
    for (const [timestamp] of JSON.parse(localStorage.getItem(LOG_KEY) || "[]")) {
      const date = new Date(timestamp * 1000);
      if (Number.isFinite(timestamp) && Number.isFinite(date.getTime())) days.add(localDay(date));
    }
  } catch {}

  const latestFirst = [...days].sort().reverse();
  let prev = NaN, streak = 0, savedStreak = 0, freezesUsed = 0;
  for (const day of latestFirst) {
    const time = Date.parse(day), gap = (prev - time) / DAY;
    if (streak && gap !== 1) {
      // The old streak already accounts for freezes used before its last day.
      if (gap !== 2 || day < S.last || freezesUsed >= S.freeze) break;
      freezesUsed++;
    }
    if (day === S.last) savedStreak = streak + S.streak;
    streak++;
    prev = time;
  }
  if (latestFirst.length) {
    S.last = latestFirst[0];
    S.streak = Math.max(streak, savedStreak);
    S.freeze -= freezesUsed;
  }
  S.streakPerAnswer = 1;
  save();
}
if (!S.streakPerAnswer) restoreStreak();

function logAnswer(k, type, res) {
  try {
    const L = JSON.parse(localStorage.getItem(LOG_KEY) || "[]");
    L.push([Math.round(Date.now() / 1000), k, type, res]);
    localStorage.setItem(LOG_KEY, JSON.stringify(L.slice(-LOG_MAX)));
  } catch (e) {}
}
function exportProgress() {
  let log = []; try { log = JSON.parse(localStorage.getItem(LOG_KEY) || "[]"); } catch (e) {}
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([JSON.stringify({exported: new Date().toISOString(), state: S, log})], {type: "application/json"}));
  a.download = `hanzi-kscx01-${dayStr()}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function answered(ok, k, type, idk) {
  if (k) logAnswer(k, type, idk ? 2 : ok ? 1 : 0);
  rollDay(); S.done++;
  if (S.last !== S.today) {
    if (S.last === dayStr(-1)) S.streak++;
    else if (S.last === dayStr(-2) && S.freeze > 0) { S.freeze--; S.streak++; toast("❄️", "Zmrazenie série použité", "Séria zachránená!"); }
    else S.streak = 1;
    S.last = S.today;
    if (S.streak % 7 === 0 && S.freeze < 2) { S.freeze++; setTimeout(() => toast("❄️", "Získal si zmrazenie série", "Jeden vynechaný deň ti neodpáli sériu"), 1500); }
    toast("🔥", "Dnešné opakovanie sa započítalo do série");
  }
  save();
}
let goalModal = false;
const known = k => k in S.srs;
const charKnown = c => known("c:" + c);
const isV = k => k[0] === "v";
const dueAll = () => Object.keys(S.srs).filter(k => S.srs[k].due <= Date.now()).sort((a, b) => S.srs[a].due - S.srs[b].due);
const due = () => dueAll().filter(k => !isV(k)); // school items, reviewed only on request
const dueWords = () => dueAll().filter(k => isV(k) && V[k.slice(2)]);
const ivals = k => isV(k) ? V_INTERVALS : INTERVALS;
// step: 0 = guessed (keep box), 1 = knew it, 2 = easy (skip a box)
const nextBox = (k, step) => Math.max(1, Math.min((S.srs[k]?.box || 0) + step, ivals(k).length - 1));
// guessed: new cards come back in 10 min, others at half the interval
const ivalMs = (k, step) => { const b = nextBox(k, step); return step === 0 ? (b <= 1 ? 600e3 : ivals(k)[b] * DAY / 2) : ivals(k)[b] * DAY; };
const fmtIval = ms => { const d = Math.round(ms / DAY); return ms < DAY / 2 ? Math.round(ms / 60e3) + " min" : d <= 1 ? "1 deň" : d < 5 ? d + " dni" : d + " dní"; };
function grade(k, ok, step = 1) {
  const r = S.srs[k] || (S.srs[k] = {box: 0, due: 0});
  const ms = ok ? ivalMs(k, step) : 0;
  r.box = ok ? nextBox(k, step) : 0;
  r.due = Date.now() + (ok ? ms : -1);
  save();
}
const tier = k => !known(k) ? 0 : S.srs[k].box >= 6 ? 4 : S.srs[k].box >= 4 ? 3 : S.srs[k].box >= 2 ? 2 : 1;
const hanzi = s => [...s].filter(ch => C[ch]);
const wordUnlocked = w => hanzi(w.zh).every(charKnown);
function unlockWords() {
  const out = [];
  for (const w of words) if (!known("w:" + w.id) && wordUnlocked(w)) { S.srs["w:" + w.id] = {box: 0, due: 0}; out.push(w); }
  save(); return out;
}
const nextNew = l => {
  const list = chars.filter(c => !charKnown(c.c) && (l == null || c.l === l));
  if (l != null) return list;
  // characters you already met in your sentences come first
  const met = new Set(sents.filter(s => known("s:" + s.id)).flatMap(s => [...s.zh]));
  return [...list.filter(c => met.has(c.c)), ...list.filter(c => !met.has(c.c))];
};
const countKnownSents = () => sents.filter(s => known("s:" + s.id)).length;
// ---------- sentences ----------
function knownTokens() {
  const set = new Set();
  for (const s of sents) if (known("s:" + s.id)) s.t.forEach(t => set.add(t));
  for (const w of words) if (known("w:" + w.id)) set.add(w.zh.replace(/[！？。，…]/g, ""));
  for (const c of chars) if (charKnown(c.c)) set.add(c.c);
  for (const v of vocab) if (known("v:" + v.zh)) set.add(v.zh);
  return set;
}
const newTokens = (s, kn) => [...new Set(s.t)].filter(t => !kn.has(t));
// next sentences, i+1 style: fewest unknown words first, ties broken at random; mostly top-1000 words, mixed with trip and textbook phrases
function nextSents(n, g) {
  const kn = knownTokens(), out = [];
  let pool = sents.filter(s => !known("s:" + s.id) && (!g || s.g === g));
  const kind = Object.fromEntries(sGroups.map(x => [x.id, x.k]));
  for (let i = 0; i < n && pool.length; i++) {
    const want = ["freq", "trip", "freq", "book", "freq"][i % 5];
    // slang stays last; trip topics mix freely, top-1000 and textbook keep their rough order
    const clean = pool.filter(s => s.g !== "x1"), base = clean.length ? clean : pool;
    const match = base.filter(s => kind[s.g] === want);
    const sub = match.length ? match : base;
    const costs = sub.map(s => newTokens(s, kn).length), min = Math.min(...costs), first = costs.indexOf(min);
    const best = pick(sub.filter((_, j) => costs[j] === min && (want === "trip" || j < first + MIX_WINDOW)));
    out.push(best); best.t.forEach(t => kn.add(t));
    pool = pool.filter(s => s !== best);
  }
  return out;
}
const sNewToday = () => S.sDay === dayStr() ? S.sNew || 0 : 0;
const daysToTrip = () => Math.max(0, Math.ceil((TRIP - Date.now()) / DAY));
const sentType = k => {
  const s = ST[k.slice(2)], box = S.srs[k]?.box || 0, n = s.t.length;
  const opts = box <= 1 ? ["s-read", "s-ear", n > 1 ? "s-cloze" : "s-read", n > 2 ? "s-build" : "s-speak"]
    : box <= 3 ? [n > 2 ? "s-build" : "s-read", n > 1 ? "s-cloze" : "s-ear", "s-ear", "s-speak"]
    : [n > 2 ? "s-build-ear" : "s-speak", "s-speak", n > 2 ? "s-build" : "s-ear"];
  return pick(opts);
};
const countKnownChars = () => chars.filter(c => charKnown(c.c)).length;
const countKnownWords = () => words.filter(w => known("w:" + w.id)).length;
// best single character to learn next: unlocks most words
function teaser() {
  const m = {};
  for (const w of words) {
    if (known("w:" + w.id)) continue;
    const miss = [...new Set(hanzi(w.zh).filter(ch => !charKnown(ch)))];
    if (miss.length === 1) (m[miss[0]] = m[miss[0]] || []).push(w);
  }
  const best = Object.entries(m).sort((a, b) => b[1].length - a[1].length)[0];
  return best && {c: C[best[0]], ws: best[1]};
}

// ---------- practical words ----------
const vKnown = v => known("v:" + v.zh);
const countKnownVocab = () => vocab.filter(vKnown).length;
const nextWords = (n, topic) => vocab.filter(v => !vKnown(v) && (!topic || v.g === topic)).slice(0, n);
const vNewToday = () => S.vDay === dayStr() ? S.vNew || 0 : 0;
// new words a day needed to finish V_BUFFER days before the trip; stays the same while today's words are being learned
function vQuota() {
  const left = vocab.length - countKnownVocab() + vNewToday();
  return Math.min(V_DAY_MAX, Math.ceil(left / Math.max(1, daysToTrip() - V_BUFFER)));
}
function countNewWord() {
  if (S.vDay !== dayStr()) { S.vDay = dayStr(); S.vNew = 0; }
  S.vNew++;
  if (S.vNew >= vQuota() && S.vGoal !== S.vDay) { S.vGoal = S.vDay; goalModal = true; }
}
// "I know this": skip learning, check once in 2-4 weeks (spread out so the checks do not pile up on one day)
function markKnown(v, box = V_KNOWN_BOX) {
  S.srs["v:" + v.zh] = {box, due: Date.now() + V_INTERVALS[box] * DAY * (.8 + Math.random())};
  save();
}
// one-time: words already solid from school sentences, characters or Anki words are not taught again
if (!S.vInit) {
  const box = {}, see = (w, k) => { box[w] = Math.max(box[w] || 0, S.srs[k]?.box || 0); };
  for (const s of sents) if (known("s:" + s.id)) s.t.forEach(t => see(t, "s:" + s.id));
  for (const w of words) see(w.zh.replace(/[！？。，…]/g, ""), "w:" + w.id);
  for (const c of chars) see(c.c, "c:" + c.c);
  for (const v of vocab) if (box[v.zh] >= 3 && !vKnown(v)) markKnown(v);
  S.vInit = 1; save();
}
// words that mean nearly the same: never offered against each other
const V_SYN = ["好看 漂亮 帅 可爱", "买单 付款 付", "出租车 打车 滴滴", "走 走路 去 离开 散步", "早饭 早餐", "懂 明白 知道 会", "看不懂 听不懂 不知道", "能 可以 会 行 好", "高兴 开心 快乐 幸福",
  "试 试穿 尝", "看 看看 看见 读 参观", "帮 帮忙 帮助", "元 块 人民币 钱", "小心 注意", "不舒服 疼 生病", "问 请问", "不好意思 对不起 抱歉", "一点 有点 少 一些", "关 关门", "开 开门 打开 营业",
  "车站 站 站台", "拍 拍照 自拍 照片", "丢 找不到", "早上 早 上午", "晚上 晚 今晚 夜景", "商场 市场 商店 超市 便利店 逛街", "洗手间 厕所 女厕 男厕", "进 进来 进去 入住 入口", "出 出去 出来 出口 紧急出口",
  "回来 回去 回家", "过来 来 到", "不 没 别 不要 不用 不是 没有 禁止", "贵姓 名字 叫", "家 家人 父母", "饱 吃饱", "多 很多", "现在 马上 正在 刚 刚才", "电话 打电话 手机 号码", "工作 做", "说 告诉 聊天儿",
  "大号 大", "小号 小", "需要 要 想 必须 应该", "真 真的", "很 非常 太 特别 最 更", "所有 每个 大家", "米饭 炒饭", "面条 面 拉面 炒面 牛肉面", "辣 微辣 中辣 辣椒", "预订 预约 约", "外国人 老外 游客", "网 上网 Wi-Fi 信号 流量",
  "老婆 女朋友", "老公 丈夫 男朋友", "没关系 没事 没问题 不客气", "坐 坐下 座位", "停 等 等一下", "充电 充电器 充电宝 电 电池", "扫码 二维码", "睡觉 休息 起床", "贵 太贵了", "休息 放", "感冒 发烧 咳嗽", "退 退房",
  "火车 高铁", "行李 行李箱", "换 换钱 换乘 换房间", "银行 取款机", "头疼 头晕", "几 多少 多少钱", "几点 什么时候 点", "什么 哪 哪儿 哪里 谁", "还 还有 再 又 也", "和 跟", "前面 对面", "附近 旁边 近", "里面 中间", "偷 小偷", "忘 丢"]
  .map(x => new Set(x.split(" ")));
const glossParts = v => [v.sk, v.en].flatMap(t => t.toLowerCase().split(/[;,]/)).map(t => t.replace(/\(.*?\)|[?!…]/g, "").trim()).filter(Boolean);
const vClash = (a, b) => glossParts(a).some(p => glossParts(b).includes(p)) || V_SYN.some(g => g.has(a.zh) && g.has(b.zh)) || !!synNote(a.zh, b.zh);
function vDistractors(v, n = 3) {
  const pool = shuffle(vocab.filter(x => x !== v && !vClash(v, x))), len = x => Math.abs(x.zh.length - v.zh.length);
  const near = pool.filter(x => x.g === v.g && len(x) <= 1), met = pool.filter(x => vKnown(x) && len(x) <= 1), out = [];
  for (const x of [...near.slice(0, 2), ...met, ...near, ...pool]) { if (out.length >= n) break; if (!out.includes(x) && !out.some(y => vClash(x, y))) out.push(x); }
  return out;
}
const wordType = k => { const b = S.srs[k]?.box || 0; return pick(b <= 1 ? ["v-read", "v-ear", "v-pick"] : b <= 2 ? ["v-ear", "v-pick", "v-read"] : ["v-pick", "v-ear", "v-say"]); };

// ---------- levels ----------
function LV(xp) { let l = 1, need = 80; while (xp >= need) { xp -= need; l++; need = Math.round(need * 1.2); } return {l, x: xp, need}; }
const RANKS = ["Nováčik", "Žiak", "Študent", "Pisár", "Učenec", "Majster štetca", "Mudrc", "Cisársky úradník", "Drak"];
const rank = l => RANKS[Math.min(RANKS.length - 1, Math.floor((l - 1) / 3))];
function gainXP(n, el) {
  const before = LV(S.xp).l;
  S.xp += n; save();
  if (el) floatText("+" + n, el);
  const after = LV(S.xp).l;
  if (after > before) {
    sfx.lvl(); burst(innerWidth / 2, innerHeight / 3, 90);
    toast("⬆️", `Level ${after}!`, rank(after));
  }
}

// ---------- achievements ----------
const ACH = [
  ["v50", "🥢", "Prvých päťdesiat", "50 slov do Číny", () => countKnownVocab() >= 50],
  ["v250", "🍜", "Neumriem od hladu", "250 slov do Číny", () => countKnownVocab() >= 250],
  ["v500", "🚄", "Polovica cesty", "500 slov do Číny", () => countKnownVocab() >= 500],
  ["v750", "🏮", "Skoro domáci", "750 slov do Číny", () => countKnownVocab() >= 750],
  ["v1000", "🐲", "Celá tisícka", "1000 slov do Číny", () => countKnownVocab() >= vocab.length],
  ["first", "🌱", "Prvý znak", "Nauč sa prvý znak", () => countKnownChars() >= 1],
  ["c10", "📜", "Desiatka", "10 znakov", () => countKnownChars() >= 10],
  ["c50", "🖌️", "Päťdesiat", "50 znakov", () => countKnownChars() >= 50],
  ["c100", "🏯", "Stovka", "100 znakov", () => countKnownChars() >= 100],
  ["call", "🐉", "Všetky znaky", `Všetkých ${chars.length} znakov`, () => countKnownChars() >= chars.length],
  ["s10", "🗣️", "Prvé vety", "10 viet", () => countKnownSents() >= 10],
  ["s50", "💬", "Dokážem sa dohovoriť", "50 viet", () => countKnownSents() >= 50],
  ["s150", "🧳", "Pripravený na cestu", "150 viet", () => countKnownSents() >= 150],
  ["sall", "🇨🇳", "Celá kniha viet", `Všetkých ${sents.length} viet`, () => countKnownSents() >= sents.length],
  ["w1", "🔓", "Prvé slovo", "Odomkni slovo z Anki", () => countKnownWords() >= 1],
  ["w50", "📇", "Slovník", "50 slov z Anki", () => countKnownWords() >= 50],
  ["wall", "📚", "Celý deck", `Všetkých ${words.length} slov`, () => countKnownWords() >= words.length],
  ["k10", "🔥", "V ráži", "10 správne za sebou", () => S.maxCombo >= 10],
  ["k25", "☄️", "Nezastaviteľný", "25 správne za sebou", () => S.maxCombo >= 25],
  ["perfect", "💯", "Bez chyby", "Kolo bez jedinej chyby", () => S.perfects >= 1],
  ["s15", "⚡", "Rýchlik", "15 bodov v 60 sekundách", () => S.best >= 15],
  ["s30", "🚀", "Blesk", "30 bodov v 60 sekundách", () => S.best >= 30],
  ["d3", "📅", "3 dni v rade", "Séria 3 dni", () => S.streak >= 3],
  ["d7", "🗓️", "Týždeň", "Séria 7 dní", () => S.streak >= 7],
  ["d30", "🏆", "Mesiac", "Séria 30 dní", () => S.streak >= 30],
  ["crown", "👑", "Prvá korunka", "Zvládni majstrovskú skúšku", () => Object.keys(S.crowns).length >= 1],
  ["crowns", "🤴", "Cisár", "Korunky zo všetkých lekcií", () => lessons.every((_, i) => S.crowns[i])],
  ["gold", "⭐", "Zlatý znak", "Dostaň znak na zlato", () => chars.some(c => tier("c:" + c.c) === 4)],
  ["draw1", "✍️", "Prvý ťah", "Nakresli prvý znak", () => S.drawn >= 1],
  ["draw25", "🖋️", "Pisár", "Nakresli 25 znakov", () => S.drawn >= 25],
  ["draw10p", "🎨", "Kaligraf", "10 znakov nakreslených bez chyby", () => S.drawPerfect >= 10],
  ["night", "🦉", "Nočná sova", "Uč sa po 23:00", () => new Date().getHours() >= 23],
  ["early", "🐓", "Ranné vtáča", "Uč sa pred 7:00", () => new Date().getHours() < 7 && S.done > 0],
];
function checkAch() {
  let d = 0;
  for (const [id, i, t, desc, test] of ACH) if (!S.ach[id] && test()) {
    S.ach[id] = dayStr(); save();
    setTimeout(() => { sfx.ach(); toast(i, "Odznak: " + t, desc); burst(innerWidth / 2, 60, 40); }, 400 + d++ * 900);
  }
}

// ---------- juice: sound, confetti, toasts ----------
let ac;
function tone(f, d = .12, type = "sine", v = .12, when = 0) {
  if (S.mute) return;
  try {
    ac = ac || new (window.AudioContext || window.webkitAudioContext)();
    const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + when;
    o.type = type; o.frequency.value = f;
    g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(.001, t + d);
    o.connect(g).connect(ac.destination); o.start(t); o.stop(t + d + .02);
  } catch {}
}
const sfx = {
  ok: c => { const b = 523 * 2 ** (Math.min(c, 14) / 12); tone(b, .1, "triangle"); tone(b * 1.5, .16, "triangle", .1, .07); },
  bad: () => { tone(180, .18, "square", .05); tone(120, .25, "square", .05, .08); },
  lvl: () => [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, .22, "triangle", .12, i * .08)),
  ach: () => [784, 988, 1319, 1568].forEach((f, i) => tone(f, .25, "sine", .12, i * .07)),
  coin: () => { tone(988, .08, "square", .05); tone(1319, .2, "square", .05, .07); },
  tick: () => tone(880, .04, "sine", .05),
};
const fx = document.getElementById("fx"), ctx = fx.getContext("2d");
let parts = [], raf = 0;
function burst(x, y, n = 40, colors = ["#c8361f", "#c99a2e", "#2f7d4f", "#1d1a16", "#f0b429"]) {
  fx.width = innerWidth; fx.height = innerHeight;
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, s = 3 + Math.random() * 7;
    parts.push({x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 4, r: 3 + Math.random() * 4, c: colors[i % colors.length], life: 60 + Math.random() * 40, rot: Math.random() * 6});
  }
  if (!raf) raf = requestAnimationFrame(stepFx);
}
function stepFx() {
  ctx.clearRect(0, 0, fx.width, fx.height);
  parts = parts.filter(p => p.life-- > 0);
  for (const p of parts) {
    p.x += p.vx; p.y += p.vy; p.vy += .25; p.vx *= .99; p.rot += .2;
    ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot); ctx.globalAlpha = Math.min(1, p.life / 30);
    ctx.fillStyle = p.c; ctx.fillRect(-p.r, -p.r / 2, p.r * 2, p.r); ctx.restore();
  }
  raf = parts.length ? requestAnimationFrame(stepFx) : 0;
}
function burstAt(el, n) { const r = el.getBoundingClientRect(); burst(r.left + r.width / 2, r.top + r.height / 2, n); }
function floatText(t, el) {
  const r = el.getBoundingClientRect(), s = document.createElement("div");
  s.className = "float"; s.textContent = t; s.style.left = r.left + r.width / 2 - 20 + "px"; s.style.top = r.top - 10 + "px";
  document.body.appendChild(s); setTimeout(() => s.remove(), 1000);
}
// ---------- voice practice in ChatGPT (uses the user's own subscription, no API) ----------
const SCENES = [["Voľný rozhovor: zoznámenie, rodina, škola, práca", "free small talk: getting to know each other, family, studies, work"],
  ["Reštaurácia: objednať jedlo, spýtať sa, zaplatiť", "restaurant: you are the waiter, I order food, ask questions and pay"],
  ["Taxík a cesta: kam idem, koľko to stojí", "taxi and directions: you are the driver or a passer-by, I say where I want to go and ask about price and way"],
  ["Hotel: check-in, problém s izbou", "hotel: you are the receptionist, I check in and report a small problem with the room"],
  ["Obchod a trh: ceny, zjednávanie", "shop or market: you are the seller, I ask prices and bargain"],
  ["Dátum a čas: kedy, koľko je hodín, plány", "dates and time: ask me about days, times, birthdays and plans"]];
function weakSents(n = 15) {
  let L = []; try { L = JSON.parse(localStorage.getItem(LOG_KEY) || "[]"); } catch (e) {}
  const bad = {};
  for (const [, k, , r] of L.slice(-1500)) if (k.startsWith("s:") && ST[k.slice(2)]) bad[k] = (bad[k] || 0) + (r === 1 ? -1 : 2);
  return Object.entries(bad).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k]) => ST[k.slice(2)].zh);
}
const weakWords = (n = 20) => Object.keys(S.srs).filter(k => isV(k) && S.srs[k].box <= 1).slice(-n).map(k => k.slice(2));
function callPrompt(scene) {
  const kn = knownTokens(), lexWords = [...new Set([...Object.keys(lex), ...vocab.map(v => v.zh)])].filter(w => kn.has(w));
  const ws = lexWords.length >= 30 ? lexWords : [...new Set(sents.slice(0, 120).flatMap(s => s.t))];
  const weak = [...weakWords(), ...weakSents(5)];
  return `You are my Mandarin speaking partner for a voice conversation. I am a beginner (Slovak, I also understand English) and I travel to China in March 2027.

Situation: ${scene}.

Rules:
- Speak ONLY Mandarin, slowly and clearly, in short sentences (max ~10 characters each), one sentence or question per turn, then wait for me.
- Use ONLY these words I know (plus numbers and particles like 吗 呢 吧 了 的): ${ws.join("、")}
- At most one new word per turn. When you use one, add its meaning in Slovak right after it.
- If I make a mistake, first repeat my sentence correctly in Mandarin, then continue the conversation. Do not lecture.
- If I say "Slovensky" or "English", explain the last thing briefly in that language, then go back to Mandarin.
${weak.length ? `- Try to use these words and sentences, I often get them wrong: ${weak.join("、")}\n` : ""}- When I say "koniec", stop and give me in Slovak: my main mistakes with corrections, and a list of new words (Chinese, pinyin, Slovak).

Start now with a short greeting in Mandarin that fits the situation.`;
}
function callSetup() {
  keyHandler = null;
  $(`<div class="panel"><h2>📞 Hovor s ChatGPT</h2>
    <p class="hint">1. Vyber situáciu, prompt sa skopíruje a otvorí sa ChatGPT.<br>2. Vlož ho do nového chatu a odošli.<br>3. V tom istom chate zapni hlasový režim a rozprávaj. Na konci povedz <b>koniec</b>, dostaneš chyby a nové slová.</p>
    <div class="modes">${SCENES.map(([sk], i) => `<button class="mode" data-i="${i}"><b>${esc(sk)}</b></button>`).join("")}</div>
    <p class="hint" style="margin-top:20px"><button id="back" style="text-decoration:underline;color:var(--muted)">← späť</button></p></div>`);
  document.getElementById("back").onclick = home;
  document.querySelectorAll("[data-i]").forEach(b => b.onclick = async () => {
    const txt = callPrompt(SCENES[+b.dataset.i][1]);
    try { await navigator.clipboard.writeText(txt); toast("📋", "Prompt skopírovaný", "Vlož ho do ChatGPT (Ctrl+V)"); }
    catch (e) { modal(`<textarea style="width:100%;height:300px">${esc(txt)}</textarea>`); return; }
    window.open("https://chatgpt.com/", "_blank");
  });
}
function toast(i, t, sub = "") {
  const d = document.createElement("div");
  d.className = "toast"; d.innerHTML = `<span class="i">${i}</span><div><b>${esc(t)}</b><small>${esc(sub)}</small></div>`;
  toasts.appendChild(d);
  setTimeout(() => { d.classList.add("out"); setTimeout(() => d.remove(), 300); }, 3200);
}
function modal(html, onClose) {
  const m = document.createElement("div");
  m.className = "modal"; m.innerHTML = `<div class="panel pop">${html}<div class="next"><button class="btn red" id="mok">Pokračovať</button></div></div>`;
  document.body.appendChild(m);
  const prev = keyHandler;
  const close = () => { m.remove(); keyHandler = prev; onClose && onClose(); };
  m.querySelector("#mok").onclick = close;
  keyHandler = e => (e.key === " " || e.key === "Enter" || e.key === "Escape") && (e.preventDefault(), close());
}

// ---------- stroke drawing ----------
const canDraw = ch => typeof HanziWriter !== "undefined" && STROKES[ch];
const loader = (ch, onLoad) => onLoad(STROKES[ch]);
function writer(el, ch, o = {}) {
  const size = el.clientWidth || 280;
  return HanziWriter.create(el, ch, Object.assign({width: size, height: size, padding: 10, charDataLoader: loader,
    strokeColor: "#1d1a16", radicalColor: "#c8361f", outlineColor: "#e3dacb", drawingColor: "#c8361f", highlightColor: "#c99a2e",
    drawingWidth: 22, strokeAnimationSpeed: 1.3, delayBetweenStrokes: 180, showHintAfterMisses: 2}, o));
}

// ---------- utils ----------
const $ = h => { app.innerHTML = h; window.scrollTo(0, 0); };
const esc = s => String(s).replace(/[&<>"]/g, m => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"}[m]));
const shuffle = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
const pick = a => a[Math.random() * a.length | 0];
let audio;
const noListen = () => Date.now() < S.noListenUntil;
const fmtDur = secs => { const m = Math.floor(secs / 60), h = Math.floor(m / 60); return (h ? h + " h " : "") + m % 60 + " min"; };
const timeLine = () => `⏱️ Spolu ${fmtDur((SCHOOL_H + PAST_APP_H) * 3600 + S.studySecs)} · ${SCHOOL_H} h v škole · ${PAST_APP_H} h v appke predtým (odhad) · ${fmtDur(S.studySecs)} odvtedy`;
const hhmm = t => new Date(t).toLocaleTimeString("sk", {hour: "2-digit", minute: "2-digit"});
function setNoListen(on) {
  S.noListenUntil = on ? Date.now() + 3600e3 : 0; save();
  toast(on ? "🙉" : "🎧", on ? "Bez počúvania do " + hhmm(S.noListenUntil) : "Počúvanie zapnuté", on ? "Žiadne otázky na počúvanie a zvuk sa neprehrá sám" : "");
}
const SPEEDS = [1, .85, .7];
function play(file, delay = 0, force = false, rate = S.speed || 1) {
  if (!force && noListen()) return;
  setTimeout(() => { try { audio && audio.pause(); audio = new Audio("audio/" + file); audio.playbackRate = Math.min(rate, S.speed || 1); audio.play().catch(() => {}); } catch {} }, delay);
}
const examples = c => words.filter(w => w.zh.includes(c)).sort((a, b) => a.zh.length - b.zh.length).slice(0, 4);
let keyHandler = null;
document.addEventListener("keydown", e => keyHandler && keyHandler(e));
const wordList = ws => `<div class="ex">${ws.map(w => `<button data-a="${w.a}"><span class="zh">${esc(w.zh)}</span><span class="p">${esc(w.py)}</span><span class="e">${esc(w.en)}</span></button>`).join("")}</div>`;
function wirePlays() {
  document.querySelectorAll("[data-a]").forEach(b => b.onclick = () => play(b.dataset.a, 0, true, b.dataset.slow ? .65 : 1));
  document.querySelectorAll("[data-anim]").forEach(b => b.onclick = () => {
    const el = document.getElementById("anim");
    if (el.classList.contains("on")) return;
    el.classList.add("on"); writer(el, b.dataset.anim, {showCharacter: false}).loopCharacterAnimation();
  });
}

// ---------- home ----------
const plSlov = n => n === 1 ? "slovo" : n > 1 && n < 5 ? "slová" : "slov";
const plDni = n => n === 1 ? "deň" : n > 1 && n < 5 ? "dni" : "dní";
const icon = name => `<svg class="icon" aria-hidden="true"><use href="#i-${name}"/></svg>`;
const topicIcons = {
  core:"puzzle", food:"soup", shop:"shopping-bag", move:"train-front", hotel:"bed-double",
  talk:"messages-square", health:"heart-pulse", num:"hash", time:"calendar-days", do:"footprints",
  sight:"mountain-snow", people:"users-round", adj:"smile", link:"link-2"
};
const topicBadge = t => `<span class="badge" data-topic="${t.id}">${icon(topicIcons[t.id])}</span>`;
function home() {
  rollDay(); keyHandler = null;
  const kv = countKnownVocab(), left = vocab.length - kv, dw = dueWords().length, nt = vNewToday(), quota = vQuota();
  const fresh = Math.min(V_ROUND, left, Math.max(0, quota - nt)), dt = daysToTrip();
  const kc = countKnownChars(), kw = countKnownWords(), ks = countKnownSents(), d = due().length;
  const st = liveStreak(), lv = LV(S.xp);
  const atRisk = st > 0 && S.last !== S.today, back = !st && S.last;
  const finish = new Date(Date.now() + Math.max(0, Math.ceil((left - Math.max(0, quota - nt)) / Math.max(1, quota))) * DAY);
  const cta = fresh ? `${fresh} ${fresh === 1 ? "nové" : fresh < 5 ? "nové" : "nových"} ${plSlov(fresh)}` : dw ? `Zopakovať ${Math.min(dw, 15)} ${plSlov(Math.min(dw, 15))}` : left ? "+ 5 slov navyše" : "Všetko hotové ✨";
  const tz = teaser();
  const nextL = chars.find(c => !charKnown(c.c))?.l;
  $(`
  <header>
    <div class="brand"><div class="seal">汉</div><h1>Slová do Číny</h1></div>
    <nav>
      <button data-section="topics">${icon("book-open")} Témy</button>
      <button data-section="practice">${icon("dumbbell")} Tréning</button>
      <button data-section="school">${icon("graduation-cap")} Škola</button>
      <button id="m-col" title="${chars.filter(c => tier('c:' + c.c) === 4).length} zlatých · ${ACH.filter(a => S.ach[a[0]]).length}/${ACH.length} odznakov">${icon("trophy")} Zbierka</button>
    </nav>
    <div class="stats">
      <span title="Na sériu stačí jedno slovo denne">${icon("flame")} ${st}${S.freeze ? ' ❄️' + S.freeze : ""}</span>
      <span>${icon("zap")} ${S.xp} XP</span>
      <button id="nlt" class="${noListen() ? "off" : ""}" title="${noListen() ? "Bez počúvania do " + hhmm(S.noListenUntil) + " – klikni pre zapnutie" : "Teraz nemôžem počúvať (na 1 hodinu)"}">${icon(noListen() ? "headphone-off" : "headphones")}</button>
      <button id="spd" title="Rýchlosť počúvania">${S.speed || 1}×</button>
      <button id="mute" title="Zvukové efekty" aria-pressed="${!S.mute}">${icon(S.mute ? "volume-x" : "volume-2")}</button>
    </div>
  </header>
  <div class="overview">
    <section class="daily">
      <h2>${icon("target")} Dnešný cieľ</h2>
      <div class="goal">${!left ? "Všetkých 1 000 slov" : `<strong>${nt} <span>/</span> ${quota}</strong> nových slov`}</div>
      <div class="bar"><i style="width:${quota && left ? Math.min(100, nt / quota * 100) : 100}%"></i></div>
      <p>${atRisk ? `Stačí jedno slovo a udržíš ${st}-dňovú sériu.` : back ? "Vitaj späť! Začni novú sériu." : fresh ? icon("clock-3") + ` Asi 2 minúty na kolo${dw ? ` · ${Math.min(dw, V_REVIEWS)} na zopakovanie` : ""}` : dw ? "Čas na zopakovanie slov." : "Dnešný cieľ máš splnený!"}</p>
      <button class="btn red" id="go" ${!left && !dw ? "disabled" : ""}>${cta} ${icon("arrow-right")}</button>
    </section>
    <section class="progress panel">
      <div class="metric"><h2>Môj postup</h2><span class="rank">${rank(lv.l)} · ${S.xp} XP</span></div>
      <div class="metric"><b>Slovná zásoba</b><span>${kv} / ${vocab.length} slov</span></div>
      <div class="bar"><i style="width:${kv / vocab.length * 100}%"></i></div>
      <div class="metric"><b>Úroveň ${lv.l}</b><span>${lv.x} / ${lv.need} XP</span></div>
      <div class="bar level"><i style="width:${lv.x / lv.need * 100}%"></i></div>
      <div class="departure" title="${left && finish <= TRIP ? 'Odhad dokončenia ' + finish.toLocaleDateString('sk') : ''}">${icon("plane")} Do Číny <b>${dt} ${plDni(dt)}</b></div>
      <button id="chest" ${S.chest === S.today ? "disabled" : ""}>${icon(S.chest === S.today ? "badge-check" : "gift")} ${S.chest === S.today ? "Odmena vyzdvihnutá" : "Denná truhlica"} ${S.chest === S.today ? "" : icon("chevron-right")}</button>
    </section>
  </div>
  <div class="section-title" id="topics"><h2>Témy <small>${topics.length}</small></h2>
  ${left ? `<button id="sort">${icon("list-checks")} Preskoč, čo už vieš</button>` : ""}</div>
  <div class="sgroups topics">${topics.map(t => {
    const all = vocab.filter(v => v.g === t.id), k = all.filter(vKnown).length;
    return `<button class="sgroup ${k === all.length ? "done" : ""}" data-t="${t.id}">
      ${topicBadge(t)}<div class="gt"><b>${esc(t.t)}</b><small>${k} / ${all.length} slov</small></div>
      ${icon("chevron-right")}<div class="bar"><i style="width:${k / all.length * 100}%"></i></div></button>`;
  }).join("")}</div>

  <h2 class="section-title" id="practice">Tréning</h2>
  <div class="modes">
    <button class="mode" id="m-speed"><b>${icon("zap")} 60 sekúnd</b><span>Správne +1 s, chyba −3 s. Rekord: ${S.best}</span></button>
    <button class="mode" id="v-ear"><b>${icon("headphones")} Počúvanie</b><span>${noListen() ? "🙉 Vypnuté do " + hhmm(S.noListenUntil) : "Počuješ slovo, vyber význam"}</span></button>
    <button class="mode" id="v-say"><b>${icon("mic")} Povedz to</b><span>Vidíš slovensky, povieš po čínsky</span></button>
    <button class="mode" id="m-call"><b>${icon("phone")} Hovor s ChatGPT</b><span>Rozhovor nahlas len s tvojimi slovami (cez tvoje predplatné)</span></button>
  </div>

  <details class="school" id="school" ${S.schoolOpen ? "open" : ""}><summary>📚 Škola: vety a znaky</summary>
  <p class="hint">Nepovinné. ${ks}/${sents.length} viet · ${kc}/${chars.length} znakov · ${kw}/${words.length} slov z Anki</p>
  <p class="center"><button class="btn ghost" id="sgo">Školské kolo</button></p>
  ${tz ? `<button class="tease" id="tease"><span class="zh">${tz.c.c}</span><div><b>Nauč sa ${tz.c.c} a odomkneš ${tz.ws.length} ${plSlov(tz.ws.length)}</b><br><small>${tz.ws.slice(0, 4).map(w => esc(w.zh)).join(" · ")}</small></div></button>` : ""}

  <h3>Vety</h3>
  <div class="sgroups">${sGroups.map(g => {
    const all = sents.filter(s => s.g === g.id), k = all.filter(s => known("s:" + s.id)).length;
    return `<button class="sgroup ${k === all.length ? "done" : ""}" data-g="${g.id}">${S.crowns["s:" + g.id] ? `<span class="crown">👑</span>` : ""}<span class="gi">${g.i}</span><div class="gt"><b>${esc(g.t)}</b><small>${k}/${all.length} viet</small><div class="bar"><i style="width:${k / all.length * 100}%"></i></div></div></button>`;
  }).join("")}</div>

  <h3>Hry</h3>
  <div class="modes">
    <button class="mode" id="m-build"><b>🧩 Skladanie viet</b><span>Slovensky zadanie, ty poskladáš čínsku vetu</span></button>
    <button class="mode" id="m-shadow"><b>🎙️ Tieňovanie</b><span>Vety idú samy, ty opakuješ nahlas</span></button>
    <button class="mode" id="m-words"><b>📇 Slová z Anki</b><span>${kw ? `Kvíz z ${kw} odomknutých slov` : "Kvíz zo všetkých slov"}</span></button>
    <button class="mode" id="m-ear"><b>👂 Počúvanie</b><span>${noListen() ? "🙉 Vypnuté do " + hhmm(S.noListenUntil) : "Počuješ slovo, vyber znaky"}</span></button>
    <button class="mode" id="m-blind"><b>🫥 Naslepo</b><span>Prázdne plátno, žiadny obrys – len ty a štetec</span></button>
    <button class="mode" id="m-draw"><b>✍️ Písanie</b><span>Nakresli znak prstom alebo myšou · ${S.drawn} nakreslených</span></button>
  </div>

  <h3>Znaky podľa lekcií</h3>
  <div class="lessons">${lessons.map((t, i) => {
    const cs = chars.filter(c => c.l === i), k = cs.filter(c => charKnown(c.c)).length;
    return `<button class="lesson ${k === cs.length ? "done" : ""} ${i === nextL ? "cur" : ""}" data-l="${i}">
      ${S.crowns[i] ? `<span class="crown">👑</span>` : ""}
      <div class="n">Lekcia ${i + 1} · ${k}/${cs.length}</div><div class="t">${esc(t)}</div>
      <div class="pv">${cs.slice(0, 8).map(c => c.c).join("")}</div>
      <div class="bar"><i style="width:${k / cs.length * 100}%"></i></div></button>`;
  }).join("")}</div>
  </details>
  <p class="trip center" id="timeTotal" style="margin-top:26px">${timeLine()}</p>
  <p class="hint" style="margin-top:10px"><button id="export" style="text-decoration:underline;color:var(--muted)">📤 exportovať postup a log</button> · <button id="reset" style="text-decoration:underline;color:var(--muted)">vymazať postup</button></p>`);
  go.onclick = () => wordRound({extra: !fresh && !dw});
  document.querySelectorAll("[data-section]").forEach(button => button.onclick = () => {
    const section = document.getElementById(button.dataset.section);
    if (section === school) school.open = true;
    section.scrollIntoView();
  });
  sgo.onclick = smartSession;
  school.ontoggle = () => { S.schoolOpen = school.open; save(); };
  if (left) document.getElementById("sort").onclick = () => sortWords();
  document.querySelectorAll("[data-t]").forEach(b => b.onclick = () => topicView(b.dataset.t));
  const vpool = () => { const k = vocab.filter(vKnown); return shuffle(k.length >= 6 ? k : vocab.slice(0, 30)).slice(0, 12); };
  document.getElementById("v-ear").onclick = () => quiz(vpool().map(v => ({k: "v:" + v.zh, type: "v-ear"})), {free: true, words: true});
  document.getElementById("v-say").onclick = () => quiz(vpool().map(v => ({k: "v:" + v.zh, type: "v-say"})), {free: true, words: true});
  mute.onclick = () => { S.mute = !S.mute; save(); home(); };
  nlt.onclick = () => { setNoListen(!noListen()); home(); };
  spd.onclick = () => { S.speed = SPEEDS[(SPEEDS.indexOf(S.speed || 1) + 1) % SPEEDS.length]; save(); home(); };
  if (window.chest && S.chest !== S.today) chest.onclick = openChest;
  if (tz) tease.onclick = () => learnFlow([tz.c]);
  document.querySelectorAll(".lesson").forEach(b => b.onclick = () => lessonView(+b.dataset.l));
  document.querySelectorAll("[data-g]").forEach(b => b.onclick = () => groupView(b.dataset.g));
  const spool = () => { const k = sents.filter(s => known("s:" + s.id) && s.t.length > 2); return k.length >= 5 ? k : nextSents(10).filter(s => s.t.length > 2); };
  document.getElementById("m-build").onclick = () => quiz(shuffle(spool()).slice(0, 12).map(s => ({k: "s:" + s.id, type: "s-build"})), {free: true});
  document.getElementById("m-shadow").onclick = () => shadow(shuffle(sents.filter(s => known("s:" + s.id))).slice(0, 30));
  document.getElementById("m-speed").onclick = speed;
  const wpool = () => { const k = words.filter(w => known("w:" + w.id)); return k.length >= 6 ? k : words; };
  document.getElementById("m-words").onclick = () => quiz(shuffle(wpool()).slice(0, 15).map(w => ({k: "w:" + w.id, type: pick(["w-en2zh", "w-zh2en"])})), {free: true});
  document.getElementById("m-ear").onclick = () => quiz(shuffle(wpool()).slice(0, 12).map(w => ({k: "w:" + w.id, type: "w-ear"})), {free: true});
  document.getElementById("m-col").onclick = collection;
  document.getElementById("m-call").onclick = callSetup;
  const drawMode = blind => { const k = chars.filter(c => charKnown(c.c)); quiz(shuffle(k.length >= 5 ? k : chars.filter(c => c.l === 0)).slice(0, 10).map(c => ({k: "c:" + c.c, type: "draw", blind})), {free: !k.length}); };
  document.getElementById("m-draw").onclick = () => drawMode(false);
  document.getElementById("m-blind").onclick = () => drawMode(true);
  document.getElementById("export").onclick = exportProgress;
  reset.onclick = () => { if (confirm("Naozaj vymazať celý postup?")) { clearInterval(studyTimer); localStorage.removeItem("hanzi-kscx01"); localStorage.removeItem(LOG_KEY); location.reload(); } };
  keyHandler = e => { if (e.key === "Enter" && e.target === document.body && !go.disabled) go.click(); };
  checkAch();
}

function openChest() {
  const r = Math.random();
  const xp = r < .05 ? 250 : r < .2 ? 100 : r < .55 ? 50 : 25;
  const freeze = r > .97 && S.freeze < 2;
  S.chest = S.today; if (freeze) S.freeze++; save();
  sfx.coin(); burst(innerWidth / 2, innerHeight / 2, xp >= 100 ? 140 : 60);
  modal(`<div class="huge">${xp >= 250 ? "💎" : xp >= 100 ? "💰" : "🪙"}</div><h2>+${xp} XP</h2><p>${xp >= 250 ? "JACKPOT! 🎰" : xp >= 100 ? "Super úlovok!" : "Zajtra je tu ďalšia."}${freeze ? "<br>❄️ Bonus: zmrazenie série!" : ""}</p>`, () => { gainXP(xp); home(); });
}

// ---------- collection ----------
function collection() {
  keyHandler = e => e.key === "Escape" && home();
  const cnt = [0, 0, 0, 0, 0]; chars.forEach(c => cnt[tier("c:" + c.c)]++);
  $(`<div class="top"><button class="x" id="back">←</button><b>Zbierka</b></div>
  <div class="legend">
    <span><i style="border-color:var(--line)"></i>neznáme ${cnt[0]}</span>
    <span><i style="border-color:var(--line);background:var(--card)"></i>nové ${cnt[1]}</span>
    <span><i style="border-color:var(--bronze)"></i>bronz ${cnt[2]}</span>
    <span><i style="border-color:var(--silver)"></i>striebro ${cnt[3]}</span>
    <span><i style="border-color:var(--gold);background:var(--gold-soft)"></i>zlato ${cnt[4]}</span>
  </div>
  <div class="grid">${chars.map(c => { const t = tier("c:" + c.c); return `<button class="cell ${t ? "t" + t : "lock"}" data-c="${c.c}"><span class="zh">${c.c}</span><small>${t ? esc(c.py) : "?"}</small></button>`; }).join("")}</div>
  <h3>Odznaky ${Object.keys(S.ach).length}/${ACH.length}</h3>
  <div class="achs">${ACH.map(([id, i, t, d]) => `<div class="ach ${S.ach[id] ? "" : "off"}"><span class="i">${i}</span><div><b>${t}</b><small>${d}</small></div></div>`).join("")}</div>`);
  back.onclick = home;
  document.querySelectorAll(".cell").forEach(b => b.onclick = () => detail(C[b.dataset.c], collection));
}

// ---------- lesson browser ----------
function lessonView(l) {
  const cs = chars.filter(c => c.l === l), nn = cs.filter(c => !charKnown(c.c));
  keyHandler = e => e.key === "Escape" && home();
  $(`<div class="top"><button class="x" id="back">←</button><b>Lekcia ${l + 1}: ${esc(lessons[l])} ${S.crowns[l] ? "👑" : ""}</b></div>
  <div class="grid">${cs.map(c => { const t = tier("c:" + c.c); return `<button class="cell ${t ? "t" + t : ""}" data-c="${c.c}"><span class="zh">${c.c}</span><small>${esc(c.py)}</small></button>`; }).join("")}</div>
  <div class="next row" style="margin-top:24px">
    ${nn.length ? `<button class="btn red" id="learn">Naučiť sa ${Math.min(nn.length, NEW_PER_SESSION)} nových</button>` : ""}
    <button class="btn ghost" id="drill">Precvičiť lekciu</button>
    <button class="btn ghost" id="lreset" ${cs.some(c => charKnown(c.c)) ? "" : "disabled"}>↺ Resetovať lekciu</button>
    <button class="btn gold" id="boss" ${nn.length ? "disabled" : ""}>👑 Majstrovská skúška</button>
  </div>
  <p class="hint">${nn.length ? `Skúška sa odomkne, keď sa naučíš všetky znaky (ešte ${nn.length}).` : S.crowns[l] ? "Korunku už máš. Skús to znova bez chyby!" : "3 životy. Prejdi všetky znaky lekcie a získaj korunku."}</p>`);
  back.onclick = home;
  document.querySelectorAll(".cell").forEach(b => b.onclick = () => detail(C[b.dataset.c], () => lessonView(l)));
  if (nn.length) learn.onclick = () => learnFlow(nn.slice(0, NEW_PER_SESSION));
  lreset.onclick = () => {
    if (!confirm(`Resetovať lekciu ${l + 1}? Znaky aj slová z nich budú znova nenaučené.`)) return;
    cs.forEach(c => delete S.srs["c:" + c.c]);
    words.forEach(w => { if (!wordUnlocked(w)) delete S.srs["w:" + w.id]; });
    delete S.crowns[l]; save(); lessonView(l);
  };
  drill.onclick = () => quiz(shuffle(cs).slice(0, 15).map(c => ({k: "c:" + c.c, type: charType()})), {free: true});
  boss.onclick = () => quiz(shuffle(cs).map(c => ({k: "c:" + c.c, type: pick(["c2m", "m2c", "c2py", "ear"])})), {boss: l, hearts: 3});
}

function charCard(c) {
  const t = tier("c:" + c.c);
  return `<div class="big pop">${c.c}</div>
  <div class="center"><button class="play" data-a="${c.a}">🔊 prehrať</button> ${canDraw(c.c) ? `<button class="play" data-anim="${c.c}">✍️ poradie ťahov</button>` : ""} ${t ? `<span class="pill">${["", "nové", "🥉 bronz", "🥈 striebro", "🥇 zlato"][t]}</span>` : ""}</div>
  <div class="anim" id="anim"></div>
  <div class="py" style="margin-top:10px">${esc(c.py)}</div>
  <div class="mean">${esc(c.m)}</div>
  <dl class="kv">
    <dt>Skladá sa z</dt><dd class="zh">${esc(c.p)}</dd>
    <dt>Pomôcka</dt><dd>${esc(c.n)}</dd>
  </dl>
  ${examples(c.c).length ? wordList(examples(c.c)) : ""}
  ${charSents(c.c).length ? `<div class="ex">${charSents(c.c).map(s => `<button data-a="${s.a}"><span class="l"><span class="zh">${esc(s.zh)}</span><span class="p">${esc(s.py)}</span></span><span class="e">${esc(s.sk)}${trEn(s)}</span></button>`).join("")}</div>` : ""}`;
}
const charSents = c => sents.filter(s => s.zh.includes(c)).sort((a, b) => a.zh.length - b.zh.length).slice(0, 3);
function detail(c, back) {
  keyHandler = e => { if (e.key === "Escape") back(); if (e.key === "p") play(c.a, 0, true); };
  $(`<div class="top"><button class="x" id="bk">←</button></div><div class="panel">${charCard(c)}</div>`);
  bk.onclick = back; wirePlays(); play(c.a);
}

// ---------- learn new ----------
function learnFlow(list) {
  let i = 0;
  const show = () => {
    const c = list[i];
    $(`<div class="top"><button class="x" id="q">×</button><div class="bar"><i style="width:${i / list.length * 100}%"></i></div><span class="pill">nový ${i + 1}/${list.length}</span></div>
    <p class="hint">Zdroj: ${esc(lessons[c.l])}</p>
    <div class="panel">${charCard(c)}</div>
    <div class="next"><button class="btn red" id="nx">${i + 1 < list.length ? "Ďalší znak →" : "Otestuj ma →"}</button></div>
    <p class="hint">medzerník = ďalej · P = prehrať</p>`);
    wirePlays(); play(c.a);
    q.onclick = home;
    nx.onclick = () => { sfx.tick(); if (++i < list.length) show(); else finishLearn(); };
    keyHandler = e => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); nx.click(); } if (e.key === "p") play(c.a, 0, true); if (e.key === "Escape") home(); };
  };
  const finishLearn = () => {
    // nothing is saved as learned until the test is finished
    const items = list.map(c => ({k: "c:" + c.c, type: "c2m"}));
    for (const c of shuffle(list)) items.push({k: "c:" + c.c, type: pick(["m2c", "c2py", "ear", "draw", "draw"])});
    const fresh = new Set(list.map(c => c.c));
    const ws = words.filter(w => !known("w:" + w.id) && hanzi(w.zh).every(ch => charKnown(ch) || fresh.has(ch)));
    for (const w of ws.slice(0, 5)) items.push({k: "w:" + w.id, type: "w-zh2en"});
    quiz(items, {defer: items.map(x => x.k)});
  };
  show();
}
const itemFor = k => ({k, type: k[0] === "c" ? charType() : k[0] === "s" ? sentType(k) : pick(["w-en2zh", "w-zh2en", "w-ear"])});
function smartSession() {
  const ns = nextSents(NEW_SENT_ROUND);
  const d = due().slice(0, ns.length ? 8 : 20);
  const items = shuffle(d).map(itemFor);
  if (ns.length) return items.length ? quiz(items, {then: () => learnSents(ns)}) : learnSents(ns);
  const nn = nextNew();
  if (d.length < 10 && nn.length) {
    if (!items.length) return learnFlow(nn.slice(0, NEW_PER_SESSION));
    return quiz(items, {then: () => learnFlow(nn.slice(0, NEW_PER_SESSION))});
  }
  if (items.length) quiz(items);
}

// ---------- words: round, learn, sort, browse ----------
// one round: a few new words, then a quick quiz mixing them with words that are due
function wordRound({topic, extra} = {}) {
  const n = topic || extra ? V_ROUND : Math.min(V_ROUND, Math.max(0, vQuota() - vNewToday()));
  const list = nextWords(n, topic);
  const start = fresh => {
    const rev = shuffle(dueWords().slice(0, fresh.length ? V_REVIEWS : 15)).map(k => ({k, type: wordType(k)}));
    const half = Math.ceil(rev.length / 2), asItems = types => shuffle(fresh).map(v => ({k: "v:" + v.zh, type: pick(types)}));
    const items = [...shuffle([...asItems(["v-read", "v-ear"]), ...rev.slice(0, half)]), ...shuffle([...asItems(["v-pick"]), ...rev.slice(half)])];
    if (items.length) quiz(items, {words: true, fresh, topic}); else home();
  };
  if (list.length) learnWords(list, start, topic); else start([]);
}
const wordExample = v => { const s = ST[v.x]; return s ? `<div class="ex"><button data-a="${s.a}"><span class="l"><span class="zh">${esc(s.zh)}</span><span class="p">${esc(s.py)}</span></span><span class="e">${esc(s.sk)}</span></button></div>` : ""; };
const wordParts = v => { const cs = [...v.zh].map(ch => C[ch]); return cs.every(Boolean) ? `<p class="hint">${cs.length > 1 ? cs.map(c => `<span class="zh">${c.c}</span> ${esc(c.m)}`).join(" + ") : esc(cs[0].n)}</p>` : ""; };
function learnWords(list, then, topic) {
  let i = 0;
  const show = () => {
    if (i >= list.length) return then(list);
    const v = list[i], t = topics.find(x => x.id === v.g);
    $(`<div class="top"><button class="x" id="q">×</button><div class="bar"><i style="width:${i / list.length * 100}%"></i></div><span class="pill">${i + 1}/${list.length}</span></div>
    <div class="panel pop">
      <p class="hint">${topicBadge(t)} ${esc(t.t)}</p>
      <div class="${v.zh.length > 2 ? "mid" : "big"} zh">${esc(v.zh)}</div>
      <div class="py">${esc(v.py)}</div>
      <div class="mean">${esc(v.sk)}${trEn(v)}</div>
      <div class="center">${sPlays(v)}</div>
      ${wordParts(v)}${wordExample(v)}
    </div>
    <div class="next row"><button class="btn ghost" id="kn">✓ Toto už viem</button><button class="btn red" id="nx">${i + 1 < list.length ? "Ďalej →" : "Vyskúšaj ma →"}</button></div>
    <p class="hint">medzerník = ďalej · V = už viem · P = prehrať</p>`);
    wirePlays(); play(v.a);
    q.onclick = home;
    nx.onclick = () => { sfx.tick(); i++; show(); };
    kn.onclick = () => {
      sfx.coin(); markKnown(v);
      const sub = nextWords(list.length + 1, topic).find(x => !list.includes(x));
      list.splice(i, 1, ...(sub ? [sub] : [])); show();
    };
    keyHandler = e => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); nx.click(); } if (e.key === "v") kn.click(); if (e.key === "p") play(v.a, 0, true); if (e.key === "s") play(v.a, 0, true, .65); if (e.key === "Escape") home(); };
  };
  show();
}
// tap what you already know, the rest is taught as usual
function sortWords(from = 0) {
  const list = vocab.filter(v => !vKnown(v)).slice(from, from + 24), on = new Set();
  if (!list.length) return home();
  keyHandler = e => e.key === "Escape" && home();
  $(`<div class="top"><button class="x" id="back">←</button><b>Ktoré už vieš?</b></div>
  <p class="hint">Ťukni na slová, ktoré poznáš. Overím ich až o pár týždňov.</p>
  <div class="grid vsort">${list.map((v, j) => `<button class="cell" data-j="${j}" aria-pressed="false"><span class="zh">${esc(v.zh)}</span><small>${esc(v.py)}</small></button>`).join("")}</div>
  <div class="next row"><button class="btn ghost" id="hm">Hotovo</button><button class="btn red" id="nx">Ďalších 24 →</button></div>`);
  document.querySelectorAll(".cell").forEach(b => b.onclick = () => {
    const v = list[+b.dataset.j], now = !on.has(v);
    now ? on.add(v) : on.delete(v);
    b.classList.toggle("t4", now); b.setAttribute("aria-pressed", now);
    b.querySelector("small").textContent = now ? v.sk : v.py; // shows the meaning, so a wrong guess can be taken back
  });
  const commit = () => { on.forEach(v => markKnown(v)); checkAch(); };
  back.onclick = home;
  hm.onclick = () => { commit(); home(); };
  nx.onclick = () => { commit(); sortWords(from + list.length - on.size); };
}
function topicView(id) {
  const t = topics.find(x => x.id === id), all = vocab.filter(v => v.g === id), left = all.filter(v => !vKnown(v)).length;
  keyHandler = e => e.key === "Escape" && home();
  $(`<div class="top"><button class="x" id="back">←</button><b>${topicBadge(t)} ${esc(t.t)}</b><span class="pill" style="margin-left:auto">${all.length - left}/${all.length}</span></div>
  ${left ? `<div class="next row" style="margin:0 0 16px"><button class="btn red" id="learn">Naučiť sa ${Math.min(left, V_ROUND)} z tejto témy</button></div>` : ""}
  <div class="ex slist">${all.map(v => `<button data-a="${v.a}" class="${vKnown(v) ? "kn" : ""}"><span class="st">${vKnown(v) ? "✓" : "○"}</span><span class="zh">${esc(v.zh)}</span><span class="m"><span class="p">${esc(v.py)}</span><span class="e">${esc(v.sk)}${trEn(v)}</span></span></button>`).join("")}</div>`);
  wirePlays(); back.onclick = home;
  if (left) learn.onclick = () => wordRound({topic: id});
}
function renderWord(item) {
  const v = V[item.k.slice(2)];
  if (noListen() && item.type === "v-ear") item.type = "v-read";
  const t = item.type, base = {audio: v.a, v: true, fb: `<span class="zh">${esc(v.zh)}</span> <b style="color:var(--red)">${esc(v.py)}</b> — ${esc(v.sk)}`};
  if (t === "v-say") return {...base, opts: [], speak: true, custom: true,
    q: `<div class="prompt">${esc(v.sk)}${trEn(v)}</div><p class="hint">🗣️ Povedz to nahlas po čínsky</p><p class="center"><button class="btn" id="reveal">Ukáž odpoveď</button></p>`};
  const opts = shuffle([v, ...vDistractors(v)]), toZh = t === "v-pick";
  const q = t === "v-ear" ? bigPlay("Čo to znamená?") : toZh ? `<div class="prompt">${esc(v.sk)}${trEn(v)}</div><p class="hint">Ako sa to povie?</p>`
    : `<div class="${v.zh.length > 2 ? "mid" : "big"} zh">${esc(v.zh)}</div>${(S.srs[item.k]?.box || 0) <= 1 ? `<div class="py">${esc(v.py)}</div>` : ""}<p class="hint">Čo to znamená?</p>`;
  return {...base, autoplay: t === "v-ear", q,
    opts: opts.map(x => ({html: toZh ? `<span class="zh vz">${esc(x.zh)}</span><small class="vp">${esc(x.py)}</small>` : esc(x.sk), ok: x === v}))};
}

// ---------- sentences: learn, browse, shadow ----------
const sSource = s => { const g = sGroups.find(x => x.id === s.g); return `${g.i} ${esc(g.t)}${s.p ? ` · učebnica ${esc(s.p)}` : ""}`; };
const trEn = s => `<span class="en">${esc(s.en)}</span>`;
const tokRow = (s, kn) => `<div class="toks">${s.t.map(t => `<span class="tok ${kn && !kn.has(t) ? "new" : ""}"><b class="zh">${esc(t)}</b><i>${esc(lex[t][0])}</i><small>${esc(lex[t][1])}</small><small class="en">${esc(lex[t][2])}</small></span>`).join("")}</div>`;
const sPlays = s => `<button class="play" data-a="${s.a}">🔊 prehrať</button> <button class="play" data-a="${s.a}" data-slow="1">🐢 pomaly</button>`;
function learnSents(list, back = home) {
  let i = 0;
  const kn = knownTokens();
  const show = () => {
    const s = list[i], fresh = newTokens(s, kn);
    $(`<div class="top"><button class="x" id="q">×</button><div class="bar"><i style="width:${i / list.length * 100}%"></i></div><span class="pill">nová veta ${i + 1}/${list.length}</span></div>
    <p class="hint">Zdroj: ${sSource(s)}</p>
    <div class="panel pop">
      <div class="szh zh">${esc(s.zh)}</div>
      <div class="py spy">${esc(s.py)}</div>
      <div class="mean">${esc(s.sk)}${trEn(s)}</div>
      <div class="center">${sPlays(s)}</div>
      ${tokRow(s, kn)}
      <p class="hint">${fresh.length ? `🆕 Nové slová: ${fresh.map(esc).join(" · ")} · ` : ""}Povedz to nahlas aspoň dvakrát.</p>
    </div>
    <div class="next"><button class="btn red" id="nx">${i + 1 < list.length ? "Ďalšia veta →" : "Otestuj ma →"}</button></div>
    <p class="hint">medzerník = ďalej · P = prehrať · S = pomaly</p>`);
    wirePlays(); play(s.a);
    q.onclick = back;
    nx.onclick = () => { sfx.tick(); s.t.forEach(t => kn.add(t)); if (++i < list.length) show(); else test(); };
    keyHandler = e => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); nx.click(); } if (e.key === "p") play(s.a, 0, true); if (e.key === "s") play(s.a, 0, true, .65); if (e.key === "Escape") back(); };
  };
  const test = () => {
    const first = shuffle(list).map(s => ({k: "s:" + s.id, type: pick(["s-read", "s-ear"])}));
    const second = shuffle(list).map(s => ({k: "s:" + s.id, type: s.t.length > 2 ? "s-build" : s.t.length > 1 ? "s-cloze" : "s-speak"}));
    const items = [...first, ...second];
    quiz(items, {defer: items.map(x => x.k), onCommit: n => { if (S.sDay !== dayStr()) { S.sDay = dayStr(); S.sNew = 0; } S.sNew = (S.sNew || 0) + n; save(); }});
  };
  show();
}
function groupView(g) {
  const grp = sGroups.find(x => x.id === g), all = sents.filter(s => s.g === g), kn = all.filter(s => known("s:" + s.id));
  keyHandler = e => e.key === "Escape" && home();
  const left = all.length - kn.length, crownKey = "s:" + g;
  $(`<div class="top"><button class="x" id="back">←</button><b>${grp.i} ${esc(grp.t)} ${S.crowns[crownKey] ? "👑" : ""}</b><span class="pill" style="margin-left:auto">${kn.length}/${all.length}</span></div>
  <div class="next row" style="margin:0 0 16px">
    ${left ? `<button class="btn red" id="learn">Naučiť sa ${Math.min(left, NEW_SENT_ROUND)} nových</button>` : ""}
    <button class="btn ghost" id="drill" ${kn.length ? "" : "disabled"}>Precvičiť</button>
    <button class="btn ghost" id="shad" ${kn.length ? "" : "disabled"}>🎙️ Tieňovanie</button>
    <button class="btn gold" id="exam" ${kn.length >= 5 ? "" : "disabled"}>📝 Skúška</button>
  </div>
  <p class="hint" style="margin-bottom:12px">${kn.length >= 5 ? `Skúška: 3 životy, ${Math.min(kn.length, 20)} viet z tých, čo už vieš.${left ? " Korunka až za celú sadu." : ""}` : "Skúška sa odomkne po 5 naučených vetách."}</p>
  <div class="ex slist">${all.map(s => `<button data-a="${s.a}" class="${known("s:" + s.id) ? "kn" : ""}"><span class="st">${known("s:" + s.id) ? "✓" : "○"}</span><span class="zh">${esc(s.zh)}</span><span class="m"><span class="p">${esc(s.py)}</span><span class="e">${esc(s.sk)}${s.p ? " · " + esc(s.p) : ""}${trEn(s)}</span></span></button>`).join("")}</div>`);
  wirePlays();
  back.onclick = home;
  if (left) learn.onclick = () => learnSents(nextSents(NEW_SENT_ROUND, g), () => groupView(g));
  drill.onclick = () => quiz(shuffle(kn).slice(0, 15).map(s => ({k: "s:" + s.id, type: sentType("s:" + s.id)})), {free: true});
  shad.onclick = () => shadow(shuffle(kn).slice(0, 30), () => groupView(g));
  const startExam = () => quiz(shuffle(kn).slice(0, 20).map(s => ({k: "s:" + s.id, type: s.t.length > 2 ? pick(["s-build", "s-build", "s-ear", "s-speak"]) : pick(["s-read", "s-ear", "s-speak"])})),
    {boss: crownKey, hearts: 3, bossTitle: grp.t, retry: startExam, noCrown: !!left});
  exam.onclick = startExam;
}
function shadow(list, back = home) {
  if (!list.length) return toast("🎙️", "Najprv sa nauč pár viet", "Tieňovanie ide z viet, ktoré už poznáš");
  if (noListen()) setNoListen(false);
  let i = 0, run = true, timer;
  const stop = () => { run = false; clearTimeout(timer); audio && audio.pause(); back(); };
  const say = (s, then) => {
    audio && audio.pause();
    audio = new Audio("audio/" + s.a); audio.playbackRate = S.speed || 1;
    let fired = false;
    const go = () => { if (fired || !run) return; fired = true; then((audio.duration || 2) * 1000 / audio.playbackRate); };
    audio.onended = go; audio.onerror = go;
    audio.play().catch(go);
  };
  const show = () => {
    if (!run) return;
    if (i >= list.length) { run = false; toast("🎙️", "Hotovo!", list.length + " viet nahlas"); gainXP(list.length * 2); return back(); }
    const s = list[i];
    $(`<div class="top"><button class="x" id="q">×</button><div class="bar"><i style="width:${i / list.length * 100}%"></i></div><span class="pill">${i + 1}/${list.length}</span></div>
    <div class="panel pop"><div class="szh zh">${esc(s.zh)}</div><div class="py spy">${esc(s.py)}</div><div class="mean">${esc(s.sk)}${trEn(s)}</div>
    <p class="hint" id="sh">🔊 Počúvaj…</p></div>
    <div class="next"><button class="btn ghost" id="nx">Preskočiť →</button></div>`);
    q.onclick = stop;
    nx.onclick = () => { clearTimeout(timer); i++; show(); };
    keyHandler = e => { if (e.key === "Escape") stop(); if (e.key === " " || e.key === "Enter") { e.preventDefault(); nx.click(); } };
    const turn = (ms, then) => { const el = document.getElementById("sh"); if (el) el.textContent = "🗣️ Teraz ty – nahlas!"; timer = setTimeout(then, ms + 700); };
    const listen = then => { const el = document.getElementById("sh"); if (el) el.textContent = "🔊 Počúvaj…"; say(s, ms => turn(ms, then)); };
    listen(() => listen(() => { i++; show(); }));
  };
  show();
}
const charType = () => pick(["c2m", "c2m", "m2c", "c2py", "ear", "draw"]);

// ---------- quiz engine ----------
function distractors(item, n = 3) {
  const id = item.k.slice(2);
  if (item.k[0] === "c") {
    const c = C[id], pool = shuffle(chars.filter(x => x.c !== c.c)), same = pool.filter(x => x.l === c.l);
    const field = item.type === "c2py" ? "py" : item.type === "c2m" ? "m" : "c";
    const seen = new Set([c[field]]), out = [];
    for (const x of [...same.slice(0, 2), ...pool]) { if (out.length >= n) break; if (!seen.has(x[field])) { seen.add(x[field]); out.push(x); } }
    return out;
  }
  const w = W[id], pool = shuffle(words.filter(x => x.id !== w.id));
  const close = pool.filter(x => Math.abs(hanzi(x.zh).length - hanzi(w.zh).length) <= 1 && [...x.zh].some(ch => C[ch] && w.zh.includes(ch)));
  const seen = new Set([w.zh, w.en]), out = [];
  for (const x of [...close.slice(0, 2), ...pool]) { if (out.length >= n) break; if (!seen.has(x.zh) && !seen.has(x.en)) { seen.add(x.zh); seen.add(x.en); out.push(x); } }
  return out;
}
const bigPlay = q => `<div class="center" style="margin:40px 0 10px"><button class="play" id="rep" style="font-size:22px;padding:14px 26px">🔊 ešte raz</button></div><p class="hint">${q}</p>
  <p class="center"><button class="play" id="nolisten">🙉 Teraz nemôžem počúvať</button></p>`;
const sFb = s => `<span class="zh">${esc(s.zh)}</span><br><b style="color:var(--red)">${esc(s.py)}</b><br>${esc(s.sk)}${trEn(s)}<br><span class="fbp">${sPlays(s)}</span><br><small>${s.t.map(t => `${esc(t)} ${esc(lex[t][1])} / ${esc(lex[t][2])}`).join(" · ")}</small>`;
function sentDistractors(s, n = 3) {
  const pool = shuffle(sents.filter(x => x.id !== s.id && x.sk !== s.sk));
  const near = pool.filter(x => Math.abs(x.t.length - s.t.length) <= 2);
  const seen = new Set([s.sk]), out = [];
  for (const x of [...near.filter(y => y.g === s.g).slice(0, 2), ...near, ...pool]) { if (out.length >= n) break; if (!seen.has(x.sk)) { seen.add(x.sk); out.push(x); } }
  return out;
}
// ---------- build-sentence near-match evaluation ----------
const B_MONTH = new Set(["一月","二月","三月","四月","五月","六月","七月","八月","九月","十月","十一月","十二月"]);
const B_DAYPART = new Set(["早上","上午","中午","下午","晚上"]);
const B_TIME = new Set(["今天","明天","昨天","今年","明年","现在","星期一","星期二","星期三","星期四","星期五","星期六","星期天",
  "今晚","昨晚","每天","刚才","刚刚","以前","以后","之前","之后","最近","当时", ...B_DAYPART, ...B_MONTH]);
const B_SUBJ = new Set(["我","你","他","她","它","您","我们","你们","他们","她们","咱们","大家","爸爸","妈妈","哥哥","姐姐","弟弟","妹妹",
  "老师","学生","朋友","高文中","王朋","李友","白英爱","小高","老板","父母","家人"]);
const B_SADV_ALT = new Set(["也许","或许","可能","大概","其实","当然","反正","为什么","如果","要是","虽然"]);
const B_SADV_CLOSE = new Set(["本来","原来","最好","好像","似乎","突然","终于"]);
const B_TIME_PHRASES = [["周末"],["这个","周末"],["下","个","星期"],["什么","时候"],["每","天"]];
const B_SUBJ_NOUN = new Set(["小王","天气","情况","生意"]);
const B_TITLE = new Set(["先生","小姐","老师","医生","律师"]);
const B_TADV = new Set(["为什么","可能","也许","或许","大概"]);
const B_FIN = new Set(["吗","呢","吧","啊","呀","啦","嘛"]);
const B_LOC = new Set(["这儿","这里","那儿","那里","哪儿","哪里","北京","上海","中国","香港","美国","欧洲","家","家里","学校","酒店",
  "房间","医院","超市","商店","公司","办公室","饭馆","外滩","机场","火车站","地铁站"]);
const B_CONJ_STOP = new Set(["的","了","在","不","没","很","也","都","是","有","吃","喜欢","给","请","去","来","要","想","能","会","可以","把","被","让"]);
const B_MW = new Set(["个","位","只","本","张","杯","瓶","碗","件","斤","口","条","场","封","具"]);
const B_VOC = new Set(["小姐","先生","老师","师傅","服务员","老板","伙计","老兄","宝贝","各位","爸","妈","爸爸","妈妈","医生","博士","女士","长官","兄弟","朋友","高文中","王朋","李友","白英爱","小高"]);
const B_VOC_NO = new Set(["作为","对于","关于","如果","要是","虽然","因为","除了","不管","给","跟","对","向","离","比"]);
const B_LEAD = new Set(["可是","但是","但","不过","因为","所以","如果","要是","虽然","而且","然后"]);
const B_CL_NO1 = new Set(["如果","要是","若","虽然","因为","不管","除非","即使","就算","当","只要","请问"]);
const B_CL_NO2 = new Set(["都","就","才","却","并且","而且","但是","可是","但","不过","所以","然后","否则","不然","也","还","其中","这","那","它","他","她","他们","她们","它们","还是","或者"]);
const B_CL_DEP = new Set(["也","还","呢","再","先","还是","或者","却","并且","而且","都","就","才","所以","然后","其中"]);
const B_NUM = /^[零一二两三四五六七八九十百]+$/;

// Synonym groups for distractor substitutions: [tokens, noteFn(used, model)]
const SYN_GROUPS = [
  [["但是","可是","但","不过"], (u, m) => `„${u}“ aj „${m}“ znamenajú „ale“ — v tejto vete prirodzenejšie znie „${m}“.`],
  [["这儿","这里"], (u, m) => `„${u}“ aj „${m}“ znamenajú „tu“ (这儿 je skôr pekinské, 这里 neutrálne).`],
  [["那儿","那里"], (u, m) => `„${u}“ aj „${m}“ znamenajú „tam“ (那儿 je skôr pekinské, 那里 neutrálne).`],
  [["哪儿","哪里"], (u, m) => `„${u}“ aj „${m}“ znamenajú „kde“ (哪儿 je skôr pekinské, 哪里 neutrálne).`],
  [["中文","汉语"], (u, m) => `„${u}“ aj „${m}“ znamenajú čínštinu — obe sú v poriadku.`],
  [["洗手间","厕所"], (u, m) => `„${u}“ aj „${m}“ znamenajú toaletu (洗手间 je zdvorilejšie, 厕所 hovorovejšie).`],
  [["可以","能","能够"], (u, m) => `„${u}“ a „${m}“ sú veľmi blízke („môcť“) — v tejto vete sa bežnejšie používa „${m}“.`],
  [["想","想要","要"], (u, m) => `„${u}“ a „${m}“ sú blízke („chcieť“) — tu znie prirodzenejšie „${m}“ (想 je jemnejšie, 要 priamejšie).`],
  [["如果","要是","若"], (u, m) => `„${u}“ aj „${m}“ znamenajú „ak“ — v bežnej reči tu lepšie sedí „${m}“.`],
  [["可能","也许","或许"], (u, m) => `„${u}“ aj „${m}“ znamenajú „možno“ — tu je bežnejšie „${m}“.`],
  [["一定","肯定","绝对"], (u, m) => `„${u}“ aj „${m}“ vyjadrujú istotu („určite“) — prirodzenejšie tu znie „${m}“.`],
  [["觉得","认为"], (u, m) => `„${u}“ aj „${m}“ znamenajú „myslieť si“ (觉得 je hovorovejšie, 认为 formálnejšie).`],
  [["明白","懂","理解"], (u, m) => `„${u}“ aj „${m}“ znamenajú „rozumieť“ — v tejto vete lepšie sedí „${m}“.`],
  [["看见","看到"], (u, m) => `„${u}“ aj „${m}“ znamenajú „uvidieť“ — obe sú bežné.`],
  [["听见","听到"], (u, m) => `„${u}“ aj „${m}“ znamenajú „počuť“ — obe sú bežné.`],
  [["对不起","不好意思","抱歉"], (u, m) => `„${u}“ a „${m}“ sú oboje ospravedlnenia — v tejto situácii lepšie sedí „${m}“.`],
  [["没关系","没事"], (u, m) => `„${u}“ aj „${m}“ znamenajú „to nevadí / to nič“.`],
  [["爸爸","爸","父亲"], (u, m) => `„${u}“ aj „${m}“ znamenajú „otec“ — v tejto vete sa hodí „${m}“.`],
  [["妈妈","妈","母亲"], (u, m) => `„${u}“ aj „${m}“ znamenajú „mama“ — v tejto vete sa hodí „${m}“.`],
  [["老婆","妻子","太太"], (u, m) => `„${u}“ aj „${m}“ znamenajú „manželka“ — tu prirodzenejšie znie „${m}“.`],
  [["孩子","小孩"], (u, m) => `„${u}“ aj „${m}“ znamenajú „dieťa“.`],
  [["女孩","女孩子","姑娘"], (u, m) => `„${u}“ aj „${m}“ znamenajú „dievča“ — v tejto vete je bežnejšie „${m}“.`],
  [["男孩","男孩子"], (u, m) => `„${u}“ aj „${m}“ znamenajú „chlapec“.`],
  [["事","事儿","事情"], (u, m) => `„${u}“ aj „${m}“ znamenajú „vec / záležitosť“.`],
  [["很","非常","真","挺"], (u, m) => `„${u}“ a „${m}“ sú podobné zosilňovače — v tejto vete prirodzenejšie znie „${m}“.`],
  [["高兴","开心"], (u, m) => `„${u}“ aj „${m}“ znamenajú „šťastný / rád“ — v tejto fráze je bežnejšie „${m}“.`],
  [["漂亮","美丽"], (u, m) => `„${u}“ aj „${m}“ znamenajú „krásny“ (漂亮 je hovorovejšie).`],
  [["害怕","怕"], (u, m) => `„${u}“ aj „${m}“ znamenajú „báť sa“.`],
  [["忘","忘记"], (u, m) => `„${u}“ aj „${m}“ znamenajú „zabudnúť“.`],
  [["记得","记住"], (u, m) => `„${u}“ a „${m}“ sú blízke („pamätať si“ vs „zapamätať si“) — tu je presnejšie „${m}“.`],
  [["帮","帮帮","帮助","帮忙"], (u, m) => `„${u}“ aj „${m}“ znamenajú „pomôcť“ — v tejto väzbe lepšie sedí „${m}“.`],
  [["等","等待","等等"], (u, m) => `„${u}“ aj „${m}“ znamenajú „čakať“ — tu znie prirodzenejšie „${m}“.`],
  [["用","使用"], (u, m) => `„${u}“ aj „${m}“ znamenajú „použiť“ (用 je hovorovejšie).`],
  [["办法","方法","方式"], (u, m) => `„${u}“ aj „${m}“ znamenajú „spôsob / riešenie“.`],
  [["或者","或"], (u, m) => `„${u}“ aj „${m}“ znamenajú „alebo“ (或者 je hovorovejšie).`],
  [["怎么","怎样","如何"], (u, m) => `„${u}“ aj „${m}“ znamenajú „ako“ (怎么 je najbežnejšie v hovorenej reči).`],
  [["为什么","为何"], (u, m) => `„${u}“ aj „${m}“ znamenajú „prečo“ (为什么 je hovorové, 为何 knižné).`],
  [["已经","已"], (u, m) => `„${u}“ aj „${m}“ znamenajú „už“ (已经 je hovorovejšie).`],
  [["正在","正"], (u, m) => `„${u}“ aj „${m}“ znamenajú „práve“.`],
  [["刚","刚刚","刚才"], (u, m) => `„${u}“ a „${m}“ sú blízke („práve / pred chvíľou“) — tu lepšie sedí „${m}“.`],
  [["我们","咱们"], (u, m) => `„${u}“ aj „${m}“ znamenajú „my“ (咱们 zahŕňa aj poslucháča).`],
  [["你","您"], (u, m) => `„${u}“ a „${m}“ je rozdiel tykanie/vykanie — tu lepšie sedí „${m}“.`],
  [["谢谢","感谢"], (u, m) => `„${u}“ aj „${m}“ znamenajú „ďakujem“ (谢谢 je bežnejšie).`],
  [["即使","就算"], (u, m) => `„${u}“ aj „${m}“ znamenajú „aj keby“.`],
  [["而且","并且"], (u, m) => `„${u}“ aj „${m}“ znamenajú „a navyše / a tiež“.`],
  [["好像","似乎"], (u, m) => `„${u}“ aj „${m}“ znamenajú „zdá sa“ (好像 je hovorovejšie).`],
  [["快","快点"], (u, m) => `„${u}“ aj „${m}“ znamenajú „rýchlo / ponáhľaj sa“.`],
  [["一点","有点"], (u, m) => `„${u}“ a „${m}“ oboje znamenajú „trochu“, ale v čínštine majú iné použitie — lepšie je „${m}“.`],
  [["一些","些"], (u, m) => `„${u}“ aj „${m}“ znamenajú „niekoľko / nejaké“.`],
  [["以前","之前"], (u, m) => `„${u}“ aj „${m}“ znamenajú „predtým“.`],
  [["以后","之后"], (u, m) => `„${u}“ aj „${m}“ znamenajú „potom“.`],
  [["太好了","太棒了"], (u, m) => `„${u}“ aj „${m}“ znamenajú „super / výborne“.`],
  [["啊","呀","啦","嘛"], (u, m) => `„${u}“ a „${m}“ sú koncové častice na zmäkčenie tónu — tu znie prirodzenejšie „${m}“.`],
  [["哦","喔","噢"], (u, m) => `„${u}“ aj „${m}“ znamenajú „aha / ó“.`],
  [["仍然","还"], (u, m) => `„${u}“ aj „${m}“ znamenajú „stále / ešte“.`],
  [["否则","不然"], (u, m) => `„${u}“ aj „${m}“ znamenajú „inak“ (不然 je hovorovejšie).`],
  [["本来","原来"], (u, m) => `„${u}“ a „${m}“ sú blízke („pôvodne“) — tu lepšie sedí „${m}“.`],
  [["说","讲"], (u, m) => `„${u}“ aj „${m}“ znamenajú „hovoriť / rozprávať“ — tu je bežnejšie „${m}“.`],
];
const SYN_MAP = new Map();
for (const g of SYN_GROUPS) for (const w of g[0]) SYN_MAP.set(w, g);
function synNote(u, m) {
  const g = SYN_MAP.get(u);
  return g && g[0].includes(m) ? g[1](u, m) : null;
}

function splitClauses(s) {
  const parts = s.zh.split(/[，。？！；]/).filter(Boolean);
  if (parts.length <= 1) return [s.t];
  const out = []; let cur = [], acc = "", pi = 0;
  for (const tok of s.t) {
    cur.push(tok); acc += tok;
    if (pi < parts.length && acc === parts[pi]) { out.push(cur); cur = []; acc = ""; pi++; }
  }
  if (cur.length) out.push(cur);
  return pi === parts.length ? out : [s.t];
}

// Index just past the time expression starting at i (i itself if there is none)
function timeEnd(a, i) {
  const start = i;
  for (;;) {
    const p = B_TIME_PHRASES.find(p => p.every((x, k) => a[i + k] === x));
    if (p) i += p.length;
    else if (B_TIME.has(a[i])) i++;
    else break;
  }
  if (i > start && B_NUM.test(a[i] || "") && a[i + 1] === "点") {
    i += 2;
    if (a[i] === "半") i++;
  }
  return i;
}
// Index just past the subject starting at i (i itself if there is none)
function subjEnd(a, i) {
  if (B_SUBJ.has(a[i]) || B_SUBJ_NOUN.has(a[i])) return i + 1;
  return B_TITLE.has(a[i + 1]) && ["王","李","白","高"].includes(a[i]) ? i + 2 : i;
}

function buildVariants(s) {
  const t = s.t, exact = t.join(""), clauses = splitClauses(s), map = new Map();
  const add = (arr, kind, note) => {
    const k = arr.join("");
    if (k !== exact && !map.has(k)) map.set(k, {kind, note});
  };
  const swaps = []; // per clause: time/subject swapped version, or null
  const clauseStarts = new Set();
  for (let off = 0, ci = 0; ci < clauses.length; ci++) { clauseStarts.add(off); off += clauses[ci].length; }

  for (let ci = 0; ci < clauses.length; ci++) {
    const cl = clauses[ci], pre = clauses.slice(0, ci).flat(), post = clauses.slice(ci + 1).flat();
    const off = cl.length > 3 && (B_LEAD.has(cl[0]) || cl[0] === "那" && (subjEnd(cl, 1) > 1 || timeEnd(cl, 1) > 1)) ? 1 : 0;
    const head = cl.slice(0, off), body = cl.slice(off);
    const fin = body.length && B_FIN.has(body[body.length - 1]) ? 1 : 0;
    const tail = fin ? body.slice(-1) : [];

    // 1. Time+ <-> Subject at clause start
    let ti = 0;
    while (ti < body.length && B_TIME.has(body[ti])) ti++;
    const dateStart = ti === 1 && B_MONTH.has(body[0]) && ti < body.length && (B_NUM.test(body[ti]) || body[ti] === "号" || body[ti] === "天");
    const T = "Čas môže v čínštine stáť pred podmetom aj za ním — obe poradia sú správne.";
    const t1 = timeEnd(body, 0), s1 = subjEnd(body, 0);
    const t2 = subjEnd(body, t1), s2 = timeEnd(body, s1);
    let swapped = null;
    if (t1 > 0 && !dateStart && t2 > t1 && t2 < body.length && body[t2] !== "的") {
      swapped = [...head, ...body.slice(t1, t2), ...body.slice(0, t1), ...body.slice(t2)];
    } else if (s1 > 0 && s2 > s1 && s2 < body.length && body[s2] !== "的") {
      const dateAfter = s2 === s1 + 1 && B_MONTH.has(body[s1]) && (B_NUM.test(body[s2]) || body[s2] === "号");
      if (!dateAfter) swapped = [...head, ...body.slice(s1, s2), ...body.slice(0, s1), ...body.slice(s2)];
    }
    if (swapped) add([...pre, ...swapped, ...post], "alt", T);
    if (swapped) {
      // Day before the subject, part of day / clock after it (明天我们晚上…)
      const [time, who, rest] = t1 > 0 ? [body.slice(0, t1), body.slice(t1, t2), body.slice(t2)]
        : [body.slice(s1, s2), body.slice(0, s1), body.slice(s2)];
      for (let k = 1; k < time.length; k++) {
        if (B_DAYPART.has(time[k]) || (B_NUM.test(time[k]) && time[k + 1] === "点")) {
          add([...pre, ...head, ...time.slice(0, k), ...who, ...time.slice(k), ...rest, ...post], "alt", T);
        }
      }
    }
    swaps.push(swapped);

    // 1b. Time <-> 为什么 / 可能 …, with or without a subject in front
    const subj = body.slice(0, s1), adv = body[s1], a2 = timeEnd(body, s1 + 1);
    if (B_TADV.has(adv) && a2 > s1 + 1 && a2 < body.length) {
      const time = body.slice(s1 + 1, a2), rest = body.slice(a2);
      add([...pre, ...head, ...subj, ...time, adv, ...rest, ...post], "alt", "Aj toto poradie je v čínštine prirodzené.");
      if (s1) add([...pre, ...head, ...time, ...subj, adv, ...rest, ...post], "alt", T);
    } else if (s2 > s1 && B_TADV.has(body[s2]) && s2 + 1 < body.length) {
      add([...pre, ...head, ...subj, body[s2], ...body.slice(s1, s2), ...body.slice(s2 + 1), ...post], "alt", "Aj toto poradie je v čínštine prirodzené.");
    }

    // 2. Big-to-small clock/time order reversed (e.g. 晚上七点 -> 七点晚上, 星期四几点 -> 几点星期四)
    if (ti > 0 && !dateStart && ti < body.length && body.includes("点") && !body.some(x => B_SUBJ.has(x))) {
      add([...pre, ...head, ...body.slice(ti, body.length - fin), ...body.slice(0, ti), ...tail, ...post], "close",
        "V čínštine ide čas od najväčšej jednotky po najmenšiu (napr. najprv časť dňa, až potom hodina).");
    }

    // 3. Time adverbial placed at end of clause (Slovak word order)
    const isDateOrClock = body.includes("号") || body.includes("星期几") || (body.includes("点") && !body.some(x => B_SUBJ.has(x)));
    if (!isDateOrClock && !dateStart) {
      if (ti > 0 && ti < body.length && body[ti] !== "是" && body[ti] !== "的" && body.length - ti - fin >= 2) {
        add([...pre, ...head, ...body.slice(ti, body.length - fin), ...body.slice(0, ti), ...tail, ...post], "close",
          "Časové výrazy patria v čínštine na začiatok vety (pred alebo hneď za podmet), nie na koniec.");
      }
      if (body.length >= 3 && B_SUBJ.has(body[0])) {
        let tj = 1;
        while (tj < body.length && B_TIME.has(body[tj])) tj++;
        const dateAfter = tj === 2 && B_MONTH.has(body[1]) && tj < body.length && (B_NUM.test(body[tj]) || body[tj] === "号");
        if (tj > 1 && !dateAfter && tj < body.length && body[tj] !== "是" && body[tj] !== "的" && body.length - tj - fin >= 1) {
          add([...pre, ...head, body[0], ...body.slice(tj, body.length - fin), ...body.slice(1, tj), ...tail, ...post], "close",
            "Časové výrazy patria v čínštine na začiatok vety (pred alebo hneď za podmet), nie na koniec.");
        }
      }
    }

    // 4. Sentential adverb / conjunction <-> Subject
    if (body.length >= 3) {
      const a0 = B_SADV_ALT.has(body[0]) ? "alt" : B_SADV_CLOSE.has(body[0]) ? "close" : null;
      const a1 = B_SADV_ALT.has(body[1]) ? "alt" : B_SADV_CLOSE.has(body[1]) ? "close" : null;
      if (a0 && B_SUBJ.has(body[1])) {
        add([...pre, ...head, body[1], body[0], ...body.slice(2), ...post], a0,
          a0 === "alt" ? "Aj toto poradie je v čínštine prirodzené." : `Slovo „${body[0]}“ sa v tejto vete lepšie hodí pred podmet.`);
      } else if (B_SUBJ.has(body[0]) && a1) {
        add([...pre, ...head, body[1], body[0], ...body.slice(2), ...post], a1,
          a1 === "alt" ? "Aj toto poradie je v čínštine prirodzené." : `Slovo „${body[1]}“ znie prirodzenejšie za podmetom.`);
      }
    }

    // 5. 可以 [X] 吗 <-> [X] 可以 吗
    if (body.length >= 3 && body[body.length - 1] === "吗") {
      const ki = body.indexOf("可以");
      if (ki >= 0 && ki <= 1 && ki < body.length - 2 && (ki === 0 || B_SUBJ.has(body[0]) || B_LOC.has(body[0]))) {
        add([...pre, ...head, ...body.slice(0, ki), ...body.slice(ki + 1, -1), "可以", "吗", ...post], "alt",
          "Obe podoby otázky s 可以…吗 sú v bežnej čínštine prirodzené.");
      } else if (ki === body.length - 2 && ki >= 1) {
        add([...pre, ...head, "可以", ...body.slice(0, ki), "吗", ...post], "alt",
          "Obe podoby otázky s 可以…吗 sú v bežnej čínštine prirodzené.");
        if (B_SUBJ.has(body[0]) && ki >= 2) {
          add([...pre, ...head, body[0], "可以", ...body.slice(1, ki), "吗", ...post], "alt",
            "Obe podoby otázky s 可以…吗 sú v bežnej čínštine prirodzené.");
        }
      }
    }

    // 6. 在 + LOC + verb <-> verb + 在 + LOC, and 住 在 X <-> 在 X 住
    for (let zi = 0; zi < body.length; zi++) {
      if (body[zi] === "在" && zi + 2 < body.length && B_LOC.has(body[zi + 1])) {
        const vp = body.slice(zi + 2, body.length - fin);
        if (vp.length) add([...pre, ...head, ...body.slice(0, zi), ...vp, "在", body[zi + 1], ...tail, ...post], "close",
          "Miesto s 在 patrí v čínštine zvyčajne pred sloveso (在 + miesto + dej), nie až na koniec.");
      }
      if (body[zi] === "住" && zi + 2 < body.length && body[zi + 1] === "在") {
        const lp = body.slice(zi + 2, body.length - fin);
        if (lp.length) add([...pre, ...head, ...body.slice(0, zi), "在", ...lp, "住", ...tail, ...post], "alt",
          "Pri slovese 住 (bývať) sú v čínštine bežné obe poradia (住在… aj 在…住).");
      }
    }
  }

  // Time/subject swapped in every clause that allows it
  if (swaps.filter(Boolean).length > 1) {
    add(swaps.flatMap((x, ci) => x || clauses[ci]), "alt", "Čas môže v čínštine stáť pred podmetom aj za ním — obe poradia sú správne.");
  }

  // 7. Sentence-level …，可以吗？ <-> 可以…吗？ (handles comma before 可以吗)
  if (t.length >= 3 && t[t.length - 2] === "可以" && t[t.length - 1] === "吗") {
    add(["可以", ...t.slice(0, -2), "吗"], "alt", "Obe podoby otázky s 可以…吗 sú v bežnej čínštine prirodzené.");
    if (B_SUBJ.has(t[0]) && t.length >= 4) {
      add([t[0], "可以", ...t.slice(1, -2), "吗"], "alt", "Obe podoby otázky s 可以…吗 sú v bežnej čínštine prirodzené.");
    }
  }

  // 8. Polite 请 / 请问 placement
  if (t[0] === "请" || t[0] === "请问") {
    const fin = B_FIN.has(t[t.length - 1]) ? 1 : 0;
    add([...t.slice(1, t.length - fin), t[0], ...(fin ? t.slice(-1) : [])], "close",
      `Zdvorilostné „${t[0]}“ patrí v čínštine na začiatok vety.`);
    if (t[0] === "请" && t.length >= 3 && B_SUBJ.has(t[1])) {
      add([t[1], "请", ...t.slice(2)], "close", "Zdvorilostné „请“ patrí v čínštine hneď na začiatok vety.");
    }
  }

  // 8. Vocative at start -> end
  if (clauses.length >= 2 && clauses[0].length <= 2 && clauses[0].some(x => B_VOC.has(x)) && !B_VOC_NO.has(clauses[0][0])) {
    add([...clauses.slice(1).flat(), ...clauses[0]], "close",
      "Oslovenie sa v čínštine zvyčajne dáva na začiatok vety.");
  }

  // 9. Symmetric 和 / 还是 / 或者
  for (let idx = 1; idx < t.length - 1; idx++) {
    const tok = t[idx];
    if (tok !== "和" && tok !== "还是" && tok !== "或者") continue;
    const L = t[idx - 1], R = t[idx + 1];
    const inEnum = tok === "和" && s.zh.includes("、");
    const mwBefore = idx >= 2 && B_MW.has(t[idx - 2]);
    const afterComma = clauseStarts.has(idx);
    const bad1 = inEnum || mwBefore || L === R || B_CONJ_STOP.has(L) || B_CONJ_STOP.has(R)
      || (idx + 2 < t.length && t[idx + 2] === L) || (idx >= 2 && t[idx - 2] === R) || (idx >= 2 && t[idx - 2] === "的")
      || (tok === "和" && idx + 2 < t.length && B_SUBJ.has(R) && B_SUBJ.has(t[idx + 2]))
      || (afterComma && idx + 1 < t.length - 1);
    if (!bad1) {
      add([...t.slice(0, idx - 1), R, tok, L, ...t.slice(idx + 2)], "alt",
        `Poradie okolo spojky „${tok}“ je rovnocenné — obe verzie sú správne.`);
    }
    if (tok === "还是" || tok === "或者") {
      const maxk = Math.min(idx, t.length - idx - 1, 4);
      for (let k = 2; k <= maxk; k++) {
        const Lp = t.slice(idx - k, idx), Rp = t.slice(idx + 1, idx + 1 + k);
        const full = idx === k && idx + 1 + k === t.length;
        if (Lp.join("") !== Rp.join("") && (Lp[0] === Rp[0] || Lp[k - 1] === Rp[k - 1] || full)) {
          add([...t.slice(0, idx - k), ...Rp, tok, ...Lp, ...t.slice(idx + 1 + k)], "alt",
            `Poradie okolo spojky „${tok}“ je rovnocenné — obe verzie sú správne.`);
        }
      }
    }
  }

  // 10. Safe swap of two independent clauses
  if (clauses.length === 2 && clauses[0].length >= 3 && clauses[1].length >= 3) {
    const [c1, c2] = clauses;
    if (!B_CL_NO1.has(c1[0]) && !B_CL_NO2.has(c2[0]) && ![...c1, ...c2].some(x => B_CL_DEP.has(x))) {
      add([...c2, ...c1], "close", "Poradie týchto dvoch častí vety sa dá prehodiť, vzorová veta však znie prirodzenejšie.");
    }
  }

  // Fallback to explicit s.alt from data
  if (s.alt && s.alt !== exact && !map.has(s.alt)) {
    map.set(s.alt, {kind: "alt", note: "Aj toto poradie je v čínštine v poriadku."});
  }
  return map;
}

function checkBuild(s, picked) {
  const exact = s.t.join("");
  if (picked.join("") === exact) return {ok: true};

  // Compare token multisets to detect up to 1 synonym substitution (from distractors)
  const cnt = {};
  for (const x of s.t) cnt[x] = (cnt[x] || 0) + 1;
  const extraU = [];
  for (const x of picked) { if (cnt[x] > 0) cnt[x]--; else extraU.push(x); }
  const missM = [];
  for (const x in cnt) for (let i = 0; i < cnt[x]; i++) missM.push(x);

  let candidates = [{arr: picked, syn: null}];
  if (extraU.length === 1 && missM.length === 1) {
    const note = synNote(extraU[0], missM[0]);
    if (!note) return {ok: false};
    candidates = [];
    for (let i = 0; i < picked.length; i++) {
      if (picked[i] === extraU[0]) {
        const copy = [...picked]; copy[i] = missM[0];
        candidates.push({arr: copy, syn: note});
      }
    }
  } else if (extraU.length || missM.length) {
    return {ok: false};
  }

  let variants = null;
  for (const c of candidates) {
    const joined = c.arr.join("");
    if (joined === exact) return {ok: true, near: true, kind: "close", note: c.syn};
    variants = variants || buildVariants(s);
    const v = variants.get(joined);
    if (v) return {ok: true, near: true, kind: c.syn ? "close" : v.kind, note: c.syn ? `${c.syn} ${v.note}` : v.note};
  }
  return {ok: false};
}

function renderSent(item) {
  const s = ST[item.k.slice(2)];
  if (noListen() && item.type === "s-ear") item.type = "s-read";
  if (noListen() && item.type === "s-build-ear") item.type = "s-build";
  const t = item.type, base = {audio: s.a, fb: sFb(s), s: true};
  if (t === "s-read" || t === "s-ear") {
    const opts = shuffle([s, ...sentDistractors(s)]);
    return {...base, autoplay: t === "s-ear",
      q: t === "s-ear" ? bigPlay("Čo tá veta znamená?") : `<div class="szh zh">${esc(s.zh)}</div><p class="hint">Čo to znamená?</p>`,
      opts: opts.map(x => ({html: esc(x.sk), ok: x === s, small: true}))};
  }
  if (t === "s-cloze") {
    const idx = Math.random() * s.t.length | 0, tok = s.t[idx];
    const others = shuffle(Object.keys(lex).filter(x => !s.t.includes(x) && [...x].length === [...tok].length && x !== "Wi-Fi")).slice(0, 3);
    let pos = 0, seen = 0;
    for (let j = 0; j < idx; j++) if (s.t[j] === tok) seen++;
    for (let j = 0; j <= seen; j++) pos = s.zh.indexOf(tok, j ? pos + tok.length : 0);
    const shown = esc(s.zh.slice(0, pos)) + `<span class="blank">${"＿".repeat([...tok].length)}</span>` + esc(s.zh.slice(pos + tok.length));
    return {...base, q: `<div class="prompt ssk">${esc(s.sk)}${trEn(s)}</div><div class="szh zh">${shown}</div><p class="hint">Doplň slovo</p>`,
      opts: shuffle([tok, ...others]).map(x => ({html: esc(x), ok: x === tok, zh: true}))};
  }
  if (t === "s-build" || t === "s-build-ear") {
    const box = S.srs[item.k]?.box || 0;
    const extra = box >= 3 ? shuffle(Object.keys(lex).filter(x => !s.t.includes(x) && x !== "Wi-Fi")).slice(0, 2) : [];
    const ear = t === "s-build-ear";
    return {...base, opts: [], build: {s, ear, tiles: shuffle([...s.t, ...extra]), need: s.t.length}, custom: true, autoplay: ear,
      q: `${ear ? `<div class="center" style="margin:18px 0 6px"><button class="play" id="rep" style="font-size:20px;padding:12px 22px">🔊 ešte raz</button></div><p class="hint">Poskladaj, čo počuješ</p>` : `<div class="prompt ssk">${esc(s.sk)}${trEn(s)}</div><p class="hint">Poskladaj vetu po čínsky</p>`}
        <div class="slots zh" id="slots"></div><div class="tiles" id="tiles"></div>
        <p class="center" style="margin:12px 0 0"><button class="btn" id="chk" disabled>Skontrolovať</button></p>`};
  }
  // s-speak: say it out loud, then reveal and rate yourself
  return {...base, opts: [], speak: true, custom: true,
    q: `<div class="prompt ssk">${esc(s.sk)}${trEn(s)}</div><p class="hint">🗣️ Povedz to nahlas po čínsky</p>
      <p class="center"><button class="btn" id="reveal">Ukáž odpoveď</button></p>`};
}
function render(item) {
  if (isV(item.k)) return renderWord(item);
  if (item.k[0] === "s") return renderSent(item);
  if (noListen() && item.type === "ear") item.type = pick(["c2m", "m2c"]);
  if (noListen() && item.type === "w-ear") item.type = pick(["w-zh2en", "w-en2zh"]);
  const id = item.k.slice(2), t = item.type;
  if (item.k[0] === "c") {
    const c = C[id];
    if (t === "draw" && canDraw(c.c)) return {draw: c, opts: [], audio: c.a, autoplay: true,
      q: `<div class="prompt" style="margin:6px 0 2px">${esc(c.m)}</div><div class="py">${esc(c.py)}</div>
        <div class="draw" id="draw"></div>
        <div class="tools"><button class="play" id="rep">🔊</button><button class="play" id="dhint">💡 nápoveda</button><button class="play" id="dshow">👀 neviem, ukáž</button></div>
        <p class="hint">${item.blind ? "Naslepo – bez obrysu" : "Nakresli znak ťah po ťahu" + ((S.srs["c:" + c.c]?.box || 0) < 2 ? " – zatiaľ môžeš obkresľovať" : "")}</p>`,
      fb: `<span class="zh">${c.c}</span> <b style="color:var(--red)">${esc(c.py)}</b> — ${esc(c.m)}<br><small>${esc(c.p)} · ${esc(c.n)}</small>`};
    if (t === "draw") item.type = "m2c";
    const opts = shuffle([c, ...distractors(item)]);
    const label = x => t === "c2m" ? esc(x.m) : t === "c2py" ? esc(x.py) : x.c;
    const q = t === "c2m" ? `<div class="big">${c.c}</div><p class="hint">Čo to znamená?</p>`
      : t === "c2py" ? `<div class="big">${c.c}</div><p class="hint">Ako sa to číta?</p>`
      : t === "m2c" ? `<div class="prompt">${esc(c.m)}</div><p class="hint">Ktorý znak?</p>`
      : bigPlay("Ktorý znak počuješ?");
    return {q, opts: opts.map(x => ({html: label(x), ok: x === c, zh: !["c2m", "c2py"].includes(t)})), audio: c.a, autoplay: t === "ear",
      fb: `<span class="zh">${c.c}</span> <b style="color:var(--red)">${esc(c.py)}</b> — ${esc(c.m)}<br><small>${esc(c.p)} · ${esc(c.n)}</small>`};
  }
  const w = W[id], opts = shuffle([w, ...distractors(item)]);
  const q = t === "w-en2zh" ? `<div class="prompt">${esc(w.en)}</div><p class="hint">Vyber po čínsky</p>`
    : t === "w-zh2en" ? `<div class="mid">${esc(w.zh)}</div><p class="hint">Čo to znamená?</p>`
    : bigPlay("Čo počuješ?");
  const zhOpt = t !== "w-zh2en";
  return {q, opts: opts.map(x => ({html: esc(zhOpt ? x.zh : x.en), ok: x === w, zh: zhOpt})), audio: w.a, autoplay: t === "w-ear",
    fb: `<span class="zh">${esc(w.zh)}</span> <b style="color:var(--red)">${esc(w.py)}</b> — ${esc(w.en)}<br><small>${hanzi(w.zh).map(ch => `${ch} ${esc(C[ch].m)}`).join(" · ")}</small>`};
}
const mult = combo => combo >= 20 ? 3 : combo >= 10 ? 2 : combo >= 5 ? 1.5 : 1;

function quiz(items, opt = {}) {
  let i = 0, right = 0, wrong = 0, xp = 0, combo = 0, hearts = opt.hearts || 0;
  let total = items.length;
  const retry = new Set(), graded = new Set();
  // learning quiz: collect results, persist only when the quiz is completed
  const defer = new Set(opt.defer || []), pend = {};
  const doGrade = (k, ok, step = 1) => {
    if (!defer.has(k)) return grade(k, ok, step);
    pend[k] = !ok || pend[k] === false ? false : step;
  };
  const commit = () => {
    const ks = Object.keys(pend);
    for (const k of ks) if (k[0] === "c") S.srs[k] = {box: 0, due: 0};
    opt.unlocked = unlockWords();
    for (const k of ks) { if (!S.srs[k]) S.srs[k] = {box: 0, due: 0}; grade(k, pend[k] !== false, pend[k] || 1); }
    if (opt.onCommit) opt.onCommit(ks.length);
    save();
  };
  const comboHtml = () => combo >= 3 ? `<span class="combo ${combo >= 10 ? "fire" : ""}">${combo >= 10 ? "🔥" : ""}×${combo}${mult(combo) > 1 ? ` · ${mult(combo)}× XP` : ""}</span>` : "";
  const show = () => {
    if (i >= items.length) return end();
    const item = items[i], r = render(item);
    window.__ok = r.opts.findIndex(o => o.ok);
    $(`<div class="top"><button class="x" id="q">×</button><div class="bar"><i style="width:${Math.min(i, total) / total * 100}%"></i></div>
      <span id="cb">${comboHtml()}</span>${opt.boss != null ? `<span class="hearts">${"❤️".repeat(hearts)}${"🤍".repeat(opt.hearts - hearts)}</span>` : ""}</div>
    <div class="panel pop" id="card">${r.q}
      <div class="opts">${r.opts.map((o, j) => `<button class="opt ${o.zh ? "zh" : ""} ${o.small ? "small" : ""}" data-j="${j}"><kbd>${j + 1}</kbd>${o.html}</button>`).join("")}</div>
      ${r.draw ? "" : `<p class="center" style="margin:12px 0 0"><button class="play" id="idk">🤷 Neviem <kbd style="font-size:11px;color:var(--muted)">0</kbd></button></p>`}
      <div class="fb" id="fb"></div>
    </div>
    <div class="next" id="nxw" style="visibility:hidden"><button class="btn" id="nx">Ďalej →</button></div>`);
    q.onclick = () => { goalModal = false; home(); };
    const rep = document.getElementById("rep"); if (rep) rep.onclick = () => play(r.audio, 0, true);
    const nl = document.getElementById("nolisten"); if (nl) nl.onclick = () => { setNoListen(true); show(); };
    if (r.autoplay) play(r.audio);
    let done = false;
    const shownAt = Date.now();
    const answer = (j, res) => {
      if (done) return; done = true;
      const custom = r.draw || r.custom, btns = document.querySelectorAll(".opt"), idk = j === -1;
      const near = !idk && res && typeof res === "object" && res.near ? res : null;
      const ok = idk ? false : custom ? (typeof res === "object" && res !== null ? !!res.ok : !!res) : r.opts[j].ok;
      document.getElementById("idk")?.remove();
      const el = r.draw ? document.getElementById("draw") : r.build ? document.getElementById("slots") : r.speak ? document.getElementById("card") : btns[j];
      if (r.draw) { el.classList.add(ok ? "ok" : "bad"); S.drawn++; }
      if (r.build) { el.classList.add(near ? "near" : ok ? "ok" : "bad"); el.querySelectorAll(".tile").forEach(b => b.disabled = true); document.getElementById("chk")?.remove(); document.getElementById("tiles").remove(); }
      if (r.speak) document.getElementById("reveal")?.parentElement.remove();
      btns.forEach((b, x) => { b.disabled = true; if (r.opts[x].ok) b.classList.add("ok"); });
      let rate = false;
      if (r.v) {
        // words grade themselves: no rating buttons, except for saying aloud
        const rec = S.srs[item.k], early = opt.free && (!rec || rec.due > Date.now());
        if (!rec && !opt.free) countNewWord();
        if (!graded.has(item.k) || !ok) {
          graded.add(item.k);
          if (ok && r.speak) rate = true;
          else if (!ok ? rec || !opt.free : !early) grade(item.k, ok, rec && rec.box > 0 && Date.now() - shownAt < V_FAST_MS + (r.autoplay ? 1000 : 0) ? 2 : 1);
        }
      } else if (!opt.free || known(item.k)) if (!graded.has(item.k) || !ok) { graded.add(item.k); if (ok) rate = true; else doGrade(item.k, false); }
      answered(ok, item.k, item.type + (item.blind ? "-blind" : ""), idk);
      if (ok) {
        right++; combo++; S.maxCombo = Math.max(S.maxCombo, combo);
        const lucky = Math.random() < .08;
        const g = Math.round((r.draw ? 20 : 10) * mult(combo) * (lucky ? 2 : 1)); xp += g;
        gainXP(g, el); sfx.ok(combo); burstAt(el, r.draw ? 40 : combo >= 10 ? 30 : 14);
        if (lucky) toast("🍀", "Šťastie! 2× XP", "+" + g + " XP");
        if (combo > 0 && combo % 10 === 0) toast("🔥", combo + " v rade!", "Násobič " + mult(combo) + "× XP");
      } else {
        wrong++; combo = 0; if (!idk) { sfx.bad(); card.classList.add("shake"); } if (!custom && !idk) btns[j].classList.add("bad");
        if (opt.boss != null) hearts--;
        else if (!retry.has(item.k)) { retry.add(item.k); items.push({...item}); }
      }
      cb.innerHTML = comboHtml();
      fb.className = "fb show " + (r.speak && ok ? "" : near ? "near" : ok ? "ok" : "bad");
      if (near) {
        const head = r.build?.ear ? "✓ Uznané (v nahrávke zaznelo iné znenie)" : near.kind === "alt" ? "✓ Uznané" : "✓ Uznané — v Číne by ti rozumeli";
        const sub = r.build?.ear ? "V nahrávke:" : near.kind === "alt" ? "Vzorová veta:" : "Prirodzenejšie je:";
        fb.innerHTML = `<div class="tip"><b>${head}</b><br>${esc(near.note)}<small>${sub}</small></div>${r.fb}`;
      } else {
        fb.innerHTML = (r.speak && ok ? "" : ok ? "✓ " : idk ? "🤷 Správne je: " : "✗ ") + r.fb;
      }
      if (r.s) wirePlays();
      play(r.audio, 180);
      checkAch();
      if (opt.boss != null && hearts <= 0) { setTimeout(fail, 1300); return; }
      if (rate) {
        const opts = r.v ? [[-1, "😶", "Neviem"], [1, "🙂", "Viem"]] : [[-1, "😶", "Neviem"], [0, "🤏", "Skoro viem"], [1, "🙂", "Dobre viem"], [2, "😎", "Mega easy"]];
        rateSteps = opts.map(o => o[0]);
        nxw.innerHTML = `<div class="rate ${r.v ? "two" : ""}">${opts.map(([st, e, t], x) => `<button class="rbtn" data-st="${st}"><kbd>${x + 1}</kbd>${e} ${t}<small>${st < 0 ? "znova teraz" : fmtIval(ivalMs(item.k, st))}</small></button>`).join("")}</div>`;
        nxw.style.visibility = "visible";
        rateFn = st => { rateFn = null; if (!r.v || (S.srs[item.k] && (st < 0 || !opt.free || S.srs[item.k].due <= Date.now()))) doGrade(item.k, st >= 0, Math.max(st, 0));
          if (st < 0 && !retry.has(item.k)) { retry.add(item.k); items.push({...item}); } if (st === 2) { floatText("😎", nxw); for (let x = items.length - 1; x > i; x--) if (items[x].k === item.k) { items.splice(x, 1); total--; } } next(); };
        nxw.querySelectorAll(".rbtn").forEach(b => b.onclick = () => rateFn && rateFn(+b.dataset.st));
        return;
      }
      nxw.style.visibility = "visible";
      if (ok && !r.s) setTimeout(() => { if (items[i] === item && document.body.contains(nx)) next(); }, r.draw ? 1600 : 1000);
    };
    let rateFn = null, rateSteps = [];
    const next = () => { i++; show(); };
    document.querySelectorAll(".opt").forEach(b => b.onclick = () => answer(+b.dataset.j));
    const idkB = document.getElementById("idk"); if (idkB) idkB.onclick = () => answer(-1);
    if (r.speak) document.getElementById("reveal").onclick = () => answer(null, true);
    let buildKey = null;
    if (r.build) {
      const tilesEl = document.getElementById("tiles"), slotsEl = document.getElementById("slots"), chk = document.getElementById("chk");
      const placed = [];
      const draw = () => {
        slotsEl.innerHTML = placed.map((j, x) => `<button class="tile on" data-x="${x}">${esc(r.build.tiles[j])}</button>`).join("") || `<span class="hint">sem klikaj slová…</span>`;
        tilesEl.innerHTML = r.build.tiles.map((t, j) => `<button class="tile zh" data-j="${j}" ${placed.includes(j) ? "disabled" : ""}>${j < 9 ? `<kbd>${j + 1}</kbd>` : ""}${esc(t)}</button>`).join("");
        chk.disabled = placed.length !== r.build.need;
        slotsEl.querySelectorAll(".tile").forEach(b => b.onclick = () => { placed.splice(+b.dataset.x, 1); draw(); });
        tilesEl.querySelectorAll(".tile").forEach(b => b.onclick = () => { if (placed.length < r.build.need + 2) { placed.push(+b.dataset.j); draw(); } });
      };
      draw();
      const check = () => answer(null, checkBuild(r.build.s, placed.map(j => r.build.tiles[j])));
      chk.onclick = check;
      buildKey = e => {
        if (e.key >= "1" && e.key <= "9") { const j = +e.key - 1; if (j < r.build.tiles.length && !placed.includes(j)) { placed.push(j); draw(); } }
        else if (e.key === "Backspace") { placed.pop(); draw(); }
        else if (e.key === "Enter" && !chk.disabled) { e.preventDefault(); check(); }
      };
    }
    if (r.draw) {
      const box = S.srs[item.k]?.box || 0;
      const wr = writer(document.getElementById("draw"), r.draw.c, {showCharacter: false, showOutline: !item.blind && box < 2});
      let hinted = false;
      window.__wr = wr;
      wr.quiz({onComplete: s => {
        const n = STROKES[r.draw.c].strokes.length, good = !(hinted && (box >= 2 || item.blind)) && s.totalMistakes <= Math.max(1, Math.floor(n / 4));
        if (good && !hinted && s.totalMistakes === 0) S.drawPerfect++;
        answer(null, good);
      }});
      document.getElementById("dhint").onclick = () => { hinted = true; wr.showOutline(); };
      document.getElementById("dshow").onclick = () => { if (done) return; wr.cancelQuiz(); answer(null, false); wr.hideOutline(); wr.animateCharacter(); };
    }
    nx.onclick = next;
    keyHandler = e => {
      if (!done && buildKey && (e.key === "Backspace" || e.key === "Enter" || (e.key >= "1" && e.key <= "9"))) buildKey(e);
      else if (!done && r.speak && (e.key === " " || e.key === "Enter")) { e.preventDefault(); answer(null, true); }
      else if (rateFn && e.key >= "1" && e.key <= "" + rateSteps.length) rateFn(rateSteps[+e.key - 1]);
      else if (rateFn && (e.key === " " || e.key === "Enter")) { e.preventDefault(); rateFn(1); }
      else if (!done && r.opts.length && e.key >= "1" && e.key <= "4") answer(+e.key - 1);
      else if (!done && !r.draw && e.key === "0") answer(-1);
      else if (done && (e.key === " " || e.key === "Enter")) { e.preventDefault(); if (nxw.style.visibility === "visible") next(); }
      else if (e.key === "p") play(r.audio, 0, true);
      else if (e.key === "s" && r.s) play(r.audio, 0, true, .65);
      else if (e.key === "Escape") home();
    };
  };
  const fail = () => {
    keyHandler = e => (e.key === " " || e.key === "Enter") && boss();
    $(`<div class="panel end pop"><div class="huge" style="font-size:64px">💔</div><div class="score">${right}/${total}</div>
      <p>Došli životy. Korunka bola blízko!</p>
      <div class="next row"><button class="btn gold" id="again">Skúsiť znova</button><button class="btn ghost" id="hm">Domov</button></div></div>`);
    const boss = () => opt.retry ? opt.retry() : quiz(shuffle(chars.filter(c => c.l === opt.boss)).map(c => ({k: "c:" + c.c, type: pick(["c2m", "m2c", "c2py", "ear"])})), {boss: opt.boss, hearts: opt.hearts});
    again.onclick = boss; hm.onclick = home;
  };
  const end = () => {
    if (defer.size) commit();
    const perfect = wrong === 0 && total >= 5;
    if (perfect) { S.perfects++; save(); }
    let crown = false;
    if (opt.boss != null) { if (!opt.noCrown) { crown = !S.crowns[opt.boss]; S.crowns[opt.boss] = S.crowns[opt.boss] || dayStr(); } gainXP(50); xp += 50; save(); }
    if (perfect && !opt.boss) { gainXP(20); xp += 20; }
    checkAch();
    const go = () => opt.then ? opt.then() : opt.words ? wordSummary() : summary();
    const after = () => goalModal ? (goalModal = false, sfx.lvl(), burst(innerWidth / 2, innerHeight / 3, 120),
      modal(`<div class="huge">🔥</div><h2>Dnešné slová máš!</h2><p>Séria: <b>${S.streak} ${plDni(S.streak)}</b><br>Môžeš to s čistým svedomím zavrieť.</p>`, go)) : go();
    if (opt.boss != null) { sfx.ach(); burst(innerWidth / 2, innerHeight / 3, 150); modal(`<div class="huge">${opt.noCrown ? "📝" : "👑"}</div><h2>${crown ? "Korunka získaná!" : "Skúška zvládnutá!"}</h2><p>${opt.bossTitle ? esc(opt.bossTitle) : `Lekcia ${opt.boss + 1}: ${esc(lessons[opt.boss])}`}<br>+50 XP</p>`, after); }
    else after();
  };
  const wordSummary = () => {
    const kv = countKnownVocab(), d = dueWords().length, quota = vQuota(), nt = vNewToday(), more5 = kv < vocab.length;
    const doneToday = nt >= quota && !d, fresh = opt.fresh || [];
    $(`<div class="panel end pop">
      <div class="seal" style="margin:0 auto;width:64px;height:64px;font-size:34px">${perfectRound() ? "棒" : "好"}</div>
      <div class="score">${kv}</div>
      <p>${plSlov(kv)} z ${vocab.length} · dnes ${nt}/${quota} nových · +${xp} XP</p>
      <div class="bar" style="max-width:360px;margin:0 auto 10px"><i style="width:${kv / vocab.length * 100}%"></i></div>
      ${fresh.length ? `<div class="ex">${fresh.map(v => `<button data-a="${v.a}"><span class="zh">${esc(v.zh)}</span><span class="p">${esc(v.py)}</span><span class="e">${esc(v.sk)}</span></button>`).join("")}</div>` : ""}
      <div class="next row">${doneToday
        ? `<button class="btn red" id="hm">Na dnes stačí ✓</button>${more5 ? `<button class="btn ghost" id="more">+ 5 navyše</button>` : ""}`
        : `<button class="btn red" id="more">Ešte kolo →</button><button class="btn ghost" id="hm">Domov</button>`}</div>
    </div>`);
    wirePlays();
    hm.onclick = home;
    const mb = document.getElementById("more");
    if (mb) mb.onclick = () => wordRound({extra: doneToday, topic: vocab.some(v => v.g === opt.topic && !vKnown(v)) ? opt.topic : undefined});
    keyHandler = e => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); (doneToday ? hm : mb).click(); } if (e.key === "Escape") home(); };
  };
  const perfectRound = () => wrong === 0 && total >= 5;
  const summary = () => {
    keyHandler = e => (e.key === " " || e.key === "Enter") && (e.preventDefault(), more.click());
    const u = opt.unlocked || [], tz = teaser(), lv = LV(S.xp), d = due().length;
    const perfect = wrong === 0 && total >= 5;
    if (right / Math.max(1, total) > .7) setTimeout(() => burst(innerWidth / 2, 160, 70), 100);
    $(`<div class="panel end pop">
      <div class="seal" style="margin:0 auto;width:64px;height:64px;font-size:34px">${perfect ? "棒" : right >= wrong * 2 ? "好" : "加油"}</div>
      <div class="score">${right}/${right + wrong}</div>
      <p>${perfect ? "💯 Bez chyby! +20 XP bonus<br>" : ""}+${xp} XP</p>
      <div class="lvl" style="max-width:360px;margin:0 auto 10px"><b>Lv ${lv.l}</b><div class="bar"><i style="width:${lv.x / lv.need * 100}%"></i></div>${lv.need - lv.x} do Lv ${lv.l + 1}</div>
      ${u.length ? `<div class="unlock"><b>🔓 Odomknuté slová z Anki (${u.length})</b>${wordList(u)}</div>` : ""}
      ${tz ? `<button class="tease" id="tease"><span class="zh">${tz.c.c}</span><div><b>Ešte 1 znak → +${tz.ws.length} ${tz.ws.length === 1 ? "slovo" : tz.ws.length < 5 ? "slová" : "slov"}</b><br><small>${tz.ws.slice(0, 4).map(w => esc(w.zh)).join(" · ")}</small></div></button>` : ""}
      <div class="next row"><button class="btn red" id="more">${d ? `Ešte kolo (${Math.min(d, 20)} čaká)` : "Ešte jedno kolo"}</button><button class="btn ghost" id="hm">Domov</button></div>
    </div>`);
    wirePlays();
    hm.onclick = home;
    more.onclick = () => (due().length || nextNew().length || nextSents(1).length) ? smartSession() : speed();
    if (tz) tease.onclick = () => learnFlow([tz.c]);
  };
  show();
}

// ---------- speed ----------
function speed() {
  const pool = vocab.filter(vKnown);
  const src = pool.length >= 12 ? pool : vocab.slice(0, 40);
  let score = 0, combo = 0, t = 60, cur;
  $(`<div class="top"><button class="x" id="q">×</button><div class="bar"><i id="tb" style="width:100%;transition:width 1s linear"></i></div><span class="timer" id="tm">60</span></div>
  <div class="panel" id="card"><div class="big" id="ch"></div>
  <div class="opts" id="op"></div>
  <p class="center" style="margin-top:14px">skóre <b id="sc" style="font-size:22px">0</b> · rekord ${S.best} <span class="combo" id="cb"></span></p></div>`);
  const upd = () => { tm.textContent = t; tb.style.width = Math.min(100, t / 60 * 100) + "%"; tm.style.color = t <= 10 ? "var(--red)" : ""; };
  const timer = setInterval(() => { t--; upd(); if (t <= 10 && t > 0) sfx.tick(); if (t <= 0) stop(); }, 1000);
  const stop = () => {
    clearInterval(timer); keyHandler = null;
    const rec = score > S.best; if (rec) S.best = score; S.speedRuns++; save();
    gainXP(score * 3);
    if (rec) { sfx.ach(); burst(innerWidth / 2, innerHeight / 3, 120); }
    checkAch();
    $(`<div class="panel end pop"><div class="seal" style="margin:0 auto;width:64px;height:64px;font-size:34px">快</div>
      <div class="score">${score}</div><p>${rec ? "🏆 Nový rekord!" : `Rekord: ${S.best} · ešte ${S.best - score + 1} na prekonanie`}<br>+${score * 3} XP</p>
      <div class="next row"><button class="btn red" id="ag">Znova</button><button class="btn ghost" id="hm">Domov</button></div></div>`);
    ag.onclick = speed; hm.onclick = home;
    keyHandler = e => (e.key === " " || e.key === "Enter") && (e.preventDefault(), speed());
  };
  q.onclick = () => { clearInterval(timer); home(); };
  const nextQ = () => {
    if (t <= 0) return;
    cur = pick(src.filter(x => x !== cur));
    const opts = [cur];
    for (const x of [...shuffle(src), ...shuffle(vocab)]) { if (opts.length >= 4) break; if (!opts.some(y => x === y || vClash(x, y))) opts.push(x); }
    const o = shuffle(opts);
    window.__ok = o.indexOf(cur);
    ch.textContent = cur.zh; ch.className = (cur.zh.length > 2 ? "mid" : "big") + " zh pop";
    op.innerHTML = o.map((x, j) => `<button class="opt" data-j="${j}"><kbd>${j + 1}</kbd>${esc(x.sk)}</button>`).join("");
    let locked = false;
    const ans = j => {
      if (locked) return; locked = true;
      const b = op.children[j];
      answered(o[j] === cur, "v:" + cur.zh, "speed");
      if (o[j] === cur) { score++; combo++; t++; S.maxCombo = Math.max(S.maxCombo, combo); sfx.ok(combo); burstAt(b, 10); floatText("+1 s", tm); nextQ(); }
      else { combo = 0; t = Math.max(0, t - 3); sfx.bad(); card.classList.remove("shake"); void card.offsetWidth; card.classList.add("shake"); b.classList.add("bad"); op.children[o.indexOf(cur)].classList.add("ok"); floatText("−3 s", tm); setTimeout(nextQ, 600); }
      upd(); sc.textContent = score; cb.textContent = combo >= 3 ? "🔥×" + combo : "";
      if (t <= 0) stop();
    };
    op.querySelectorAll(".opt").forEach(b => b.onclick = () => ans(+b.dataset.j));
    keyHandler = e => { if (e.key >= "1" && e.key <= "4") ans(+e.key - 1); if (e.key === "Escape") { clearInterval(timer); home(); } };
  };
  nextQ();
}

// ---------- study timer: counts only while the tab is visible and in use, so an idle new tab adds nothing ----------
let lastActive = Date.now();
for (const ev of ["pointerdown", "pointermove", "keydown", "wheel", "touchmove"]) addEventListener(ev, () => lastActive = Date.now(), {passive: true});
const studyTimer = setInterval(() => {
  if (audio && !audio.paused) lastActive = Date.now(); // shadowing runs hands-free
  if (document.hidden || Date.now() - lastActive > IDLE_MS) return;
  S.studySecs++;
  if (S.studySecs % 10 === 0) save();
  if (window.timeTotal) timeTotal.textContent = timeLine();
}, 1000);

home();
