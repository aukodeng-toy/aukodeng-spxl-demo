window.DEMO_DATA = {"notice":"演示数据，仅用于界面体验；不代表真实账户、实盘收益或投资建议。","stocks":[{"code":"600519","name":"贵州茅台","price":1518.0,"prev_close":1492.0},{"code":"000001","name":"平安银行","price":11.72,"prev_close":11.58},{"code":"300750","name":"宁德时代","price":267.35,"prev_close":272.1},{"code":"601318","name":"中国平安","price":56.48,"prev_close":55.9},{"code":"000858","name":"五粮液","price":132.6,"prev_close":130.8},{"code":"600036","name":"招商银行","price":42.18,"prev_close":41.76},{"code":"002594","name":"比亚迪","price":312.4,"prev_close":316.2},{"code":"600900","name":"长江电力","price":28.95,"prev_close":28.72}],"watch_codes":["600519","000001","300750","600900","600036"],"account":{"total_asset":1307420.0,"cash":486200.0,"frozen_cash":0,"market_value":821220.0,"hold_pnl":32140.0,"total_pnl":74940.0,"positions":[{"code":"000001","name":"平安银行","qty":12000,"cost":10.96,"price":11.72,"available_qty":12000,"frozen_qty":0,"unknown_date_qty":0,"market_value":140640.0,"pnl":9120.0,"pnl_pct":6.93,"change_pct":1.21},{"code":"600036","name":"招商银行","qty":8000,"cost":39.82,"price":42.18,"available_qty":8000,"frozen_qty":0,"unknown_date_qty":0,"market_value":337440.0,"pnl":18880.0,"pnl_pct":5.93,"change_pct":1.01},{"code":"600900","name":"长江电力","qty":6000,"cost":27.4,"price":28.95,"available_qty":6000,"frozen_qty":0,"unknown_date_qty":0,"market_value":173700.0,"pnl":9300.0,"pnl_pct":5.66,"change_pct":0.8},{"code":"601318","name":"中国平安","qty":3000,"cost":58.2,"price":56.48,"available_qty":3000,"frozen_qty":0,"unknown_date_qty":0,"market_value":169440.0,"pnl":-5160.0,"pnl_pct":-2.96,"change_pct":1.04}],"orders":[{"id":1,"created_at":"2026-11-28 10:16:22","code":"000001","name":"平安银行","side":"buy","order_type":"limit","price":11.6,"qty":2000,"status":"filled","frozen_cash":0},{"id":2,"created_at":"2026-11-27 14:08:05","code":"600036","name":"招商银行","side":"buy","order_type":"limit","price":41.8,"qty":1000,"status":"filled","frozen_cash":0},{"id":3,"created_at":"2026-11-26 09:45:31","code":"300750","name":"宁德时代","side":"sell","order_type":"limit","price":271.2,"qty":500,"status":"cancelled","frozen_cash":0}],"trades":[{"ts":"2026-11-28 10:16:22","code":"000001","name":"平安银行","side":"买","price":11.6,"qty":2000,"amount":23200.0,"fee":5.8,"pnl":null},{"ts":"2026-11-27 14:08:05","code":"600036","name":"招商银行","side":"买","price":41.8,"qty":1000,"amount":41800.0,"fee":10.45,"pnl":null},{"ts":"2026-11-25 11:03:44","code":"600900","name":"长江电力","side":"买","price":28.4,"qty":2000,"amount":56800.0,"fee":14.2,"pnl":null}]}};

