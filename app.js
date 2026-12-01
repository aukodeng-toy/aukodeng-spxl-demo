/* dypspxl 模拟同花顺 前端逻辑 */
"use strict";

const $ = (s) => document.querySelector(s);
const $$ = (s) => document.querySelectorAll(s);

const UP = "#e0393e", DOWN = "#21a675", FLAT = "#8b949e";
const state = {
  stocks: [],          // 全部股票
  watch: [],           // 自选股行情
  code: null,          // 当前选中
  mode: "kline",       // kline | minute
  kline: null,         // {candles, markers, prev_close, name}
  markers: [],
  minute: null,
  timers: [],
  markerDlg: { d: "", price: 0, type: "B" },
  bottomTab: "positions",
  account: null,
};

// ---------------- 基础 ----------------
async function api(path, opts) {
  const r = await fetch(path, opts);
  const j = await r.json().catch(() => ({ ok: false, msg: "响应解析失败" }));
  if (!j.ok) throw new Error(j.msg || "请求失败");
  return j.data;
}
const post = (path, body) =>
  api(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const del = (path) => api(path, { method: "DELETE" });

function fmt(n, d = 2) {
  if (n == null || isNaN(n)) return "--";
  return Number(n).toLocaleString("zh-CN", { minimumFractionDigits: d, maximumFractionDigits: d });
}
function cls(v) { return v > 0 ? "up" : v < 0 ? "down" : ""; }
function color(v) { return v > 0 ? UP : v < 0 ? DOWN : FLAT; }

let toastT = 0;
function toast(msg, type = "") {
  const t = $("#toast");
  t.textContent = msg;
  t.className = "show " + type;
  clearTimeout(toastT);
  toastT = setTimeout(() => (t.className = ""), 2600);
}

// ---------------- 初始化 ----------------
async function init() {
  const chart = echarts.init($("#chart"));
  state.chart = chart;
  window.addEventListener("resize", () => chart.resize());

  bindEvents();
  await loadStocks();
  await loadWatch();
  const requested = new URLSearchParams(location.search).get("stock");
  if (requested && state.stocks.some(s => s.code === requested)) await selectStock(requested);
  else if (state.watch.length) selectStock(state.watch[0].code);
  startPolling();
  setInterval(tickClock, 1000);
}

function bindEvents() {
  bindScreenshotEditor();
  // 模式切换
  $("#mode-tabs").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b || b.classList.contains("active")) return;
    state.mode = b.dataset.mode;
    $$("#mode-tabs button").forEach((x) => x.classList.toggle("active", x === b));
    if (state.code) state.mode === "kline" ? loadKline() : loadMinutes();
  });
  // 底部 tab
  $("#bottom-tabs").addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    state.bottomTab = b.dataset.tab;
    $$("#bottom-tabs button").forEach((x) => x.classList.toggle("active", x === b));
    renderBottom();
  });
  // 自选股添加
  $("#btn-add-stock").addEventListener("click", openPicker);
  $("#picker-ok").addEventListener("click", addWatch);
  $("#picker-cancel").addEventListener("click", () => $("#stock-picker").classList.add("hidden"));
  // 图表点击：加标记 / 删标记
  state.chart.on("click", onChartClick);
  // 标记弹窗
  $$("#marker-dialog .type-btns button").forEach((b) =>
    b.addEventListener("click", () => setDlgType(b.dataset.t)));
  $("#dlg-close").addEventListener("click", closeDlg);
  $("#dlg-cancel").addEventListener("click", closeDlg);
  $("#dlg-save").addEventListener("click", saveMarker);
  // 下单
  $("#order-form").addEventListener("submit", (e) => { e.preventDefault(); placeOrder("buy"); });
  $("#btn-sell").addEventListener("click", () => placeOrder("sell"));
  $("#btn-cur-price").addEventListener("click", fillCurPrice);
  $("#ord-type").addEventListener("change", () => {
    $("#ord-price").disabled = $("#ord-type").value === "instant";
  });
  $$(".quick button").forEach((b) =>
    b.addEventListener("click", () => ($("#ord-qty").value = b.dataset.q)));
}

function tickClock() {
  $("#clock").textContent = new Date().toLocaleTimeString("zh-CN", { hour12: false });
}

function startPolling() {
  state.timers.push(setInterval(() => state.code && loadQuote(state.code), 2000));
  state.timers.push(setInterval(() => state.code && refreshChart(), 4000));
  state.timers.push(setInterval(loadWatch, 5000));
  state.timers.push(setInterval(loadAccount, 5000));
}

async function loadStocks() {
  state.stocks = await api("/api/stocks");
}

// ---------------- 自选股 ----------------
async function loadWatch() {
  try {
    state.watch = await api("/api/watchlist");
    renderWatch();
  } catch (e) { /* ignore */ }
}

function renderWatch() {
  const box = $("#watch-list");
  box.innerHTML = "";
  state.watch.forEach((q) => {
    const row = document.createElement("div");
    row.className = "watch-row" + (q.code === state.code ? " active" : "");
    row.innerHTML =
      `<div><div>${q.name}</div><div class="code">${q.code}</div></div>` +
      `<div class="watch-num ${cls(q.change)}">${fmt(q.price)}</div>` +
      `<div class="watch-num ${cls(q.change)}">${q.change_pct > 0 ? "+" : ""}${fmt(q.change_pct)}%</div>` +
      `<button class="del" title="移除自选">×</button>`;
    row.addEventListener("click", (e) => {
      if (e.target.classList.contains("del")) {
        del(`/api/watchlist?code=${q.code}`).then(loadWatch).catch((x) => toast(x.message, "err"));
        return;
      }
      selectStock(q.code);
    });
    box.appendChild(row);
  });
}

