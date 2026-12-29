"use strict";

/* ---------- Configuração ---------- */

const BASE = "https://speed.cloudflare.com";
const PING_ROUNDS = 9;          // a 1ª é descartada (abre a conexão)
const TEST_MS = 8000;           // duração de download e upload
const WARMUP_MS = 1500;         // período ignorado no cálculo final
const STREAMS = 4;              // conexões em paralelo
const SAMPLE_MS = 150;          // intervalo de leitura do gráfico
const HISTORY_KEY = "speedtest:history";
const HISTORY_MAX = 5;

/* ---------- Elementos ---------- */

const $ = (id) => document.getElementById(id);
const panel = document.querySelector(".panel");
const els = {
  status: $("status"),
  toggle: $("toggle"),
  value: $("value"),
  unit: $("unit"),
  chart: $("chart"),
  ping: $("ping"),
  jitter: $("jitter"),
  download: $("download"),
  upload: $("upload"),
  historyEmpty: $("history-empty"),
  historyTable: $("history-table"),
  historyBody: $("history-body"),
};
const ctx = els.chart.getContext("2d");

/* ---------- Estado ---------- */

let controller = null;
let phase = "idle";
let samples = [];
let chartMax = 0;
let xMax = PING_ROUNDS - 1;

/* ---------- Utilidades ---------- */

const fmt = (n, digits = 1) =>
  n.toLocaleString("pt-BR", { maximumFractionDigits: digits, minimumFractionDigits: 0 });

const toMbps = (bytes, ms) => (bytes * 8) / (ms / 1000) / 1e6;

function randomPayload(size) {
  const buf = new Uint8Array(size);
  for (let i = 0; i < size; i += 65536) {
    crypto.getRandomValues(buf.subarray(i, Math.min(i + 65536, size)));
  }
  return buf;
}

function niceMax(v) {
  const p = Math.pow(10, Math.floor(Math.log10(Math.max(v, 1))));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * p;
}

/* ---------- Interface ---------- */

function setPhase(next, unit) {
  phase = next;
  panel.dataset.phase = next;
  if (unit) els.unit.textContent = unit;
  samples = [];
  chartMax = 0;
  xMax = next === "ping" ? PING_ROUNDS - 1 : TEST_MS / 1000;
  drawChart();
}

function setReadout(v) {
  els.value.textContent = fmt(v, v >= 100 ? 0 : 1);
}

function pushSample(t, v) {
  samples.push({ t, v });
  chartMax = Math.max(chartMax, v);
  setReadout(v);
  drawChart();
}

function setRunning(running) {
  els.toggle.textContent = running ? "Parar teste" : "Iniciar teste";
}

/* ---------- Gráfico ---------- */

function drawChart() {
  const dpr = window.devicePixelRatio || 1;
  const w = els.chart.clientWidth;
  const h = els.chart.clientHeight;
  if (els.chart.width !== Math.round(w * dpr) || els.chart.height !== Math.round(h * dpr)) {
    els.chart.width = Math.round(w * dpr);
    els.chart.height = Math.round(h * dpr);
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const css = getComputedStyle(document.documentElement);
  const color = css.getPropertyValue(`--${phase}`).trim() || css.getPropertyValue("--idle").trim();
  const line = css.getPropertyValue("--line").trim();
  const muted = css.getPropertyValue("--muted").trim();

  const padL = 40, padR = 8, padT = 10, padB = 6;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const yMax = niceMax((chartMax || 10) * 1.2);

  const x = (t) => padL + (t / xMax) * plotW;
  const y = (v) => padT + plotH - (v / yMax) * plotH;

  // Grade horizontal
  ctx.font = '12px "Instrument Sans", system-ui, sans-serif';
  ctx.textBaseline = "middle";
  ctx.textAlign = "right";
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const v = (yMax / 4) * i;
    const gy = Math.round(y(v)) + 0.5;
    ctx.strokeStyle = line;
    ctx.beginPath();
    ctx.moveTo(padL, gy);
    ctx.lineTo(w - padR, gy);
    ctx.stroke();
    ctx.fillStyle = muted;
    ctx.fillText(fmt(v, 0), padL - 8, gy);
  }

  if (samples.length < 2) return;

  const pts = samples.map((s) => [x(s.t), y(s.v)]);

  // Curva suavizada
  const path = new Path2D();
  path.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length - 1; i++) {
    const mx = (pts[i][0] + pts[i + 1][0]) / 2;
    const my = (pts[i][1] + pts[i + 1][1]) / 2;
    path.quadraticCurveTo(pts[i][0], pts[i][1], mx, my);
  }
  const last = pts[pts.length - 1];
  path.lineTo(last[0], last[1]);

  // Área sob a curva
  const area = new Path2D();
  area.addPath(path);
  area.lineTo(last[0], y(0));
  area.lineTo(pts[0][0], y(0));
  area.closePath();
  ctx.globalAlpha = 0.14;
  ctx.fillStyle = color;
  ctx.fill(area);
  ctx.globalAlpha = 1;

  // Linha
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.5;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.stroke(path);

  // Ponto atual
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(last[0], last[1], 4.5, 0, Math.PI * 2);
  ctx.fill();
}

new ResizeObserver(drawChart).observe(els.chart);

/* ---------- Medições ---------- */

function abortError() {
  return new DOMException("Teste cancelado", "AbortError");
}

async function measurePing(signal) {
  const times = [];
  for (let i = 0; i < PING_ROUNDS; i++) {
    const t0 = performance.now();
    await fetch(`${BASE}/__down?bytes=0&r=${Math.random()}`, { cache: "no-store", signal });
    const ms = performance.now() - t0;
    if (i === 0) continue; // aquecimento
    times.push(ms);
    pushSample(times.length, ms);
  }
  const avg = times.reduce((a, b) => a + b, 0) / times.length;
  const jitter =
    times.slice(1).reduce((acc, t, i) => acc + Math.abs(t - times[i]), 0) / (times.length - 1);
  return { avg, jitter };
}

