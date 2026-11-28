/* 0xTRAIL web — interface. developed by 0x3 */
"use strict";
const E = Engine;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
let META = { networks: [], categories: {} };

/* ------------------------------------------------------------------ utilitaires */
/* Petit routeur local : l'interface parle au moteur comme à une API, sans serveur. */
async function api(path, opts = {}) {
  const u = new URL(path, "https://local"), q = Object.fromEntries(u.searchParams), p = u.pathname.replace("/api/", "");
  const m = (opts.method || (opts.body !== undefined ? "POST" : "GET")).toUpperCase(), b = opts.body || {}, S = E.store;
  switch (m + " " + p) {
    case "GET meta": return { networks: E.networks(), categories: E.CATEGORIES };
    case "GET resolve": return E.resolve(q.q, q.chain);
    case "GET profile": return E.profile(q.chain, q.address, q.refresh === "1");
    case "GET neighbors": return E.neighbors(q.chain, q.address, q.dir || "both", +q.min_usd || 0, +q.limit || 12);
    case "GET tx": return E.tx(q.chain, q.hash);
    case "GET scan": return E.scan(q.address);
    case "POST trace": return { job: E.startTrace(b) };
    case "GET job": { const j = E.jobs[q.id]; if (!j) throw new Error("tâche inconnue"); return { ...j, log: [...j.log] }; }
    case "POST job/cancel": { const j = E.jobs[q.id || b.id]; if (j) j.cancel = true; return { ok: true }; }
    case "GET labels": return S.labels();
    case "POST labels": S.setLabel(b.chain, b.address, b.name, b.category, b.note); return { ok: true };
    case "DELETE labels": S.delLabel(q.chain, q.address); return { ok: true };
    case "POST labels/import": { let n = 0; (b.labels || []).forEach(l => { if (l.address && l.chain) { S.setLabel(l.chain, l.address, l.name, l.category, l.note); n++; } }); return { imported: n }; }
    case "GET cases": return S.cases();
    case "GET case": { const c = S.case(q.id); if (!c) throw new Error("dossier introuvable"); return c; }
    case "POST case": return { id: S.saveCase(b) };
    case "DELETE case": S.delCase(q.id); return { ok: true };
    case "GET watch": return S.watch();
    case "POST watch": S.addWatch(b.chain, E.normAddr(b.chain, b.address), b.name); return { ok: true };
    case "DELETE watch": S.delWatch(q.chain, q.address); return { ok: true };
    case "POST watch/check": return E.checkWatch();
    case "POST watch/seen": S.seenWatch(b.chain, b.address); return { ok: true };
    case "GET settings": return { settings: S.settings(), cache_entries: S.cacheSize() };
    case "POST settings": return { settings: S.saveSettings(b) };
    case "POST cache/clear": return { cleared: S.clearCache() };
    case "GET ping": return { ok: true, requests: E.requests, watch_new: S.watch().reduce((t, w) => t + (w.new_count || 0), 0) };
  }
  throw new Error("route inconnue : " + m + " " + p);
}
const qs = o => Object.entries(o).filter(([, v]) => v !== undefined && v !== null).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const short = (a, n = 6) => !a ? "—" : a.length > 2 * n + 3 ? `${a.slice(0, n + (a.startsWith("0x") ? 2 : 0))}…${a.slice(-n + 1)}` : a;
const fmtUsd = u => u === null || u === undefined ? "—" : u >= 1e6 ? `${(u / 1e6).toFixed(2)} M$` : u >= 1e3 ? `${(u / 1e3).toFixed(1)} k$` : `${u.toFixed(u < 10 ? 2 : 0)} $`;
const fmtNum = (v, d = 6) => v === null || v === undefined ? "—" : Number(v).toLocaleString("fr-FR", { maximumFractionDigits: v >= 1000 ? 2 : d });
const fmtDate = t => t ? new Date(t * 1000).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" }) : "—";
const fmtDay = t => t ? new Date(t * 1000).toLocaleDateString("fr-FR") : "—";
const netName = id => (META.networks.find(n => n.id === id) || {}).name || id;
const catName = c => META.categories[c] || c || "";
function badge(label, withSrc = true) {
  if (!label) return "";
  const c = label.category || "wallet";
  if (c === "wallet" && !label.name) return "";
  return `<span class="badge ${esc(c)}">${esc(label.name || catName(c))}${c !== "wallet" && label.name ? ` · ${esc(catName(c))}` : ""}${withSrc && label.source ? ` <span class="src">${esc(label.source)}</span>` : ""}</span>`;
}
function toast(msg, err = false) {
  const d = document.createElement("div");
  d.className = "toast" + (err ? " err" : "");
  d.textContent = msg;
  $("#toasts").appendChild(d);
  setTimeout(() => d.remove(), err ? 6000 : 3000);
}
function copy(t) { navigator.clipboard?.writeText(t).then(() => toast("Copié")).catch(() => toast("Copie impossible", true)); }
function modal(html) { $("#modalBody").innerHTML = html; $("#modal").classList.remove("hidden"); }
function closeModal() { $("#modal").classList.add("hidden"); }
function confirmBox(text, okLabel = "Continuer") {
  return new Promise(res => {
    modal(`<p style="margin-top:8px">${text}</p><div class="row gap" style="justify-content:flex-end;margin-top:18px">
      <button id="cbNo">Annuler</button><button id="cbOk" class="primary">${esc(okLabel)}</button></div>`);
    $("#cbNo").onclick = () => { closeModal(); res(false); };
    $("#cbOk").onclick = () => { closeModal(); res(true); };
  });
}
function lsGet(k, d) { return k === "hist" ? E.store.hist() : d; }
function lsSet(k, v) { if (k === "hist") E.store.setHist(v); }
function download(name, content, type) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([content], { type }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

/* ------------------------------------------------------------------ navigation */
function show(page) {
  $$("nav button, #mobileBar button").forEach(b => b.classList.toggle("active", b.dataset.page === page));
  $("#moreBtn").classList.toggle("active", ["cases", "watch", "labels", "guide", "settings", "about"].includes(page));
  $("#moreMenu").classList.add("hidden");
  $$(".page").forEach(p => p.classList.toggle("active", p.id === "page-" + page));
  $("main").scrollTop = 0;
  if (page === "home") renderHomeHist();
  if (page === "guide") renderGuide();
  if (page === "graph") G.resize();
  if (page === "cases") loadCases();
  if (page === "watch") loadWatch();
  if (page === "labels") loadLabels();
  if (page === "settings") loadSettings();
}
$$("nav button[data-page], #mobileBar button[data-page], #moreMenu button[data-page]").forEach(b => b.onclick = () => show(b.dataset.page));
$("#moreBtn").onclick = e => { e.stopPropagation(); $("#moreMenu").classList.toggle("hidden"); };
document.addEventListener("click", e => { if (!e.target.closest("#moreMenu")) $("#moreMenu").classList.add("hidden"); });
$$("[data-goto]").forEach(el => el.onclick = () => show(el.dataset.goto));
function lock() { try { localStorage.removeItem("0xtrail:key"); sessionStorage.removeItem("0xtrail:key"); } catch (e) { /* rien */ } location.reload(); }
$("#lockBtn").onclick = lock; $("#lockBtn2").onclick = lock;
$("#modalClose").onclick = closeModal;
$("#modal").onclick = e => { if (e.target.id === "modal") closeModal(); };
document.addEventListener("keydown", e => { if (e.key === "Escape") closeModal(); });

/* ------------------------------------------------------------------ enquête */
let PROFILE = null;
function fillNets(sel, withDemo = true) {
  sel.innerHTML = META.networks.filter(n => withDemo || n.id !== "demo").map(n => `<option value="${n.id}">${esc(n.name)}</option>`).join("");
}
function pushHistory(chain, address, name) {
  let h = lsGet("hist", []).filter(x => !(x.chain === chain && x.address === address));
  h.unshift({ chain, address, name: name || "" });
  lsSet("hist", h.slice(0, 10));
  renderHistory();
}
function renderHistory() {
  const h = lsGet("hist", []);
  $("#history").innerHTML = h.map((x, i) => `<span class="chip" data-i="${i}" title="${esc(netName(x.chain))}">${esc(x.name || short(x.address))}</span>`).join("");
  $$("#history .chip").forEach(c => c.onclick = () => { const x = h[+c.dataset.i]; $("#netSel").value = x.chain; openAddress(x.chain, x.address); });
}
async function go() {
  const q = $("#q").value.trim();
  if (!q) return;
  try {
    const d = await api("/api/resolve?" + qs({ q, chain: $("#netSel").value }));
    if (d.chain) $("#netSel").value = d.chain;
    if (d.type === "tx") return showTx(d.chain, d.value);
    openAddress(d.chain, d.value);
  } catch (e) { toast(e.message, true); }
}
$("#goBtn").onclick = go;
$("#q").addEventListener("keydown", e => { if (e.key === "Enter") go(); });
$$("[data-demo]").forEach(el => el.onclick = () => { $("#netSel").value = "demo"; $("#q").value = el.dataset.demo; go(); });
function homeGo() { $("#netSel").value = $("#homeNet").value; $("#q").value = $("#homeQ").value; show("investigate"); go(); }
$("#homeGo").onclick = homeGo;
$("#homeQ").addEventListener("keydown", e => { if (e.key === "Enter") homeGo(); });
function renderHomeHist() {
  const h = lsGet("hist", []);
  $("#homeHist").innerHTML = h.length ? h.slice(0, 6).map((x, i) => `<div class="item slim" data-i="${i}"><div class="main"><div class="title">${esc(x.name || short(x.address, 8))}</div>
    <div class="sub mono">${esc(netName(x.chain))} · ${esc(short(x.address, 10))}</div></div><span class="muted">→</span></div>`).join("") : `<p class="muted small">Rien pour l'instant.</p>`;
  $$("#homeHist .item").forEach(c => c.onclick = () => { const x = h[+c.dataset.i]; $("#netSel").value = x.chain; openAddress(x.chain, x.address); });
}

async function openAddress(chain, address, refresh = false) {
  show("investigate");
  $("#q").value = address;
  $("#invEmpty").classList.add("hidden");
  $("#scanBox").classList.add("hidden");
  const box = $("#profile");
  box.classList.remove("hidden");
  box.innerHTML = `<div class="loading"><span class="spin"></span> Analyse de ${esc(short(address, 8))} sur ${esc(netName(chain))}…</div>`;
  try {
    const p = await api("/api/profile?" + qs({ chain, address, refresh: refresh ? 1 : 0 }));
    PROFILE = p;
    pushHistory(chain, p.address, p.label?.name);
    renderProfile(p);
  } catch (e) {
    box.innerHTML = `<div class="card" style="margin-top:20px"><b>Impossible d'analyser cette adresse.</b><p class="muted">${esc(e.message)}</p>
      <p class="muted small">Vérifie ta connexion, le réseau sélectionné, ou réessaie dans un instant (limites de débit des explorateurs gratuits).</p></div>`;
  }
}

function renderProfile(p) {
  const i = p.info, L = p.label;
  const tokUsd = (i.tokens || []).reduce((s, t) => s + (t.fake ? 0 : (t.usd || 0)), 0);
  const html = `
  <div class="phead">
    <div style="min-width:0;flex:1">
      <div class="muted small">${esc(netName(p.chain))}${i.is_contract ? " · contrat" : ""}${i.ens ? " · " + esc(i.ens) : ""}</div>
      <div class="paddr">${esc(p.address)} <button class="mini" id="pCopy">copier</button></div>
      <div class="row gap wrap" style="margin-top:8px">${badge(L) || '<span class="badge">Portefeuille sans label</span>'}${(L.tags || []).slice(1, 4).map(t => `<span class="badge">${esc(t)}</span>`).join("")}</div>
    </div>
    <div class="actions">
      <button id="pGraph" class="primary">Ajouter au graphe</button>
      <button id="pTrace">Tracer</button>
      <button id="pWatch">${p.watched ? "Suivie ✓" : "Surveiller"}</button>
      <button id="pLabel">Label</button>
      <button id="pCsv">CSV</button>
      <button id="pRefresh" title="Recharger sans cache">↻</button>
      ${p.explorer ? `<a href="${esc(p.explorer)}" target="_blank" rel="noopener"><button>Explorateur ↗</button></a>` : ""}
    </div>
  </div>
  <div class="stats">
    <div class="stat"><div class="k">Solde</div><div class="v">${fmtNum(i.balance, 6)} ${esc(i.symbol)}</div><div class="s">${fmtUsd(i.balance_usd)}</div></div>
    <div class="stat"><div class="k">Tokens</div><div class="v">${fmtUsd(tokUsd)}</div><div class="s">${(i.tokens || []).length} actif(s)</div></div>
    <div class="stat"><div class="k">Transactions</div><div class="v">${i.tx_count ? fmtNum(i.tx_count, 0) : "—"}</div><div class="s">${p.transfers_total} transferts chargés</div></div>
    <div class="stat"><div class="k">Première activité</div><div class="v" style="font-size:15px">${fmtDay(i.first_seen)}</div><div class="s">dans l'historique chargé</div></div>
    <div class="stat"><div class="k">Dernière activité</div><div class="v" style="font-size:15px">${fmtDay(i.last_seen)}</div><div class="s">${i.last_seen ? ago(i.last_seen) : ""}</div></div>
    <div class="stat"><div class="k">Contreparties</div><div class="v">${p.counterparties.length}</div><div class="s">${p.counterparties.filter(c => c.label.category !== "wallet").length} identifiées</div></div>
  </div>
  <div class="tabs"><button data-tab="sy" class="active">Synthèse</button><button data-tab="tr">Transferts <span class="cnt">${p.transfers_total}</span></button>
    <button data-tab="cp">Contreparties <span class="cnt">${p.counterparties.length}</span></button><button data-tab="act">Activité</button><button data-tab="tok">Tokens <span class="cnt">${(i.tokens || []).length}</span></button></div>
  <div id="tab-sy"></div><div id="tab-tr" class="hidden"></div><div id="tab-cp" class="hidden"></div><div id="tab-act" class="hidden"></div><div id="tab-tok" class="hidden"></div>`;
  $("#profile").innerHTML = html;
  $$("#profile .tabs button").forEach(b => b.onclick = () => {
    $$("#profile .tabs button").forEach(x => x.classList.toggle("active", x === b));
    ["sy", "tr", "cp", "act", "tok"].forEach(t => $("#tab-" + t).classList.toggle("hidden", t !== b.dataset.tab));
  });
  $("#pCopy").onclick = () => copy(p.address);
  $("#pGraph").onclick = () => { G.addFromProfile(p); show("graph"); };
  $("#pTrace").onclick = () => { $("#tAddr").value = p.address; $("#tNet").value = p.chain; show("trace"); };
  $("#pWatch").onclick = async () => {
    if (p.watched) return show("watch");
    await api("/api/watch", { body: { chain: p.chain, address: p.address, name: L.name || short(p.address) } });
    p.watched = true; $("#pWatch").textContent = "Suivie ✓"; toast("Adresse ajoutée à la surveillance");
  };
  $("#pLabel").onclick = () => labelDialog(p.chain, p.address, L, () => openAddress(p.chain, p.address));
  $("#pCsv").onclick = () => download(`0xtrail_${p.address.slice(0, 12)}.csv`, E.csv(p), "text/csv;charset=utf-8");
  $("#pRefresh").onclick = () => openAddress(p.chain, p.address, true);
  renderSynthesis(p);
  renderTransfers(p);
  renderCounterparties(p);
  renderActivity(p);
  renderTokens(p);
}
function ago(t) {
  const s = Date.now() / 1000 - t;
  if (s < 3600) return `il y a ${Math.max(1, Math.round(s / 60))} min`;
  if (s < 86400) return `il y a ${Math.round(s / 3600)} h`;
  if (s < 86400 * 60) return `il y a ${Math.round(s / 86400)} j`;
  return `il y a ${Math.round(s / 86400 / 30)} mois`;
}

function renderSynthesis(p) {
  const k = p.insights, r = p.risk, L = p.label;
  const lnk = (a, lab) => a ? `<span class="addr" data-a="${esc(a)}">${esc(short(a, 8))}</span> ${badge(lab, false)}` : "—";
  const txl = t => t ? `${fmtNum(t.value)} ${esc(t.asset)} · ${fmtUsd(t.usd)} · ${fmtDate(t.ts)} ${t.url ? `<a href="${esc(t.url)}" target="_blank" rel="noopener" class="small">tx ↗</a>` : ""}` : "—";
  const cpLab = {}; p.counterparties.forEach(c => cpLab[c.address] = c.label);
  $("#tab-sy").innerHTML = `
  <div class="grid-sy">
    <div class="card"><h3>En bref</h3><p class="summary">${esc(p.summary)}</p>
      ${L.note ? `<h3 style="margin-top:14px">Ta note</h3><p>${esc(L.note)}</p>` : ""}</div>
    <div class="card"><h3>Score de risque</h3>
      <div class="risk"><div class="risk-num">${r.score}<span>/100</span></div><div class="risk-lvl ${r.score >= 60 ? "hi" : r.score >= 25 ? "mid" : ""}">${esc(r.level)}</div></div>
      <div class="meter"><div style="width:${r.score}%"></div></div>
      ${r.factors.length ? `<ul class="factors">${r.factors.map(f => `<li><span>${esc(f.why)}</span><b>${f.pts > 0 ? "+" : ""}${f.pts}</b></li>`).join("")}</ul>` : `<p class="muted small">Aucun indicateur de risque dans l'historique chargé.</p>`}
      <p class="muted small">Indicatif : basé sur les labels publics et le comportement visible, pas une preuve.</p></div>
  </div>
  ${p.alerts.length ? `<h3 style="margin:18px 0 10px">Alertes (${p.alerts.length})</h3><div class="alerts">${p.alerts.map(a => `<div class="alert ${a.level}"><span class="lv">${a.level === "high" ? "ALERTE" : a.level === "medium" ? "ATTENTION" : "INFO"}</span>
     <div><div class="t">${esc(a.title)}</div><div class="muted small">${esc(a.text)}</div></div>
     ${a.address ? `<button class="mini" style="margin-left:auto" data-open="${esc(a.address)}">ouvrir</button>` : ""}</div>`).join("")}</div>` : `<p class="muted" style="margin:16px 0">Aucune alerte.</p>`}
  <h3 style="margin:18px 0 10px">Faits clés</h3>
  <div class="facts">
    <div class="fact"><div class="k">Premier financement <span class="tip" title="La toute première entrée d'argent visible. Souvent la meilleure piste : un exchange, un autre portefeuille du même propriétaire, un mixer…">?</span></div>
      <div class="v">${k.first_funder ? `${lnk(k.first_funder.address, k.first_funder.label)}<div class="small muted">${fmtNum(k.first_funder.value)} ${esc(k.first_funder.asset)} le ${fmtDate(k.first_funder.ts)} ${k.first_funder.url ? `<a href="${esc(k.first_funder.url)}" target="_blank" rel="noopener">tx ↗</a>` : ""}</div>` : "—"}</div></div>
    <div class="fact"><div class="k">Total reçu / envoyé</div><div class="v">${fmtUsd(k.in_usd)} <span class="muted">en ${k.in_count} fois</span><br>${fmtUsd(k.out_usd)} <span class="muted">en ${k.out_count} fois</span></div></div>
    <div class="fact"><div class="k">Dépôts vers des exchanges <span class="tip" title="Là où l'argent quitte la blockchain publique. Un exchange peut identifier son client sur demande de la justice.">?</span></div>
      <div class="v">${k.exchange_deposits.length ? k.exchange_deposits.slice(0, 5).map(x => `<div>${lnk(x.address, cpLab[x.address])} <span class="muted small">${fmtUsd(x.usd)}</span></div>`).join("") : "—"}</div></div>
    <div class="fact"><div class="k">Retraits depuis des exchanges</div><div class="v">${k.exchange_withdrawals.length ? k.exchange_withdrawals.slice(0, 5).map(x => `<div>${lnk(x.address, cpLab[x.address])} <span class="muted small">${fmtUsd(x.usd)}</span></div>`).join("") : "—"}</div></div>
    <div class="fact"><div class="k">Plus grosse entrée</div><div class="v">${k.largest_in ? `${lnk(k.largest_in.from, cpLab[k.largest_in.from])}<div class="small">${txl(k.largest_in)}</div>` : "—"}</div></div>
    <div class="fact"><div class="k">Plus grosse sortie</div><div class="v">${k.largest_out ? `${lnk(k.largest_out.to, cpLab[k.largest_out.to])}<div class="small">${txl(k.largest_out)}</div>` : "—"}</div></div>
    <div class="fact"><div class="k">Rythme</div><div class="v">${k.active_days} jour(s) actif(s)<br><span class="muted small">plus longue pause : ${k.longest_gap_days} j</span></div></div>
    <div class="fact"><div class="k">Actifs utilisés</div><div class="v">${k.assets.slice(0, 6).map(a => `<div><b>${esc(a.asset)}</b> <span class="muted small">↓${fmtNum(a.in, 4)} ↑${fmtNum(a.out, 4)}</span></div>`).join("") || "—"}</div></div>
  </div>
  <div class="card next"><h3>Prochaines étapes suggérées</h3><ul>${nextSteps(p).map(x => `<li>${x}</li>`).join("")}</ul></div>`;
  $$("#tab-sy .addr").forEach(a => a.onclick = () => openAddress(p.chain, a.dataset.a));
  $$("#tab-sy [data-open]").forEach(b => b.onclick = () => openAddress(p.chain, b.dataset.open));
}
function nextSteps(p) {
  const k = p.insights, s = [], c = p.label.category;
  if (c === "exchange" || c === "service") return ["C'est un service : inutile de tracer au-delà. Note le nom de l'exchange et les hashes des dépôts : ce sont les preuves à transmettre (plainte, exchange)."];
  if (k.first_funder && !["exchange", "service"].includes(k.first_funder.label.category)) s.push("Ouvre le <b>premier financement</b> : c'est souvent un autre portefeuille du même propriétaire.");
  if (k.out_count) s.push("Lance un <b>traçage</b> (bouton Tracer) pour suivre les sorties jusqu'aux exchanges.");
  if (p.alerts.some(a => a.title.startsWith("Passage par un bridge"))) s.push("Des fonds sont passés par un <b>bridge</b> : récupère la tx et continue sur le réseau d'arrivée (bouton Multi-réseaux pour les adresses 0x).");
  if (p.chain !== "bitcoin" && p.chain !== "tron" && p.chain !== "demo") s.push("Clique <b>Multi-réseaux</b> : la même adresse 0x peut être active sur Base, Arbitrum, Polygon…");
  if (p.stats.tz_guess) s.push("Regarde l'onglet <b>Activité</b> : les heures d'envoi donnent un indice de fuseau horaire.");
  s.push("Ajoute l'adresse au <b>graphe</b> et enregistre un <b>dossier</b> pour garder les preuves.");
  return s;
}

function renderTransfers(p) {
  const assets = [...new Set(p.transfers.map(t => t.asset))];
  const box = $("#tab-tr");
  box.innerHTML = `<div class="filters">
    <input id="fTxt" placeholder="Filtrer : adresse, hash, label…">
    <select id="fDir"><option value="">Tous sens</option><option value="in">Entrées</option><option value="out">Sorties</option></select>
    <select id="fAsset"><option value="">Tous actifs</option>${assets.map(a => `<option>${esc(a)}</option>`).join("")}</select>
    <input id="fMin" type="number" placeholder="min $" style="width:100px;flex:none">
    <label class="check small"><input type="checkbox" id="fSpam" checked> masquer spam</label></div>
    <div class="tablebox"><table class="t"><thead><tr><th>Date</th><th>Sens</th><th>Contrepartie</th><th class="num">Montant</th><th>Actif</th><th class="num">Valeur</th><th>Tx</th></tr></thead><tbody id="trBody"></tbody></table></div>
    <div class="muted small" id="trCount" style="margin-top:6px"></div>`;
  const cpLab = {};
  p.counterparties.forEach(c => cpLab[c.address] = c.label);
  const draw = () => {
    const txt = $("#fTxt").value.toLowerCase(), dir = $("#fDir").value, as = $("#fAsset").value, min = parseFloat($("#fMin").value) || 0, spam = $("#fSpam").checked;
    const rows = p.transfers.filter(t => (!dir || t.dir === dir) && (!as || t.asset === as) && (!spam || !(t.fake || t.poison)) && ((t.usd || 0) >= min || !min) &&
      (!txt || (t.cp || "").toLowerCase().includes(txt) || (t.hash || "").toLowerCase().includes(txt) || ((cpLab[t.cp] || {}).name || "").toLowerCase().includes(txt)));
    $("#trBody").innerHTML = rows.slice(0, 800).map(t => `<tr class="${t.fake || t.poison || !t.ok ? "strike" : ""}">
      <td class="small">${fmtDate(t.ts)}</td><td><span class="dir ${t.dir}">${t.dir === "in" ? "IN" : "OUT"}</span></td>
      <td><span class="addr" data-a="${esc(t.cp)}">${esc(short(t.cp))}</span> ${badge(cpLab[t.cp], false)}${t.fake ? ' <span class="badge">faux token</span>' : ""}${t.poison ? ' <span class="badge">valeur 0</span>' : ""}</td>
      <td class="num">${fmtNum(t.value)}</td><td>${esc(t.asset)}</td><td class="num">${fmtUsd(t.usd)}</td>
      <td>${t.url ? `<a href="${esc(t.url)}" target="_blank" rel="noopener" class="mono small">${esc(short(t.hash, 5))}</a>` : esc(short(t.hash, 5))}</td></tr>`).join("") ||
      `<tr><td colspan="7" class="muted" style="text-align:center;padding:24px">Aucun transfert.</td></tr>`;
    $("#trCount").textContent = `${rows.length} transfert(s) affiché(s) sur ${p.transfers.length}` + (p.transfers_total > p.transfers.length ? ` (${p.transfers_total} chargés)` : "") + " · augmente « pages d'historique » dans Paramètres pour remonter plus loin.";
    $$("#trBody .addr").forEach(a => a.onclick = () => openAddress(p.chain, a.dataset.a));
  };
  ["fTxt", "fDir", "fAsset", "fMin", "fSpam"].forEach(id => $("#" + id).addEventListener("input", draw));
  draw();
}

function renderCounterparties(p) {
  let sortKey = "total_usd", asc = false;
  const box = $("#tab-cp");
  const draw = () => {
    const rows = [...p.counterparties].sort((a, b) => {
      const va = sortKey === "label" ? (a.label.name || "") : a[sortKey] || 0, vb = sortKey === "label" ? (b.label.name || "") : b[sortKey] || 0;
      return (va > vb ? 1 : va < vb ? -1 : 0) * (asc ? 1 : -1);
    });
    box.innerHTML = `<div class="tablebox"><table class="t"><thead><tr><th data-k="address">Adresse</th><th data-k="label">Label</th><th data-k="in_usd" class="num">Reçu de</th>
      <th data-k="out_usd" class="num">Envoyé à</th><th data-k="count" class="num">Tx</th><th data-k="last">Dernier</th><th></th></tr></thead><tbody>
      ${rows.map(c => `<tr><td><span class="addr" data-a="${esc(c.address)}">${esc(short(c.address, 8))}</span></td><td>${badge(c.label)}</td>
      <td class="num">${c.in_usd ? fmtUsd(c.in_usd) : assetsTxt(c.assets, "in")}</td><td class="num">${c.out_usd ? fmtUsd(c.out_usd) : assetsTxt(c.assets, "out")}</td>
      <td class="num">${c.count}</td><td class="small">${fmtDay(c.last)}</td><td><button class="mini" data-g="${esc(c.address)}">+ graphe</button></td></tr>`).join("")}
      </tbody></table></div>`;
    $$("#tab-cp th").forEach(th => th.onclick = () => { if (!th.dataset.k) return; if (sortKey === th.dataset.k) asc = !asc; else { sortKey = th.dataset.k; asc = false; } draw(); });
    $$("#tab-cp .addr").forEach(a => a.onclick = () => openAddress(p.chain, a.dataset.a));
    $$("#tab-cp [data-g]").forEach(b => b.onclick = () => { G.addPair(p, b.dataset.g); toast("Ajouté au graphe"); });
  };
  draw();
}
function assetsTxt(assets, k) {
  const e = Object.entries(assets || {}).filter(([, v]) => v[k] > 0);
  return e.length ? e.slice(0, 2).map(([a, v]) => `${fmtNum(v[k], 4)} ${esc(a)}`).join("<br>") : "—";
}

function renderActivity(p) {
  const s = p.stats, h = s.hours_utc, mx = Math.max(1, ...h);
  const off = s.tz_guess ? s.tz_guess.utc_offset : 0;
  const quiet = new Set();
  if (s.tz_guess) for (let k = 0; k < 6; k++) quiet.add((s.tz_guess.quiet_start_utc + k) % 24);
  const months = Object.entries(s.months).slice(-24), mm = Math.max(1, ...months.map(([, v]) => v.in + v.out));
  const days = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"], md = Math.max(1, ...s.weekdays);
  $("#tab-act").innerHTML = `<div class="grid2">
   <div class="card"><h3>Heures d'envoi (UTC)</h3>
     <div class="bars">${h.map((v, i) => `<div class="${quiet.has(i) ? "dim" : ""}" style="height:${(v / mx) * 100}%" title="${i}h UTC : ${v} envoi(s)"></div>`).join("")}</div>
     <div class="bars-x">${h.map((_, i) => `<span>${i % 3 === 0 ? i : ""}</span>`).join("")}</div>
     ${s.tz_guess ? `<p>Fenêtre la plus calme : <b>${s.tz_guess.quiet_start_utc}h – ${s.tz_guess.quiet_end_utc}h UTC</b>. Si c'est la nuit du propriétaire,
       son fuseau serait vers <b>UTC${off >= 0 ? "+" : ""}${off}</b>${tzHint(off)}.</p>
       <p class="muted small">Confiance ${esc(s.tz_guess.confidence)} (${s.tz_guess.samples} envois). C'est un indice, pas une preuve : bots, VPN de planning et horaires décalés faussent tout.</p>`
      : `<p class="muted">Pas assez d'envois (minimum 8) pour estimer un fuseau horaire.</p>`}
   </div>
   <div class="card"><h3>Jours d'envoi</h3>
     <div class="bars" style="height:110px">${s.weekdays.map((v, i) => `<div style="height:${(v / md) * 100}%" title="${days[i]} : ${v}"></div>`).join("")}</div>
     <div class="bars-x">${days.map(d => `<span>${d}</span>`).join("")}</div>
     <h3 style="margin-top:18px">Volume mensuel ($)</h3>
     <div class="bars" style="height:110px">${months.map(([m, v]) => `<div style="height:${((v.in + v.out) / mm) * 100}%" title="${m} : ${fmtUsd(v.in)} entrant, ${fmtUsd(v.out)} sortant, ${v.n} tx"></div>`).join("") || ""}</div>
     <div class="bars-x">${months.map(([m], i) => `<span>${i % 3 === 0 ? m.slice(2) : ""}</span>`).join("")}</div>
   </div></div>`;
}
function tzHint(off) {
  const m = { "-8": "côte ouest US", "-7": "Rocheuses US", "-6": "centre US", "-5": "côte est US", "-4": "côte est US (été)", "-3": "Brésil / Argentine", "0": "Royaume-Uni / Portugal",
    "1": "France / Europe centrale", "2": "Europe de l'Est / Europe (été)", "3": "Russie (Moscou) / Turquie", "4": "Golfe", "5": "Pakistan", "7": "Asie du Sud-Est", "8": "Chine / Singapour", "9": "Corée / Japon", "10": "Australie Est" };
  return m[String(off)] ? ` (ex. ${m[String(off)]})` : "";
}
function renderTokens(p) {
  const t = p.info.tokens || [];
  $("#tab-tok").innerHTML = t.length ? `<div class="tablebox"><table class="t"><thead><tr><th>Token</th><th>Contrat</th><th class="num">Solde</th><th class="num">Valeur</th></tr></thead><tbody>
    ${t.map(x => `<tr class="${x.fake ? "strike" : ""}"><td>${esc(x.symbol)} ${x.fake ? '<span class="badge">faux token probable</span>' : ""}<div class="muted small">${esc(x.name || "")}</div></td>
    <td class="mono small">${esc(short(x.contract, 8))}</td><td class="num">${x.balance === null ? esc(x.raw || "?") : fmtNum(x.balance, 4)}</td><td class="num">${fmtUsd(x.usd)}</td></tr>`).join("")}
    </tbody></table></div>` : `<p class="muted">Aucun token détecté.</p>`;
}

/* ---------- transaction ---------- */
async function showTx(chain, hash) {
  modal(`<div class="loading"><span class="spin"></span> Chargement de la transaction…</div>`);
  try {
    const t = await api("/api/tx?" + qs({ chain, hash }));
    const L = t.labels || {};
    const a = x => x ? `<span class="addr" data-a="${esc(x)}">${esc(short(x, 8))}</span> ${badge(L[x], false)}` : "—";
    let body = `<h3>Transaction · ${esc(netName(chain))}</h3><div class="paddr" style="font-size:12.5px">${esc(hash)} <button class="mini" id="txCopy">copier</button></div>
      <div class="kv"><div>Date</div><div>${fmtDate(t.ts)}</div><div>Bloc</div><div>${esc(t.block ?? "—")}</div>`;
    if (chain === "bitcoin") {
      body += `<div>Frais</div><div>${fmtNum(t.fee, 8)} BTC</div></div><div class="grid2"><div><h3>Entrées</h3>${t.inputs.map(i => `<div class="txline">${a(i.address)}<span>${fmtNum(i.value, 8)}</span></div>`).join("")}</div>
        <div><h3>Sorties</h3>${t.outputs.map(o => `<div class="txline">${a(o.address)}<span>${fmtNum(o.value, 8)}</span></div>`).join("")}</div></div>`;
    } else {
      body += `<div>De</div><div>${a(t.from)}</div><div>Vers</div><div>${a(t.to)}</div><div>Valeur</div><div>${fmtNum(t.value)} ${esc(t.asset)} · ${fmtUsd(t.usd)}</div>
        <div>Statut</div><div>${esc(t.status || "—")}</div><div>Méthode</div><div>${esc(t.method || "—")}</div><div>Frais</div><div>${fmtNum(t.fee, 8)}</div></div>
        ${(t.transfers || []).length ? `<h3>Transferts de tokens</h3>${t.transfers.map(x => `<div class="txline"><span>${a(x.from)} → ${a(x.to)}</span><span>${fmtNum(x.value)} ${esc(x.asset)}</span></div>`).join("")}` : ""}`;
    }
    body += t.url ? `<p><a href="${esc(t.url)}" target="_blank" rel="noopener">Voir sur l'explorateur ↗</a></p>` : "";
    modal(body);
    $("#txCopy").onclick = () => copy(hash);
    $$("#modalBody .addr").forEach(x => x.onclick = () => { closeModal(); openAddress(chain, x.dataset.a); });
  } catch (e) { modal(`<p><b>Transaction introuvable.</b></p><p class="muted">${esc(e.message)}</p>`); }
}

