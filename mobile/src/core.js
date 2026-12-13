// The tracker's rules in JavaScript, for the Android and iOS app (SPEC R32).
// Same record files and rules as _tools/tracker.py and _tools/web.py; every function names its R-ids.
// Storage is passed in: { read(path) -> text|null, write(path, text), list(dir) -> [file names] }.
// Dates are 'YYYY-MM-DD' strings; "today" is always passed in so tests can fix it.

export class Refused extends Error {}

export const RULES = `# Rules - what every run follows

- due_window_days: 15
- A machine is **OVERDUE** when its next due date has passed, and **DUE SOON** when it falls within the window.
- Next due date = \`last_service\` + \`interval_days\`. Nobody types it by hand.
- Money is in rupees, written with Indian grouping (₹1,25,000). Unknown cost is written FILL IN, never guessed.
`;

export const HOSPITAL = `# Hospital - details for this phone

- Hospital name: FILL IN
- City: Hyderabad
`;

export const TEMPLATE = `---
id: FILL IN
name: FILL IN
description: FILL IN
department: FILL IN
vendor: FILL IN
vendor_phone: FILL IN
last_service: FILL IN
interval_days: FILL IN
cost_inr: FILL IN
status: in-use
---

# {Machine name} - service record

## Service history

`;

const ID_OK = /^[a-z0-9-]+$/;
const NUMBER = /^\d+(\.\d+)?$/;

export async function seed(store) {
  if (!(await store.read('_shared/rules.md'))) await store.write('_shared/rules.md', RULES);
  if (!(await store.read('_shared/hospital.md'))) await store.write('_shared/hospital.md', HOSPITAL);
}

// ---------- small helpers ----------

export function split(text) {
  if (text.startsWith('---')) {
    const end = text.indexOf('\n---', 3);
    if (end !== -1) return [text.slice(3, end), text.slice(end + 4)];
  }
  return ['', text];
}

export function readFront(front) {
  const out = {};
  for (const line of front.split('\n')) {
    const m = line.match(/^([a-z_]+):\s*(.*)$/);
    if (m) out[m[1]] = m[2].trim().replace(/^"|"$/g, '');
  }
  return out;
}

export function parseDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s || '')) return null;
  const [y, m, d] = s.split('-').map(Number);
  const t = Date.UTC(y, m - 1, d);
  return new Date(t).toISOString().slice(0, 10) === s ? t : null;
}

const DAY = 86400000;
const iso = t => new Date(t).toISOString().slice(0, 10);
export const addDays = (s, n) => iso(parseDate(s) + n * DAY);
export const daysBetween = (from, to) => Math.round((parseDate(to) - parseDate(from)) / DAY);
export const oneLine = v => String(v ?? '').split(/\s+/).filter(Boolean).join(' ');

