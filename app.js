// GA6 night chart dashboard: status, log, notifications feed and kill switch.
// Security: no third-party code; all text is inserted with textContent; the GitHub token is kept in this
// browser (session by default) and is only ever sent to https://api.github.com (also enforced by the CSP).
"use strict";
const REPO = "23f2003773/ga6-night-chart";
const REPO_URL = "https://github.com/" + REPO;
const API = "https://api.github.com/repos/" + REPO;
const $ = id => document.getElementById(id);
$("actionsLink").href = REPO_URL + "/actions";
$("reportLink").href = REPO_URL + "/blob/main/report.json";

let logOpen = false, lastUpdated = null, control = null, lastStatus = null;

// ------------------------------------------------------------------ token (kill switch only)
const TOK_KEY = "ga6.ghToken";
function getToken() { return sessionStorage.getItem(TOK_KEY) || localStorage.getItem(TOK_KEY) || ""; }
function setToken(t, remember) {
  sessionStorage.removeItem(TOK_KEY); localStorage.removeItem(TOK_KEY);
  if (t) (remember ? localStorage : sessionStorage).setItem(TOK_KEY, t);
}
function gh(path, opts = {}) {
  const headers = Object.assign({ "Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" }, opts.headers || {});
  const t = getToken();
  if (t) headers.Authorization = "Bearer " + t;
  return fetch(API + path, Object.assign({}, opts, { headers, cache: "no-store", referrerPolicy: "no-referrer" }));
}

// Fresh data: through the API when connected (no Pages delay), else the Pages copy.
async function getFile(name) {
  if (getToken()) {
    try {
      const r = await gh("/contents/" + name + "?ref=main", { headers: { Accept: "application/vnd.github.raw+json" } });
      if (r.ok) return await r.text();
    } catch (e) { /* fall through */ }
  }
  const r = await fetch(name + "?t=" + Date.now(), { cache: "no-store" });
  if (!r.ok) throw new Error("HTTP " + r.status);
  return await r.text();
}

// ------------------------------------------------------------------ status
function fmtLocal(iso) { if (!iso) return "—"; const d = new Date(iso); return isNaN(d) ? iso : d.toLocaleString(); }
function ago(iso) {
  if (!iso) return "—";
  const t = new Date(iso).getTime(); if (isNaN(t)) return "—";
  const s = Math.max(0, Math.round((Date.now() - t) / 1000));
  if (s < 60) return s + "s ago";
  if (s < 3600) return Math.floor(s / 60) + "m " + (s % 60) + "s ago";
  if (s < 86400) return Math.floor(s / 3600) + "h " + Math.floor((s % 3600) / 60) + "m ago";
  return Math.floor(s / 86400) + "d ago";
}

function paint(s) {
  lastStatus = s;
  const pill = $("pill"), txt = $("pillText");
  lastUpdated = s && s.updated ? s.updated : lastUpdated;
  const ageSec = lastUpdated ? (Date.now() - new Date(lastUpdated).getTime()) / 1000 : null;
  pill.className = "pill idle";
  let label = "Watching — no chart open";
  if (!s) label = "Waiting for first update…";
  else if (s.score >= 1) { pill.className = "pill done"; label = "Done — full mark recorded"; }
  else if (control && control.paused) { pill.className = "pill paused"; label = "PAUSED by kill switch"; }
  else if (s.active) { pill.className = "pill open"; label = "Chart is OPEN — solving"; }
  else if (/error/i.test(s.note || "")) { pill.className = "pill err"; label = "Error: " + s.note; }
  if (ageSec !== null && ageSec > 1500 && !(s && s.score >= 1)) {
    pill.className = "pill err";
    label = "No update for " + Math.round(ageSec / 60) + " min — the GitHub backup should take over";
  }
  txt.textContent = label;
  $("lastUtc").textContent = lastUpdated ? new Date(lastUpdated).toISOString().replace("T", " ").replace(".000Z", " UTC") : "—";
  $("lastLocal").textContent = fmtLocal(lastUpdated);
  $("ago").textContent = ago(lastUpdated);
  $("score").textContent = s && s.score !== undefined ? s.score + " / 1" : "—";
  $("note").textContent = s && s.note ? "last note: " + s.note + (s.host ? " · on " + s.host : "") : "";
}

async function loadStatus() {
  try { paint(JSON.parse(await getFile("status.json"))); }
  catch (e) { paint({ updated: lastUpdated, active: false, note: "status.json unavailable (" + e.message + ")" }); }
}

