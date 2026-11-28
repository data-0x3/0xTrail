/* 0xTRAIL web — moteur d'analyse 100 % navigateur. developed by 0x3
   Sources publiques sans clé : Blockscout (EVM), mempool.space (Bitcoin), TronGrid (Tron). */
"use strict";
const Engine = (() => {
  /* ============================================================ stockage local */
  const DEFAULT_SETTINGS = { max_pages: 3, rate_interval: 0.35, cache_ttl: 600, tron_api_key: "", watch_interval_min: 10, service_threshold: 5000 };
  const ls = {
    get(k, d) { try { const v = localStorage.getItem("0xtrail:" + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem("0xtrail:" + k, JSON.stringify(v)); return true; } catch (e) { return false; } },
  };
  const settings = () => ({ ...DEFAULT_SETTINGS, ...ls.get("settings", {}) });

  /* ============================================================ réseaux */
  const EVM = {
    ethereum: { name: "Ethereum", base: "https://eth.blockscout.com", symbol: "ETH", explorer: "https://etherscan.io" },
    base: { name: "Base", base: "https://base.blockscout.com", symbol: "ETH", explorer: "https://basescan.org" },
    arbitrum: { name: "Arbitrum", base: "https://arbitrum.blockscout.com", symbol: "ETH", explorer: "https://arbiscan.io" },
    optimism: { name: "Optimism", base: "https://optimism.blockscout.com", symbol: "ETH", explorer: "https://optimistic.etherscan.io" },
    polygon: { name: "Polygon", base: "https://polygon.blockscout.com", symbol: "POL", explorer: "https://polygonscan.com" },
    gnosis: { name: "Gnosis", base: "https://gnosis.blockscout.com", symbol: "xDAI", explorer: "https://gnosisscan.io" },
  };
  const OTHER = { bitcoin: { name: "Bitcoin", symbol: "BTC" }, tron: { name: "Tron", symbol: "TRX" }, demo: { name: "Démo (hors-ligne)", symbol: "ETH" } };
  const familyOf = c => EVM[c] ? "evm" : c;
  const OFFICIAL = {
    ethereum: { "0xdac17f958d2ee523a2206206994597c13d831ec7": "USDT", "0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48": "USDC", "0x6b175474e89094c44da98b954eedeac495271d0f": "DAI" },
    base: { "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913": "USDC" },
    arbitrum: { "0xfd086bc7cd5c481dcc9c85ebe478a1c0b69fcbb9": "USDT", "0xaf88d065e77c8cc2239327c5edb3a432268e5831": "USDC" },
    optimism: { "0x94b008aa00579c1307b0ef2c499ad98a8ce58e58": "USDT", "0x0b2c639c533813f4aa9d7837caf62653d097ff85": "USDC" },
    polygon: { "0xc2132d05d31c914a87c6611c10748aeb04b58e8f": "USDT", "0x3c499c542cef5e3811e1192ce70d8cc03d5c3359": "USDC" },
    tron: { TR7NHqjeKQxGTCi8q8ZY4pL8otSzgjLj6t: "USDT", TEkxiTehnzSmSe2XqrBj4w32RUN966rdz8: "USDC" },
  };
  const MIMIC = new Set(["USDT", "USDC", "DAI", "ETH", "WETH", "BTC", "WBTC", "USDT0", "TRX", "BUSD", "FDUSD"]);

  function explorerTx(chain, h) {
    if (EVM[chain]) return `${EVM[chain].explorer}/tx/${h}`;
    if (chain === "bitcoin") return `https://mempool.space/tx/${h}`;
    if (chain === "tron") return `https://tronscan.org/#/transaction/${h}`;
    return "";
  }
  function explorerAddr(chain, a) {
    if (EVM[chain]) return `${EVM[chain].explorer}/address/${a}`;
    if (chain === "bitcoin") return `https://mempool.space/address/${a}`;
    if (chain === "tron") return `https://tronscan.org/#/address/${a}`;
    return "";
  }

  /* ============================================================ détection */
  const RX = {
    evm: /^0x[0-9a-fA-F]{40}$/, evmTx: /^0x[0-9a-fA-F]{64}$/, btc: /^(bc1[02-9ac-hj-np-z]{11,87}|[13][a-km-zA-HJ-NP-Z1-9]{25,34})$/,
    hex64: /^[0-9a-fA-F]{64}$/, tron: /^T[1-9A-HJ-NP-Za-km-z]{33}$/, ens: /^[a-z0-9\-_.]+\.eth$/i,
  };
  function detect(q) {
    q = (q || "").trim();
    if (q.toLowerCase().startsWith("demo:")) return { type: "address", family: "demo", chain: "demo", value: q.toLowerCase() };
    if (RX.evm.test(q)) return { type: "address", family: "evm", value: q.toLowerCase() };
    if (RX.evmTx.test(q)) return { type: "tx", family: "evm", value: q.toLowerCase() };
    if (RX.tron.test(q)) return { type: "address", family: "tron", chain: "tron", value: q };
    if (RX.btc.test(q)) return { type: "address", family: "bitcoin", chain: "bitcoin", value: q.toLowerCase().startsWith("bc1") ? q.toLowerCase() : q };
    if (RX.hex64.test(q)) return { type: "tx", family: "bitcoin", chain: "bitcoin", value: q.toLowerCase() };
    if (RX.ens.test(q)) return { type: "ens", family: "evm", value: q.toLowerCase() };
    return { type: "unknown", value: q };
  }

  /* ============================================================ HTTP (cache + limitation de débit) */
  class HttpError extends Error { constructor(m, code) { super(m); this.code = code; } }
  const cache = new Map(), lastHit = {}, queues = {};
  let requests = 0;
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  async function throttle(host) {
    const prev = queues[host] || Promise.resolve();
    let release;
    const mine = new Promise(r => release = r);
    queues[host] = prev.then(() => mine);
    await prev;
    const wait = (lastHit[host] || 0) + settings().rate_interval * 1000 - Date.now();
    if (wait > 0) await sleep(wait);
    lastHit[host] = Date.now();
    release();
  }
  async function getJSON(url, ttl, headers) {
    if (ttl === undefined) ttl = settings().cache_ttl;
    const hit = cache.get(url);
    if (hit && ttl && Date.now() - hit.t < ttl * 1000) return hit.v;
    const host = new URL(url).host;
    let last = "?";
    for (let attempt = 0; attempt < 4; attempt++) {
      await throttle(host);
      let r;
      try {
        requests++;
        r = await fetch(url, { headers: { Accept: "application/json", ...(headers || {}) } });
      } catch (e) { last = "réseau / CORS"; await sleep(1000 * (attempt + 1)); continue; }
      if (r.status === 404) throw new HttpError(`introuvable sur ${host}`, 404);
      if ([429, 500, 502, 503, 504, 520, 522, 524].includes(r.status)) { last = `HTTP ${r.status}`; await sleep(1500 * (attempt + 1) + (r.status === 429 ? 2000 : 0)); continue; }
      if (!r.ok) throw new HttpError(`HTTP ${r.status} depuis ${host}`, r.status);
      let v;
      try { v = await r.json(); } catch (e) { throw new HttpError(`réponse illisible depuis ${host}`); }
      if (ttl) { cache.set(url, { t: Date.now(), v }); if (cache.size > 3000) cache.delete(cache.keys().next().value); }
      return v;
    }
    throw new HttpError(`${host} injoignable (${last})`);
  }

  /* ============================================================ utilitaires */
  const fnum = x => { const n = parseFloat(x); return Number.isFinite(n) ? n : null; };
  function units(raw, dec) {
    try {
      const s = String(raw ?? "0").split(".")[0] || "0", d = parseInt(dec ?? 18, 10);
      if (!/^\d+$/.test(s)) return 0;
      const b = BigInt(s), base = 10n ** BigInt(d), whole = b / base, frac = b % base;
      return Number(whole) + Number(frac) / Number(base);
    } catch (e) { return 0; }
  }
  function isoTs(s) {
    if (!s) return 0;
    if (typeof s === "number") return s > 1e12 ? Math.floor(s / 1000) : Math.floor(s);
    const t = Date.parse(s);
    return Number.isFinite(t) ? Math.floor(t / 1000) : 0;
  }
  const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  async function tronHexToB58(h) {
    if (!h || !/^[0-9a-fA-F]+$/.test(h)) return h || "";
    const raw = new Uint8Array(h.match(/../g).map(x => parseInt(x, 16)));
    const d1 = new Uint8Array(await crypto.subtle.digest("SHA-256", raw));
    const d2 = new Uint8Array(await crypto.subtle.digest("SHA-256", d1));
    const all = new Uint8Array([...raw, ...d2.slice(0, 4)]);
    let n = BigInt("0x" + [...all].map(b => b.toString(16).padStart(2, "0")).join("")), out = "";
    while (n > 0n) { out = B58[Number(n % 58n)] + out; n /= 58n; }
    let pad = 0; for (const b of all) { if (b === 0) pad++; else break; }
    return "1".repeat(pad) + out;
  }

  /* ============================================================ labels */
  const CATEGORIES = { exchange: "Exchange", mixer: "Mixer", bridge: "Bridge", defi: "DeFi", flagged: "Signalé (hack / scam)", service: "Service probable",
    contract: "Contrat", wallet: "Portefeuille", victim: "Victime", suspect: "Suspect", note: "Note perso" };
  const TERMINAL = new Set(["exchange", "mixer", "bridge", "service"]);
  const BUILTIN = {
    evm: {
      "0x28c6c06298d514db089934071355e5743bf21d60": ["Binance 14", "exchange"], "0xf977814e90da44bfa03b6295a0616a897441acec": ["Binance 8", "exchange"],
      "0xa9d1e08c7793af67e9d92fe308d5697fb81d3e43": ["Coinbase 10", "exchange"], "0x71660c4005ba85c37ccec55d0c4493e66fe775d3": ["Coinbase 1", "exchange"],
      "0x2910543af39aba0cd09dbb2d50200b3e800a63d2": ["Kraken", "exchange"], "0x6cc5f688a315f3dc28a7781717a9a798a59fda7b": ["OKX", "exchange"],
      "0xf89d7b9c864f589bbf53a82105107622b35eaa40": ["Bybit (hot wallet)", "exchange"],
      "0x12d66f87a04a9e220743712ce6d9bb1b5616b8fc": ["Tornado Cash 0.1 ETH", "mixer"], "0x47ce0c6ed5b0ce3d3a51fdb1c52dc66a7c3c2936": ["Tornado Cash 1 ETH", "mixer"],
      "0x910cbd523d972eb0a6f4cae4618ad62622b39dbf": ["Tornado Cash 10 ETH", "mixer"], "0xa160cdab225685da1d56aa342ad8841c3b53f291": ["Tornado Cash 100 ETH", "mixer"],
      "0xd90e2f925da726b50c4ed8d0fb90ad053324f31b": ["Tornado Cash Router", "mixer"],
      "0x098b716b8aaf21512996dc57eb0615e2383e2f96": ["Ronin Bridge Exploiter", "flagged"], "0x47666fab8bd0ac7003bce3f5c3585383f09486e2": ["Bybit Exploiter 1", "flagged"],
    },
    bitcoin: { "34xp4vrocgjym3xr7ycvpfhocnxv4twseo": ["Binance (cold wallet)", "exchange"], "bc1qm34lsc65zpw79lxes69zkqmk6ee3ewf0j77s3h": ["Binance (cold wallet)", "exchange"] },
    tron: { tv6mumxfmlbbqpzvbhdwfsdnqevfnmiusi: ["Binance (hot wallet)", "exchange"] },
  };
  const KW = [
    ["flagged", /phish|hack|exploit|scam|drainer|heist|lazarus|stolen|attacker|ofac|sanction/i],
    ["mixer", /tornado|mixer|railgun|wasabi|samourai|sinbad|blender|chipmixer|privacy pool/i],
    ["bridge", /bridge|wormhole|stargate|layerzero|hop protocol|across|synapse|multichain|celer|orbiter|thorchain|portal|axelar|debridge|relay\.link|socket|li\.fi/i],
    ["exchange", /binance|coinbase|kraken|okx|okex|bybit|kucoin|bitfinex|huobi|htx|gate\.io|gateio|mexc|crypto\.com|gemini|bitstamp|upbit|bithumb|bitget|poloniex|bittrex|ftx|bitmex|deribit|exchange|hot wallet|cold wallet|changenow|fixedfloat|simpleswap|sideshift/i],
    ["defi", /uniswap|sushi|1inch|curve|aave|compound|0x protocol|paraswap|cow protocol|balancer|lido|pancake|maker|router|aggregator|dex|swap|weth|wrapped/i],
  ];
  const labelFam = c => (familyOf(c) === "demo" ? "evm" : familyOf(c));
  function userLabels() { return ls.get("labels", []); }
  function userLabel(chain, addr) { const f = labelFam(chain); return userLabels().find(l => l.chain === f && l.address === addr) || null; }
  function catFromText(texts) {
    const blob = texts.filter(Boolean).join(" | ");
    if (!blob) return null;
    for (const [c, rx] of KW) if (rx.test(blob)) return c;
    return null;
  }
  function classify(chain, addr, hint, txCount) {
    hint = hint || {};
    const tags = [...new Set((hint.tags || []).filter(Boolean))];
    const u = userLabel(chain, addr);
    if (u) return { name: u.name, category: u.category || "note", source: "perso", note: u.note || "", tags };
    const name = hint.name || "", cat = catFromText([...tags, name]);
    if (tags.length || (cat && name)) return { name: tags[0] || name, category: cat || (hint.is_contract ? "contract" : "wallet"), source: "explorateur", tags };
    const b = (BUILTIN[labelFam(chain)] || {})[String(addr).toLowerCase()];
    if (b) return { name: b[0], category: b[1], source: "intégré", tags };
    const thr = settings().service_threshold;
    if (txCount && txCount >= thr) return { name: `Service probable (${txCount.toLocaleString("fr-FR")} tx)`, category: "service", source: "heuristique", tags };
    if (hint.is_contract) return { name: name || "Contrat", category: cat || "contract", source: "explorateur", tags };
    if (hint.ens) return { name: hint.ens, category: "wallet", source: "ENS", tags };
    return { name, category: "wallet", source: "", tags };
  }

  /* ============================================================ connecteur EVM (Blockscout) */
  function evmConn(chain) {
    const net = EVM[chain];
    let price;
    const get = (path, params, ttl) => getJSON(net.base + "/api/v2" + path + (params ? "?" + new URLSearchParams(Object.fromEntries(Object.entries(params).filter(([, v]) => v !== null && v !== undefined))) : ""), ttl);
    async function paged(path, pages, params) {
      const items = []; let p = { ...(params || {}) };
      for (let i = 0; i < Math.max(1, pages); i++) {
        let d;
        try { d = await get(path, Object.keys(p).length ? p : null); } catch (e) { if (e.code === 404) break; throw e; }
        if (!d || typeof d !== "object") break;
        items.push(...(d.items || []));
        if (!d.next_page_params) break;
        p = { ...(params || {}), ...d.next_page_params };
      }
      return items;
    }
    async function getPrice() {
      if (price === undefined) { try { price = fnum((await get("/stats", null, 900)).coin_price) || 0; } catch (e) { price = 0; } }
      return price || null;
    }
    const tagsOf = o => { const t = []; ((o || {}).metadata?.tags || []).forEach(x => x.name && t.push(x.name)); ((o || {}).public_tags || []).forEach(x => (x.display_name || x.label) && t.push(x.display_name || x.label)); return t; };
    function party(p, ents) {
      if (!p) return "";
      if (typeof p === "string") return p.toLowerCase();
      const h = (p.hash || "").toLowerCase();
      if (h) {
        const e = ents[h] = ents[h] || {};
        if (p.name) e.name = p.name;
        if (p.is_contract) e.is_contract = true;
        if (p.ens_domain_name) e.ens = p.ens_domain_name;
        const tg = tagsOf(p); if (tg.length) e.tags = [...new Set([...(e.tags || []), ...tg])];
      }
      return h;
    }
    return {
      chain, price: getPrice,
      async resolveEns(name) {
        const d = await get("/search", { q: name }, 3600);
        for (const it of d.items || []) { const a = it.address || it.address_hash; if (a && RX.evm.test(a)) return a.toLowerCase(); }
        return null;
      },
      async info(addr, light) {
        let a = {}, c = {};
        try { a = await get(`/addresses/${addr}`, null, 120); } catch (e) { if (e.code !== 404) throw e; }
        try { c = await get(`/addresses/${addr}/counters`, null, 120); } catch (e) { /* facultatif */ }
        const rate = fnum(a.exchange_rate) || await getPrice(), bal = units(a.coin_balance || 0, 18), tokens = [];
        if (!light) {
          try {
            const tb = await get(`/addresses/${addr}/token-balances`, null, 300);
            for (const t of Array.isArray(tb) ? tb : []) {
              const tok = t.token || {};
              if (tok.type && tok.type !== "ERC-20") continue;
              const v = units(t.value, tok.decimals || 18); if (v <= 0) continue;
              const contract = (tok.address_hash || tok.address || "").toLowerCase(), off = (OFFICIAL[chain] || {})[contract];
              const r = off ? 1 : fnum(tok.exchange_rate), sym = tok.symbol || "?";
              tokens.push({ symbol: sym, name: tok.name, contract, balance: v, usd: r ? v * r : null, fake: !off && MIMIC.has(sym.toUpperCase()) && !r });
            }
          } catch (e) { /* facultatif */ }
        }
        tokens.sort((x, y) => (y.usd || 0) - (x.usd || 0));
        return { address: addr, chain, balance: bal, symbol: net.symbol, balance_usd: rate ? bal * rate : null, price: rate,
          tx_count: parseInt(c.transactions_count || 0, 10) || null, token_transfers: parseInt(c.token_transfers_count || 0, 10) || null,
          is_contract: !!a.is_contract, name: a.name || "", ens: a.ens_domain_name || "", tags: tagsOf(a),
          creator: (a.creator_address_hash || "").toLowerCase(), tokens: tokens.slice(0, 40) };
      },
      async transfers(addr, pages) {
        const ents = {}, out = [], pr = await getPrice(), sym = net.symbol;
        for (const t of await paged(`/addresses/${addr}/transactions`, pages)) {
          const v = units(t.value || 0, 18), ok = ["ok", "success"].includes(t.status || t.result || "ok");
          const f = party(t.from, ents); let to = party(t.to, ents);
          if (!to && t.created_contract) to = party(t.created_contract, ents);
          if (v <= 0) continue;
          out.push({ id: `${t.hash}:n`, hash: t.hash, chain, from: f, to, value: v, asset: sym, contract: "", ts: isoTs(t.timestamp), usd: pr ? v * pr : null,
            kind: "native", ok, method: t.method || "", fake: false, poison: false });
        }
        for (const t of await paged(`/addresses/${addr}/internal-transactions`, Math.max(1, pages - 1))) {
          const v = units(t.value || 0, 18); if (v <= 0) continue;
          const h = t.transaction_hash || t.tx_hash;
          out.push({ id: `${h}:i${t.index || 0}`, hash: h, chain, from: party(t.from, ents), to: party(t.to, ents), value: v, asset: sym, contract: "",
            ts: isoTs(t.timestamp), usd: pr ? v * pr : null, kind: "internal", ok: t.success !== false, method: t.type || "", fake: false, poison: false });
        }
        for (const t of await paged(`/addresses/${addr}/token-transfers`, pages, { type: "ERC-20" })) {
          const tok = t.token || {}, tot = t.total || {}, v = units(tot.value || 0, tot.decimals || tok.decimals || 18);
          const contract = (tok.address_hash || tok.address || "").toLowerCase(), symb = tok.symbol || "?", off = (OFFICIAL[chain] || {})[contract];
          const rate = off ? 1 : fnum(tok.exchange_rate), h = t.transaction_hash || t.tx_hash;
          out.push({ id: `${h}:t${t.log_index || 0}`, hash: h, chain, from: party(t.from, ents), to: party(t.to, ents), value: v, asset: symb, contract,
            ts: isoTs(t.timestamp), usd: rate ? v * rate : null, kind: "token", ok: true, method: t.method || "",
            fake: !off && MIMIC.has(symb.toUpperCase()) && !rate, poison: v === 0 });
        }
        const dedup = new Map(out.map(x => [x.id, x]));
        return [[...dedup.values()].sort((a, b) => b.ts - a.ts), ents];
      },
      async tx(h) {
        const t = await get(`/transactions/${h}`, null, 3600), ents = {}, pr = await getPrice(), v = units(t.value || 0, 18);
        const res = { hash: h, chain, ts: isoTs(t.timestamp), from: party(t.from, ents), to: party(t.to, ents), value: v, asset: net.symbol, usd: pr ? v * pr : null,
          status: t.status || t.result, method: t.method || "", fee: units(t.fee?.value || 0, 18), block: t.block_number || t.block, confirmations: t.confirmations,
          gas_used: t.gas_used, nonce: t.nonce, input: t.raw_input ? String(t.raw_input).slice(0, 200) : "", transfers: [] };
        try {
          const d = await get(`/transactions/${h}/token-transfers`, null, 3600);
          for (const x of d.items || []) {
            const tok = x.token || {}, tot = x.total || {};
            res.transfers.push({ from: party(x.from, ents), to: party(x.to, ents), asset: tok.symbol || "?", value: units(tot.value || 0, tot.decimals || tok.decimals || 18) });
          }
        } catch (e) { /* facultatif */ }
        res.entities = ents;
        return res;
      },
    };
  }

  /* ============================================================ connecteur Bitcoin (mempool.space) */
  function btcConn() {
    const BASE = "https://mempool.space/api";
    let price;
    async function getPrice() { if (price === undefined) { try { price = fnum((await getJSON(BASE + "/v1/prices", 900)).USD) || 0; } catch (e) { price = 0; } } return price || null; }
    async function txs(addr, pages) {
      const all = (await getJSON(`${BASE}/address/${encodeURIComponent(addr)}/txs`, 120)) || [];
      let last = null;
      for (let i = 0; i < Math.max(0, pages * 2 - 1); i++) {
        const conf = all.filter(t => (t.status || {}).confirmed);
        if (!conf.length || conf[conf.length - 1].txid === last) break;
        last = conf[conf.length - 1].txid;
        const more = (await getJSON(`${BASE}/address/${encodeURIComponent(addr)}/txs/chain/${last}`, 600)) || [];
        if (!more.length) break;
        all.push(...more);
        if (more.length < 25) break;
      }
      return all;
    }
    function flows(addr, t, pr) {
      const ins = (t.vin || []).map(v => [(v.prevout || {}).scriptpubkey_address || "coinbase", (v.prevout || {}).value || 0]);
      const outs = (t.vout || []).map(o => [o.scriptpubkey_address || "op_return", o.value || 0]);
      const ts = (t.status || {}).block_time || 0, spent = ins.filter(([a]) => a === addr).reduce((s, [, v]) => s + v, 0), res = [];
      const base = { hash: t.txid, chain: "bitcoin", asset: "BTC", contract: "", ts, kind: "utxo", ok: true, method: "", fake: false, poison: false };
      if (spent > 0) {
        outs.forEach(([a, v], i) => { if (a === addr || v <= 0) return; const val = v / 1e8; res.push({ ...base, id: `${t.txid}:o${i}`, from: addr, to: a, value: val, usd: pr ? val * pr : null }); });
      } else {
        const recv = outs.filter(([a]) => a === addr).reduce((s, [, v]) => s + v, 0);
        if (recv > 0) {
          const src = ins.length ? ins.reduce((m, x) => x[1] > m[1] ? x : m)[0] : "?", val = recv / 1e8, nIn = new Set(ins.map(x => x[0])).size;
          res.push({ ...base, id: `${t.txid}:in`, from: src, to: addr, value: val, usd: pr ? val * pr : null, method: nIn > 1 ? `${nIn} entrées` : "" });
        }
      }
      return res;
    }
    return {
      chain: "bitcoin", price: getPrice,
      async info(addr) {
        const a = await getJSON(`${BASE}/address/${encodeURIComponent(addr)}`, 120), cs = a.chain_stats || {}, ms = a.mempool_stats || {};
        const bal = ((cs.funded_txo_sum || 0) - (cs.spent_txo_sum || 0) + (ms.funded_txo_sum || 0) - (ms.spent_txo_sum || 0)) / 1e8, p = await getPrice();
        return { address: addr, chain: "bitcoin", balance: bal, symbol: "BTC", balance_usd: p ? bal * p : null, price: p,
          tx_count: ((cs.tx_count || 0) + (ms.tx_count || 0)) || null, received_total: (cs.funded_txo_sum || 0) / 1e8, sent_total: (cs.spent_txo_sum || 0) / 1e8,
          is_contract: false, name: "", ens: "", tags: [], tokens: [] };
      },
      async transfers(addr, pages) {
        const p = await getPrice(), out = [];
        for (const t of await txs(addr, pages)) out.push(...flows(addr, t, p));
        return [out.sort((a, b) => (b.ts || 9e9) - (a.ts || 9e9)), {}];
      },
      async tx(h) {
        const t = await getJSON(`${BASE}/tx/${h}`, 3600), p = await getPrice();
        return { hash: h, chain: "bitcoin", ts: (t.status || {}).block_time || 0, block: (t.status || {}).block_height, fee: (t.fee || 0) / 1e8, price: p, size: t.size, weight: t.weight,
          inputs: (t.vin || []).map(v => ({ address: (v.prevout || {}).scriptpubkey_address || "coinbase", value: ((v.prevout || {}).value || 0) / 1e8 })),
          outputs: (t.vout || []).map(o => ({ address: o.scriptpubkey_address || "op_return", value: (o.value || 0) / 1e8 })), entities: {} };
      },
    };
  }

  /* ============================================================ connecteur Tron (TronGrid) */
  function tronConn() {
    const BASE = "https://api.trongrid.io";
    const hdr = () => { const k = (settings().tron_api_key || "").trim(); return k ? { "TRON-PRO-API-KEY": k } : undefined; };
    const get = (path, params, ttl) => getJSON(BASE + path + (params ? "?" + new URLSearchParams(params) : ""), ttl, hdr());
    async function paged(path, pages, params) {
      const items = []; let p = { ...params };
      for (let i = 0; i < Math.max(1, pages); i++) {
        const d = await get(path, p);
        items.push(...(d.data || []));
        const fp = (d.meta || {}).fingerprint; if (!fp) break;
        p = { ...params, fingerprint: fp };
      }
      return items;
    }
    return {
      chain: "tron", price: async () => null,
      async info(addr) {
        const d = await get(`/v1/accounts/${addr}`, null, 120), acc = (d.data || [])[0] || {}, tokens = [];
        for (const item of acc.trc20 || []) for (const [c, amount] of Object.entries(item)) {
          const off = OFFICIAL.tron[c];
          if (off) { const v = units(amount, 6); if (v > 0) tokens.push({ symbol: off, contract: c, balance: v, usd: v, fake: false }); }
          else tokens.push({ symbol: "TRC20", contract: c, balance: null, usd: null, fake: false, raw: amount });
        }
        return { address: addr, chain: "tron", balance: units(acc.balance || 0, 6), symbol: "TRX", balance_usd: null, price: null, tx_count: null,
          is_contract: false, name: "", ens: "", tags: [], tokens: tokens.slice(0, 40), first_seen: Math.floor((acc.create_time || 0) / 1000) || null };
      },
      async transfers(addr, pages) {
        const out = [];
        for (const t of await paged(`/v1/accounts/${addr}/transactions/trc20`, pages, { limit: 200, only_confirmed: "true" })) {
          const ti = t.token_info || {}, c = ti.address || "", sym = ti.symbol || "?", v = units(t.value || 0, ti.decimals ?? 6), off = OFFICIAL.tron[c];
          out.push({ id: `${t.transaction_id}:t:${t.from}:${t.to}`, hash: t.transaction_id, chain: "tron", from: t.from, to: t.to, value: v, asset: sym, contract: c,
            ts: isoTs(t.block_timestamp), usd: off ? v : null, kind: "token", ok: true, method: t.type || "", fake: !off && MIMIC.has(sym.toUpperCase()), poison: v === 0 });
        }
        for (const t of await paged(`/v1/accounts/${addr}/transactions`, Math.max(1, pages - 1), { limit: 200, only_confirmed: "true" })) {
          const rd = t.raw_data || {};
          for (const c of rd.contract || []) {
            if (c.type !== "TransferContract") continue;
            const pv = (c.parameter || {}).value || {}, v = units(pv.amount || 0, 6); if (v <= 0) continue;
            out.push({ id: `${t.txID}:n`, hash: t.txID, chain: "tron", from: await tronHexToB58(pv.owner_address), to: await tronHexToB58(pv.to_address), value: v, asset: "TRX",
              contract: "", ts: isoTs(t.block_timestamp || rd.timestamp), usd: null, kind: "native", ok: (((t.ret || [{}])[0]).contractRet || "SUCCESS") === "SUCCESS",
              method: "", fake: false, poison: false });
          }
        }
        return [out.sort((a, b) => b.ts - a.ts), {}];
      },
      async tx() { throw new HttpError("la recherche de transaction Tron n'est pas prise en charge : ouvre-la sur Tronscan"); },
    };
  }

  /* ============================================================ réseau de démonstration */
  function demoConn() {
    const hash = s => { let h1 = 0x811c9dc5, out = ""; for (let r = 0; r < 5; r++) { for (const ch of s + r) { h1 ^= ch.charCodeAt(0); h1 = Math.imul(h1, 0x01000193) >>> 0; } out += h1.toString(16).padStart(8, "0"); } return out; };
    const A = n => "0x" + hash("demo-" + n).slice(0, 40);
    const NAMES = { victim: ["Victime (démo)", null], scammer: ["", null], hop1: ["", null], hop2: ["", null], hop3: ["", null], hop4: ["", null], hop5: ["", null], peel: ["", null],
      mixer: ["Tornado Cash 10 ETH (démo)", "Tornado Cash"], binance: ["Binance 14 (démo)", "Binance: Hot Wallet"], kraken: ["Kraken (démo)", "Kraken: Exchange"],
      bridge: ["Stargate Bridge (démo)", "Stargate: Bridge"], uniswap: ["Uniswap V3 Router (démo)", "Uniswap: Router"], friend: ["", null], salary: ["", null], funder: ["", null] };
    const names = {}; Object.entries(NAMES).forEach(([k, v]) => names[A(k)] = v);
    const T0 = 1764000000, tr = [];
    let seed = 42; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const t = (s, d, val, dt, asset = "ETH", rate = 3000, kind = "native", poison = false, fake = false) => {
      const h = "0x" + hash(`${s}${d}${val}${dt}${asset}`).repeat(2).slice(0, 64);
      tr.push({ id: h + ":d", hash: h, chain: "demo", from: s, to: d, value: val, asset, contract: "", ts: T0 + dt, usd: rate ? val * rate : null, kind, ok: true, method: "", fake, poison });
    };
    const v = A("victim"), s = A("scammer");
    t(A("binance"), v, 3, -86400 * 60 + 10 * 3600);
    for (let i = 0; i < 12; i++) { t(A("salary"), v, +(0.4 + rnd() * .8).toFixed(3), -86400 * (40 - i * 3) + Math.floor(rnd() * 3600) + 9 * 3600); t(v, A("friend"), +(0.05 + rnd() * .25).toFixed(3), -86400 * (39 - i * 3) + 19 * 3600); }
    t(v, A("uniswap"), 1.5, -86400 * 5 + 15 * 3600);
    t(v, s, 18.4, 3600 * 21); t(v, s, 25000, 3600 * 21 + 60, "USDC", 1, "token");
    const fr = A("friend"); t(fr.slice(0, 6) + hash("poison").slice(0, 30) + fr.slice(-4), v, 0, 3600 * 23, "USDT", null, "token", true, true);
    t(A("funder"), s, 0.05, -86400 * 14 + 2 * 3600);
    t(A("mixer"), A("funder"), 1, -86400 * 20 + 3 * 3600);
    t(s, A("hop1"), 6, 3600 * 26); t(s, A("hop2"), 7, 3600 * 26 + 300); t(s, A("hop3"), 5.3, 3600 * 27); t(s, A("hop5"), 25000, 3600 * 27 + 600, "USDC", 1, "token");
    t(A("hop1"), A("mixer"), 5, 3600 * 30); t(A("hop2"), A("hop4"), 6.9, 3600 * 49); t(A("hop4"), A("binance"), 6.85, 3600 * 50 + 1200);
    t(A("hop3"), A("peel"), 5.2, 3600 * 52); t(A("peel"), A("kraken"), 2, 3600 * 73); t(A("peel"), A("bridge"), 3.1, 3600 * 74); t(A("hop5"), A("binance"), 24900, 3600 * 75, "USDC", 1, "token");
    for (let i = 0; i < 10; i++) t(A("uniswap"), s, 0.02, -86400 * (i + 2) + Math.floor(rnd() * 5) * 3600);
    for (let i = 0; i < 9; i++) t(s, A("uniswap"), 0.01, -86400 * (i + 2) + (1 + Math.floor(rnd() * 4)) * 3600);
    return {
      chain: "demo", price: async () => 3000, resolve: q => { q = q.replace("demo:", ""); return NAMES[q] ? A(q) : q; },
      async info(addr) {
        const mine = tr.filter(x => x.from === addr || x.to === addr);
        const bal = Math.max(0, mine.filter(x => x.to === addr && x.asset === "ETH").reduce((a, x) => a + x.value, 0) - mine.filter(x => x.from === addr && x.asset === "ETH").reduce((a, x) => a + x.value, 0));
        const [nm, tag] = names[addr] || ["", null];
        return { address: addr, chain: "demo", balance: bal, symbol: "ETH", balance_usd: bal * 3000, price: 3000, tx_count: tag && /Binance|Kraken/.test(tag) ? 2400000 : (mine.length || null),
          is_contract: !!tag, name: nm, ens: "", tags: tag ? [tag] : [], tokens: [] };
      },
      async transfers(addr) {
        const mine = tr.filter(x => x.from === addr || x.to === addr).map(x => ({ ...x })), ents = {};
        mine.forEach(x => [x.from, x.to].forEach(a => { const [nm, tag] = names[a] || ["", null]; if (tag) ents[a] = { name: nm, tags: [tag], is_contract: true }; }));
        return [mine.sort((a, b) => b.ts - a.ts), ents];
      },
      async tx(h) { const x = tr.find(y => y.hash === h); if (!x) throw new HttpError("transaction introuvable", 404); return { ...x, entities: {}, transfers: [] }; },
    };
  }

  /* ============================================================ moteur */
  const conns = {}, memo = new Map();
  function conn(chain) {
    if (!conns[chain]) {
      if (EVM[chain]) conns[chain] = evmConn(chain);
      else if (chain === "bitcoin") conns[chain] = btcConn();
      else if (chain === "tron") conns[chain] = tronConn();
      else if (chain === "demo") conns[chain] = demoConn();
      else throw new Error("réseau inconnu : " + chain);
    }
    return conns[chain];
  }
  async function memoize(key, fn, ttl = 300) {
    const h = memo.get(key);
    if (h && Date.now() - h.t < ttl * 1000) return h.v;
    const v = await fn(); memo.set(key, { t: Date.now(), v }); return v;
  }
  function normAddr(chain, a) {
    a = (a || "").trim();
    if (chain === "demo" && a.startsWith("demo:")) return conn("demo").resolve(a);
    if (familyOf(chain) === "evm" || chain === "demo" || (chain === "bitcoin" && a.toLowerCase().startsWith("bc1"))) return a.toLowerCase();
    return a;
  }
  async function resolve(q, chain) {
    const d = detect(q);
    if (d.type === "unknown") throw new Error("format non reconnu : colle une adresse 0x…, bc1…/1…/3…, T…, un hash de transaction ou un nom .eth");
    if (chain === "demo" || d.family === "demo") return { ...d, chain: "demo", type: d.type === "tx" ? "tx" : "address", value: normAddr("demo", q.trim()) };
    if (d.family === "evm") d.chain = EVM[chain] ? chain : "ethereum";
    if (d.type === "ens") {
      const a = await conn("ethereum").resolveEns(d.value);
      if (!a) throw new Error("nom ENS introuvable : " + d.value);
      return { type: "address", family: "evm", chain: "ethereum", ens: d.value, value: a };
    }
    return d;
  }
  async function info(chain, addr, refresh, light) {
    const full = memo.get("info|" + chain + "|" + addr);
    if (light && full && !refresh) return full.v;
    const k = (light ? "infol|" : "info|") + chain + "|" + addr;
    if (refresh) memo.delete(k);
    return memoize(k, () => conn(chain).info(addr, light));
  }
  async function transfers(chain, addr, refresh) {
    const k = "tr|" + chain + "|" + addr;
    if (refresh) memo.delete(k);
    return memoize(k, () => conn(chain).transfers(addr, settings().max_pages));
  }

  function counterparties(chain, addr, trs, ents) {
    const agg = new Map();
    for (const t of trs) {
      if (t.poison) continue;
      const out = t.from === addr, cp = out ? t.to : t.from;
      if (!cp || cp === addr) continue;
      let c = agg.get(cp);
      if (!c) { c = { address: cp, in_usd: 0, out_usd: 0, count: 0, first: null, last: null, assets: {} }; agg.set(cp, c); }
      c.count++;
      const a = c.assets[t.asset] = c.assets[t.asset] || { in: 0, out: 0 };
      if (out) { c.out_usd += t.usd || 0; a.out += t.value; } else { c.in_usd += t.usd || 0; a.in += t.value; }
      if (t.ts) { c.first = Math.min(c.first || t.ts, t.ts); c.last = Math.max(c.last || 0, t.ts); }
    }
    return [...agg.values()].map(c => ({ ...c, label: classify(chain, c.address, ents[c.address]), total_usd: c.in_usd + c.out_usd }))
      .sort((a, b) => b.total_usd - a.total_usd || b.count - a.count);
  }

  function alerts(chain, addr, trs, cps, inf, label) {
    const al = [], cat = label.category;
    if (cat === "flagged") al.push({ level: "high", title: "Adresse signalée", text: `Cette adresse est étiquetée « ${label.name} » (source : ${label.source}).` });
    if (cat === "exchange" || cat === "service") al.push({ level: "info", title: "Adresse de service", text: "Exchange ou très gros volume : les flux mélangent de nombreux utilisateurs, l'analyse individuelle s'arrête généralement ici." });
    cps.filter(c => ["mixer", "flagged"].includes(c.label.category)).slice(0, 3).forEach(c =>
      al.push({ level: "high", title: `Interaction avec ${CATEGORIES[c.label.category].toLowerCase()}`, text: `${c.label.name || c.address} — ${c.count} transfert(s).`, address: c.address }));
    const br = cps.filter(c => c.label.category === "bridge");
    if (br.length) al.push({ level: "medium", title: "Passage par un bridge", text: "Des fonds ont changé de blockchain via : " + br.slice(0, 4).map(b => b.label.name || b.address.slice(0, 10)).join(", ") + ". Continue la piste sur l'autre réseau." });
    const fakes = trs.filter(t => t.fake || t.poison);
    if (fakes.length) al.push({ level: "medium", title: "Faux tokens / transferts à valeur nulle", text: `${fakes.length} transfert(s) suspect(s) (faux USDT, montant 0…) : signature classique d'une tentative d'empoisonnement d'adresse.` });
    const seen = new Set();
    trs.forEach(t => [t.from, t.to].forEach(a => { if (a && a !== addr && a.length >= 12) seen.add(a); }));
    const look = {};
    seen.forEach(a => { const k = a.slice(0, 6).toLowerCase() + "|" + a.slice(-4).toLowerCase(); (look[k] = look[k] || []).push(a); });
    const groups = Object.values(look).filter(g => g.length > 1);
    if (groups.length) al.push({ level: "high", title: `Adresses sosies détectées (${groups.length} groupe${groups.length > 1 ? "s" : ""})`,
      text: "Des adresses commencent et finissent pareil (empoisonnement d'adresse). Exemple : " + groups[0].slice(0, 2).join(" / ") +
        (groups.length > 1 ? ` (+${groups.length - 1} autre(s) groupe(s))` : "") + ". Une seule par groupe est probablement légitime : vérifie l'adresse en entier avant tout envoi.", address: groups[0][0] });
    const big = trs.filter(t => (t.usd || 0) >= 100000).sort((a, b) => b.usd - a.usd);
    if (big.length) al.push({ level: "info", title: "Mouvements importants", text: `${big.length} transfert(s) ≥ 100 000 $ ; le plus gros : ${big[0].value.toLocaleString("fr-FR", { maximumFractionDigits: 4 })} ${big[0].asset} (~${Math.round(big[0].usd).toLocaleString("fr-FR")} $).` });
    const ins = trs.filter(t => t.to === addr && (t.usd || 0) > 1000), outs = trs.filter(t => t.from === addr && (t.usd || 0) > 1000);
    if (ins.length && outs.length && inf.balance_usd !== null && (inf.balance_usd || 0) < 50) {
      const fast = outs.filter(o => ins.some(i => o.ts - i.ts >= 0 && o.ts - i.ts <= 3 * 3600));
      if (fast.length >= 2) al.push({ level: "medium", title: "Adresse de transit", text: "Les fonds reçus repartent en moins de 3 h et le solde est quasi nul : typique d'un portefeuille intermédiaire (hop) dans un blanchiment." });
    }
    const order = { high: 0, medium: 1, info: 2 };
    return al.sort((a, b) => order[a.level] - order[b.level]);
  }

  function stats(trs, addr) {
    const hours = Array(24).fill(0), days = Array(7).fill(0), months = {};
    for (const t of trs) {
      if (!t.ts) continue;
      const d = new Date(t.ts * 1000), m = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
      const o = months[m] = months[m] || { in: 0, out: 0, n: 0 };
      o.n++; o[t.from === addr ? "out" : "in"] += t.usd || 0;
      if (t.from === addr) { hours[d.getUTCHours()]++; days[(d.getUTCDay() + 6) % 7]++; }
    }
    let guess = null; const n = hours.reduce((a, b) => a + b, 0);
    if (n >= 8) {
      let best = null, start = 0;
      for (let s = 0; s < 24; s++) { let v = 0; for (let i = 0; i < 6; i++) v += hours[(s + i) % 24]; if (best === null || v < best) { best = v; start = s; } }
      const mid = (start + 3) % 24, off = ((4 - mid + 12) % 24 + 24) % 24 - 12;
      guess = { quiet_start_utc: start, quiet_end_utc: (start + 6) % 24, utc_offset: off, confidence: n < 25 ? "faible" : best / n > 0.03 ? "moyenne" : "bonne", samples: n };
    }
    return { hours_utc: hours, weekdays: days, months: Object.fromEntries(Object.entries(months).sort()), tz_guess: guess };
  }

  /* Score de risque 0-100 : indicateurs simples et expliqués */
  function risk(label, cps, trs, al, inf) {
    const f = [];
    const add = (pts, why) => f.push({ pts, why });
    if (label.category === "flagged") add(60, "Adresse elle-même signalée (hack / scam)");
    const mix = cps.filter(c => c.label.category === "mixer"), flg = cps.filter(c => c.label.category === "flagged");
    if (mix.length) add(Math.min(35, 20 + mix.length * 5), `${mix.length} interaction(s) avec un mixer`);
    if (flg.length) add(Math.min(40, 25 + flg.length * 5), `${flg.length} interaction(s) avec une adresse signalée`);
    if (al.some(a => a.title === "Adresse de transit")) add(15, "Comportement de portefeuille de transit");
    if (cps.some(c => c.label.category === "bridge")) add(5, "Passage par un bridge");
    const age = inf.first_seen ? (Date.now() / 1000 - inf.first_seen) / 86400 : null;
    const vol = trs.reduce((s, t) => s + (t.usd || 0), 0);
    if (age !== null && age < 30 && vol > 50000) add(10, "Adresse récente (< 30 j) avec gros volume");
    if (label.category === "exchange" || label.category === "service") add(-100, "Exchange / service : score non pertinent");
    const score = Math.max(0, Math.min(100, f.reduce((s, x) => s + x.pts, 0)));
    return { score, level: score >= 60 ? "élevé" : score >= 25 ? "moyen" : "faible", factors: f };
  }

  /* Faits clés en texte lisible */
  function insights(chain, addr, trs, cps, inf) {
    const ins = trs.filter(t => t.to === addr && !t.poison && !t.fake), outs = trs.filter(t => t.from === addr && !t.poison && !t.fake);
    const sum = a => a.reduce((s, t) => s + (t.usd || 0), 0);
    const firstIn = [...ins].sort((a, b) => a.ts - b.ts)[0];
    const fund = firstIn ? { address: firstIn.from, ts: firstIn.ts, value: firstIn.value, asset: firstIn.asset, hash: firstIn.hash, url: explorerTx(chain, firstIn.hash),
      label: (cps.find(c => c.address === firstIn.from) || {}).label || classify(chain, firstIn.from) } : null;
    const exDeposits = cps.filter(c => c.label.category === "exchange" && c.out_usd > 0).map(c => ({ name: c.label.name, address: c.address, usd: c.out_usd, count: c.count }));
    const exWithdrawals = cps.filter(c => c.label.category === "exchange" && c.in_usd > 0).map(c => ({ name: c.label.name, address: c.address, usd: c.in_usd, count: c.count }));
    const largestIn = [...ins].sort((a, b) => (b.usd || 0) - (a.usd || 0))[0] || null, largestOut = [...outs].sort((a, b) => (b.usd || 0) - (a.usd || 0))[0] || null;
    const assets = {};
    trs.forEach(t => { if (!t.fake && !t.poison) { const a = assets[t.asset] = assets[t.asset] || { in: 0, out: 0, usd: 0, n: 0 }; a[t.to === addr ? "in" : "out"] += t.value; a.usd += t.usd || 0; a.n++; } });
    const ts = trs.map(t => t.ts).filter(Boolean).sort((a, b) => a - b);
    let gaps = 0; for (let i = 1; i < ts.length; i++) gaps = Math.max(gaps, ts[i] - ts[i - 1]);
    return { in_usd: sum(ins), out_usd: sum(outs), in_count: ins.length, out_count: outs.length, first_funder: fund, exchange_deposits: exDeposits, exchange_withdrawals: exWithdrawals,
      largest_in: largestIn, largest_out: largestOut, assets: Object.entries(assets).map(([k, v]) => ({ asset: k, ...v })).sort((a, b) => b.usd - a.usd || b.n - a.n),
      active_days: new Set(ts.map(t => Math.floor(t / 86400))).size, longest_gap_days: Math.round(gaps / 86400) };
  }

  function summaryText(p) {
    const i = p.info, k = p.insights, L = p.label, fmt = u => u >= 1e6 ? (u / 1e6).toFixed(2) + " M$" : u >= 1e3 ? (u / 1e3).toFixed(1) + " k$" : Math.round(u) + " $";
    const parts = [];
    parts.push(`${L.name ? `Cette adresse est identifiée comme « ${L.name} » (${CATEGORIES[L.category] || L.category}).` : `Cette adresse n'a pas de label public${i.is_contract ? " (c'est un contrat)" : ""}.`}`);
    if (p.transfers_total) parts.push(`Sur l'historique chargé (${p.transfers_total} transferts, ${k.active_days} jour(s) d'activité), elle a reçu environ ${fmt(k.in_usd)} en ${k.in_count} fois et envoyé ${fmt(k.out_usd)} en ${k.out_count} fois.`);
    if (k.first_funder) parts.push(`Son premier financement visible vient de ${k.first_funder.label.name ? "« " + k.first_funder.label.name + " »" : k.first_funder.address.slice(0, 10) + "…"} le ${new Date(k.first_funder.ts * 1000).toLocaleDateString("fr-FR")}.`);
    if (k.exchange_deposits.length) parts.push(`Elle a envoyé des fonds vers ${k.exchange_deposits.length} exchange(s) : ${k.exchange_deposits.slice(0, 3).map(e => e.name).join(", ")}.`);
    if (p.risk.score >= 25) parts.push(`Score de risque ${p.risk.level} (${p.risk.score}/100) : ${p.risk.factors.filter(f => f.pts > 0).map(f => f.why.toLowerCase()).join(", ")}.`);
    if (p.stats.tz_guess) { const o = p.stats.tz_guess.utc_offset; parts.push(`Ses envois suggèrent un fuseau proche de UTC${o >= 0 ? "+" : ""}${o} (confiance ${p.stats.tz_guess.confidence}).`); }
    return parts.join(" ");
  }

  async function profile(chain, addr, refresh) {
    addr = normAddr(chain, addr);
    const inf = { ...(await info(chain, addr, refresh)) }, [trs0, ents] = await transfers(chain, addr, refresh);
    const trs = trs0.map(t => ({ ...t }));
    const label = classify(chain, addr, { name: inf.name, tags: inf.tags, is_contract: inf.is_contract, ens: inf.ens }, inf.tx_count);
    const cps = counterparties(chain, addr, trs, ents);
    const ts = trs.map(t => t.ts).filter(Boolean);
    inf.first_seen = inf.first_seen || (ts.length ? Math.min(...ts) : null);
    inf.last_seen = ts.length ? Math.max(...ts) : null;
    const al = alerts(chain, addr, trs, cps, inf, label);
    trs.forEach(t => { t.dir = t.from === addr ? "out" : t.to === addr ? "in" : "?"; t.cp = t.dir === "out" ? t.to : t.from; t.url = explorerTx(chain, t.hash); });
    const p = { chain, address: addr, info: inf, label, transfers: trs.slice(0, 2000), transfers_total: trs.length, counterparties: cps.slice(0, 400), alerts: al,
      stats: stats(trs, addr), explorer: explorerAddr(chain, addr), watched: ls.get("watch", []).some(w => w.chain === chain && w.address === addr) };
    p.insights = insights(chain, addr, trs, cps, inf);
    p.risk = risk(label, cps, trs, al, inf);
    p.summary = summaryText(p);
    return p;
  }

  async function neighbors(chain, addr, dir = "both", minUsd = 0, limit = 12) {
    addr = normAddr(chain, addr);
    const [trs, ents] = await transfers(chain, addr), inf = await info(chain, addr);
    const center = classify(chain, addr, { name: inf.name, tags: inf.tags, is_contract: inf.is_contract, ens: inf.ens }, inf.tx_count);
    const edges = new Map();
    for (const t of trs) {
      if (t.poison || t.fake || t.ok === false) continue;
      const out = t.from === addr;
      if ((dir === "out" && !out) || (dir === "in" && out)) continue;
      const cp = out ? t.to : t.from; if (!cp || cp === addr) continue;
      const k = out ? addr + ">" + cp : cp + ">" + addr;
      let e = edges.get(k);
      if (!e) { e = { from: out ? addr : cp, to: out ? cp : addr, usd: 0, count: 0, assets: {}, first: null, last: null, txs: [] }; edges.set(k, e); }
      e.usd += t.usd || 0; e.count++; e.assets[t.asset] = (e.assets[t.asset] || 0) + t.value;
      if (t.ts) { e.first = Math.min(e.first || t.ts, t.ts); e.last = Math.max(e.last || 0, t.ts); }
      if (e.txs.length < 25) e.txs.push({ hash: t.hash, value: t.value, asset: t.asset, ts: t.ts, usd: t.usd, url: explorerTx(chain, t.hash) });
    }
    let lst = [...edges.values()].filter(e => e.usd >= minUsd || (e.usd === 0 && minUsd <= 0)).sort((a, b) => b.usd - a.usd || b.count - a.count).slice(0, limit);
    const nodes = new Map([[addr, { id: addr, label: center }]]);
    lst.forEach(e => [e.from, e.to].forEach(a => { if (!nodes.has(a)) nodes.set(a, { id: a, label: classify(chain, a, ents[a]) }); }));
    return { chain, center: addr, nodes: [...nodes.values()], edges: lst, total_edges: edges.size };
  }

  async function tx(chain, h) {
    const t = await conn(chain).tx(h), ents = t.entities || {}; delete t.entities;
    const set = new Set([t.from, t.to, ...(t.transfers || []).flatMap(x => [x.from, x.to]), ...(t.inputs || []).map(x => x.address), ...(t.outputs || []).map(x => x.address)].filter(Boolean));
    t.labels = {}; set.forEach(a => t.labels[a] = classify(chain, a, ents[a]));
    t.url = explorerTx(chain, h);
    return t;
  }

  async function scan(addr) {
    addr = addr.toLowerCase();
    return Promise.all(Object.keys(EVM).map(async net => {
      try {
        const i = await info(net, addr);
        return { chain: net, name: EVM[net].name, tx_count: i.tx_count || 0, balance: i.balance, symbol: i.symbol, balance_usd: i.balance_usd, tokens: (i.tokens || []).length };
      } catch (e) { return { chain: net, name: EVM[net].name, error: e.message }; }
    }));
  }

  /* ------------------------------------------------------------ traçage */
  async function trace(p, job) {
    const chain = p.chain, direction = p.direction || "out", depth = Math.max(1, Math.min(+p.depth || 3, 6)), topK = Math.max(1, Math.min(+p.top_k || 5, 20));
    const minUsd = +p.min_usd || 0, chrono = p.chrono !== false, includeUnknown = p.include_unknown !== false, maxNodes = +p.max_nodes || 120;
    const log = m => { job.log.push({ t: Date.now() / 1000, msg: m }); if (job.log.length > 300) job.log.shift(); job.onUpdate && job.onUpdate(); };
    const start = normAddr(chain, p.address), thr = settings().service_threshold;
    const nodes = new Map(), edges = new Map(), parent = new Map([[start, null]]), terminals = [], q = [[start, 0, 0]];
    let explored = 0;
    const i0 = await info(chain, start, false, true);
    nodes.set(start, { id: start, level: 0, start: true, label: classify(chain, start, { name: i0.name, tags: i0.tags, is_contract: i0.is_contract }, i0.tx_count) });
    log("Départ : " + start);
    while (q.length && !job.cancel) {
      const [addr, lvl, minTs] = q.shift();
      if (lvl >= depth || nodes.size >= maxNodes) continue;
      explored++; job.progress = Math.min(95, Math.round(100 * explored / Math.max(1, explored + q.length)));
      let trs, ents;
      try { [trs, ents] = await transfers(chain, addr); } catch (e) { log(`⚠ ${addr.slice(0, 12)}… : ${e.message}`); continue; }
      const agg = new Map();
      for (const t of trs) {
        if (t.poison || t.fake || t.ok === false) continue;
        if (direction === "out" && t.from !== addr) continue;
        if (direction === "in" && t.to !== addr) continue;
        if (chrono && minTs && t.ts && ((direction === "out" && t.ts < minTs) || (direction === "in" && t.ts > minTs))) continue;
        const cp = direction === "out" ? t.to : t.from;
        if (!cp || cp === addr || cp === "coinbase" || cp === "op_return") continue;
        let a = agg.get(cp);
        if (!a) { a = { usd: 0, known: true, count: 0, assets: {}, first: null, last: null, txs: [] }; agg.set(cp, a); }
        if (t.usd === null || t.usd === undefined) a.known = false;
        a.usd += t.usd || 0; a.count++; a.assets[t.asset] = (a.assets[t.asset] || 0) + t.value;
        if (t.ts) { a.first = Math.min(a.first || t.ts, t.ts); a.last = Math.max(a.last || 0, t.ts); }
        if (a.txs.length < 10) a.txs.push({ hash: t.hash, value: t.value, asset: t.asset, ts: t.ts, usd: t.usd, url: explorerTx(chain, t.hash) });
      }
      const cands = [...agg.entries()].filter(([, a]) => a.usd >= minUsd || (!a.known && includeUnknown && a.usd === 0)).sort((x, y) => y[1].usd - x[1].usd || y[1].count - x[1].count).slice(0, topK);
      log(`Niveau ${lvl + 1} · ${addr.slice(0, 10)}… → ${cands.length} piste(s) retenue(s) sur ${agg.size}`);
      for (const [cp, a] of cands) {
        const k = direction === "out" ? addr + ">" + cp : cp + ">" + addr;
        edges.set(k, { from: direction === "out" ? addr : cp, to: direction === "out" ? cp : addr, usd: a.usd, count: a.count, assets: a.assets, first: a.first, last: a.last, txs: a.txs });
        if (nodes.has(cp)) { if (nodes.get(cp).terminal) terminals.push([cp, addr]); continue; }
        let lab = classify(chain, cp, ents[cp]), txc = null;
        if (!TERMINAL.has(lab.category) && lvl + 1 < depth) {
          try {
            const ci = await info(chain, cp, false, true); txc = ci.tx_count;
            lab = classify(chain, cp, { ...(ents[cp] || {}), name: ci.name, tags: [...((ents[cp] || {}).tags || []), ...(ci.tags || [])], is_contract: ci.is_contract }, txc);
          } catch (e) { /* on continue */ }
        }
        nodes.set(cp, { id: cp, level: lvl + 1, label: lab }); parent.set(cp, addr);
        if (TERMINAL.has(lab.category) || (txc || 0) >= thr) {
          nodes.get(cp).terminal = true; terminals.push([cp, addr]);
          log(`■ Sortie détectée : ${lab.name || cp} (${CATEGORIES[lab.category] || ""})`);
        } else q.push([cp, lvl + 1, chrono ? (direction === "out" ? a.first : a.last) : 0]);
      }
    }
    const paths = [];
    for (const [tn, via] of terminals) {
      let hops = [tn, via];
      while (parent.get(hops[hops.length - 1])) hops.push(parent.get(hops[hops.length - 1]));
      hops.reverse(); if (direction === "in") hops.reverse();
      const le = hops.length < 2 ? null : direction === "in" ? edges.get(hops[0] + ">" + hops[1]) : edges.get(hops[hops.length - 2] + ">" + hops[hops.length - 1]);
      const lab = nodes.get(tn).label;
      paths.push({ terminal: tn, name: lab.name || tn, category: lab.category, hops, usd: le ? le.usd : 0, assets: le ? le.assets : {} });
    }
    paths.sort((a, b) => b.usd - a.usd);
    const sm = new Map();
    paths.forEach(p2 => { const k = p2.name + "|" + p2.category; const s = sm.get(k) || { name: p2.name, category: p2.category, usd: 0, count: 0 }; s.usd += p2.usd; s.count++; sm.set(k, s); });
    log(`Terminé : ${nodes.size} adresses, ${edges.size} flux, ${terminals.length} sortie(s).`);
    return { chain, start, direction, nodes: [...nodes.values()], edges: [...edges.values()], paths, summary: [...sm.values()].sort((a, b) => b.usd - a.usd), params: { depth, min_usd: minUsd, top_k: topK, chrono } };
  }
  const jobs = {};
  function startTrace(params) {
    const id = Math.random().toString(36).slice(2, 12);
    const job = jobs[id] = { id, status: "running", progress: 0, log: [], result: null, error: null, cancel: false };
    trace(params, job).then(r => { job.result = r; job.status = job.cancel ? "cancelled" : "done"; })
      .catch(e => { job.status = "error"; job.error = e.message; }).finally(() => { job.progress = 100; });
    return id;
  }

  /* ------------------------------------------------------------ surveillance */
  async function checkWatch() {
    const list = ls.get("watch", []), out = [];
    for (const w of list) {
      try {
        const [trs] = await transfers(w.chain, w.address, true);
        const latest = trs.length ? trs[0].id : "";
        let nw = 0;
        if (w.last_id) for (const t of trs) { if (t.id === w.last_id) break; nw++; }
        if (nw && trs.length) { const t = trs[0]; w.last_event = `${t.from === w.address ? "envoi" : "réception"} ${t.value.toLocaleString("fr-FR", { maximumFractionDigits: 6 })} ${t.asset}`; }
        w.new_count = w.last_id ? (w.new_count || 0) + nw : 0; w.last_id = latest; w.last_check = Date.now() / 1000;
        out.push({ ...w, new: nw });
      } catch (e) { out.push({ ...w, error: e.message }); }
    }
    ls.set("watch", list);
    return out;
  }

  /* ------------------------------------------------------------ rapport HTML */
  function reportHtml(c) {
    const e = s => String(s ?? "").replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));
    const chain = c.chain || "ethereum", lab = {}; (c.nodes || []).forEach(n => lab[n.id] = n.label || {});
    const nm = a => (lab[a] || {}).name || "", ts = t => t ? new Date(t * 1000).toLocaleString("fr-FR", { timeZone: "UTC" }) + " UTC" : "—";
    const money = u => u ? Math.round(u).toLocaleString("fr-FR") + " $" : "—", assets = a => Object.entries(a || {}).map(([k, v]) => `${v.toLocaleString("fr-FR", { maximumFractionDigits: 6 })} ${k}`).join(", ") || "—";
    const rowsN = (c.nodes || []).map(n => { const l = n.label || {}, cat = l.category || "wallet"; return `<tr><td><code><a href="${e(explorerAddr(chain, n.id))}">${e(n.id)}</a></code></td><td>${e(l.name || "")}</td><td><span class="tag ${e(cat)}">${e(CATEGORIES[cat] || cat)}</span></td><td class="m">${e(l.source || "")}</td><td>${e(n.note || l.note || "")}</td></tr>`; }).join("");
    const events = [];
    const rowsE = [...(c.edges || [])].sort((a, b) => (a.first || 0) - (b.first || 0)).map(ed => {
      (ed.txs || []).forEach(t => events.push([t.ts || 0, ed.from, ed.to, t]));
      return `<tr><td><code>${e(ed.from.slice(0, 14))}…</code><br><span class="m">${e(nm(ed.from))}</span></td><td><code>${e(ed.to.slice(0, 14))}…</code><br><span class="m">${e(nm(ed.to))}</span></td><td>${e(assets(ed.assets))}</td><td>${money(ed.usd)}</td><td>${ed.count || 1}</td><td>${ts(ed.first)}</td><td>${(ed.txs || []).slice(0, 6).map(t => `<a href="${e(t.url || explorerTx(chain, t.hash))}">${e(t.hash.slice(0, 12))}…</a>`).join(" ")}</td></tr>`;
    }).join("");
    events.sort((a, b) => a[0] - b[0]);
    const rowsT = events.slice(0, 500).map(([t0, f, to, t]) => `<tr><td>${ts(t0)}</td><td><code>${e(f.slice(0, 10))}…</code> ${e(nm(f))}</td><td><code>${e(to.slice(0, 10))}…</code> ${e(nm(to))}</td><td>${t.value.toLocaleString("fr-FR", { maximumFractionDigits: 6 })} ${e(t.asset)}</td><td><a href="${e(t.url || explorerTx(chain, t.hash))}"><code>${e(t.hash.slice(0, 16))}…</code></a></td></tr>`).join("");
    const paths = (c.paths || []).slice(0, 30).map(p => `<div class="path">${p.hops.map(h => e(nm(h) || h.slice(0, 8) + "…")).join(" → ")}<br><span class="m">${e(assets(p.assets))} · ${money(p.usd)}</span></div>`).join("");
    const img = (c.graph_png || "").startsWith("data:image/png;base64,") ? `<h2>Graphe</h2><img class="graph" src="${c.graph_png}">` : "";
    return `<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><title>${e(c.name || "Enquête")} — 0xTRAIL</title><style>
*{box-sizing:border-box}body{font-family:Segoe UI,Inter,Arial,sans-serif;background:#0a0a0a;color:#eaeaea;margin:0;padding:40px;line-height:1.5}.w{max-width:1100px;margin:auto}
h1{font-size:28px;letter-spacing:2px;margin:0}h2{font-size:14px;letter-spacing:3px;text-transform:uppercase;border-bottom:1px solid #333;padding-bottom:6px;margin-top:34px}
.m{color:#888}.top{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:2px solid #fff;padding-bottom:14px;gap:20px;flex-wrap:wrap}
table{width:100%;border-collapse:collapse;font-size:12.5px}th,td{border-bottom:1px solid #222;padding:7px 6px;text-align:left;vertical-align:top}th{color:#999;font-size:11px;text-transform:uppercase;letter-spacing:1px}
code{font-family:Consolas,monospace;font-size:12px;word-break:break-all}a{color:#fff}.tag{border:1px solid #555;border-radius:3px;padding:0 6px;font-size:11px}.tag.exchange{background:#fff;color:#000}
.notes{white-space:pre-wrap;background:#111;border:1px solid #222;padding:14px;border-radius:6px}img.graph{width:100%;border:1px solid #222;border-radius:6px;background:#000}
.path{font-family:Consolas,monospace;font-size:12px;background:#111;padding:8px 10px;margin:6px 0;border-left:2px solid #fff}.f{margin-top:50px;color:#666;font-size:11px;text-align:center}
.print{position:fixed;top:14px;right:14px;background:#fff;color:#000;border:0;border-radius:8px;padding:8px 14px;font-weight:600;cursor:pointer}
@media print{.print{display:none}body{background:#fff;color:#000;padding:10px}a{color:#000}.notes,.path{background:#f4f4f4}.tag.exchange{background:#000;color:#fff}th,td{border-color:#ccc}.top{border-color:#000}}
</style></head><body><button class="print" onclick="print()">Imprimer / PDF</button><div class="w"><div class="top"><div><div class="m" style="letter-spacing:4px;font-size:12px">0xTRAIL · RAPPORT D'ENQUÊTE ON-CHAIN</div><h1>${e(c.name || "Enquête")}</h1></div>
<div class="m" style="text-align:right">Réseau : ${e(chain)}<br>Généré le ${new Date().toLocaleString("fr-FR")}</div></div>
<h2>Résumé</h2><p>${(c.nodes || []).length} adresse(s) · ${(c.edges || []).length} flux · ${events.length} transaction(s) référencée(s).</p>
${c.notes ? `<h2>Notes de l'enquêteur</h2><div class="notes">${e(c.notes)}</div>` : ""}${img}${paths ? `<h2>Chemins vers les sorties</h2>${paths}` : ""}
<h2>Adresses</h2><table><tr><th>Adresse</th><th>Label</th><th>Catégorie</th><th>Source</th><th>Note</th></tr>${rowsN}</table>
<h2>Flux</h2><table><tr><th>De</th><th>Vers</th><th>Montants</th><th>Valeur</th><th>Tx</th><th>Premier</th><th>Preuves</th></tr>${rowsE}</table>
<h2>Chronologie</h2><table><tr><th>Date</th><th>De</th><th>Vers</th><th>Montant</th><th>Hash</th></tr>${rowsT}</table>
<p class="m" style="margin-top:30px;font-size:11px">Données issues d'explorateurs publics (Blockscout, mempool.space, TronGrid). Les labels « heuristique » sont des indices, pas des preuves. Vérifie chaque transaction via les liens.</p>
<div class="f">developed by 0x3 · t.me/data0x3</div></div></body></html>`;
  }

  function csv(p) {
    const q = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const rows = [["date_utc", "sens", "de", "vers", "montant", "actif", "valeur_usd", "hash", "type", "lien"]];
    p.transfers.forEach(t => rows.push([t.ts ? new Date(t.ts * 1000).toISOString().replace("T", " ").slice(0, 19) : "", t.dir === "out" ? "sortie" : "entrée", t.from, t.to, t.value, t.asset, t.usd === null ? "" : t.usd.toFixed(2), t.hash, t.kind, t.url]));
    return "﻿" + rows.map(r => r.map(q).join(";")).join("\r\n");
  }

  /* ------------------------------------------------------------ données locales */
  const store = {
    labels: userLabels,
    setLabel(chain, address, name, category, note) {
      const f = labelFam(chain), a = normAddr(chain, address), list = userLabels().filter(l => !(l.chain === f && l.address === a));
      list.unshift({ chain: f, address: a, name: (name || "").slice(0, 80), category: category || "note", note: (note || "").slice(0, 2000), ts: Date.now() / 1000 });
      ls.set("labels", list);
    },
    delLabel(chain, address) { const f = labelFam(chain); ls.set("labels", userLabels().filter(l => !(l.chain === f && l.address === address))); },
    cases: () => ls.get("cases", []).map(c => ({ id: c.id, name: c.name, created: c.created, updated: c.updated, chain: c.chain, nodes: (c.nodes || []).length, edges: (c.edges || []).length })),
    case: id => ls.get("cases", []).find(c => c.id === id) || null,
    saveCase(c) {
      const list = ls.get("cases", []), id = c.id || Math.random().toString(36).slice(2, 14), old = list.find(x => x.id === id);
      const rec = { ...c, id, name: (c.name || "Enquête sans titre").slice(0, 120), created: old ? old.created : Date.now() / 1000, updated: Date.now() / 1000 };
      const ok = ls.set("cases", [rec, ...list.filter(x => x.id !== id)]);
      if (!ok) throw new Error("stockage du navigateur plein : exporte une sauvegarde et supprime d'anciens dossiers");
      return id;
    },
    delCase: id => ls.set("cases", ls.get("cases", []).filter(c => c.id !== id)),
    watch: () => ls.get("watch", []),
    addWatch(chain, address, name) { const l = ls.get("watch", []).filter(w => !(w.chain === chain && w.address === address)); l.push({ chain, address, name, last_id: "", last_check: 0, new_count: 0, last_event: "" }); ls.set("watch", l); },
    delWatch: (chain, address) => ls.set("watch", ls.get("watch", []).filter(w => !(w.chain === chain && w.address === address))),
    seenWatch(chain, address) { const l = ls.get("watch", []); l.forEach(w => { if (w.chain === chain && w.address === address) w.new_count = 0; }); ls.set("watch", l); },
    settings, saveSettings(v) { const s = { ...settings() }; Object.keys(DEFAULT_SETTINGS).forEach(k => { if (k in v) s[k] = v[k]; }); ls.set("settings", s); memo.clear(); return s; },
    clearCache() { const n = cache.size; cache.clear(); memo.clear(); return n; },
    cacheSize: () => cache.size,
    backup: () => ({ app: "0xTRAIL", version: 1, date: new Date().toISOString(), labels: ls.get("labels", []), cases: ls.get("cases", []), watch: ls.get("watch", []), settings: ls.get("settings", {}) }),
    restore(d) {
      if (!d || d.app !== "0xTRAIL") throw new Error("ce fichier n'est pas une sauvegarde 0xTRAIL");
      ["labels", "cases", "watch", "settings"].forEach(k => { if (Array.isArray(d[k]) || (k === "settings" && d[k])) ls.set(k, d[k]); });
      memo.clear();
    },
    hist: () => ls.get("hist", []), setHist: h => ls.set("hist", h),
  };

  const networks = () => [...Object.entries(EVM).map(([id, v]) => ({ id, name: v.name, symbol: v.symbol, family: "evm" })), ...Object.entries(OTHER).map(([id, v]) => ({ id, name: v.name, symbol: v.symbol, family: id }))];
  return { detect, resolve, profile, neighbors, tx, scan, startTrace, jobs, checkWatch, reportHtml, csv, store, networks, CATEGORIES, normAddr, classify,
    get requests() { return requests; }, _internal: { units, isoTs, tronHexToB58, evmConn, btcConn, tronConn, setFetch: f => { globalThis.fetch = f; } } };
})();
if (typeof module !== "undefined") module.exports = Engine;