function openPicker() {
  const sel = $("#picker-select");
  const inWatch = new Set(state.watch.map((w) => w.code));
  sel.innerHTML = "";
  state.stocks.filter((s) => !inWatch.has(s.code)).forEach((s) => {
    const o = document.createElement("option");
    o.value = s.code;
    o.textContent = `${s.code} ${s.name}`;
    sel.appendChild(o);
  });
  if (!sel.options.length) { toast("全部股票已在自选中"); return; }
  $("#stock-picker").classList.remove("hidden");
}

async function addWatch() {
  const code = $("#picker-select").value;
  try {
    await post("/api/watchlist", { code });
    $("#stock-picker").classList.add("hidden");
    await loadWatch();
    toast("已添加自选", "ok");
  } catch (e) { toast(e.message, "err"); }
}

// ---------------- 选股 ----------------
async function selectStock(code) {
  state.code = code;
  $("#depth-code").textContent = code;
  $("#ord-price").value = "";
  renderWatch();
  await loadQuote(code);
  await (state.mode === "kline" ? loadKline() : loadMinutes());
}

// ---------------- 实时行情 ----------------
async function loadQuote(code) {
  try {
    const q = await api(`/api/quote/${code}`);
    state.quote = q;
    renderQuote(q);
    renderDepth(q);
    fillCurPriceIfEmpty(q);
  } catch (e) { /* ignore */ }
}

function renderQuote(q) {
  $("#stock-title").textContent = `${q.name} ${q.code}`;
  const p = $("#quote-price");
  p.textContent = fmt(q.price);
  p.style.color = color(q.change);
  $("#quote-detail").innerHTML =
    `<span class="${cls(q.change)}">${q.change > 0 ? "+" : ""}${fmt(q.change)} (${q.change_pct > 0 ? "+" : ""}${fmt(q.change_pct)}%)</span>`;
  $("#quote-extra").innerHTML =
    `今开 <b>${fmt(q.open)}</b> 最高 <b class="${cls(q.high - q.prev_close)}">${fmt(q.high)}</b>` +
    ` 最低 <b class="${cls(q.low - q.prev_close)}">${fmt(q.low)}</b>` +
    ` 昨收 <b>${fmt(q.prev_close)}</b> 量 <b>${(q.volume / 10000).toFixed(1)}万手</b>`;
}

function renderDepth(q) {
  const maxV = Math.max(...q.asks.map((x) => x[1]), ...q.bids.map((x) => x[1]), 1);
  for (let i = 1; i <= 5; i++) {
    const ask = q.asks[i - 1], bid = q.bids[i - 1];
    const ar = $(`.depth-row.ask[data-level="${i}"]`);
    ar.querySelector(".p").textContent = fmt(ask[0]);
    ar.querySelector(".v").textContent = ask[1];
    ar.querySelector("i").style.width = (ask[1] / maxV * 70) + "%";
    const br = $(`.depth-row.bid[data-level="${i}"]`);
    br.querySelector(".p").textContent = fmt(bid[0]);
    br.querySelector(".v").textContent = bid[1];
    br.querySelector("i").style.width = (bid[1] / maxV * 70) + "%";
  }
  const now = $("#depth-now");
  now.textContent = fmt(q.price);
  now.style.color = color(q.change);
}

function fillCurPrice(q) { $("#ord-price").value = q.price.toFixed(2); }
function fillCurPriceIfEmpty(q) {
  const el = $("#ord-price");
  if (!el.value) el.value = q.price.toFixed(2);
}

// ---------------- K线 ----------------
async function loadKline() {
  const k = await api(`/api/kline/${state.code}`);
  state.kline = k;
  state.markers = k.markers;
  state.minute = null;
  renderKline();
}

function ma(n, closes) {
  const out = [];
  let sum = 0;
  for (let i = 0; i < closes.length; i++) {
    sum += closes[i];
    if (i >= n) sum -= closes[i - n];
    out.push(i >= n - 1 ? +(sum / n).toFixed(2) : null);
  }
  return out;
}