/** Roda `worker` em paralelo por TEST_MS e devolve a velocidade média (Mbps). */
async function timedTransfer(signal, makeWorker) {
  const local = new AbortController();
  const onAbort = () => local.abort();
  signal.addEventListener("abort", onAbort, { once: true });

  let total = 0;
  let bytesAtWarmup = null;
  const addBytes = (n) => { total += n; };

  const start = performance.now();
  let lastTotal = 0;
  let lastTime = start;
  let smooth = 0;

  const timer = setInterval(() => {
    const now = performance.now();
    const inst = toMbps(total - lastTotal, now - lastTime);
    smooth = smooth ? smooth * 0.65 + inst * 0.35 : inst;
    lastTotal = total;
    lastTime = now;
    if (bytesAtWarmup === null && now - start >= WARMUP_MS) bytesAtWarmup = { bytes: total, at: now };
    pushSample((now - start) / 1000, smooth);
  }, SAMPLE_MS);

  const workers = Array.from({ length: STREAMS }, () => makeWorker(local.signal, addBytes));
  await new Promise((resolve) => setTimeout(resolve, TEST_MS));
  const end = performance.now();
  local.abort();
  clearInterval(timer);
  await Promise.allSettled(workers);
  signal.removeEventListener("abort", onAbort);

  if (signal.aborted) throw abortError();
  if (total === 0) throw new Error("sem dados");

  const base = bytesAtWarmup || { bytes: 0, at: start };
  return toMbps(total - base.bytes, end - base.at);
}

function downloadWorker(signal, addBytes) {
  return (async () => {
    try {
      while (!signal.aborted) {
        const res = await fetch(`${BASE}/__down?bytes=50000000&r=${Math.random()}`, {
          cache: "no-store",
          signal,
        });
        const reader = res.body.getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          addBytes(value.length);
        }
      }
    } catch (err) {
      if (err.name !== "AbortError") throw err;
    }
  })();
}

function uploadWorker(payload) {
  return (signal, addBytes) =>
    new Promise((resolve, reject) => {
      const send = () => {
        if (signal.aborted) return resolve();
        const xhr = new XMLHttpRequest();
        let last = 0;
        xhr.open("POST", `${BASE}/__up`);
        xhr.upload.onprogress = (e) => {
          addBytes(e.loaded - last);
          last = e.loaded;
        };
        xhr.onload = send;
        xhr.onabort = () => resolve();
        xhr.onerror = () => (signal.aborted ? resolve() : reject(new Error("falha no upload")));
        signal.addEventListener("abort", () => xhr.abort(), { once: true });
        xhr.send(payload);
      };
      send();
    });
}

/* ---------- Histórico ---------- */

function loadHistory() {
  try {
    return JSON.parse(localStorage.getItem(HISTORY_KEY)) || [];
  } catch {
    return [];
  }
}

function saveHistory(entry) {
  const list = [entry, ...loadHistory()].slice(0, HISTORY_MAX);
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(list));
  } catch {
    /* armazenamento indisponível: segue sem histórico */
  }
  renderHistory(list);
}

function renderHistory(list = loadHistory()) {
  els.historyBody.replaceChildren();
  const has = list.length > 0;
  els.historyEmpty.hidden = has;
  els.historyTable.hidden = !has;
  for (const item of list) {
    const tr = document.createElement("tr");
    const time = new Date(item.at).toLocaleString("pt-BR", {
      day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
    });
    [time, `${fmt(item.ping, 0)} ms`, `${fmt(item.download)} Mbps`, `${fmt(item.upload)} Mbps`].forEach((text) => {
      const td = document.createElement("td");
      td.textContent = text;
      tr.appendChild(td);
    });
    els.historyBody.appendChild(tr);
  }
}

/* ---------- Fluxo principal ---------- */

async function runTest() {
  controller = new AbortController();
  const { signal } = controller;
  setRunning(true);
  els.ping.textContent = els.download.textContent = els.upload.textContent = "—";
  els.jitter.textContent = "";

  try {
    els.status.textContent = "Medindo ping…";
    setPhase("ping", "ms");
    const ping = await measurePing(signal);
    els.ping.textContent = `${fmt(ping.avg, 0)} ms`;
    els.jitter.textContent = `variação de ${fmt(ping.jitter, 0)} ms`;

    els.status.textContent = "Medindo download…";
    setPhase("download", "Mbps");
    const download = await timedTransfer(signal, downloadWorker);
    els.download.textContent = `${fmt(download)} Mbps`;

    els.status.textContent = "Medindo upload…";
    setPhase("upload", "Mbps");
    const upload = await timedTransfer(signal, uploadWorker(randomPayload(4 * 1024 * 1024)));
    els.upload.textContent = `${fmt(upload)} Mbps`;

    setPhase("idle", "Mbps");
    setReadout(download);
    els.status.textContent =
      `Teste concluído: ${fmt(download)} Mbps de download, ${fmt(upload)} Mbps de upload e ${fmt(ping.avg, 0)} ms de ping.`;
    saveHistory({ at: Date.now(), ping: ping.avg, download, upload });
  } catch (err) {
    setPhase("idle", "Mbps");
    els.status.textContent =
      err.name === "AbortError"
        ? "Teste cancelado."
        : "Não foi possível conectar ao servidor de teste. Verifique sua conexão e tente de novo.";
  } finally {
    controller = null;
    setRunning(false);
  }
}

els.toggle.addEventListener("click", () => {
  if (controller) controller.abort();
  else runTest();
});

renderHistory();
drawChart();
