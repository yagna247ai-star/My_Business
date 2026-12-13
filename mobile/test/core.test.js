// Tests for mobile/src/core.js - the SPEC rules ported to JavaScript (R32).
// Run: cd mobile && npm test      (node's own test runner, no extra packages)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as core from '../src/core.js';

const MON = '2026-12-14';

function memoryStore(files = {}) {
  const m = new Map(Object.entries(files));
  return {
    m,
    async read(p) { return m.has(p) ? m.get(p) : null; },
    async write(p, text) { m.set(p, text); },
    async list(dir) { return [...m.keys()].filter(k => k.startsWith(dir + '/') && !k.slice(dir.length + 1).includes('/')).map(k => k.slice(dir.length + 1)); },
  };
}

function record(id, last, interval, { status = 'in-use', vendor = 'Medserve', phone = '9800000000', cost = '12000' } = {}) {
  return `---\nid: ${id}\nname: ${id}\ndepartment: ICU\nvendor: ${vendor}\nvendor_phone: ${phone}\n` +
    `last_service: ${last}\ninterval_days: ${interval}\ncost_inr: ${cost}\nstatus: ${status}\n---\n\n# ${id}\n\n## Service history\n\n`;
}

async function withRecords(recs) {
  const s = memoryStore();
  await core.seed(s);
  for (const [id, ...a] of recs) await s.write(`equipment/${id}.md`, record(id, ...a));
  return s;
}

const board = async (s, today = MON) => core.buildBoard(s, today);
const row = (b, id) => b.rows.find(r => r.id === id);

// Records
test('R1 next due is last service plus interval', async () => {
  const b = await board(await withRecords([['a', '2026-12-01', 10]]));
  assert.equal(row(b, 'a').nextDue, '2026-12-11');
  assert.equal(core.when(row(b, 'a').days), '3 days overdue');
});

test('R2 missing interval is a problem', async () => {
  const b = await board(await withRecords([['a', '2026-12-01', 'FILL IN']]));
  assert.match(b.problems.join(), /^a: /);
});

test('R3 retired machines left off', async () => {
  const b = await board(await withRecords([['old', '2020-01-01', 30, { status: 'retired' }]]));
  assert.equal(row(b, 'old'), undefined);
});

// Due states
test('R4 overdue', async () => {
  const b = await board(await withRecords([['a', '2026-12-01', 12]]));
  assert.equal(row(b, 'a').state, 'OVERDUE');
});

test('R5 due today and window edges', async () => {
  const b = await board(await withRecords([['today', '2026-12-04', 10], ['day15', '2026-12-04', 25], ['day16', '2026-12-04', 26]]));
  assert.equal(row(b, 'today').state, 'DUE SOON');
  assert.equal(row(b, 'day15').state, 'DUE SOON');
  assert.equal(row(b, 'day16'), undefined);
});

test('R6 window read from rules', async () => {
  const s = await withRecords([['day16', '2026-12-04', 26]]);
  await s.write('_shared/rules.md', (await s.read('_shared/rules.md')).replace('due_window_days: 15', 'due_window_days: 30'));
  assert.ok(row(await board(s), 'day16'));
});

test('R7 most overdue first', async () => {
  const b = await board(await withRecords([['late7', '2026-12-01', 6], ['late20', '2026-11-01', 23]]));
  assert.deepEqual(b.rows.map(r => r.id), ['late20', 'late7']);
});

// Stage 01 - log a service
test('R8 log updates the record', async () => {
  const s = await withRecords([['a', '2026-06-01', 180]]);
  await core.logService(s, { id: 'a', date: '2026-12-10', cost: '18500', note: 'filter changed' }, MON);
  const text = await s.read('equipment/a.md');
  assert.match(text, /^last_service: 2026-12-10$/m);
  assert.match(text, /^cost_inr: 18500$/m);
  assert.ok(text.includes('- 2026-12-10: serviced - ₹18,500 - filter changed'));
});