function renderKline() {
  const { candles, markers } = state.kline;
  const dates = candles.map((c) => c[0]);
  const closes = candles.map((c) => c[2]);
  const kdata = candles.map((c) => [c[1], c[2], c[3], c[4]]); // open close low high
  const vols = candles.map((c) => c[5]);
  const cmap = {};
  candles.forEach((c) => (cmap[c[0]] = { low: c[3], high: c[4], close: c[2] }));

  const mas = { 5: null, 10: null, 20: null, 60: null };
  for (const n of [5, 10, 20, 60]) mas[n] = ma(n, closes);
  const mSeries = [5, 10, 20, 60].map((n, i) => ({
    id: "ma" + n, name: "MA" + n, type: "line", data: mas[n], xAxisIndex: 0, yAxisIndex: 0,
    showSymbol: false, smooth: false, lineStyle: { width: 1, opacity: .85 },
    itemStyle: { color: ["#e6c86e", "#58a6ff", "#c586ff", "#7dceb2"][i] },
    z: 2,
  }));

  const span = Math.max(...candles.map((c) => c[4])) - Math.min(...candles.map((c) => c[3]));
  const off = span * 0.028;
  const mk = (type) => {
    const items = markers.filter((m) => m.type === type).map((m) => {
      const c = cmap[m.d];
      let y;
      if (type === "B") y = c ? c.low - off : m.price;
      else if (type === "S") y = c ? c.high + off : m.price;
      else y = m.price;
      return { value: [m.d, y], id: m.id, note: m.note || "", name: type + "点" };
    });
    const base = {
      id: "mk" + type, name: type + "点", type: "scatter", xAxisIndex: 0, yAxisIndex: 0,
      data: items, z: 5,
      tooltip: {
        trigger: "item",
        formatter: (p) => `${p.data.name || ""} ${p.value[0]}<br/>价格: ${fmt(p.value[1])}` +
          (p.data.note ? `<br/>备注: ${p.data.note}` : "") + "<br/><i style='color:#8b949e'>点击删除</i>",
      },
    };
    if (type === "B")
      return { ...base, symbol: "triangle", symbolSize: 11,
        itemStyle: { color: UP },
        label: { show: true, formatter: "B", position: "bottom", color: UP, fontSize: 10, fontWeight: "bold" } };
    if (type === "S")
      return { ...base, symbol: "triangle", symbolSize: 11, symbolRotate: 180,
        itemStyle: { color: DOWN },
        label: { show: true, formatter: "S", position: "top", color: DOWN, fontSize: 10, fontWeight: "bold" } };
    return { ...base, symbol: "diamond", symbolSize: 12,
      itemStyle: { color: "#f5a623" },
      label: { show: true, formatter: "T", position: "top", color: "#f5a623", fontSize: 10, fontWeight: "bold" } };
  };

  const option = {
    backgroundColor: "transparent",
    animation: false,
    axisPointer: { link: [{ xAxisIndex: "all" }], label: { backgroundColor: "#39424e" } },
    tooltip: {
      trigger: "axis", axisPointer: { type: "cross" },
      backgroundColor: "#1b212c", borderColor: "#39424e", textStyle: { color: "#c9d1d9", fontSize: 12 },
      position: (pos) => (pos[0] < 200 ? { right: 60, top: 20 } : { left: 60, top: 20 }),
      formatter: (ps) => {
        if (!ps.length) return "";
        const d = ps[0].axisValue;
        const i = dates.indexOf(d);
        const c = state.kline.candles[i];
        const prev = i > 0 ? state.kline.candles[i - 1][2] : c[2];
        const pct = ((c[2] - prev) / prev * 100);
        return `<b>${d}</b><br/>开: ${fmt(c[1])} 高: ${fmt(c[4])}<br/>低: ${fmt(c[3])} 收: <span style="color:${color(pct)}">${fmt(c[2])} (${pct > 0 ? "+" : ""}${pct.toFixed(2)}%)</span><br/>量: ${(c[5] / 10000).toFixed(1)}万手` +
          ps.filter((p) => p.seriesName.startsWith("MA")).map((p) =>
            `<br/><span style="color:${p.color}">■</span>${p.seriesName}: ${p.value == null ? "--" : p.value}`).join("");
      },
    },
    grid: [
      { left: 60, right: 20, top: 30, height: "58%" },
      { left: 60, right: 20, top: "76%", height: "16%" },
    ],
    xAxis: [
      { type: "category", data: dates, gridIndex: 0, boundaryGap: true,
        axisLine: { lineStyle: { color: "#30363d" } }, axisLabel: { color: "#8b949e" } },
      { type: "category", data: dates, gridIndex: 1, boundaryGap: true,
        axisLine: { lineStyle: { color: "#30363d" } }, axisLabel: { show: false } },
    ],
    yAxis: [
      { gridIndex: 0, scale: true, splitLine: { lineStyle: { color: "#1e2530" } },
        axisLabel: { color: "#8b949e", formatter: (v) => fmt(v) } },
      { gridIndex: 1, scale: true, splitLine: { show: false },
        axisLabel: { color: "#8b949e", formatter: (v) => (v / 10000).toFixed(0) + "万" } },
    ],
    dataZoom: [
      { type: "inside", xAxisIndex: [0, 1], start: 55, end: 100 },
      { type: "slider", xAxisIndex: [0, 1], bottom: 2, height: 16, start: 55, end: 100,
        borderColor: "#262d38", backgroundColor: "#161b22", fillerColor: "rgba(230,200,110,.12)",
        handleStyle: { color: "#e6c86e" }, textStyle: { color: "#8b949e" } },
    ],
    series: [
      { id: "k", name: "K线", type: "candlestick", data: kdata, xAxisIndex: 0, yAxisIndex: 0,
        itemStyle: { color: UP, color0: DOWN, borderColor: UP, borderColor0: DOWN },
        barMaxWidth: "70%" },
      ...mSeries,
      { id: "vol", name: "成交量", type: "bar", xAxisIndex: 1, yAxisIndex: 1,
        data: vols.map((v, i) => ({ value: v,
          itemStyle: { color: candles[i][2] >= candles[i][1] ? UP : DOWN, opacity: .75 } })),
        barMaxWidth: "70%" },
      mk("B"), mk("S"), mk("T"),
    ],
  };
  state.chart.setOption(option, true);
  state.chart.resize();
}

// ---------------- 分时 ----------------
async function loadMinutes() {
  state.minute = await api(`/api/minutes/${state.code}`);
  state.kline = null;
  renderMinutes();
}