/* ---------- scan multi-réseaux ---------- */
$("#scanBtn").onclick = async () => {
  const q = $("#q").value.trim().toLowerCase();
  if (!/^0x[0-9a-f]{40}$/.test(q)) return toast("Le scan multi-réseaux marche avec une adresse EVM (0x…)", true);
  const box = $("#scanBox");
  $("#invEmpty").classList.add("hidden"); $("#profile").classList.add("hidden");
  box.classList.remove("hidden");
  box.innerHTML = `<div class="loading"><span class="spin"></span> Scan de ${META.networks.filter(n => n.family === "evm").length} réseaux EVM…</div>`;
  try {
    const r = await api("/api/scan?" + qs({ address: q }));
    box.innerHTML = `<h3 style="margin-top:20px">Activité de ${esc(short(q, 8))} par réseau</h3><div class="list">${r.map(n => `<div class="item">
      <div class="main"><div class="title">${esc(n.name)}</div><div class="sub">${n.error ? esc(n.error) : `${fmtNum(n.tx_count, 0)} tx · ${fmtNum(n.balance)} ${esc(n.symbol)} (${fmtUsd(n.balance_usd)}) · ${n.tokens} token(s)`}</div></div>
      ${!n.error && n.tx_count ? `<button data-c="${n.chain}" class="primary">Analyser</button>` : `<span class="muted small">${n.error ? "erreur" : "aucune activité"}</span>`}</div>`).join("")}</div>`;
    $$("#scanBox [data-c]").forEach(b => b.onclick = () => { $("#netSel").value = b.dataset.c; openAddress(b.dataset.c, q); });
  } catch (e) { box.innerHTML = `<p class="muted">${esc(e.message)}</p>`; }
};