async function refusedUnchanged(s, entry) {
  const before = await s.read('equipment/a.md');
  await assert.rejects(core.logService(s, entry, MON), core.Refused);
  assert.equal(await s.read('equipment/a.md'), before);
}

test('R9 unknown id, bad date, bad cost refused', async () => {
  const s = await withRecords([['a', '2026-06-01', 180]]);
  await assert.rejects(core.logService(s, { id: 'nope', date: '2026-12-10' }, MON), core.Refused);
  await assert.rejects(core.logService(s, { id: '../x', date: '2026-12-10' }, MON), /only a-z/);
  await refusedUnchanged(s, { id: 'a', date: '10-12-2026' });
  await refusedUnchanged(s, { id: 'a', date: '2026-02-30' });
  await refusedUnchanged(s, { id: 'a', date: '2026-12-10', cost: 'abc' });
});

test('R10 back-dated or future refused', async () => {
  const s = await withRecords([['a', '2026-12-01', 180]]);
  await refusedUnchanged(s, { id: 'a', date: '2026-11-01' });
  await refusedUnchanged(s, { id: 'a', date: '2026-12-15' });
});

test('R11 log writes flags', async () => {
  const s = await withRecords([['a', '2026-06-01', 180], ['b', '2026-11-01', 30]]);
  const res = await core.logService(s, { id: 'a', date: '2026-12-10' }, MON);
  assert.match(await s.read(res.flagsPath), /OVERDUE\*\* b/);
});

// Stage 02 - board
test('R12 board files written', async () => {
  const s = await withRecords([['a', '2026-12-01', 10]]);
  await board(s);
  for (const f of ['board.md', 'board.csv', 'check.md']) assert.ok(await s.read(`stages/02_board/output/${f}`), f);
});

test('R13 unknown vendor, phone and cost say FILL IN', async () => {
  const b = await board(await withRecords([['a', '2026-12-01', 10, { vendor: '', phone: '', cost: 'FILL IN' }]]));
  const r = row(b, 'a');
  assert.deepEqual([r.vendor, r.vendorPhone, r.cost], ['FILL IN', 'FILL IN', 'FILL IN']);
});

test('R14 Indian rupee grouping', () => {
  assert.equal(core.rupees(125000), '₹1,25,000');
  assert.equal(core.rupees('1500000'), '₹15,00,000');
  assert.equal(core.rupees(999), '₹999');
  assert.equal(core.rupees('FILL IN'), 'FILL IN');
});

test('R15 check pass and fail', async () => {
  const s = await withRecords([['a', '2026-12-01', 10]]);
  assert.equal((await board(s)).verdict, 'pass');
  await s.write('equipment/b.md', record('b', 'FILL IN', 10));
  assert.match((await board(s)).verdict, /^fail:/);
  assert.match(await s.read('stages/02_board/output/check.md'), /^fail:/);
});

// Stage 03 - Monday list
test('R16 Monday refuses without a passing board', async () => {
  const s = await withRecords([['b', 'FILL IN', 10]]);
  await board(s);
  await assert.rejects(core.buildMonday(s, MON), core.Refused);
});

test('R17 act this week versus next', async () => {
  const s = await withRecords([['late', '2026-12-01', 10], ['d6', '2026-12-10', 10], ['d7', '2026-12-11', 10]]);
  await board(s);
  const m = await core.buildMonday(s, MON);
  assert.deepEqual(m.act.map(r => r.id), ['late', 'd6']);
  assert.deepEqual(m.later.map(r => r.id), ['d7']);
  assert.ok((await s.read(m.path)).includes('## Act this week'));
});