function renderMinutes() {
  const m = state.minute;
  const q = state.quote || {};
  const pc = m.prev_close;
  const option = {
    backgroundColor: "transparent",
    animation: false,
    tooltip: {
      trigger: "axis", backgroundColor: "#1b212c", borderColor: "#39424e",
      textStyle: { color: "#c9d1d9", fontSize: 12 },
      formatter: (ps) => {
        const i = ps[0].dataIndex;
        return `<b>${ps[0].axisValue}</b><br/>价格: <span style="color:${color(m.prices[i] - pc)}">${fmt(m.prices[i])} (${((m.prices[i] - pc) / pc * 100).toFixed(2)}%)</span><br/>均价: ${fmt(m.avg[i])}`;
      },
    },
    axisPointer: { link: [{ xAxisIndex: "all" }] },
    grid: [
      { left: 60, right: 60, top: 30, height: "60%" },
      { left: 60, right: 60, top: "78%", height: "14%" },
    ],
    xAxis: [
      { type: "category", data: m.times, gridIndex: 0, boundaryGap: false,
        axisLine: { lineStyle: { color: "#30363d" } }, axisLabel: { color: "#8b949e" } },
      { type: "category", data: m.times, gridIndex: 1, boundaryGap: false,
        axisLabel: { show: false }, axisTick: { show: false } },
    ],
    yAxis: [
      { gridIndex: 0, scale: true, splitLine: { lineStyle: { color: "#1e2530" } },
        axisLabel: { color: "#8b949e", formatter: (v) => ((v - pc) / pc * 100).toFixed(1) + "%" } },
      { gridIndex: 1, scale: true, splitLine: { show: false },
        axisLabel: { color: "#8b949e", formatter: (v) => (v / 10000).toFixed(0) + "万" } },
    ],
    series: [
      { id: "price", name: "价格", type: "line", data: m.prices, showSymbol: false,
        lineStyle: { color: "#58a6ff", width: 1.2 },
        areaStyle: { color: { type: "linear", x: 0, y: 0, x2: 0, y2: 1,
          colorStops: [{ offset: 0, color: "rgba(88,166,255,.25)" }, { offset: 1, color: "rgba(88,166,255,0)" }] } },
        markLine: { symbol: "none", silent: true, label: { color: "#8b949e", formatter: "{c}" },
          lineStyle: { color: "#6e7681", type: "dashed" },
          data: [{ yAxis: pc, label: { formatter: () => "昨收 " + fmt(pc) } }] },
        z: 3 },
      { id: "avgp", name: "均价", type: "line", data: m.avg, showSymbol: false,
        lineStyle: { color: "#e6c86e", width: 1 }, z: 2 },
      { id: "mvol", name: "成交", type: "bar", xAxisIndex: 1, yAxisIndex: 1,
        data: m.vols, itemStyle: { color: "#39424e" } },
    ],
  };
  state.chart.setOption(option, true);
  state.chart.resize();
}

async function refreshChart() {
  if (state.mode === "kline" && state.kline) await loadKline();
  else if (state.mode === "minute" && state.minute) await loadMinutes();
}

// ---------------- 图表点击：标记 ----------------
function onChartClick(params) {
  if (state.mode !== "kline" || !state.kline) return;
  if (params.seriesId && params.seriesId.startsWith("mk")) {
    // 删除标记
    const id = params.data.id;
    if (confirm(`删除该 ${params.seriesId.slice(2)} 点标记？`)) {
      del(`/api/markers?id=${id}`).then(loadKline)
        .then(() => toast("标记已删除", "ok")).catch((e) => toast(e.message, "err"));
    }
    return;
  }
  if (params.seriesId === "k") {
    // candlestick value: [open, close, low, high]
    const close = params.value[1];
    openDlg(params.name, close, params.event.offsetX, params.event.offsetY);
  }
}

function openDlg(dateStr, price, x, y) {
  state.markerDlg = { d: dateStr, price, type: "B" };
  $("#dlg-date").textContent = dateStr;
  $("#dlg-price").value = price.toFixed(2);
  $("#dlg-note").value = "";
  setDlgType("B");
  const dlg = $("#marker-dialog");
  dlg.classList.remove("hidden");
  const rect = $("#chart").getBoundingClientRect();
  dlg.style.left = Math.min(x + rect.left + 12, window.innerWidth - 250) + "px";
  dlg.style.top = Math.min(y + rect.top + 12, window.innerHeight - 220) + "px";
}
function closeDlg() { $("#marker-dialog").classList.add("hidden"); }
function setDlgType(t) {
  state.markerDlg.type = t;
  $$("#marker-dialog .type-btns button").forEach((b) => b.classList.toggle("active", b.dataset.t === t));
}

async function saveMarker() {
  const { d, type } = state.markerDlg;
  const price = parseFloat($("#dlg-price").value);
  const note = $("#dlg-note").value.trim();
  if (!(price > 0)) { toast("请输入有效价格", "err"); return; }
  try {
    await post("/api/markers", { code: state.code, d, type, price, note });
    closeDlg();
    await loadKline();
    toast(`已添加 ${type} 点`, "ok");
  } catch (e) { toast(e.message, "err"); }
}

