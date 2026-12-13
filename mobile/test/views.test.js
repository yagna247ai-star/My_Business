// Tests for mobile/src/views.js - the screens as HTML strings (R19, R23, R27, R30).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as v from '../src/views.js';

const row = (over = {}) => ({ state: 'OVERDUE', days: -3, id: 'a', name: 'Ventilator', department: 'ICU', vendor: 'Medserve',
  vendorPhone: '98480 12345', nextDue: '2026-12-11', cost: '₹1,25,000', ...over });

test('R19 board shows cards with vendor, tap-to-call and cost, plus problems', () => {
  const html = v.board({ rows: [row()], problems: ['b: last_service or interval_days missing'], window: 15, machineCount: 2 });
  assert.match(html, /OVERDUE/);
  assert.match(html, /Medserve/);
  assert.match(html, /href="tel:9848012345"/);
  assert.match(html, /₹1,25,000/);
  assert.match(html, /PROBLEM: b/);
});

test('R23 every record value is escaped on every screen', () => {
  const evil = '<img src=x onerror=alert(1)>';
  const r = row({ name: evil, vendor: evil, department: evil });
  const rec = { id: 'a', name: evil, department: evil, status: 'in-use', nextDue: '2026-12-11' };
  const screens = [
    v.board({ rows: [r], problems: [evil], window: 15, machineCount: 1 }),
    v.logForm({ machines: [rec], values: { note: evil }, today: '2026-12-14' }),
    v.addForm({ values: { name: evil } }),
    v.monday({ act: [r], later: [r], verdict: 'pass' }),
    v.machines({ machines: [rec] }),
    v.labels({ machines: [rec] }),
    v.notice('err', evil),
  ];
  for (const html of screens) {
    assert.ok(!html.includes('<img src=x'), html.slice(0, 120));
  }
});

test('R27 scan screen has camera, photo fallback and typed fallback', () => {
  const html = v.scan();
  assert.match(html, /<video/);
  assert.match(html, /Take a photo/);
  assert.match(html, /Type or paste the code/);
  assert.doesNotMatch(html, /src="https?:\/\//);
});

test('R30 labels carry the EQT1 text', () => {
  const html = v.labels({ machines: [{ id: 'icu-vent-01', name: 'Ventilator', department: 'ICU', status: 'in-use' }] });
  assert.match(html, /data-qr="EQT1;id=icu-vent-01;name=Ventilator;department=ICU"/);
});