async function loadLog() {
  const pre = $("log");
  try {
    const t = await getFile("logs.txt");
    pre.textContent = "";
    for (const line of t.split("\n")) {
      const m = line.match(/^(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d)(.*)$/);
      if (m) { const sp = document.createElement("span"); sp.className = "lt"; sp.textContent = m[1]; pre.append(sp, m[2] + "\n"); }
      else pre.append(line + "\n");
    }
    pre.scrollTop = pre.scrollHeight;
  } catch (e) { pre.textContent = "Could not load logs.txt (" + e.message + ")."; }
}

function toggleLog() {
  logOpen = !logOpen;
  $("logwrap").classList.toggle("show", logOpen);
  $("logBtn").textContent = logOpen ? "Hide log" : "View log";
  $("logBtn").setAttribute("aria-expanded", String(logOpen));
  if (logOpen) loadLog();
}

// ------------------------------------------------------------------ notifications feed
const SEEN_KEY = "ga6.seenEvents";
const LEVEL_ICON = { success: "✅", warn: "⚠️", error: "❌", info: "ℹ️" };
let seen = new Set(JSON.parse(localStorage.getItem(SEEN_KEY) || "[]"));
let firstEventsLoad = !localStorage.getItem(SEEN_KEY);
let audioCtx = null;

function beep(level) {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    const o = audioCtx.createOscillator(), g = audioCtx.createGain();
    o.frequency.value = level === "error" ? 440 : level === "success" ? 880 : 660;
    g.gain.value = 0.15; o.connect(g); g.connect(audioCtx.destination);
    o.start(); o.stop(audioCtx.currentTime + 0.35);
  } catch (e) { /* no audio */ }
}

async function alertUser(ev) {
  const title = (LEVEL_ICON[ev.level] || "🔔") + " GA6 watcher";
  beep(ev.level);
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  const opts = { body: ev.text, tag: ev.id, renotify: true, requireInteraction: ev.level !== "info" };
  try {
    const reg = await navigator.serviceWorker?.getRegistration();
    if (reg) { await reg.showNotification(title, opts); return; }
  } catch (e) { /* fall back */ }
  try { new Notification(title, opts); } catch (e) { /* ignore */ }
}

function renderEvents(list) {
  const ul = $("events");
  ul.textContent = "";
  if (!list.length) { const li = document.createElement("li"); li.className = "hint"; li.textContent = "No events yet."; ul.append(li); return; }
  for (const ev of list.slice().reverse().slice(0, 40)) {
    const li = document.createElement("li");
    li.className = ["success", "warn", "error", "info"].includes(ev.level) ? ev.level : "info";
    const meta = document.createElement("div"); meta.className = "meta";
    const when = document.createElement("span"); when.textContent = fmtLocal(ev.t) + " · " + ago(ev.t);
    const host = document.createElement("span"); host.className = "host"; host.textContent = String(ev.host || "");
    const kind = document.createElement("span"); kind.textContent = String(ev.kind || "");
    meta.append(when, host, kind);
    const txt = document.createElement("div"); txt.className = "txt";
    txt.textContent = (LEVEL_ICON[ev.level] || "") + " " + String(ev.text || "");
    li.append(meta, txt); ul.append(li);
  }
}

async function loadEvents() {
  let list;
  try { list = JSON.parse(await getFile("events.json")); if (!Array.isArray(list)) list = []; }
  catch (e) { return; }
  list = list.filter(e => e && typeof e === "object" && typeof e.id === "string");
  renderEvents(list);
  const fresh = list.filter(e => !seen.has(e.id));
  if (!firstEventsLoad) for (const ev of fresh) await alertUser(ev);
  firstEventsLoad = false;
  for (const ev of fresh) seen.add(ev.id);
  seen = new Set([...seen].slice(-300));
  localStorage.setItem(SEEN_KEY, JSON.stringify([...seen]));
}

function paintNotifBtn() {
  const b = $("notifBtn");
  if (!("Notification" in window)) { b.disabled = true; b.textContent = "Alerts not supported here"; return; }
  b.textContent = Notification.permission === "granted" ? "🔔 Alerts on" : Notification.permission === "denied" ? "🔕 Alerts blocked in browser settings" : "🔔 Enable alerts";
}

async function enableAlerts() {
  try { await navigator.serviceWorker?.register("sw.js"); } catch (e) { /* desktop works without it */ }
  if ("Notification" in window && Notification.permission === "default") await Notification.requestPermission();
  beep("info"); // also unlocks audio after a click
  paintNotifBtn();
}