/* Static GitHub Pages adapter. Synthetic data only; no private ledger or credentials. */
(() => {
  const nativeFetch = window.fetch.bind(window);
  const demo = window.DEMO_DATA;
  let account = JSON.parse(JSON.stringify(demo.account));
  let watchCodes = demo.watch_codes.slice();
  let markers = [];

  const reply = (data, status = 200, msg = "") => Promise.resolve(new Response(
    JSON.stringify({ ok: status < 400, data, msg }),
    { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } }
  ));

  const pageBase = (() => {
    const parts = location.pathname.split("/").filter(Boolean);
    if (location.hostname.endsWith("github.io") && parts.length) parts.pop();
    return parts.length ? "/" + parts.join("/") : "";
  })();

  const normalizePath = (value) => {
    let path = value || "/";
    if (pageBase && path.startsWith(pageBase + "/")) path = path.slice(pageBase.length);
    return path.replace(/\/+$/, "") || "/";
  };

  const stockFor = (code) => demo.stocks.find((s) => s.code === code) || demo.stocks[0];

  const quoteFor = (code) => {
    const s = stockFor(code);
    const p = Number(s.price);
    const prev = Number(s.prev_close);
    const change = +(p - prev).toFixed(2);
    return {
      ...s,
      change,
      change_pct: +((p / prev - 1) * 100).toFixed(2),
      open: +(prev * 1.002).toFixed(2),
      high: +(p * 1.008).toFixed(2),
      low: +(p * 0.993).toFixed(2),
      volume: 1286000,
      asks: [1, 2, 3, 4, 5].map((i) => [+(p + i * 0.01).toFixed(2), 180 + i * 37]),
      bids: [1, 2, 3, 4, 5].map((i) => [+(p - i * 0.01).toFixed(2), 210 + i * 41]),
    };
  };

  const dateLabels = (count = 90) => {
    const out = [];
    const end = new Date("2026-11-28T00:00:00+08:00");
    for (let i = count - 1; i >= 0; i--) {
      const d = new Date(end);
      d.setDate(d.getDate() - i);
      const wd = d.getDay();
      if (wd === 0 || wd === 6) continue;
      out.push(d.toISOString().slice(0, 10));
    }
    return out;
  };

  const candlesFor = (code) => {
    const q = quoteFor(code);
    const dates = dateLabels();
    const out = [];
    dates.forEach((date, i) => {
      const drift = (i / Math.max(dates.length - 1, 1)) * (q.price - q.prev_close * 0.88);
      const base = q.prev_close * 0.88 + drift + Math.sin(i / 4) * q.price * 0.012;
      const open = +(base * (1 + Math.sin(i) * 0.004)).toFixed(2);
      const close = +(base * (1 + Math.cos(i * 1.7) * 0.005)).toFixed(2);
      const low = +(Math.min(open, close) * 0.992).toFixed(2);
      const high = +(Math.max(open, close) * 1.008).toFixed(2);
      out.push([date, open, close, low, high, 800000 + (i % 11) * 63000]);
    });
    return { name: q.name, code: q.code, prev_close: q.prev_close, candles: out, markers: markers.filter((m) => m.code === code) };
  };

  const minutesFor = (code) => {
    const q = quoteFor(code);
    const times = [];
    const prices = [];
    const avg = [];
    const vols = [];
    let sum = 0;
    for (let i = 0; i < 121; i++) {
      const mins = i < 61 ? 9 * 60 + 30 + i : 13 * 60 + i - 61;
      const hh = String(Math.floor(mins / 60)).padStart(2, "0");
      const mm = String(mins % 60).padStart(2, "0");
      const p = +(q.prev_close + ((q.price - q.prev_close) * i) / 120 + Math.sin(i / 7) * q.price * 0.0018).toFixed(2);
      times.push(hh + ":" + mm);
      prices.push(p);
      sum += p;
      avg.push(+(sum / (i + 1)).toFixed(2));
      vols.push(12000 + (i % 9) * 2100);
    }
    return { name: q.name, code: q.code, prev_close: q.prev_close, times, prices, avg, vols };
  };

  window.fetch = async (input, init = {}) => {
    const raw = typeof input === "string" ? input : input.url;
    const url = new URL(raw, location.href);
    if (url.origin !== location.origin) return nativeFetch(input, init);

    const path = normalizePath(url.pathname);
    const method = String(init.method || "GET").toUpperCase();
    const code = url.searchParams.get("code");

    if (path === "/api/stocks") return reply(demo.stocks.map((s) => ({ code: s.code, name: s.name })));

    if (path === "/api/watchlist") {
      if (method === "POST") {
        const body = JSON.parse(init.body || "{}");
        if (body.code && !watchCodes.includes(body.code)) watchCodes.push(body.code);
        return reply({ code: body.code });
      }
      if (method === "DELETE") {
        watchCodes = watchCodes.filter((c) => c !== code);
        return reply({ code });
      }
      return reply(watchCodes.map((c) => ({ ...quoteFor(c), added: true })));
    }

    if (path === "/api/account") return reply(JSON.parse(JSON.stringify(account)));

    const match = path.match(/^\/api\/(quote|kline|minutes)\/([0-9]{6})$/);
    if (match) {
      if (match[1] === "quote") return reply(quoteFor(match[2]));
      if (match[1] === "kline") return reply(candlesFor(match[2]));
      return reply(minutesFor(match[2]));
    }

    if (path === "/api/markers") {
      if (method === "DELETE") {
        const id = Number(url.searchParams.get("id"));
        markers = markers.filter((m) => m.id !== id);
        return reply({ id });
      }
      if (method === "POST") {
        const body = JSON.parse(init.body || "{}");
        const marker = { ...body, id: Date.now() };
        markers.push(marker);
        return reply(marker);
      }
      return reply(markers);
    }

    if (/^\/api\/(order|cancel-order|source-ledger|history|settings|accounts|transfer|dividend|bonus|overview)/.test(path)) {
      return reply(null, 405, "演示站只读：真实交易和数据库写入未开放。");
    }
    return reply(null, 404, "演示站未提供此接口。");
  };
})();