// ---------------- 截图标注 ----------------
function bindScreenshotEditor() {
  const dialog = $("#shot-dialog"), canvas = $("#shot-canvas"), stage = $("#shot-stage");
  const fileInput = $("#shot-file"), status = $("#shot-status");
  const draft = { image: null, url: null, markers: [], selected: null, type: "B", copied: null, nextId: 1, version: 0, drag: null };
  const selected = () => draft.markers.find((m) => m.id === draft.selected);
  const message = (text, error = false) => {
    status.textContent = text;
    status.classList.toggle("err", error);
  };
  function updateTools() {
    $$('[data-shot-type]').forEach((b) => {
      b.disabled = !draft.image;
      b.setAttribute("aria-pressed", String(b.dataset.shotType === draft.type));
    });
    $("#shot-copy").disabled = $("#shot-delete").disabled = !selected();
    $("#shot-paste").disabled = !draft.image || !draft.copied;
    $("#shot-copy-image").disabled = $("#shot-download").disabled = !draft.image;
  }
  function geometry(m) {
    const size = Math.max(14, Math.min(28, draft.image.naturalWidth / 45));
    const left = Math.max(0, Math.min(draft.image.naturalWidth - size, m.x - size / 2));
    const top = m.y + size * 1.6 <= draft.image.naturalHeight ? m.y + size * .6 : m.y - size * 1.6;
    return { size, left, top: Math.max(0, top) };
  }
  function paint(ctx, selection) {
    ctx.drawImage(draft.image, 0, 0);
    for (const m of draft.markers) {
      const { size, left, top } = geometry(m);
      const ink = { B: "#e0393e", S: "#21a675", T: "#f5a623" }[m.type];
      ctx.save();
      ctx.strokeStyle = ctx.fillStyle = ink;
      ctx.lineWidth = Math.max(1, size / 14);
      ctx.setLineDash([size / 8, size / 8]);
      ctx.beginPath();
      ctx.moveTo(m.x, m.y);
      ctx.lineTo(left + size / 2, top < m.y ? top + size : top);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(m.x, m.y, size / 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(left, top, size, size);
      ctx.fillStyle = "#fff";
      ctx.font = `bold ${size * .82}px Arial, sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(m.type, left + size / 2, top + size * .54);
      if (selection && m.id === draft.selected) {
        ctx.strokeStyle = "#fff";
        ctx.setLineDash([3, 3]);
        ctx.strokeRect(left - 2, top - 2, size + 4, size + 4);
      }
      ctx.restore();
    }
  }
  function render() {
    if (!draft.image || !dialog.open) return;
    const width = draft.image.naturalWidth, height = draft.image.naturalHeight;
    const scale = Math.min(1, stage.clientWidth / width, Math.max(160, window.innerHeight * .6) / height);
    const displayWidth = Math.max(1, width * scale), displayHeight = Math.max(1, height * scale);
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(displayWidth * ratio);
    canvas.height = Math.round(displayHeight * ratio);
    canvas.style.width = displayWidth + "px";
    canvas.style.height = displayHeight + "px";
    const ctx = canvas.getContext("2d");
    ctx.scale(canvas.width / width, canvas.height / height);
    paint(ctx, true);
  }
  function copyPoint() {
    if (!selected()) return;
    draft.copied = { ...selected() };
    updateTools();
    message("已复制点位，可点击粘贴或按 Ctrl/⌘+V。");
  }
  function pastePoint() {
    if (!draft.image || !draft.copied) return;
    const point = draft.copied;
    const offset = geometry(point).size;
    const shift = (value, limit) => Math.max(0, Math.min(limit, value + offset <= limit ? value + offset : value - offset));
    const marker = { id: draft.nextId++, type: point.type, x: shift(point.x, draft.image.naturalWidth), y: shift(point.y, draft.image.naturalHeight) };
    draft.markers.push(marker);
    draft.selected = marker.id;
    draft.copied = { ...marker };
    updateTools();
    render();
    message("已粘贴独立点位，可拖动或删除。");
  }
  function deletePoint() {
    if (!selected()) return;
    draft.markers = draft.markers.filter((m) => m.id !== draft.selected);
    draft.selected = null;
    updateTools();
    render();
    message("已删除选中点位。");
  }
  function exportPNG() {
    const output = document.createElement("canvas");
    output.width = draft.image.naturalWidth;
    output.height = draft.image.naturalHeight;
    paint(output.getContext("2d"), false);
    return new Promise((resolve, reject) => output.toBlob((blob) => blob ? resolve(blob) : reject(new Error("PNG 生成失败")), "image/png"));
  }
  $("#shot-open").addEventListener("click", () => { dialog.showModal(); render(); });
  $("#shot-close").addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => { draft.drag = null; });
  $("#shot-choose").addEventListener("click", () => fileInput.click());
  fileInput.addEventListener("change", async () => {
    const file = fileInput.files[0];
    fileInput.value = "";
    if (!file) return;
    const version = ++draft.version;
    if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 20 * 1024 * 1024) {
      message("请选择 20 MB 以内的 PNG、JPEG 或 WebP 图片。", true);
      return;
    }
    const url = URL.createObjectURL(file), image = new Image();
    image.src = url;
    try {
      await image.decode();
      if (version !== draft.version) { URL.revokeObjectURL(url); return; }
      const w = image.naturalWidth, h = image.naturalHeight;
      if (!w || !h || w > 8192 || h > 8192 || w * h > 16000000) throw new Error("图片须在 1600 万像素以内，单边不超过 8192 像素。");
      if (draft.url) URL.revokeObjectURL(draft.url);
      Object.assign(draft, { image, url, markers: [], selected: null, copied: null, drag: null });
      stage.classList.remove("hidden");
      updateTools();
      render();
      message(`已载入 ${w} × ${h} 图片。选择点位类型后点击图片添加。`);
    } catch (error) {
      URL.revokeObjectURL(url);
      if (version === draft.version) message(error.message.includes("像素") ? error.message : "图片解码失败，请重新选择有效图片。", true);
    }
  });
  $$('[data-shot-type]').forEach((b) => b.addEventListener("click", () => {
    draft.type = b.dataset.shotType;
    updateTools();
    message(`已选择 ${draft.type} 点，点击图片添加，拖动已有点位移动。`);
  }));
  function position(event) {
    const rect = canvas.getBoundingClientRect();
    return { x: (event.clientX - rect.left) * draft.image.naturalWidth / rect.width,
      y: (event.clientY - rect.top) * draft.image.naturalHeight / rect.height };
  }
  canvas.addEventListener("pointerdown", (event) => {
    if (!draft.image || draft.drag || !event.isPrimary || event.button !== 0) return;
    event.preventDefault();
    canvas.focus({ preventScroll: true });
    const p = position(event);
    const tolerance = 12 * draft.image.naturalWidth / canvas.getBoundingClientRect().width;
    let marker = [...draft.markers].reverse().find((m) => {
      const g = geometry(m);
      return Math.hypot(m.x - p.x, m.y - p.y) <= tolerance ||
        (p.x >= g.left - tolerance / 2 && p.x <= g.left + g.size + tolerance / 2 && p.y >= g.top - tolerance / 2 && p.y <= g.top + g.size + tolerance / 2);
    });
    if (!marker) {
      marker = { id: draft.nextId++, type: draft.type, ...p };
      draft.markers.push(marker);
    }
    draft.selected = marker.id;
    draft.drag = { pointerId: event.pointerId, dx: marker.x - p.x, dy: marker.y - p.y };
    canvas.setPointerCapture(event.pointerId);
    updateTools();
    render();
    message(`已选中 ${marker.type} 点，共 ${draft.markers.length} 个点位。`);
  });
  canvas.addEventListener("pointermove", (event) => {
    if (!draft.drag || event.pointerId !== draft.drag.pointerId) return;
    const p = position(event), marker = selected();
    if (!marker) return;
    marker.x = Math.max(0, Math.min(draft.image.naturalWidth, p.x + draft.drag.dx));
    marker.y = Math.max(0, Math.min(draft.image.naturalHeight, p.y + draft.drag.dy));
    render();
  });
  function endDrag(event) {
    if (draft.drag?.pointerId !== event.pointerId) return;
    draft.drag = null;
    if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
  }
  ["pointerup", "pointercancel", "lostpointercapture"].forEach((name) => canvas.addEventListener(name, endDrag));
  $("#shot-copy").addEventListener("click", copyPoint);
  $("#shot-paste").addEventListener("click", pastePoint);
  $("#shot-delete").addEventListener("click", deletePoint);
  dialog.addEventListener("keydown", (event) => {
    if (event.target.closest("input, textarea, select, [contenteditable]")) return;
    const key = event.key.toLowerCase();
    if ((event.ctrlKey || event.metaKey) && !event.altKey && (key === "c" || key === "v")) {
      event.preventDefault();
      key === "c" ? copyPoint() : pastePoint();
    } else if (event.key === "Delete") { event.preventDefault(); deletePoint(); }
  });
  $("#shot-copy-image").addEventListener("click", async () => {
    if (!draft.image) return;
    try {
      if (!navigator.clipboard?.write || !window.ClipboardItem) throw new Error("不支持图片剪贴板");
      await navigator.clipboard.write([new ClipboardItem({ "image/png": exportPNG() })]);
      message("成品图已复制，可粘贴到聊天窗口或图片编辑器。");
    } catch (error) { message("复制成品图失败，请允许剪贴板权限，或点击“下载 PNG”。", true); }
  });
  $("#shot-download").addEventListener("click", async () => {
    if (!draft.image) return;
    try {
      const url = URL.createObjectURL(await exportPNG());
      const link = document.createElement("a");
      link.href = url;
      link.download = "截图标注.png";
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      message("已下载 PNG 成品图。");
    } catch (error) { message(error.message, true); }
  });
  new ResizeObserver(render).observe(stage);
  window.addEventListener("resize", render);
  window.addEventListener("pagehide", () => { if (draft.url) URL.revokeObjectURL(draft.url); });
}

// ---------------- 交易 ----------------
const orderStatus = { pending: "未成交", filled: "已成交", cancelled: "已撤单", expired: "当日失效" };
let orderSubmitting = false;
async function placeOrder(side) {
  if (orderSubmitting || !state.quote) return;
  const order_type = $("#ord-type").value;
  const price = Number($("#ord-price").value);
  const qty = Number($("#ord-qty").value);
  if (order_type === "limit" && !(price > 0)) { toast("请输入价格", "err"); return; }
  if (!Number.isInteger(qty) || qty <= 0 || (side === "buy" && qty % 100)) {
    toast("数量须为正整数，买入须为100股整数倍", "err"); return;
  }
  const word = side === "buy" ? "买入" : "卖出";
  if (!confirm(`模拟${word} ${state.quote.name} ${qty}股，${order_type === "instant" ? "即时现价" : "限价 " + fmt(price)}？`)) return;
  orderSubmitting = true;
  $("#btn-buy").disabled = $("#btn-sell").disabled = true;
  try {
    const order = await post("/api/order", { code: state.code, side, price, qty, order_type });
    await loadAccount();
    toast(`委托 #${order.id} ${orderStatus[order.status]}`, "ok");
  } catch (e) { toast(e.message, "err"); }
  finally {
    orderSubmitting = false;
    $("#btn-buy").disabled = $("#btn-sell").disabled = false;
  }
}

// ---------------- 账户/持仓 ----------------
async function loadAccount() {
  try {
    state.account = await api("/api/account");
    renderAccount(state.account);
  } catch (e) { /* ignore */ }
}

function renderAccount(acc) {
  const set = (id, v, c) => {
    const el = $(id);
    el.textContent = fmt(v);
    el.className = c === undefined ? el.className : c;
  };
  set("#acc-total", acc.total_asset);
  set("#acc-cash", acc.cash);
  set("#acc-frozen", acc.frozen_cash);
  set("#acc-mv", acc.market_value);
  const h = $("#acc-hold");
  h.textContent = (acc.hold_pnl > 0 ? "+" : "") + fmt(acc.hold_pnl);
  h.className = cls(acc.hold_pnl);
  const t = $("#acc-total-pnl");
  t.textContent = (acc.total_pnl > 0 ? "+" : "") + fmt(acc.total_pnl);
  t.className = cls(acc.total_pnl);
  renderBottom();
}

function renderBottom() {
  const body = $("#bottom-body");
  const acc = state.account;
  if (!acc) { body.innerHTML = '<div class="empty">加载中…</div>'; return; }
  if (state.bottomTab === "positions") {
    if (!acc.positions.length) { body.innerHTML = '<div class="empty">暂无持仓</div>'; return; }
    let html = `<table class="grid"><tr><th>代码/名称</th><th>数量 / 可卖 / 冻结 / 日期未知</th><th>成本价</th><th>现价</th><th>市值</th><th>浮盈</th><th>盈亏%</th><th>今日涨跌</th><th>操作</th></tr>`;
    acc.positions.forEach((p) => {
      html += `<tr><td>${p.code} ${p.name}</td><td>${p.qty} / ${p.available_qty} / ${p.frozen_qty} / ${p.unknown_date_qty}</td><td>${fmt(p.cost, 3)}</td>` +
        `<td class="${cls(p.price - p.cost)}">${fmt(p.price)}</td><td>${fmt(p.market_value)}</td>` +
        `<td class="${cls(p.pnl)}">${p.pnl > 0 ? "+" : ""}${fmt(p.pnl)}</td>` +
        `<td class="${cls(p.pnl)}">${p.pnl_pct > 0 ? "+" : ""}${fmt(p.pnl_pct)}%</td>` +
        `<td class="${cls(p.change_pct)}">${p.change_pct > 0 ? "+" : ""}${fmt(p.change_pct)}%</td>` +
        `<td><button class="rowbtn buy" data-code="${p.code}" data-side="buy">买</button>` +
        `<button class="rowbtn sell" data-code="${p.code}" data-side="sell">卖</button></td></tr>`;
    });
    body.innerHTML = html + "</table>";
    body.querySelectorAll(".rowbtn").forEach((b) =>
      b.addEventListener("click", () => {
        if (b.dataset.code !== state.code) selectStock(b.dataset.code);
      }));
  } else if (state.bottomTab === "orders") {
    if (!acc.orders.length) { body.innerHTML = '<div class="empty">暂无委托</div>'; return; }
    body.innerHTML = `<table class="grid"><tr><th>编号</th><th>时间</th><th>代码/名称</th><th>方向</th><th>类型</th><th>委托价</th><th>数量</th><th>状态</th><th>冻结资金</th><th>操作</th></tr>` +
      acc.orders.map((o) => `<tr><td>${o.id}</td><td>${o.created_at}</td><td>${o.code} ${o.name}</td><td>${o.side === "buy" ? "买" : "卖"}</td><td>${o.order_type === "instant" ? "即时" : "限价"}</td><td>${fmt(o.price)}</td><td>${o.qty}</td><td>${orderStatus[o.status]}</td><td>${fmt(o.frozen_cash)}</td><td>${o.status === "pending" ? `<button data-cancel="${o.id}">撤单</button>` : "--"}</td></tr>`).join("") + "</table>";
    body.querySelectorAll("[data-cancel]").forEach((b) => b.addEventListener("click", async () => {
      b.disabled = true;
      try {
        await post("/api/cancel-order", { id: Number(b.dataset.cancel) });
        await loadAccount();
        toast("撤单成功", "ok");
      } catch (e) { toast(e.message, "err"); b.disabled = false; }
    }));
  } else {
    if (!acc.trades.length) { body.innerHTML = '<div class="empty">暂无成交</div>'; return; }
    let html = `<table class="grid"><tr><th>时间</th><th>代码/名称</th><th>方向</th><th>价格</th><th>数量</th><th>金额</th><th>费用</th><th>盈亏</th></tr>`;
    acc.trades.forEach((t) => {
      html += `<tr><td>${t.ts}</td><td>${t.code} ${t.name}</td>` +
        `<td class="${t.side === "买" ? "up" : "down"}">${t.side}</td>` +
        `<td>${fmt(t.price)}</td><td>${t.qty}</td><td>${fmt(t.amount)}</td><td>${fmt(t.fee)}</td>` +
        `<td class="${t.pnl == null ? "" : cls(t.pnl)}">${t.pnl == null ? "--" : (t.pnl > 0 ? "+" : "") + fmt(t.pnl)}</td></tr>`;
    });
    body.innerHTML = html + "</table>";
  }
}

// 参考账本独立于模拟账户；原始字段按采集顺序保留。
let sourceBatches = [];
const sourceDateColumn = { trades: "成交时间", transfers: "年月", statement: "月份", closed: "清仓日期" };
function sourceRowInRange(section, row, columns, start, end) {
  if (!start && !end) return true;
  const i = columns.indexOf(sourceDateColumn[section]);
  if (i < 0) return false;
  const value = String(row[i] ?? "");
  let first = value.slice(0, 10), last = first;
  if (section === "trades") first = last = value.replace(/^(\d{4})(\d{2})(\d{2}).*$/, "$1-$2-$3");
  if (section === "transfers") first = last = `${value.slice(0, 4)}-${String(row[i + 2] ?? "").slice(0, 5)}`;
  if (section === "statement") { first = value + "-01"; last = value + "-31"; }
  return /^\d{4}-\d{2}-\d{2}$/.test(first) && (!start || last >= start) && (!end || first <= end);
}
function renderSource() {
  const section = $("#source-section").value;
  const search = $("#source-search").value.trim().toLowerCase();
  const period = section === "closed" ? $("#source-period").value : "custom";
  $("#source-closed-range").hidden = section !== "closed";
  const showDates = Boolean(sourceDateColumn[section]) && period === "custom";
  $$('[data-source-date]').forEach((label) => { label.hidden = !showDates; });
  let start = showDates ? $("#source-start").value : "";
  let end = showDates ? $("#source-end").value : "";
  if (section === "closed" && period !== "all" && period !== "custom") {
    end = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
    const [year, month] = end.split("-").map(Number);
    start = period === "year" ? `${year}-01-01` : new Date(Date.UTC(year, month - Number(period), 1)).toISOString().slice(0, 10);
  }
  const filtering = Boolean(search || start || end);
  const batches = sourceBatches.filter((b) => b.section === section);
  const count = batches.reduce((n, b) => n + b.payload.rows.length, 0);
  const box = $("#source-rows");
  const status = $("#source-status");
  box.replaceChildren();
  if (start && end && start > end) { status.textContent = "开始日期不能晚于结束日期"; return; }
  let shown = 0;
  const closedResults = [];
  for (const batch of batches) {
    const columns = Array.isArray(batch.payload.columns) ? batch.payload.columns : [];
    const rows = batch.payload.rows.filter((r) => (!search || JSON.stringify(r).toLowerCase().includes(search)) && sourceRowInRange(section, r, columns, start, end));
    shown += rows.length;
    if (section === "closed") {
      const pnl = columns.indexOf("实现盈亏"), code = columns.indexOf("证券代码");
      for (const row of rows) {
        const raw = String(row[pnl] ?? "").replaceAll(",", "").trim();
        closedResults.push({ cents: /^[+-]?\d+(?:\.\d{1,2})?$/.test(raw) ? Math.round(Number(raw) * 100) : null, code: String(row[code] ?? "").trim() });
      }
    }
    if (filtering && !rows.length) continue;
    const detail = document.createElement("details");
    detail.open = filtering || batches.length === 1;
    const heading = document.createElement("summary");
    heading.textContent = `${batch.key} · ${rows.length}/${batch.payload.rows.length} 条 · 导入于 ${batch.imported_at}`;
    detail.append(heading);
    const metadata = document.createElement("p");
    metadata.textContent = [batch.payload.source, batch.payload.note].filter(Boolean).join(" · ");
    detail.append(metadata);
    const table = document.createElement("table");
    table.className = "grid";
    if (columns.length) {
      const row = table.insertRow();
      for (const value of columns) {
        const th = document.createElement("th");
        th.textContent = value;
        row.append(th);
      }
    }
    for (const data of rows) {
      const row = table.insertRow();
      for (const value of Array.isArray(data) ? data : [data]) {
        const cell = row.insertCell();
        cell.textContent = typeof value === "object" ? JSON.stringify(value) : value;
      }
    }
    detail.append(table);
    box.append(detail);
  }
  if (closedResults.length) {
    const amounts = closedResults.map((r) => r.cents);
    const complete = amounts.every((n) => n !== null);
    const wins = amounts.filter((n) => n > 0), losses = amounts.filter((n) => n < 0);
    const sum = (ns) => ns.reduce((a, b) => a + b, 0);
    const cash = (cents) => fmt(cents / 100);
    const stats = [
      ["实现总盈亏", complete ? cash(sum(amounts)) : "--"],
      ["成功率", complete ? `${Math.round(wins.length / amounts.length * 100)}%` : "--"],
      ["清仓次数", shown], ["平均持股天数", "--"],
      ["交易股票数", closedResults.every((r) => r.code) ? new Set(closedResults.map((r) => r.code)).size : "--"],
      ["平均盈利", complete && wins.length ? cash(sum(wins) / wins.length) : "--"],
      ["平均亏损", complete && losses.length ? cash(sum(losses) / losses.length) : "--"],
      ["最大盈利", complete && wins.length ? cash(wins.reduce((a, b) => Math.max(a, b))) : "--"],
      ["最大亏损", complete && losses.length ? cash(losses.reduce((a, b) => Math.min(a, b))) : "--"],
      ["分红收益", "--"],
    ];
    const summary = document.createElement("p");
    summary.textContent = `当前筛选汇总（仅已导入范围）：${stats.map(([key, value]) => `${key} ${value}`).join(" · ")}`;
    box.prepend(summary);
  }
  status.textContent = batches.length ? `显示 ${shown} / ${count} 条（仅已导入范围）` : "尚无已导入数据";
}
async function loadSource() {
  try {
    sourceBatches = await api("/api/source-ledger");
    renderSource();
  } catch (e) { $("#source-status").textContent = e.message; }
}
if ($("#source-section")) $("#source-section").addEventListener("change", renderSource);
if ($("#source-period")) $("#source-period").addEventListener("change", renderSource);
if ($("#source-search")) $("#source-search").addEventListener("input", renderSource);
if ($("#source-start")) $("#source-start").addEventListener("change", renderSource);
if ($("#source-end")) $("#source-end").addEventListener("change", renderSource);
if ($("#source-refresh")) $("#source-refresh").addEventListener("click", loadSource);
const queryEntry = new URLSearchParams(location.search);
if ($("#source-section") && ["trades", "statement", "transfers"].includes(queryEntry.get("archive"))) {
  $("#source-section").value = queryEntry.get("archive");
  if (queryEntry.get("day") === "today") {
    $("#source-start").value = $("#source-end").value = new Intl.DateTimeFormat("sv-SE", {timeZone:"Asia/Shanghai",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date());
  }
  if ($("#source-panel > details")) $("#source-panel > details").open = true;
}
if ($("#source-panel > details")) $("#source-panel > details").addEventListener("toggle", (e) => { if (e.target.open) loadSource(); });
if ($("#source-form")) $("#source-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const status = $("#source-import-status");
  try {
    const batch = JSON.parse($("#source-json").value);
    const result = await post("/api/source-ledger", batch);
    $("#source-section").value = batch.section;
    status.textContent = `已导入 ${result.count} 条`;
    await loadSource();
  } catch (e) { status.textContent = e.message; }
});

init().catch((e) => toast("初始化失败: " + e.message, "err"));
