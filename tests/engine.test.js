// Tests hors-ligne du moteur : node tests/engine.test.js
const assert = require("assert");
const mem = {}; globalThis.localStorage = { getItem: k => (k in mem ? mem[k] : null), setItem: (k, v) => { mem[k] = String(v); }, removeItem: k => delete mem[k] };
const A = "0x" + "a".repeat(40), B = "0x" + "b".repeat(40), BIN = "0x28c6c06298d514db089934071355e5743bf21d60", USDT = "0xdac17f958d2ee523a2206206994597c13d831ec7";
const party = (h, o = {}) => ({ hash: h, name: o.name, is_contract: !!o.c, metadata: { tags: (o.tags || []).map(name => ({ name })) } });
const ROUTES = [
  ["/stats", { coin_price: "3000" }],
  [`/addresses/${A}/counters`, { transactions_count: "42" }],
  [`/addresses/${A}/token-balances`, [{ token: { address_hash: USDT, symbol: "USDT", decimals: "6", type: "ERC-20" }, value: "5000000" },
    { token: { address_hash: "0x" + "c".repeat(40), symbol: "USDT", decimals: "6", type: "ERC-20" }, value: "1000000" }]],
  [`/addresses/${A}/transactions`, { items: [
    { hash: "0x01", from: party(A), to: party(B), value: "2000000000000000000", status: "ok", timestamp: "2025-01-02T03:04:05.123456Z" },
    { hash: "0x02", from: party(B), to: party(A), value: "500000000000000000", status: "ok", timestamp: "2025-01-01T03:04:05Z" }], next_page_params: null }],
  [`/addresses/${A}/internal-transactions`, { items: [{ transaction_hash: "0x04", index: 1, from: party("0x" + "d".repeat(40), { tags: ["Tornado Cash"], c: true }), to: party(A), value: "1000000000000000000", timestamp: "2025-01-04T00:00:00Z", success: true }] }],
  [`/addresses/${A}/token-transfers`, { items: [
    { transaction_hash: "0x05", log_index: 7, from: party(A), to: party(BIN, { tags: ["Binance 14"] }), token: { address_hash: USDT, symbol: "USDT", decimals: "6" }, total: { value: "1500000000", decimals: "6" }, timestamp: "2025-01-05T00:00:00Z" },
    { tx_hash: "0x06", log_index: 1, from: party("0xaaaa" + "e".repeat(32) + "aaaa"), to: party(A), token: { address: "0x" + "c".repeat(40), symbol: "USDT", decimals: "6" }, total: { value: "0", decimals: "6" }, timestamp: "2025-01-06T00:00:00Z" }] }],
  [`/addresses/${A}`, { hash: A, coin_balance: "1500000000000000000", exchange_rate: "3000", is_contract: false, metadata: { tags: [] } }],
  ["/v1/prices", { USD: 100000 }],
];
globalThis.fetch = async url => {
  for (const [k, v] of ROUTES) if (url.includes(k)) return { ok: true, status: 200, json: async () => JSON.parse(JSON.stringify(v)) };
  return { ok: false, status: 404, json: async () => ({}) };
};
const E = require("../src/engine.js");
E.store.saveSettings({ rate_interval: 0.001 });
(async () => {
  const I = E._internal;
  assert.strictEqual(I.units("1500000000", 6), 1500);
  assert.strictEqual(I.isoTs("2025-01-01T00:00:00Z"), 1735689600);
  assert.strictEqual(await I.tronHexToB58("41a614f803b6fd780986a42c78ec9c7f77e6ded13c"), "TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t");
  assert.strictEqual(E.detect("bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh").family, "bitcoin");
  assert.strictEqual(E.detect("TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t").family, "tron");
  assert.strictEqual(E.detect("vitalik.eth").type, "ens");
  const p = await E.profile("ethereum", A);
  assert.strictEqual(p.info.balance, 1.5); assert.strictEqual(p.info.tx_count, 42);
  assert.ok(p.info.tokens[1].fake);
  const cps = Object.fromEntries(p.counterparties.map(c => [c.address, c]));
  assert.strictEqual(cps[BIN].label.category, "exchange");
  assert.strictEqual(cps["0x" + "d".repeat(40)].label.category, "mixer");
  assert.ok(p.alerts.some(a => /mixer/.test(a.title)) && p.alerts.some(a => /Faux tokens/.test(a.title)));
  assert.ok(p.risk.score >= 25, "risk " + p.risk.score);
  assert.strictEqual(p.insights.first_funder.address, B);
  assert.strictEqual(p.insights.exchange_deposits[0].usd, 1500);
  assert.ok(p.summary.length > 50);
  E.store.setLabel("base", BIN, "Mon label", "suspect");
  assert.strictEqual(E.classify("ethereum", BIN).name, "Mon label");
  // BTC
  const addr = "bc1qtest";
  ROUTES.unshift([`/address/${addr}/txs`, [
    { txid: "t1", status: { confirmed: true, block_time: 1700000000 }, vin: [{ prevout: { scriptpubkey_address: addr, value: 100000000 } }], vout: [{ scriptpubkey_address: "bc1qdest", value: 60000000 }, { scriptpubkey_address: addr, value: 39990000 }] },
    { txid: "t0", status: { confirmed: true, block_time: 1699990000 }, vin: [{ prevout: { scriptpubkey_address: "bc1qsrc", value: 200000000 } }], vout: [{ scriptpubkey_address: addr, value: 100000000 }] }]],
    [`/address/${addr}`, { chain_stats: { funded_txo_sum: 139990000, spent_txo_sum: 100000000, tx_count: 2 }, mempool_stats: {} }]);
  const bp = await E.profile("bitcoin", addr);
  const out = bp.transfers.find(t => t.dir === "out");
  assert.deepStrictEqual([out.to, out.value, out.usd], ["bc1qdest", 0.6, 60000]);
  // Démo + traçage + rapport
  const v = E.normAddr("demo", "demo:victim");
  const id = E.startTrace({ chain: "demo", address: v, depth: 5, min_usd: 100 });
  while (E.jobs[id].status === "running") await new Promise(r => setTimeout(r, 20));
  const r = E.jobs[id].result, cats = new Set(r.paths.map(x => x.category));
  assert.ok(cats.has("exchange") && cats.has("mixer") && cats.has("bridge"), [...cats].join());
  r.paths.forEach(x => assert.strictEqual(x.hops[0], v));
  const html = E.reportHtml({ name: "T", chain: "demo", nodes: r.nodes, edges: r.edges, paths: r.paths, notes: "<script>x</script>" });
  assert.ok(html.includes("Chemins vers les sorties") && !html.includes("<script>x"));
  const sp = await E.profile("demo", E.normAddr("demo", "demo:scammer"));
  assert.ok(sp.insights.first_funder && sp.stats.tz_guess, "scammer insights");
  // sauvegarde
  const id2 = E.store.saveCase({ name: "D", chain: "demo", nodes: r.nodes, edges: r.edges });
  const bk = E.store.backup(); E.store.delCase(id2); E.store.restore(bk); assert.ok(E.store.case(id2));
  console.log("OK — tous les tests passent");
})().catch(e => { console.error("ÉCHEC", e); process.exit(1); });