// ------------------------------------------------------------------ kill switch
async function loadControl() {
  try { control = JSON.parse(await getFile("control.json")); } catch (e) { control = control || { paused: false }; }
  const st = $("kstate"), btn = $("killBtn");
  if (control.paused) {
    st.className = "kstate on"; st.textContent = "⏸ PAUSED — no checks, no submissions";
    btn.className = "resume"; btn.textContent = "▶ Resume watcher";
  } else {
    st.className = "kstate off"; st.textContent = "▶ RUNNING — checking every 30 s";
    btn.className = "danger"; btn.textContent = "⏸ Pause watcher (kill switch)";
  }
  const by = control.at ? "last changed " + fmtLocal(control.at) + (control.by ? " via " + control.by : "") : "";
  $("kmeta").textContent = "Pauses both watchers (AWS server and GitHub backup) within ~30 s. Fully reversible. " + by;
  btn.disabled = !getToken();
  btn.title = getToken() ? "" : "Connect GitHub below first";
  if (lastStatus) paint(lastStatus);
}

function b64utf8(str) { return btoa(String.fromCharCode(...new TextEncoder().encode(str))); }

async function toggleKill() {
  const pause = !(control && control.paused);
  if (pause && !confirm("Pause the GA6 watcher?\n\nBoth the AWS server and the GitHub backup stop checking and will NOT submit until you resume.")) return;
  const btn = $("killBtn"); btn.disabled = true;
  try {
    const cur = await gh("/contents/control.json?ref=main");
    const sha = cur.ok ? (await cur.json()).sha : undefined;
    const body = { paused: pause, by: "website", at: new Date().toISOString().replace(/\.\d{3}Z$/, "Z") };
    const r = await gh("/contents/control.json", {
      method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: (pause ? "Kill switch ON" : "Kill switch OFF") + " (website)",
                             content: b64utf8(JSON.stringify(body, null, 1) + "\n"), sha, branch: "main" }),
    });
    if (!r.ok) throw new Error("GitHub said HTTP " + r.status + (r.status === 403 || r.status === 404 ? " — token needs Contents: Read and write on ga6-night-chart" : ""));
    control = body;
    $("tokMsg").textContent = (pause ? "Kill switch ON." : "Resumed.") + " The watchers react within ~30 s; watch for the event below.";
  } catch (e) { alert("Could not change the kill switch: " + e.message); }
  await loadControl();
}

async function connectToken() {
  const t = $("tokInput").value.trim(), msg = $("tokMsg");
  if (!/^(github_pat_|ghp_)[A-Za-z0-9_]{20,}$/.test(t)) { msg.textContent = "That does not look like a GitHub token."; return; }
  setToken(t, $("tokRemember").checked); $("tokInput").value = "";
  try {
    const r = await gh("");
    const j = r.ok ? await r.json() : {};
    if (!r.ok || !j.permissions || !j.permissions.push) throw new Error(r.ok ? "token cannot write to this repo" : "HTTP " + r.status);
    msg.innerHTML = ""; const s = document.createElement("span"); s.className = "ok"; s.textContent = "Connected ✓ — kill switch enabled."; msg.append(s);
  } catch (e) { setToken(""); msg.textContent = "Token rejected: " + e.message; }
  paintTok(); loadControl();
}

function paintTok() {
  $("tokSummary").textContent = getToken() ? "GitHub connected ✓ (manage token)" : "Connect GitHub to use the kill switch";
}

// ------------------------------------------------------------------ wiring
$("logBtn").addEventListener("click", toggleLog);
$("refreshBtn").addEventListener("click", refreshAll);
$("notifBtn").addEventListener("click", enableAlerts);
$("testBtn").addEventListener("click", () => alertUser({ id: "test-" + Date.now(), level: "success", text: "Test alert — notifications work." }));
$("killBtn").addEventListener("click", toggleKill);
$("tokSave").addEventListener("click", connectToken);
$("tokForget").addEventListener("click", () => { setToken(""); $("tokMsg").textContent = "Disconnected; token removed from this browser."; paintTok(); loadControl(); });

function refreshAll() { loadControl(); loadStatus(); loadEvents(); if (logOpen) loadLog(); }
paintTok(); paintNotifBtn();
if ("Notification" in window && Notification.permission === "granted") navigator.serviceWorker?.register("sw.js").catch(() => {});
refreshAll();
setInterval(refreshAll, 30000);
