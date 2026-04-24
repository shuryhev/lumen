import { fetchResources, fetchServices } from "../../core/api.js";

export function SystemTab() {
  const el = document.createElement("div");
  el.innerHTML = `
    <div class="section-title">Recursos</div>
    <div class="card">
      <div class="res-grid">
        <div class="res-item">
          <div class="res-label">CPU</div>
          <div class="res-bar"><div class="res-fill" id="res-cpu-fill"></div></div>
          <div class="res-val" id="res-cpu-val">—</div>
        </div>
        <div class="res-item">
          <div class="res-label">RAM</div>
          <div class="res-bar"><div class="res-fill" id="res-mem-fill"></div></div>
          <div class="res-val" id="res-mem-val">—</div>
        </div>
        <div class="res-item">
          <div class="res-label">Disco</div>
          <div class="res-bar"><div class="res-fill" id="res-disk-fill"></div></div>
          <div class="res-val" id="res-disk-val">—</div>
        </div>
      </div>
      <div class="res-meta" id="res-meta"></div>
    </div>

    <div class="section-title" style="margin-top: var(--space-8);">Procesos — <span id="svc-backend" style="font-weight:400; text-transform:none; letter-spacing:0;"></span></div>
    <div class="card" style="padding: 0; overflow: hidden;">
      <div id="svc-list" class="svc-list"></div>
    </div>
  `;

  async function refreshResources() {
    try {
      const r = await fetchResources();
      setBar(el, "res-cpu-fill", "res-cpu-val", r.cpu ?? 0, `${r.cpu ?? 0}%`);
      if (r.memory) setBar(el, "res-mem-fill", "res-mem-val", r.memory.percent, `${fmtBytes(r.memory.used)} / ${fmtBytes(r.memory.total)}`);
      if (r.disk)   setBar(el, "res-disk-fill", "res-disk-val", r.disk.percent, `${fmtBytes(r.disk.used)} / ${fmtBytes(r.disk.total)}`);
      el.querySelector("#res-meta").textContent = `${r.cores} cores · load ${r.loadAvg.map(l => l.toFixed(2)).join(", ")} · uptime ${fmtUptime(r.uptime)} · ${r.hostname}`;
    } catch {}
  }

  async function refreshServices() {
    try {
      const r = await fetchServices();
      el.querySelector("#svc-backend").textContent = `backend: ${r.backend}`;
      const list = el.querySelector("#svc-list");
      if (!r.services.length) {
        list.innerHTML = `<div style="padding:16px;color:var(--text-faint);font-size:var(--font-size-sm);">Sin procesos.</div>`;
        return;
      }
      list.innerHTML = r.services.map(s => `
        <div class="svc-row">
          <span class="svc-status svc-status--${s.status}"></span>
          <span class="svc-name">${escHtml(s.name)}</span>
          <span class="svc-meta">${s.cpu.toFixed(1)}% cpu · ${fmtBytes(s.memory)}</span>
          <span class="svc-uptime">${fmtUptime(s.uptime / 1000)}</span>
          <span class="svc-cmd">${escHtml(s.script).slice(0, 60)}</span>
        </div>
      `).join("");
    } catch {}
  }

  refreshResources();
  refreshServices();
  const t1 = setInterval(() => { if (el.isConnected) refreshResources(); else clearInterval(t1); }, 3000);
  const t2 = setInterval(() => { if (el.isConnected) refreshServices(); else clearInterval(t2); }, 6000);

  return el;
}

function setBar(root, fillId, valId, pct, txt) {
  const f = root.querySelector(`#${fillId}`);
  const v = root.querySelector(`#${valId}`);
  if (f) {
    f.style.width = Math.max(0, Math.min(100, pct)) + "%";
    f.dataset.state = pct >= 85 ? "danger" : pct >= 70 ? "warn" : "ok";
  }
  if (v) v.textContent = txt;
}

function fmtBytes(n) {
  if (!n || n < 0) return "—";
  if (n < 1024) return `${n}B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)}KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(0)}MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(1)}GB`;
}
function fmtUptime(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (d > 0) return `${d}d ${h}h`;
  if (h > 0) return `${h}h ${m}m`;
  return `${m}m`;
}
function escHtml(s) {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}