// Add a machine
test('R21 add machine and refusals', async () => {
  const s = await withRecords([['taken', '2026-06-01', 180]]);
  const form = { id: 'icu-vent-02', name: 'Ventilator', department: 'ICU', vendor: 'Medserve', vendor_phone: '9800000000',
    last_service: '2026-12-01', interval_days: '180', cost_inr: '15000' };
  await core.addMachine(s, form);
  const text = await s.read('equipment/icu-vent-02.md');
  assert.match(text, /^interval_days: 180$/m);
  assert.match(text, /^status: in-use$/m);
  await assert.rejects(core.addMachine(s, { ...form, id: 'taken' }), /already used/);
  await assert.rejects(core.addMachine(s, { ...form, id: '../evil' }), /only a-z/);
  await assert.rejects(core.addMachine(s, { ...form, id: 'x1', last_service: '' }), /last service date/);
  await assert.rejects(core.addMachine(s, { ...form, id: 'x2', interval_days: 'abc' }), /interval/);
  await assert.rejects(core.addMachine(s, { ...form, id: 'x3', name: 'A\nstatus: retired' }).then(() => s.read('equipment/x3.md'))
    .then(t => { if (/^status: retired$/m.test(t)) throw new Error('newline injected a field'); throw new Error('ok'); }), /ok/);
});

// QR (R28-R31)
test('R28 our label shape', () => {
  assert.deepEqual(core.parseQr('EQT1;id=icu-vent-02;name=Ventilator;interval_days=180'),
    { id: 'icu-vent-02', name: 'Ventilator', interval_days: '180' });
});

test('R28 JSON with other key names', () => {
  assert.deepEqual(core.parseQr('{"asset_id": "OT-LAMP-3", "model": "LED lamp", "phone": "98480 12345", "colour": "blue"}'),
    { id: 'ot-lamp-3', name: 'LED lamp', vendor_phone: '98480 12345' });
});

test('R28 link with query', () => {
  assert.deepEqual(core.parseQr('https://vendor.example/asset?id=xr-01&dept=Radiology&cost=18500'),
    { id: 'xr-01', department: 'Radiology', cost_inr: '18500' });
});

test('R28 vendor label lines', () => {
  const got = core.parseQr('Equipment: Defibrillator\nDepartment: ER\nService Interval: 180 days\nVendor Phone: 040-2345 6789\nAMC cost: Rs 6,500\nLast service date: 05/11/2026');
  assert.deepEqual(got, { name: 'Defibrillator', department: 'ER', interval_days: '180', vendor_phone: '040-2345 6789',
    cost_inr: '6500', last_service: '2026-11-05' });
});

test('R28 plain text', () => {
  assert.deepEqual(core.parseQr('ICU-VENT-07'), { id: 'icu-vent-07' });
  assert.deepEqual(core.parseQr('Philips IntelliVue MX450'), { name: 'Philips IntelliVue MX450' });
});

test('R29 known id opens log', async () => {
  const s = await withRecords([['icu-vent-01', '2026-06-01', 180]]);
  assert.deepEqual(await core.scanResult(s, 'EQT1;id=icu-vent-01;name=Ventilator'), { kind: 'log', id: 'icu-vent-01' });
});

test('R29 new machine pre-fills add, saves nothing, suggests unused id', async () => {
  const s = await withRecords([['icu-infusion-pump-01', '2026-06-01', 180]]);
  const r = await core.scanResult(s, 'Equipment: Infusion pump\nDepartment: ICU\nService interval: 180 days');
  assert.equal(r.kind, 'add');
  assert.equal(r.fields.id, 'icu-infusion-pump-02');
  assert.equal(r.fields.interval_days, '180');
  assert.deepEqual(r.missing, ['vendor', 'vendor phone', 'last service date']);
  assert.equal(await s.read('equipment/icu-infusion-pump-02.md'), null);
});

test('R30 label text', () => {
  assert.equal(core.labelText({ id: 'icu-vent-01', name: 'Ventilator', department: 'ICU', vendor: 'FILL IN', interval_days: '180' }),
    'EQT1;id=icu-vent-01;name=Ventilator;department=ICU;interval_days=180');
  const r = { id: 'a1', name: 'Pump; type=2', department: 'OT' };
  assert.equal(core.parseQr(core.labelText(r)).name, 'Pump; type=2');
});

test('R31 too long refused', async () => {
  const s = await withRecords([]);
  const r = await core.scanResult(s, 'x'.repeat(2001));
  assert.equal(r.kind, 'error');
  assert.match(r.message, /too long/);
});
