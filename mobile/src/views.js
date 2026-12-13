// The app's screens as HTML strings (SPEC R19, R23, R27, R30). No storage, no camera: app.js wires those in.
import { when, labelText, rupees } from './core.js';

// R23: every value from a record or a scan goes through esc().
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const notice = (kind, text) => `<div class="msg ${kind}">${esc(text)}</div>`;

function tel(phone) {
  const digits = String(phone || '').replace(/[^\d+]/g, '');
  return digits ? `<a class="btn call" href="tel:${esc(digits)}">📞 Call ${esc(phone)}</a>` : '';
}

function card(r) {
  const cls = r.state === 'OVERDUE' ? 'OVERDUE' : 'DUE';
  return `<div class="card ${cls}"><div class="t"><b>${esc(r.name)}</b><span class="tag">${esc(r.state)}</span></div>
<div class="meta">${esc(r.department)} · ${esc(when(r.days))} · next due ${esc(r.nextDue)}</div>
<div class="meta">Vendor: ${esc(r.vendor)} · Cost: ${esc(r.cost)}</div>
<div class="row">${tel(r.vendorPhone === 'FILL IN' ? '' : r.vendorPhone)}<a class="btn call" href="#/log?id=${encodeURIComponent(r.id)}">🛠 Log service</a></div></div>`;
}

// R19
export function board({ rows, problems, window, machineCount }) {
  const over = rows.filter(r => r.state === 'OVERDUE').length;
  const known = rows.filter(r => r.cost !== 'FILL IN').reduce((s, r) => s + Number(String(r.cost).replace(/\D/g, '')), 0);
  const unknown = rows.filter(r => r.cost === 'FILL IN').length;
  const chips = `<div class="chips"><div class="chip r"><b>${over}</b> overdue</div>
<div class="chip a"><b>${rows.length - over}</b> due in ${esc(window)} days</div>
<div class="chip"><b>${esc(rupees(known))}</b> known cost${unknown ? ` (+${unknown} FILL IN)` : ''}</div></div>`;
  const probs = problems.map(p => notice('err', `PROBLEM: ${p}`)).join('');
  const empty = machineCount ? '' : notice('warn', 'No machines yet. Tap 📷 Scan or ➕ Add to add the first one.');
  const cards = rows.map(card).join('') || (machineCount ? notice('ok', 'Nothing overdue or due soon. 👍') : '');
  return chips + probs + empty + cards;
}

export function logForm({ machines, values = {}, today }) {
  const live = machines.filter(m => (m.status || 'in-use') !== 'retired');
  if (!live.length) return notice('warn', 'No machines yet. Add one first.');
  const opts = live.map(m => `<option value="${esc(m.id)}"${m.id === values.id ? ' selected' : ''}>${esc(m.name)} · ${esc(m.department)} (${esc(m.id)})</option>`).join('');
  return `<form data-action="log">
<label>Machine</label><select name="id">${opts}</select>
<label>Service date</label><input type="date" name="date" value="${esc(values.date || today)}" max="${esc(today)}">
<label>Cost (₹)</label><input name="cost" inputmode="numeric" placeholder="e.g. 18500" value="${esc(values.cost || '')}">
<label>What was done</label><input name="note" placeholder="e.g. filter changed" value="${esc(values.note || '')}">
<button>Save service</button></form>`;
}

export const ADD_FIELDS = [
  ['id', 'Short id (a-z, 0-9, -)', 'icu-vent-02', 'text'], ['name', 'Machine name', 'Ventilator', 'text'],
  ['department', 'Department', 'ICU', 'text'], ['vendor', 'Vendor', 'Vendor name', 'text'],
  ['vendor_phone', 'Vendor phone', '98xxxxxxxx', 'tel'], ['last_service', 'Last service date', '', 'date'],
  ['interval_days', 'Service every (days)', '180', 'number'], ['cost_inr', 'Usual service cost (₹)', '15000', 'number'],
];

export function addForm({ values = {} }) {
  const fields = ADD_FIELDS.map(([k, label, ph, type]) =>
    `<label>${esc(label)}</label><input name="${k}" type="${type}" placeholder="${esc(ph)}" value="${esc(values[k] || '')}">`).join('');
  return `<a class="btn call" href="#/scan">📷 Scan a QR code instead</a><form data-action="add">${fields}<button>Add machine</button></form>`;
}

export function monday({ act = [], later = [], verdict = 'pass', error = '' }) {
  if (error) return notice('err', `Board check failed, so no Monday list: ${verdict}`) +
    notice('warn', 'Fix the record named above (Machines tab), then open this page again.');
  const item = (r, extra) => `<li><input type="checkbox"><span>${esc(r.name)} (${esc(r.department)}) - ${esc(when(r.days))}${extra}</span></li>`;
  const actHtml = act.map(r => item(r, ` - call ${esc(r.vendor)} ${esc(r.vendorPhone)} - budget ${esc(r.cost)}`)).join('') || '<li><span>Nothing this week</span></li>';
  const laterHtml = later.map(r => item(r, ` - ${esc(r.vendor)}`)).join('') || '<li><span>Nothing</span></li>';
  return `<p>Tick each line when done. Call the vendor first, then book the date.</p>
<h2>Act this week</h2><ul class="tick">${actHtml}</ul><h2>Book now for next week</h2><ul class="tick">${laterHtml}</ul>`;
}

export function machines({ machines }) {
  if (!machines.length) return notice('warn', 'No machines yet.') + '<a class="btn main" href="#/add">➕ Add the first machine</a>';
  const sorted = [...machines].sort((a, b) => (a.nextDue || '9999') < (b.nextDue || '9999') ? -1 : 1);
  const rows = sorted.map(m => `<tr><td>${esc(m.name)}<div class="meta">${esc(m.id)}</div></td><td>${esc(m.department)}</td>
<td>${esc(m.nextDue || '⚠ missing date')}</td><td>${esc(m.status)}</td></tr>`).join('');
  return `<table><tr><th>Machine</th><th>Dept</th><th>Next due</th><th>Status</th></tr>${rows}</table>
<a class="btn main" href="#/add">➕ Add a machine</a><a class="btn main" href="#/labels">🏷 Print QR labels</a>`;
}

// R30
export function labels({ machines }) {
  const live = machines.filter(m => (m.status || 'in-use') !== 'retired' && m.id);
  if (!live.length) return notice('warn', 'No machines yet.') + '<a class="btn main" href="#/add">➕ Add the first machine</a>';
  const cards = live.map(m => `<div class="label" data-qr="${esc(labelText(m))}"><div class="q"></div><b>${esc(m.name)}</b><span>${esc(m.department)} · ${esc(m.id)}</span></div>`).join('');
  return `<p class="meta noprint">Print and stick one on each machine. Scanning it opens that machine.</p>
<button class="noprint" data-print>🖨 Print labels</button><div class="labels">${cards}</div>`;
}

// R27
export function scan() {
  return `<div class="scan"><video id="v" playsinline muted></video><canvas id="c" hidden></canvas></div>
<p id="st" class="meta">Starting the camera...</p>
<label class="btn main">📸 Take a photo of the QR<input id="photo" type="file" accept="image/*" capture="environment" hidden></label>
<details><summary>Type or paste the code instead</summary><form data-action="scan"><textarea name="text" rows="3" maxlength="2000"></textarea><button>Read it</button></form></details>
<p class="meta">Scanning only fills in the form. Nothing is saved until you tap Add machine.</p>`;
}