export function todayLocal(now = new Date()) {
  const p = n => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

// R14
export function rupees(v) {
  const n = Math.trunc(Number(v));
  if (v === '' || v === null || v === undefined || !Number.isFinite(n) || String(v).trim() === '') return 'FILL IN';
  let s = String(Math.abs(n));
  if (s.length > 3) s = s.slice(0, -3).replace(/\B(?=(\d{2})+$)/g, ',') + ',' + s.slice(-3);
  return '₹' + s;
}

export function when(d) {
  return d < 0 ? `${-d} days overdue` : d === 0 ? 'due today' : `due in ${d} days`;
}

function recordPath(id) {
  if (!ID_OK.test(id || '')) throw new Refused(`id may use only a-z, 0-9 and - (got "${id}")`);
  return `equipment/${id}.md`;
}

// ---------- records and states (R1-R7) ----------

export async function windowDays(store) {
  const m = ((await store.read('_shared/rules.md')) || '').match(/due_window_days:\s*(\d+)/);
  return m ? Number(m[1]) : 15;
}

export async function load(store) {
  const names = (await store.list('equipment')).filter(n => n.endsWith('.md') && !n.startsWith('_')).sort();
  const recs = [];
  for (const n of names) {
    const r = readFront(split((await store.read(`equipment/${n}`)) || '')[0]);
    r.file = n;
    const iv = /^\d+$/.test(r.interval_days || '') ? Number(r.interval_days) : null;
    r.nextDue = parseDate(r.last_service) !== null && iv ? addDays(r.last_service, iv) : null;
    recs.push(r);
  }
  return recs;
}

export function classify(recs, today, win) {
  const rows = [], problems = [];
  for (const r of recs) {
    if ((r.status || 'in-use') === 'retired') continue;
    if (!r.nextDue) { problems.push(`${r.id || r.file}: last_service or interval_days missing`); continue; }
    const days = daysBetween(today, r.nextDue);
    const state = days < 0 ? 'OVERDUE' : days <= win ? 'DUE SOON' : null;
    if (!state) continue;
    const fill = v => (v && v !== 'FILL IN' ? v : 'FILL IN');
    rows.push({ state, days, id: r.id || '', name: r.name || '', department: r.department || '',
      vendor: fill(r.vendor), vendorPhone: fill(r.vendor_phone), nextDue: r.nextDue, cost: rupees(r.cost_inr) });
  }
  rows.sort((a, b) => a.days - b.days);
  return { rows, problems };
}

// ---------- stage 01: log a service (R8-R11) ----------

export async function logService(store, { id, date, cost = '', note = '' }, today) {
  const path = recordPath(id);
  const text = await store.read(path);
  if (text === null) throw new Refused(`no record for ${id} - add the machine first`);
  if (parseDate(date) === null) throw new Refused(`date must be YYYY-MM-DD, got ${date}`);
  cost = oneLine(cost); note = oneLine(note);
  if (cost && !NUMBER.test(cost)) throw new Refused(`cost must be a number of rupees, got ${cost}`);
  if (parseDate(date) > parseDate(today)) throw new Refused(`${date} is in the future - log a service only after it is done`);
  const prev = readFront(split(text)[0]).last_service;
  if (parseDate(prev) !== null && parseDate(date) < parseDate(prev))
    throw new Refused(`${date} is older than the last service on record (${prev}) - check the job sheet`);
  let out = text.replace(/^last_service:.*$/m, `last_service: ${date}`);
  if (cost) out = out.replace(/^cost_inr:.*$/m, `cost_inr: ${cost}`);
  out = out.replace(/\n+$/, '') + `\n- ${date}: serviced${cost ? ' - ' + rupees(cost) : ''}${note ? ' - ' + note : ''}\n`;
  await store.write(path, out);

  const win = await windowDays(store);
  const { rows, problems } = classify(await load(store), date, win);
  const lines = [`# Flags after logging ${id} on ${date}`, '', `Anything overdue or due in the next ${win} days:`, ''];
  lines.push(...(rows.length ? rows.map(r => `- **${r.state}** ${r.name} (${r.id}, ${r.department}) - ${when(r.days)} - vendor ${r.vendor} ${r.vendorPhone}`) : ['- nothing due']));
  lines.push(...problems.map(p => `- PROBLEM: ${p}`));
  const flagsPath = `stages/01_log_service/output/flags-${date}.md`;
  await store.write(flagsPath, lines.join('\n') + '\n');
  return { flagsPath, rows, problems };
}

// ---------- add a machine (R21) ----------

export async function addMachine(store, fields) {
  const path = recordPath(fields.id || '');
  if ((await store.read(path)) !== null) throw new Refused(`id ${fields.id} is already used - pick another`);
  if (parseDate(fields.last_service) === null) throw new Refused('last service date is missing or not YYYY-MM-DD');
  if (!/^[1-9]\d*$/.test(fields.interval_days || '')) throw new Refused('interval must be a whole number of days');
  const cost = oneLine(fields.cost_inr);
  if (cost && !NUMBER.test(cost)) throw new Refused(`cost must be a number of rupees, got ${cost}`);
  const keys = ['id', 'name', 'department', 'vendor', 'vendor_phone', 'last_service', 'interval_days', 'cost_inr'];
  const v = Object.fromEntries(keys.map(k => [k, oneLine(fields[k]) || 'FILL IN']));
  v.description = `${v.name} in ${v.department}`;
  let text = TEMPLATE;
  for (const [k, val] of Object.entries(v)) text = text.replace(new RegExp(`^${k}:.*$`, 'm'), () => `${k}: ${val}`);
  text = text.replace('{Machine name}', v.name);
  await store.write(path, text);
  return path;
}

// ---------- stage 02: board (R12-R15) ----------

export async function buildBoard(store, today) {
  const win = await windowDays(store);
  const recs = await load(store);
  const { rows, problems } = classify(recs, today, win);
  const known = rows.filter(r => r.cost !== 'FILL IN').reduce((s, r) => s + Number(r.cost.replace(/\D/g, '')), 0);
  const unknown = rows.filter(r => r.cost === 'FILL IN').length;
  const over = rows.filter(r => r.state === 'OVERDUE').length;
  const summary = `Overdue: ${over} · Due in ${win} days: ${rows.length - over} · Known cost: ${rupees(known)}` +
    (unknown ? ` (+${unknown} FILL IN)` : '');
  const out = 'stages/02_board/output';
  const csvCell = s => (/[",\n]/.test(String(s)) ? `"${String(s).replace(/"/g, '""')}"` : String(s));
  const csv = ['state,days,id,name,department,vendor,vendor_phone,next_due,cost',
    ...rows.map(r => [r.state, r.days, r.id, r.name, r.department, r.vendor, r.vendorPhone, r.nextDue, r.cost].map(csvCell).join(','))];
  await store.write(`${out}/board.csv`, csv.join('\n') + '\n');
  const md = [`# Equipment board - ${today}`, '', summary, '', '| State | Item | Dept | When | Vendor | Phone | Cost |', '|---|---|---|---|---|---|---|',
    ...rows.map(r => `| ${r.state} | ${r.name} (${r.id}) | ${r.department} | ${when(r.days)} | ${r.vendor} | ${r.vendorPhone} | ${r.cost} |`),
    ...problems.map(p => `\nPROBLEM: ${p}`)];
  await store.write(`${out}/board.md`, md.join('\n') + '\n');
  const verdict = problems.length ? `fail: ${problems.join('; ')}` : 'pass';
  await store.write(`${out}/check.md`, verdict + '\n');
  return { rows, problems, verdict, summary, window: win, machineCount: recs.length, known, unknown };
}

// ---------- stage 03: Monday list (R16-R17) ----------

export async function buildMonday(store, today) {
  const check = (await store.read('stages/02_board/output/check.md')) || '';
  if (!check.startsWith('pass')) throw new Refused(`the board check did not pass - ${check.trim() || 'build the board first'}`);
  const win = await windowDays(store);
  const { rows } = classify(await load(store), today, win);
  const weekEnd = addDays(today, 6);
  const act = rows.filter(r => r.state === 'OVERDUE' || parseDate(r.nextDue) <= parseDate(weekEnd));
  const later = rows.filter(r => !act.includes(r));
  const md = [`# Monday list - week of ${today}`, '', 'Tick each line when done. Call the vendor first, then book the date.', '', '## Act this week', '',
    ...(act.length ? act.map(r => `- [ ] ${r.name} (${r.department}) - ${when(r.days)} - call ${r.vendor} ${r.vendorPhone} - budget ${r.cost} - owner: FILL IN`) : ['- nothing this week']),
    '', '## Book now for next week', '',
    ...(later.length ? later.map(r => `- [ ] ${r.name} (${r.department}) - ${when(r.days)} - ${r.vendor}`) : ['- nothing'])];
  const path = `stages/03_monday_list/output/monday-${today}.md`;
  await store.write(path, md.join('\n') + '\n');
  return { path, act, later };
}

// ---------- QR codes (R28-R31) ----------

export const QR_MAX = 2000;
const ALIASES = {
  id: 'id', asset_id: 'id', asset: 'id', asset_no: 'id', asset_number: 'id', equipment_id: 'id', tag: 'id', asset_tag: 'id',
  name: 'name', equipment: 'name', equipment_name: 'name', machine: 'name', item: 'name', model: 'name',
  department: 'department', dept: 'department', location: 'department', ward: 'department',
  vendor: 'vendor', supplier: 'vendor', service_provider: 'vendor', company: 'vendor',
  vendor_phone: 'vendor_phone', phone: 'vendor_phone', contact: 'vendor_phone', mobile: 'vendor_phone',
  service_phone: 'vendor_phone', helpline: 'vendor_phone',
  last_service: 'last_service', last_service_date: 'last_service', serviced_on: 'last_service',
  interval_days: 'interval_days', interval: 'interval_days', service_interval: 'interval_days',
  service_every: 'interval_days', pm_interval: 'interval_days',
  cost_inr: 'cost_inr', cost: 'cost_inr', service_cost: 'cost_inr', amc_cost: 'cost_inr',
};
const LABEL_KEYS = ['id', 'name', 'department', 'vendor', 'vendor_phone', 'interval_days'];
const normKey = k => k.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');

function clean(field, value) {
  const v = oneLine(value);
  if (field === 'id') return v.toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
  if (field === 'interval_days') return (v.match(/\d+/) || [''])[0];
  if (field === 'cost_inr') { const m = v.match(/\d[\d,]*(\.\d+)?/); return m ? m[0].replace(/,/g, '') : ''; }
  if (field === 'last_service') {
    const m = v.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/); // Indian DD-MM-YYYY
    return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : v;
  }
  return v.slice(0, 80);
}

export function parseQr(text) {
  const s = String(text || '').trim();
  let pairs = [];
  if (s.toUpperCase().startsWith('EQT1;')) {
    for (const part of s.slice(5).split(';')) {
      const i = part.indexOf('=');
      if (i > 0) { try { pairs.push([part.slice(0, i), decodeURIComponent(part.slice(i + 1))]); } catch { pairs.push([part.slice(0, i), part.slice(i + 1)]); } }
    }
  } else if (s.startsWith('{')) {
    try { const d = JSON.parse(s); if (d && typeof d === 'object' && !Array.isArray(d)) pairs = Object.entries(d).map(([k, v]) => [k, String(v)]); } catch { pairs = []; }
  } else if (/^https?:\/\//.test(s) && s.includes('?')) {
    try { pairs = [...new URL(s).searchParams.entries()]; } catch { pairs = []; }
  } else if (/^[^:\n]{1,40}:\s*\S/m.test(s)) {
    pairs = s.split('\n').filter(l => l.includes(':')).map(l => [l.slice(0, l.indexOf(':')), l.slice(l.indexOf(':') + 1)]);
  }
  const out = {};
  for (const [k, v] of pairs) {
    const field = ALIASES[normKey(k)];
    if (field && !(field in out)) { const c = clean(field, v); if (c) out[field] = c; }
  }
  if (!pairs.length && s) {
    if (/^[A-Za-z0-9][A-Za-z0-9_-]{1,40}$/.test(s) && /\d/.test(s)) out.id = clean('id', s);
    else out.name = clean('name', s);
  }
  return out;
}

export function labelText(r) {
  const enc = v => encodeURIComponent(oneLine(v)).replace(/%20/g, ' ').replace(/%2F/gi, '/').replace(/%28/g, '(').replace(/%29/g, ')');
  return 'EQT1;' + LABEL_KEYS.filter(k => r[k] && r[k] !== 'FILL IN').map(k => `${k}=${enc(r[k])}`).join(';');
}

const ADD_LABELS = { id: 'short id', name: 'machine name', department: 'department', vendor: 'vendor',
  vendor_phone: 'vendor phone', last_service: 'last service date', interval_days: 'service every (days)' };

export async function scanResult(store, text) {
  if (String(text).length > QR_MAX) return { kind: 'error', message: `That code is too long (over ${QR_MAX} characters).` };
  const fields = parseQr(text);
  if (!Object.keys(fields).length) return { kind: 'error', message: 'Could not read machine details from that code.' };
  const id = fields.id || '';
  if (id && ID_OK.test(id) && (await store.read(`equipment/${id}.md`)) !== null) return { kind: 'log', id };
  if (!id) {
    const base = clean('id', `${fields.department || ''} ${fields.name || ''}`).slice(0, 40).replace(/-$/, '') || 'machine';
    let n = 1;
    while ((await store.read(`equipment/${base}-${String(n).padStart(2, '0')}.md`)) !== null) n++;
    fields.id = `${base}-${String(n).padStart(2, '0')}`;
  }
  const missing = Object.keys(ADD_LABELS).filter(k => !(k in fields)).map(k => ADD_LABELS[k]);
  return { kind: 'add', fields, missing };
}