/* ---------- labels (boîte de dialogue) ---------- */
function labelDialog(chain, address, current, after) {
  const cur = current && current.source === "perso" ? current : { name: current?.name || "", category: current?.category || "suspect", note: "" };
  modal(`<h3>Label perso</h3><div class="paddr" style="font-size:12.5px">${esc(address)}</div>
   <div class="form-grid" style="grid-template-columns:2fr 1fr"><label>Nom<input id="ldName" value="${esc(cur.name)}"></label>
   <label>Catégorie<select id="ldCat">${Object.entries(META.categories).map(([k, v]) => `<option value="${k}" ${k === cur.category ? "selected" : ""}>${esc(v)}</option>`).join("")}</select></label></div>
   <label class="block">Note<textarea id="ldNote">${esc(cur.note || "")}</textarea></label>
   <div class="row gap" style="justify-content:flex-end">${current?.source === "perso" ? '<button id="ldDel" class="danger">Supprimer</button>' : ""}<button id="ldOk" class="primary">Enregistrer</button></div>`);
  $("#ldOk").onclick = async () => {
    await api("/api/labels", { body: { chain, address, name: $("#ldName").value, category: $("#ldCat").value, note: $("#ldNote").value } });
    closeModal(); toast("Label enregistré"); G.relabel(address, { name: $("#ldName").value, category: $("#ldCat").value, source: "perso" }); after && after();
  };
  const d = $("#ldDel");
  if (d) d.onclick = async () => { await api("/api/labels?" + qs({ chain, address }), { method: "DELETE" }); closeModal(); toast("Label supprimé"); after && after(); };
}

/* ================================================================== GRAPHE */
const G = (() => {
  const cv = $("#graph"), ctx = cv.getContext("2d");
  const S = { nodes: new Map(), edges: new Map(), chain: null, caseId: null, notes: "", paths: [], sel: null,
    view: { x: 0, y: 0, k: 1 }, frozen: false, alpha: 0, start: null };
  let W = 0, H = 0, dpr = 1, drag = null, hover = null;

  function resize() {
    const r = cv.getBoundingClientRect();
    dpr = window.devicePixelRatio || 1; W = r.width; H = r.height;
    cv.width = Math.max(1, W * dpr); cv.height = Math.max(1, H * dpr);
  }
  window.addEventListener("resize", resize);
  const key = (a, b) => a + ">" + b;
  function setChain(chain) {
    if (S.chain && S.chain !== chain && S.nodes.size) return false;
    S.chain = chain; return true;
  }
  async function ensureChain(chain) {
    if (setChain(chain)) return true;
    const ok = await confirmBox(`Le graphe contient déjà des adresses ${esc(netName(S.chain))}. Vider le graphe pour passer sur ${esc(netName(chain))} ?`, "Vider et continuer");
    if (ok) { clear(); S.chain = chain; }
    return ok;
  }
  function addNode(id, label, near, extra = {}) {
    let n = S.nodes.get(id);
    if (n) { if (label && (!n.label || n.label.source !== "perso")) n.label = label; Object.assign(n, extra); return n; }
    const p = near ? S.nodes.get(near) : null;
    const ang = Math.random() * Math.PI * 2, r = 120 + Math.random() * 60;
    n = { id, label: label || { category: "wallet", name: "" }, x: p ? p.x + Math.cos(ang) * r : (Math.random() - .5) * 200,
      y: p ? p.y + Math.sin(ang) * r : (Math.random() - .5) * 200, vx: 0, vy: 0, pinned: false, note: "", ...extra };
    S.nodes.set(id, n); return n;
  }
  function addEdge(e) {
    const k = key(e.from, e.to), o = S.edges.get(k);
    if (o) {
      const seen = new Set(o.txs.map(t => t.hash + t.asset + t.value));
      e.txs.forEach(t => { if (!seen.has(t.hash + t.asset + t.value)) { o.txs.push(t); } });
      o.usd = Math.max(o.usd, e.usd); o.count = Math.max(o.count, e.count);
      Object.entries(e.assets || {}).forEach(([a, v]) => o.assets[a] = Math.max(o.assets[a] || 0, v));
      return o;
    }
    const n = { from: e.from, to: e.to, usd: e.usd || 0, count: e.count || 1, assets: { ...(e.assets || {}) }, first: e.first, last: e.last, txs: [...(e.txs || [])] };
    S.edges.set(k, n); return n;
  }
  function kick() { S.alpha = 1; }
  function changed() {
    $("#gEmpty").classList.toggle("hidden", S.nodes.size > 0);
    $("#graphCount").textContent = S.nodes.size || "";
    kick();
  }
  async function addFromProfile(p) {
    if (!await ensureChain(p.chain)) return;
    const n = addNode(p.address, p.label, null);
    if (!S.start) { S.start = p.address; n.start = true; }
    select({ type: "node", id: p.address });
    changed();
    await expand(p.address, "both", 8);
  }
  async function addPair(p, cp) {
    if (!await ensureChain(p.chain)) return;
    addNode(p.address, p.label, null);
    const c = p.counterparties.find(x => x.address === cp);
    addNode(cp, c ? c.label : null, p.address);
    const d = await api("/api/neighbors?" + qs({ chain: p.chain, address: p.address, dir: "both", limit: 400 }));
    d.edges.filter(e => (e.from === cp || e.to === cp)).forEach(addEdge);
    changed();
  }
  async function expand(id, dir, limit = 10) {
    if (!S.chain) return;
    const min = parseFloat($("#gMin").value) || 0;
    toast(`Chargement des ${dir === "out" ? "sorties" : dir === "in" ? "entrées" : "flux"}…`);
    try {
      const d = await api("/api/neighbors?" + qs({ chain: S.chain, address: id, dir, min_usd: min, limit }));
      const lab = {}; d.nodes.forEach(n => lab[n.id] = n.label);
      d.edges.forEach(e => { addNode(e.from, lab[e.from], id); addNode(e.to, lab[e.to], id); addEdge(e); });
      if (!d.edges.length) toast("Aucun flux trouvé avec ce filtre");
      else if (d.total_edges > d.edges.length) toast(`${d.edges.length} contreparties ajoutées sur ${d.total_edges} (les plus grosses)`);
      changed(); renderPanel();
    } catch (e) { toast(e.message, true); }
  }
  async function loadTrace(r) {
    if (!await ensureChain(r.chain)) return;
    const byLevel = {};
    r.nodes.forEach(n => { (byLevel[n.level] = byLevel[n.level] || []).push(n); });
    Object.entries(byLevel).forEach(([lvl, arr]) => arr.forEach((n, i) => {
      const x = (r.direction === "in" ? -1 : 1) * lvl * 230 - 300, y = (i - (arr.length - 1) / 2) * 90;
      const node = addNode(n.id, n.label, null);
      if (!node.placed) { node.x = x; node.y = y; node.placed = true; }
      if (n.start) { node.start = true; S.start = S.start || n.id; }
      if (n.terminal) node.terminal = true;
    }));
    r.edges.forEach(addEdge);
    S.paths = r.paths || [];
    changed(); renderPanel(); setTimeout(fit, 400);
  }
  function remove(id) {
    S.nodes.delete(id);
    [...S.edges.keys()].forEach(k => { const e = S.edges.get(k); if (e.from === id || e.to === id) S.edges.delete(k); });
    if (S.start === id) S.start = null;
    S.sel = null; changed(); renderPanel();
  }
  function clear() {
    S.nodes.clear(); S.edges.clear(); S.chain = null; S.caseId = null; S.notes = ""; S.paths = []; S.sel = null; S.start = null;
    $("#gCaseName").value = ""; S.view = { x: 0, y: 0, k: 1 }; changed(); renderPanel();
  }
  function relabel(id, label) { const n = S.nodes.get(id); if (n) { n.label = label; renderPanel(); } }

  /* ---------- simulation ---------- */
  function step() {
    if (S.frozen || S.alpha < 0.005) return;
    const ns = [...S.nodes.values()];
    for (let i = 0; i < ns.length; i++) for (let j = i + 1; j < ns.length; j++) {
      const a = ns[i], b = ns[j];
      let dx = b.x - a.x, dy = b.y - a.y, d2 = dx * dx + dy * dy;
      if (d2 < 1) { dx = Math.random(); dy = Math.random(); d2 = 1; }
      if (d2 > 640000) continue;
      const f = 4200 / d2 * S.alpha, d = Math.sqrt(d2);
      a.vx -= dx / d * f; a.vy -= dy / d * f; b.vx += dx / d * f; b.vy += dy / d * f;
    }
    S.edges.forEach(e => {
      const a = S.nodes.get(e.from), b = S.nodes.get(e.to); if (!a || !b) return;
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.sqrt(dx * dx + dy * dy) || 1;
      const f = (d - 150) * 0.018 * S.alpha;
      a.vx += dx / d * f; a.vy += dy / d * f; b.vx -= dx / d * f; b.vy -= dy / d * f;
    });
    ns.forEach(n => {
      n.vx -= n.x * 0.0015 * S.alpha; n.vy -= n.y * 0.0015 * S.alpha;
      if (n.pinned || (drag && drag.node === n)) { n.vx = n.vy = 0; return; }
      n.vx *= 0.82; n.vy *= 0.82;
      n.x += Math.max(-30, Math.min(30, n.vx)); n.y += Math.max(-30, Math.min(30, n.vy));
    });
    S.alpha *= 0.985;
  }

  /* ---------- rendu ---------- */
  const toScreen = (x, y) => [(x - S.view.x) * S.view.k + W / 2, (y - S.view.y) * S.view.k + H / 2];
  const toWorld = (sx, sy) => [(sx - W / 2) / S.view.k + S.view.x, (sy - H / 2) / S.view.k + S.view.y];
  const radius = n => n.start ? 14 : ({ exchange: 13, mixer: 12, bridge: 12, flagged: 12, service: 11 }[n.label.category] || 9);
  const ewidth = e => Math.min(7, 1 + Math.log10((e.usd || 0) + 1) / 1.2);
  function drawShape(n, x, y, r, sel) {
    const c = n.label.category;
    ctx.lineWidth = sel ? 2.6 : 1.6;
    ctx.strokeStyle = "#fff"; ctx.fillStyle = "#000";
    ctx.setLineDash([]);
    ctx.beginPath();
    if (c === "exchange") { ctx.rect(x - r, y - r, 2 * r, 2 * r); ctx.fillStyle = "#fff"; ctx.fill(); ctx.stroke(); }
    else if (c === "bridge") { ctx.moveTo(x, y - r * 1.2); ctx.lineTo(x + r * 1.2, y); ctx.lineTo(x, y + r * 1.2); ctx.lineTo(x - r * 1.2, y); ctx.closePath(); ctx.fill(); ctx.stroke(); }
    else if (c === "contract" || c === "defi") { roundRect(x - r, y - r, 2 * r, 2 * r, 4); ctx.fill(); ctx.stroke(); }
    else if (c === "mixer") { ctx.arc(x, y, r, 0, 7); ctx.fill(); ctx.setLineDash([3, 3]); ctx.stroke(); ctx.setLineDash([]); ctx.beginPath(); ctx.arc(x, y, r * .45, 0, 7); ctx.fillStyle = "#fff"; ctx.fill(); }
    else if (c === "flagged") { ctx.arc(x, y, r, 0, 7); ctx.fillStyle = "#fff"; ctx.fill(); ctx.fillStyle = "#000"; ctx.font = `bold ${r * 1.3}px Segoe UI`; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText("!", x, y + 1); }
    else if (c === "service") { ctx.arc(x, y, r, 0, 7); ctx.fillStyle = "#888"; ctx.fill(); ctx.stroke(); }
    else if (c === "suspect") { ctx.arc(x, y, r, 0, 7); ctx.fillStyle = "#ccc"; ctx.fill(); ctx.stroke(); }
    else if (c === "victim") { ctx.arc(x, y, r, 0, 7); ctx.fill(); ctx.stroke(); ctx.beginPath(); ctx.arc(x, y, r * .35, 0, 7); ctx.fillStyle = "#fff"; ctx.fill(); }
    else { ctx.arc(x, y, r, 0, 7); ctx.fill(); ctx.stroke(); }
    if (n.start) { ctx.beginPath(); ctx.arc(x, y, r + 6, 0, 7); ctx.lineWidth = 1; ctx.strokeStyle = "rgba(255,255,255,.6)"; ctx.stroke(); }
    if (sel) { ctx.beginPath(); ctx.arc(x, y, r + 10, 0, 7); ctx.strokeStyle = "rgba(255,255,255,.25)"; ctx.lineWidth = 6; ctx.stroke(); }
    if (n.pinned) { ctx.beginPath(); ctx.arc(x + r * .8, y - r * .8, 2.5, 0, 7); ctx.fillStyle = "#fff"; ctx.fill(); }
  }
  function roundRect(x, y, w, h, r) { ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }
  function draw() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const k = S.view.k, selId = S.sel && S.sel.id;
    const near = new Set();
    if (S.sel && S.sel.type === "node") S.edges.forEach(e => { if (e.from === selId || e.to === selId) { near.add(e.from); near.add(e.to); } });
    S.edges.forEach((e, kk) => {
      const a = S.nodes.get(e.from), b = S.nodes.get(e.to); if (!a || !b) return;
      let [x1, y1] = toScreen(a.x, a.y), [x2, y2] = toScreen(b.x, b.y);
      const isSel = S.sel && S.sel.type === "edge" && S.sel.id === kk, hot = isSel || (selId && (e.from === selId || e.to === selId)) || hover === kk;
      const dx = x2 - x1, dy = y2 - y1, d = Math.hypot(dx, dy) || 1, ux = dx / d, uy = dy / d;
      const rev = S.edges.has(key(e.to, e.from)), bend = rev ? 18 : 0;
      const mx = (x1 + x2) / 2 - uy * bend, my = (y1 + y2) / 2 + ux * bend;
      ctx.strokeStyle = hot ? "rgba(255,255,255,.95)" : selId ? "rgba(255,255,255,.12)" : "rgba(255,255,255,.38)";
      ctx.lineWidth = ewidth(e) * Math.min(1.4, Math.max(.6, k));
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.quadraticCurveTo(mx, my, x2, y2); ctx.stroke();
      const bc = b.label.category, rb = radius(b) * Math.max(.55, Math.min(1.5, k)) * (bc === "exchange" || bc === "bridge" ? 1.5 : 1) + 4, tx = x2 - ux * rb, ty = y2 - uy * rb, ah = 7 + ewidth(e);
      const ax = x2 - mx, ay = y2 - my, ad = Math.hypot(ax, ay) || 1, vx = ax / ad, vy = ay / ad;
      ctx.fillStyle = ctx.strokeStyle;
      ctx.beginPath(); ctx.moveTo(tx, ty); ctx.lineTo(tx - vx * ah - vy * ah * .5, ty - vy * ah + vx * ah * .5); ctx.lineTo(tx - vx * ah + vy * ah * .5, ty - vy * ah - vx * ah * .5); ctx.closePath(); ctx.fill();
      if ((k > .75 || hot) && e.usd > 0) {
        ctx.font = "10.5px Cascadia Mono, Consolas, monospace"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
        const t = fmtUsd(e.usd), w = ctx.measureText(t).width + 8;
        ctx.fillStyle = "rgba(0,0,0,.85)"; ctx.fillRect(mx - w / 2, my - 8, w, 16);
        ctx.fillStyle = hot ? "#fff" : "#999"; ctx.fillText(t, mx, my);
      }
    });
    S.nodes.forEach(n => {
      const [x, y] = toScreen(n.x, n.y), r = radius(n) * Math.max(.55, Math.min(1.5, k));
      if (x < -60 || y < -60 || x > W + 60 || y > H + 60) return;
      ctx.globalAlpha = selId && S.sel.type === "node" && !near.has(n.id) && n.id !== selId ? .35 : 1;
      drawShape(n, x, y, r, n.id === selId);
      if (k > .45 || n.id === selId || n.label.name) {
        const t = n.label.name || short(n.id, 4);
        ctx.font = `${n.label.name ? "600 " : ""}11.5px Segoe UI, sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "top";
        ctx.fillStyle = n.label.name ? "#fff" : "#9a9a9a";
        ctx.fillText(t.length > 28 ? t.slice(0, 27) + "…" : t, x, y + r + 6);
        if (n.label.name && k > .9) { ctx.font = "10px Cascadia Mono, Consolas, monospace"; ctx.fillStyle = "#666"; ctx.fillText(short(n.id, 4), x, y + r + 20); }
      }
      ctx.globalAlpha = 1;
    });
  }
  function loop() { step(); draw(); requestAnimationFrame(loop); }

  /* ---------- interactions ---------- */
  function hit(sx, sy, tol = 1) {
    const [wx, wy] = toWorld(sx, sy);
    let best = null, bd = 1e9;
    S.nodes.forEach(n => { const d = Math.hypot(n.x - wx, n.y - wy); const r = (radius(n) + 6 / S.view.k) * tol; if (d < r && d < bd) { bd = d; best = { type: "node", id: n.id }; } });
    if (best) return best;
    S.edges.forEach((e, k) => {
      const a = S.nodes.get(e.from), b = S.nodes.get(e.to); if (!a || !b) return;
      const d = segDist(wx, wy, a.x, a.y, b.x, b.y);
      if (d < 7 * tol / S.view.k && d < bd) { bd = d; best = { type: "edge", id: k }; }
    });
    return best;
  }
  function segDist(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1, dy = y2 - y1, l = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / l));
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  }
  const pos = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const pts = new Map(); let pinch = null;
  cv.addEventListener("pointerdown", e => {
    cv.setPointerCapture(e.pointerId); pts.set(e.pointerId, pos(e));
    if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), k: S.view.k }; drag = null; return; }
    const [sx, sy] = pos(e), h = hit(sx, sy, e.pointerType === "touch" ? 2.2 : 1);
    if (h && h.type === "node") { drag = { node: S.nodes.get(h.id), moved: false, sx, sy }; }
    else drag = { pan: true, sx, sy, vx: S.view.x, vy: S.view.y, moved: false, h };
    cv.classList.add("drag");
  });
  cv.addEventListener("pointermove", e => {
    const [sx, sy] = pos(e);
    if (pts.has(e.pointerId)) pts.set(e.pointerId, [sx, sy]);
    if (pinch && pts.size === 2) { const [a, b] = [...pts.values()]; S.view.k = Math.max(.15, Math.min(4, pinch.k * Math.hypot(a[0] - b[0], a[1] - b[1]) / pinch.d)); return; }
    if (!drag) { const h = hit(sx, sy); hover = h && h.type === "edge" ? h.id : null; cv.style.cursor = h ? "pointer" : "grab"; return; }
    if (Math.hypot(sx - drag.sx, sy - drag.sy) > 3) drag.moved = true;
    if (drag.node) { const [wx, wy] = toWorld(sx, sy); drag.node.x = wx; drag.node.y = wy; drag.node.pinned = true; S.alpha = Math.max(S.alpha, .3); }
    else if (drag.pan) { S.view.x = drag.vx - (sx - drag.sx) / S.view.k; S.view.y = drag.vy - (sy - drag.sy) / S.view.k; }
  });
  const up = e => {
    pts.delete(e.pointerId); if (pts.size < 2) pinch = null;
    if (!drag) return;
    cv.classList.remove("drag");
    if (!drag.moved) { const [sx, sy] = pos(e); select(hit(sx, sy, e.pointerType === "touch" ? 2.2 : 1)); }
    drag = null;
  };
  cv.addEventListener("pointerup", up); cv.addEventListener("pointercancel", up);
  cv.addEventListener("dblclick", e => { const h = hit(...pos(e)); if (h && h.type === "node") expand(h.id, "both"); });
  cv.addEventListener("wheel", e => {
    e.preventDefault();
    const [sx, sy] = pos(e), [wx, wy] = toWorld(sx, sy);
    S.view.k = Math.max(.15, Math.min(4, S.view.k * (e.deltaY < 0 ? 1.12 : 1 / 1.12)));
    const [nx, ny] = toWorld(sx, sy); S.view.x += wx - nx; S.view.y += wy - ny;
  }, { passive: false });
  document.addEventListener("keydown", e => {
    if (!$("#page-graph").classList.contains("active") || /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
    if ((e.key === "Delete" || e.key === "Backspace") && S.sel && S.sel.type === "node") remove(S.sel.id);
    if (e.key === "f") fit();
  });
  function fit() {
    if (!S.nodes.size) return;
    const xs = [...S.nodes.values()].map(n => n.x), ys = [...S.nodes.values()].map(n => n.y);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const pw = $("#gPanel").classList.contains("open") ? 360 : 0;
    S.view.k = Math.max(.2, Math.min(1.6, Math.min((W - pw - 140) / ((x1 - x0) || 1), (H - 140) / ((y1 - y0) || 1))));
    S.view.x = (x0 + x1) / 2 + pw / 2 / S.view.k; S.view.y = (y0 + y1) / 2;
  }
  function select(h) { S.sel = h; renderPanel(); }

  /* ---------- panneau latéral ---------- */
  function renderPanel() {
    const P = $("#gPanel");
    if (!S.sel) {
      if (!S.nodes.size) { P.classList.remove("open"); return; }
      P.classList.add("open");
      const tot = [...S.edges.values()].reduce((s, e) => s + (e.usd || 0), 0);
      P.innerHTML = `<h3>Enquête</h3><div class="kv"><div>Réseau</div><div>${esc(netName(S.chain))}</div><div>Adresses</div><div>${S.nodes.size}</div>
        <div>Flux</div><div>${S.edges.size} · ${fmtUsd(tot)}</div></div>
        <h3>Notes</h3><textarea id="gNotes" placeholder="Hypothèses, liens, éléments à vérifier…">${esc(S.notes)}</textarea>
        ${S.paths.length ? `<h3 style="margin-top:16px">Chemins vers les sorties</h3>${S.paths.slice(0, 15).map(p => `<div class="path">${p.hops.map(h => {
          const n = S.nodes.get(h); return n && n.label.name ? `<b>${esc(n.label.name)}</b>` : esc(short(h, 4)); }).join(" → ")}<br>${fmtUsd(p.usd)}</div>`).join("")}` : ""}
        <p class="muted small" style="margin-top:14px">Clic : sélectionner · double-clic : développer · glisser : déplacer et épingler · molette : zoom · Suppr : retirer · F : recadrer</p>`;
      $("#gNotes").oninput = e => S.notes = e.target.value;
      return;
    }
    P.classList.add("open");
    if (S.sel.type === "node") {
      const n = S.nodes.get(S.sel.id); if (!n) return select(null);
      const ins = [...S.edges.values()].filter(e => e.to === n.id), outs = [...S.edges.values()].filter(e => e.from === n.id);
      P.innerHTML = `<div class="row between"><h3 style="margin:0">Adresse</h3><button class="mini" id="pnClose">✕</button></div>
        <div class="paddr" style="margin:8px 0">${esc(n.id)}</div><div class="row gap wrap">${badge(n.label) || '<span class="badge">sans label</span>'}</div>
        <div class="actions" style="margin:14px 0"><button class="mini primary" id="pnOpen">Analyser</button><button class="mini" id="pnOut">Sorties →</button><button class="mini" id="pnIn">← Entrées</button>
          <button class="mini" id="pnPin">${n.pinned ? "Désépingler" : "Épingler"}</button><button class="mini" id="pnLabel">Label</button><button class="mini" id="pnStart">${n.start ? "★ départ" : "Définir départ"}</button>
          <button class="mini" id="pnCopy">Copier</button><button class="mini danger" id="pnDel">Retirer</button></div>
        <h3>Note sur cette adresse</h3><textarea id="pnNote" style="min-height:60px">${esc(n.note || "")}</textarea>
        <h3 style="margin-top:14px">Reçu de (${ins.length})</h3>${ins.map(e => flowLine(e, e.from)).join("") || '<div class="muted small">—</div>'}
        <h3 style="margin-top:14px">Envoyé à (${outs.length})</h3>${outs.map(e => flowLine(e, e.to)).join("") || '<div class="muted small">—</div>'}`;
      $("#pnClose").onclick = () => select(null);
      $("#pnOpen").onclick = () => openAddress(S.chain, n.id);
      $("#pnOut").onclick = () => expand(n.id, "out");
      $("#pnIn").onclick = () => expand(n.id, "in");
      $("#pnPin").onclick = () => { n.pinned = !n.pinned; renderPanel(); kick(); };
      $("#pnLabel").onclick = () => labelDialog(S.chain, n.id, n.label);
      $("#pnStart").onclick = () => { S.nodes.forEach(x => x.start = false); n.start = true; S.start = n.id; renderPanel(); };
      $("#pnCopy").onclick = () => copy(n.id);
      $("#pnDel").onclick = () => remove(n.id);
      $("#pnNote").oninput = e => n.note = e.target.value;
      $$("#gPanel [data-sel]").forEach(x => x.onclick = () => select({ type: "node", id: x.dataset.sel }));
    } else {
      const e = S.edges.get(S.sel.id); if (!e) return select(null);
      const a = S.nodes.get(e.from), b = S.nodes.get(e.to);
      P.innerHTML = `<div class="row between"><h3 style="margin:0">Flux</h3><button class="mini" id="pnClose">✕</button></div>
        <div class="kv"><div>De</div><div><span class="addr" data-sel="${esc(e.from)}">${esc(a?.label.name || short(e.from))}</span></div>
        <div>Vers</div><div><span class="addr" data-sel="${esc(e.to)}">${esc(b?.label.name || short(e.to))}</span></div>
        <div>Valeur</div><div>${fmtUsd(e.usd)}</div><div>Montants</div><div>${Object.entries(e.assets).map(([k, v]) => `${fmtNum(v)} ${esc(k)}`).join("<br>")}</div>
        <div>Transactions</div><div>${e.count}</div><div>Période</div><div>${fmtDate(e.first)}<br>${e.last !== e.first ? fmtDate(e.last) : ""}</div></div>
        <h3>Preuves (${e.txs.length})</h3>${e.txs.sort((x, y) => x.ts - y.ts).map(t => `<div class="txline"><span>${fmtDate(t.ts)}</span><span>${fmtNum(t.value, 4)} ${esc(t.asset)}</span>
          ${t.url ? `<a href="${esc(t.url)}" target="_blank" rel="noopener">${esc(short(t.hash, 4))}</a>` : `<span>${esc(short(t.hash, 4))}</span>`}</div>`).join("")}`;
      $("#pnClose").onclick = () => select(null);
      $$("#gPanel [data-sel]").forEach(x => x.onclick = () => select({ type: "node", id: x.dataset.sel }));
    }
  }
  function flowLine(e, other) {
    const n = S.nodes.get(other);
    return `<div class="txline"><span class="addr" data-sel="${esc(other)}">${esc(n?.label.name || short(other))}</span><span>${e.usd ? fmtUsd(e.usd) : Object.entries(e.assets).map(([k, v]) => `${fmtNum(v, 4)} ${esc(k)}`).join(", ")}</span></div>`;
  }

  /* ---------- sérialisation ---------- */
  function serialize() {
    return { id: S.caseId, name: $("#gCaseName").value.trim() || "Enquête sans titre", chain: S.chain, notes: S.notes, paths: S.paths, start: S.start,
      nodes: [...S.nodes.values()].map(n => ({ id: n.id, label: n.label, x: Math.round(n.x), y: Math.round(n.y), pinned: n.pinned, note: n.note, start: !!n.start, terminal: !!n.terminal })),
      edges: [...S.edges.values()] };
  }
  function load(c) {
    clear();
    S.chain = c.chain; S.caseId = c.id; S.notes = c.notes || ""; S.paths = c.paths || []; S.start = c.start || null;
    $("#gCaseName").value = c.name || "";
    (c.nodes || []).forEach(n => S.nodes.set(n.id, { ...n, vx: 0, vy: 0, placed: true }));
    (c.edges || []).forEach(addEdge);
    changed(); S.alpha = .05; renderPanel(); setTimeout(fit, 60);
  }
  async function save() {
    if (!S.nodes.size) return toast("Le graphe est vide", true);
    const r = await api("/api/case", { body: serialize() });
    S.caseId = r.id; toast("Dossier enregistré");
  }
  function png() {
    draw();
    return cv.toDataURL("image/png");
  }

  $("#gExpOut").onclick = () => S.sel && S.sel.type === "node" ? expand(S.sel.id, "out") : toast("Sélectionne d'abord une adresse", true);
  $("#gExpIn").onclick = () => S.sel && S.sel.type === "node" ? expand(S.sel.id, "in") : toast("Sélectionne d'abord une adresse", true);
  $("#gRemove").onclick = () => S.sel && S.sel.type === "node" ? remove(S.sel.id) : S.sel && S.sel.type === "edge" ? (S.edges.delete(S.sel.id), select(null)) : null;
  $("#gFit").onclick = fit;
  $("#gFreeze").onclick = () => { S.frozen = !S.frozen; $("#gFreeze").textContent = S.frozen ? "Animer" : "Figer"; if (!S.frozen) kick(); };
  $("#gSave").onclick = () => save().catch(e => toast(e.message, true));
  $("#gPng").onclick = () => { const a = document.createElement("a"); a.href = png(); a.download = `0xtrail_${Date.now()}.png`; a.click(); };
  $("#gReport").onclick = () => {
    if (!S.nodes.size) return toast("Le graphe est vide", true);
    const sel = S.sel; S.sel = null; fit(); draw();
    const html = E.reportHtml({ ...serialize(), graph_png: png() });
    S.sel = sel;
    const url = URL.createObjectURL(new Blob([html], { type: "text/html" }));
    const w = window.open(url, "_blank");
    if (!w) download(`0xtrail_rapport_${Date.now()}.html`, html, "text/html");
    toast("Rapport créé · bouton « Imprimer / PDF » en haut à droite");
  };
  $("#gClear").onclick = async () => { if (S.nodes.size && await confirmBox("Vider le graphe ? Ce qui n'est pas enregistré sera perdu.", "Vider")) clear(); };

  const LEG = [["wallet", "Portefeuille"], ["exchange", "Exchange"], ["mixer", "Mixer"], ["bridge", "Bridge"], ["defi", "Contrat / DeFi"], ["flagged", "Signalé"], ["service", "Service"]];
  $("#legend").innerHTML = LEG.map(([c, t]) => `<span><i style="${c === "exchange" ? "background:#fff;border-radius:2px" : c === "mixer" ? "border-style:dashed" : c === "bridge" ? "transform:rotate(45deg);border-radius:1px;width:9px;height:9px" :
    c === "defi" ? "border-radius:3px" : c === "flagged" ? "background:#fff" : c === "service" ? "background:#888" : ""}"></i>${t}</span>`).join("");

  resize(); requestAnimationFrame(loop);
  return { addFromProfile, addPair, expand, loadTrace, load, clear, resize, relabel, fit, state: S, serialize };
})();

/* ================================================================== TRAÇAGE */
let JOB = null;
$("#tRun").onclick = async () => {
  const address = $("#tAddr").value.trim();
  if (!address) return toast("Indique une adresse de départ", true);
  let chain = $("#tNet").value;
  try {
    const d = await api("/api/resolve?" + qs({ q: address, chain }));
    if (d.type !== "address") return toast("Il faut une adresse, pas une transaction", true);
    chain = d.chain; $("#tNet").value = chain;
    const r = await api("/api/trace", { body: { chain, address: d.value, direction: $("#tDir").value, depth: +$("#tDepth").value, min_usd: +$("#tMin").value,
      top_k: +$("#tTop").value, chrono: $("#tChrono").checked, include_unknown: $("#tUnknown").checked } });
    JOB = r.job;
    $("#tRun").disabled = true; $("#tCancel").classList.remove("hidden"); $("#tProg").classList.remove("hidden");
    $("#tRes").innerHTML = `<span class="spin"></span> Traçage en cours…`;
    poll();
  } catch (e) { toast(e.message, true); }
};
$("#tCancel").onclick = () => JOB && api("/api/job/cancel?" + qs({ id: JOB }), { body: { id: JOB } });
async function poll() {
  if (!JOB) return;
  let j;
  try { j = await api("/api/job?" + qs({ id: JOB })); } catch (e) { toast(e.message, true); return; }
  $("#tProg div").style.width = j.progress + "%";
  $("#tLog").innerHTML = j.log.map(l => `<div class="${l.msg.startsWith("■") ? "x" : ""}">${esc(new Date(l.t * 1000).toLocaleTimeString("fr-FR"))}  ${esc(l.msg)}</div>`).join("");
  $("#tLog").scrollTop = 1e9;
  if (j.status === "running") return setTimeout(poll, 700);
  $("#tRun").disabled = false; $("#tCancel").classList.add("hidden"); $("#tProg").classList.add("hidden");
  if (j.status === "error") { $("#tRes").innerHTML = `<p>Erreur : ${esc(j.error)}</p>`; return; }
  renderTrace(j.result, j.status === "cancelled");
}
function renderTrace(r, cancelled) {
  if (!r) { $("#tRes").textContent = "—"; return; }
  const lab = {}; r.nodes.forEach(n => lab[n.id] = n.label);
  $("#tRes").innerHTML = `${cancelled ? '<p class="muted">Arrêté avant la fin : résultats partiels.</p>' : ""}
    <p>${r.nodes.length} adresses · ${r.edges.length} flux · <b>${r.paths.length} chemin(s) vers une sortie</b></p>
    <div class="row gap" style="margin-bottom:12px"><button id="tToGraph" class="primary">Ouvrir dans le graphe</button></div>
    ${r.summary.length ? r.summary.map(s => `<div class="exit"><div>${badge({ name: s.name, category: s.category }, false)}</div><div class="mono">${fmtUsd(s.usd)} · ${s.count} chemin(s)</div></div>`).join("")
      : `<p class="muted">Aucune sortie identifiée. Augmente la profondeur, baisse la valeur minimale, ou les fonds dorment encore dans des portefeuilles intermédiaires.</p>`}
    ${r.paths.length ? `<h3 style="margin-top:18px">Chemins</h3>${r.paths.slice(0, 25).map(p => `<div class="path">${p.hops.map(h => lab[h] && lab[h].name ? `<b>${esc(lab[h].name)}</b>` : esc(short(h, 4))).join(" → ")} · ${fmtUsd(p.usd)}</div>`).join("")}` : ""}`;
  $("#tToGraph").onclick = async () => { await G.loadTrace(r); show("graph"); };
}

/* ================================================================== DOSSIERS */
async function loadCases() {
  const list = await api("/api/cases");
  $("#caseList").innerHTML = list.length ? list.map(c => `<div class="item"><div class="main"><div class="title">${esc(c.name)}</div>
    <div class="sub">${c.nodes} adresses · ${c.edges} flux · modifié ${fmtDate(c.updated)}</div></div>
    <button data-o="${c.id}" class="primary">Ouvrir</button><button data-d="${c.id}" class="danger">Supprimer</button></div>`).join("")
    : `<p class="muted">Aucun dossier pour l'instant.</p>`;
  $$("#caseList [data-o]").forEach(b => b.onclick = async () => { G.load(await api("/api/case?" + qs({ id: b.dataset.o }))); show("graph"); });
  $$("#caseList [data-d]").forEach(b => b.onclick = async () => { if (await confirmBox("Supprimer ce dossier définitivement ?", "Supprimer")) { await api("/api/case?" + qs({ id: b.dataset.d }), { method: "DELETE" }); loadCases(); } });
}
$("#cNew").onclick = async () => { if (!G.state.nodes.size || await confirmBox("Vider le graphe actuel pour un nouveau dossier ?", "Nouveau")) { G.clear(); show("graph"); $("#gCaseName").focus(); } };

/* ================================================================== SURVEILLANCE */
async function loadWatch() {
  const list = await api("/api/watch");
  $("#watchList").innerHTML = list.length ? list.map(w => `<div class="item"><div class="main"><div class="title">${esc(w.name)} ${w.new_count ? `<span class="newdot">${w.new_count} nouveau(x)</span>` : ""}</div>
    <div class="sub mono">${esc(netName(w.chain))} · ${esc(w.address)}</div>
    <div class="sub">${w.last_check ? "vérifié " + fmtDate(w.last_check) : "jamais vérifié"}${w.last_event ? " · dernier : " + esc(w.last_event) : ""}</div></div>
    <button data-o="${esc(w.chain)}|${esc(w.address)}" class="primary">Ouvrir</button><button data-d="${esc(w.chain)}|${esc(w.address)}">Retirer</button></div>`).join("")
    : `<p class="muted">Aucune adresse suivie. Depuis une analyse, clique « Surveiller ».</p>`;
  $$("#watchList [data-o]").forEach(b => b.onclick = async () => { const [chain, address] = b.dataset.o.split("|"); await api("/api/watch/seen", { body: { chain, address } }); openAddress(chain, address, true); });
  $$("#watchList [data-d]").forEach(b => b.onclick = async () => { const [chain, address] = b.dataset.d.split("|"); await api("/api/watch?" + qs({ chain, address }), { method: "DELETE" }); loadWatch(); });
}
$("#wCheck").onclick = async () => {
  $("#wCheck").disabled = true; $("#wCheck").innerHTML = '<span class="spin"></span> Vérification…';
  try { const r = await api("/api/watch/check", { body: {} }); const n = r.reduce((s, w) => s + (w.new || 0), 0); toast(n ? `${n} nouvelle(s) transaction(s)` : "Rien de nouveau"); }
  catch (e) { toast(e.message, true); }
  $("#wCheck").disabled = false; $("#wCheck").textContent = "Vérifier maintenant"; loadWatch();
};

/* ================================================================== LABELS */
let LABELS = [];
async function loadLabels() {
  LABELS = await api("/api/labels");
  $("#labelList").innerHTML = LABELS.length ? LABELS.map((l, i) => `<div class="item"><div class="main"><div class="title">${badge({ name: l.name, category: l.category }, false)}</div>
    <div class="sub mono">${esc(l.chain)} · ${esc(l.address)}</div>${l.note ? `<div class="sub">${esc(l.note)}</div>` : ""}</div>
    <button data-e="${i}">Modifier</button><button data-d="${i}" class="danger">Supprimer</button></div>`).join("") : `<p class="muted">Aucun label perso.</p>`;
  $$("#labelList [data-e]").forEach(b => b.onclick = () => { const l = LABELS[+b.dataset.e]; $("#lNet").value = l.chain === "evm" ? "ethereum" : l.chain; $("#lAddr").value = l.address; $("#lName").value = l.name; $("#lCat").value = l.category; $("#lNote").value = l.note || ""; window.scrollTo(0, 0); });
  $$("#labelList [data-d]").forEach(b => b.onclick = async () => { const l = LABELS[+b.dataset.d]; await api("/api/labels?" + qs({ chain: l.chain === "evm" ? "ethereum" : l.chain, address: l.address }), { method: "DELETE" }); loadLabels(); });
}
$("#lAdd").onclick = async () => {
  const address = $("#lAddr").value.trim(); if (!address) return toast("Adresse manquante", true);
  try { await api("/api/labels", { body: { chain: $("#lNet").value, address, name: $("#lName").value, category: $("#lCat").value, note: $("#lNote").value } }); ["lAddr", "lName", "lNote"].forEach(i => $("#" + i).value = ""); loadLabels(); toast("Label enregistré"); }
  catch (e) { toast(e.message, true); }
};
$("#lExport").onclick = () => download("0xtrail_labels.json", JSON.stringify({ labels: LABELS.map(l => ({ ...l, chain: l.chain === "evm" ? "ethereum" : l.chain })) }, null, 2), "application/json");
$("#lImport").onclick = () => $("#lFile").click();
$("#lFile").onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  try { const d = JSON.parse(await f.text()); const r = await api("/api/labels/import", { body: { labels: d.labels || d } }); toast(`${r.imported} label(s) importé(s)`); loadLabels(); }
  catch (err) { toast("Fichier invalide : " + err.message, true); }
  e.target.value = "";
};

/* ================================================================== PARAMÈTRES */
const SMAP = { sPages: "max_pages", sRate: "rate_interval", sTtl: "cache_ttl", sSvc: "service_threshold", sWatch: "watch_interval_min", sTron: "tron_api_key" };
async function loadSettings() {
  const r = await api("/api/settings");
  Object.entries(SMAP).forEach(([id, k]) => $("#" + id).value = r.settings[k]);
  $("#sInfo").textContent = `${r.cache_entries} réponse(s) en cache`;

}
$("#sSave").onclick = async () => {
  const body = {};
  Object.entries(SMAP).forEach(([id, k]) => body[k] = id === "sTron" ? $("#" + id).value.trim() : parseFloat($("#" + id).value));
  if (body.max_pages < 1 || body.rate_interval < 0.05) return toast("Valeurs invalides", true);
  await api("/api/settings", { body }); toast("Paramètres enregistrés");
};
$("#bExport").onclick = () => download(`0xtrail_sauvegarde_${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(E.store.backup(), null, 2), "application/json");
$("#bImport").onclick = () => $("#bFile").click();
$("#bFile").onchange = async e => {
  const f = e.target.files[0]; if (!f) return;
  try { E.store.restore(JSON.parse(await f.text())); toast("Sauvegarde restaurée"); loadSettings(); } catch (err) { toast(err.message, true); }
  e.target.value = "";
};
$("#sClear").onclick = async () => { const r = await api("/api/cache/clear", { body: {} }); toast(`${r.cleared} entrée(s) supprimée(s)`); loadSettings(); };

/* ================================================================== DÉMARRAGE */
async function ping() {
  try {
    const r = await api("/api/ping");
    $("#netStatus").textContent = `● ${navigator.onLine ? "en ligne" : "hors-ligne"} · ${r.requests} requêtes`;
    $("#watchBadge").textContent = r.watch_new || "";
  } catch (e) { $("#netStatus").textContent = "○ erreur"; }
}
(async function init() {
  META = await api("/api/meta");
  fillNets($("#netSel")); fillNets($("#tNet")); fillNets($("#lNet")); fillNets($("#homeNet"));
  $("#lCat").innerHTML = Object.entries(META.categories).map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join("");
  $("#lCat").value = "suspect";
  renderHistory();
  renderHomeHist();
  ping(); setInterval(ping, 10000);
  const watchLoop = async () => {
    const every = +E.store.settings().watch_interval_min;
    if (E.store.watch().length && every > 0) { try { await E.checkWatch(); ping(); } catch (e) { /* plus tard */ } }
    setTimeout(watchLoop, Math.max(1, every || 10) * 60000);
  };
  setTimeout(watchLoop, 4000);
})().catch(e => toast("Démarrage impossible : " + e.message, true));

/* ================================================================== GUIDE */
const GUIDE = [
  ["principe", "Le principe", `<p>Sur une blockchain publique, chaque transaction est visible pour toujours. Enquêter, c'est <b>suivre l'argent</b> d'adresse en adresse jusqu'à un endroit où quelqu'un peut être identifié : en général un <b>exchange</b> (Binance, Coinbase…), parce qu'il connaît ses clients.</p>
   <p>0xTRAIL automatise la partie fastidieuse : récupérer l'historique, reconnaître les services connus, repérer les comportements suspects et dessiner les flux.</p>`],
  ["analyser", "1. Analyser une adresse", `<p>Colle l'adresse dans <b>Accueil</b> ou <b>Enquête</b>. Le format est reconnu automatiquement :</p>
   <ul><li><code>0x…</code> : Ethereum et réseaux compatibles (choisis le réseau dans la liste)</li><li><code>bc1…</code>, <code>1…</code>, <code>3…</code> : Bitcoin</li><li><code>T…</code> : Tron (très utilisé pour l'USDT dans les arnaques)</li>
   <li>un hash de transaction : ouvre le détail de la transaction</li><li><code>nom.eth</code> : résolu en adresse Ethereum</li></ul>
   <p>L'onglet <b>Synthèse</b> résume tout : texte « En bref », score de risque, alertes, faits clés et prochaines étapes. Les autres onglets donnent le détail.</p>`],
  ["synthese", "2. Lire la synthèse", `<ul><li><b>Score de risque</b> : addition d'indicateurs simples (mixer, adresse signalée, transit rapide…). Chaque point est expliqué.</li>
   <li><b>Premier financement</b> : la première entrée d'argent. C'est souvent la meilleure piste, car beaucoup de gens alimentent un nouveau portefeuille depuis leur compte d'exchange ou un autre portefeuille à eux.</li>
   <li><b>Dépôts vers des exchanges</b> : les points de sortie. Garde les hashes : ce sont les preuves à fournir dans une plainte.</li>
   <li><b>Plus grosse entrée / sortie</b> : utile pour repérer le vol lui-même dans l'historique d'une victime.</li></ul>`],
  ["alertes", "3. Comprendre les alertes", `<ul><li><b>Interaction avec un mixer</b> (Tornado Cash…) : tentative de casser la piste.</li>
   <li><b>Adresses sosies</b> : deux adresses qui commencent et finissent pareil. C'est l'<i>empoisonnement d'adresse</i> : l'arnaqueur espère que la victime copie la fausse depuis son historique.</li>
   <li><b>Faux tokens / valeur nulle</b> : faux USDT et transferts à 0 envoyés pour polluer l'historique.</li>
   <li><b>Adresse de transit</b> : l'argent repart en moins de 3 h et le solde reste vide, typique d'un « hop » de blanchiment.</li>
   <li><b>Bridge</b> : les fonds ont changé de blockchain. Il faut continuer la piste sur l'autre réseau.</li></ul>`],
  ["tracer", "4. Tracer des fonds", `<p>Dans <b>Traçage</b>, mets l'adresse de départ. L'outil suit les plus gros flux, saut par saut, et s'arrête aux exchanges, mixers, bridges et services.</p>
   <ul><li><b>Chronologique</b> (recommandé) : depuis une adresse, on ne suit que ce qui a été envoyé <i>après</i> l'arrivée des fonds tracés. Ça évite de suivre de l'argent qui n'a rien à voir.</li>
   <li><b>Profondeur</b> : 3 sauts suffisent souvent. Monte à 5 ou 6 pour les blanchiments en cascade.</li>
   <li><b>Valeur minimale</b> : ignore la poussière et les frais.</li>
   <li><b>Remonter la source</b> : la même chose à l'envers, pour savoir d'où vient l'argent.</li></ul>
   <p>Le résultat liste les sorties et les chemins. « Ouvrir dans le graphe » pour visualiser.</p>`],
  ["graphe", "5. Le graphe", `<ul><li><b>Clic</b> : sélectionner (le panneau de droite montre les flux et les hashes de preuve).</li><li><b>Double-clic</b> : développer une adresse.</li>
   <li><b>Glisser</b> : déplacer et épingler. Sur téléphone : un doigt pour déplacer, deux doigts pour zoomer.</li><li><b>Sorties → / ← Entrées</b> : ajouter les destinataires ou les expéditeurs de l'adresse sélectionnée.</li></ul>
   <p>Formes : ○ portefeuille · ■ exchange · ◌ mixer · ◇ bridge · ▢ contrat · ● signalé. Mets tes notes dans le panneau, puis <b>Enregistrer</b> pour créer un dossier et <b>Rapport</b> pour un document imprimable en PDF.</p>`],
  ["horaire", "6. Le profil horaire", `<p>L'onglet <b>Activité</b> montre à quelles heures (UTC) l'adresse <i>envoie</i> des fonds. Une plage calme de 6 h correspond souvent au sommeil, et donne un fuseau horaire probable.</p>
   <p class="muted">C'est un indice, pas une preuve : bots, envois programmés et horaires décalés faussent le résultat.</p>`],
  ["labels", "7. Labels, dossiers et surveillance", `<ul><li><b>Labels</b> : nomme tes adresses (victime, suspect…). Tes labels passent avant ceux des explorateurs.</li>
   <li><b>Dossiers</b> : un graphe enregistré, avec notes et chemins.</li><li><b>Surveillance</b> : prévient quand une adresse bouge (tant que le site est ouvert).</li>
   <li><b>Sauvegarde</b> (Paramètres) : tout est stocké dans ce navigateur. Exporte régulièrement.</li></ul>`],
  ["limites", "8. Limites", `<ul><li>Les API publiques gratuites limitent le débit. En cas d'erreur, attends un peu ou augmente le délai dans Paramètres.</li>
   <li>L'historique est chargé par pages. Augmente « pages d'historique » pour les adresses très actives.</li>
   <li>Une fois dans un exchange ou un mixer, la piste publique s'arrête. La suite relève de la justice ou de l'exchange.</li>
   <li>Un label « heuristique » est une supposition. Vérifie toujours sur l'explorateur (liens ↗).</li></ul>`],
  ["glossaire", "Glossaire", `<dl class="gloss"><dt>Hop</dt><dd>Portefeuille intermédiaire qui sert juste à faire passer l'argent.</dd><dt>Mixer</dt><dd>Service qui mélange les fonds de nombreux utilisateurs pour casser la traçabilité.</dd>
   <dt>Bridge</dt><dd>Pont qui transfère des fonds d'une blockchain à une autre.</dd><dt>Hot / cold wallet</dt><dd>Portefeuilles d'un exchange, en ligne (hot) ou au coffre (cold).</dd>
   <dt>Address poisoning</dt><dd>Envoi de transactions depuis une adresse sosie pour piéger un copier-coller.</dd><dt>Peel chain</dt><dd>Chaîne où l'on « épluche » un petit montant à chaque saut et on envoie le reste plus loin.</dd>
   <dt>UTXO</dt><dd>Modèle de Bitcoin : une transaction consomme des entrées et crée des sorties, dont souvent une sortie de « monnaie » qui revient à l'expéditeur.</dd></dl>`],
];
let guideDone = false;
function renderGuide() {
  if (guideDone) return; guideDone = true;
  $("#gtoc").innerHTML = GUIDE.map(([id, t]) => `<button class="mini" data-g="${id}">${esc(t)}</button>`).join("");
  $("#guideBody").innerHTML = GUIDE.map(([id, t, h]) => `<div class="card gsec" id="g-${id}"><h2>${esc(t)}</h2>${h}</div>`).join("");
  $$("#gtoc [data-g]").forEach(b => b.onclick = () => $("#g-" + b.dataset.g).scrollIntoView({ behavior: "smooth", block: "start" }));
}
