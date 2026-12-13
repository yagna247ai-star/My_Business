// App shell: storage, screen switching, forms, camera and labels. Rules live in core.js, screens in views.js.
import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import jsQR from 'jsqr';
import qrcode from 'qrcode-generator';
import * as core from './core.js';
import * as views from './views.js';

// ---------- storage: the phone's private app folder, or the browser for previews ----------
const ROOT = 'tracker';

const phoneStore = {
  async read(p) {
    try { return (await Filesystem.readFile({ path: `${ROOT}/${p}`, directory: Directory.Data, encoding: Encoding.UTF8 })).data; }
    catch { return null; }
  },
  async write(p, text) {
    await Filesystem.writeFile({ path: `${ROOT}/${p}`, data: text, directory: Directory.Data, encoding: Encoding.UTF8, recursive: true });
  },
  async list(dir) {
    try { return (await Filesystem.readdir({ path: `${ROOT}/${dir}`, directory: Directory.Data })).files.filter(f => f.type !== 'directory').map(f => f.name); }
    catch { return []; }
  },
};

const memory = new Map();
const browserStore = {
  key: p => `tracker:${p}`,
  async read(p) { try { const v = localStorage.getItem(this.key(p)); return v ?? (memory.has(p) ? memory.get(p) : null); } catch { return memory.has(p) ? memory.get(p) : null; } },
  async write(p, text) { memory.set(p, text); try { localStorage.setItem(this.key(p), text); } catch { /* preview only */ } },
  async list(dir) {
    const keys = new Set([...memory.keys()]);
    try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith('tracker:')) keys.add(k.slice(8)); } } catch { /* ignore */ }
    return [...keys].filter(k => k.startsWith(dir + '/') && !k.slice(dir.length + 1).includes('/')).map(k => k.slice(dir.length + 1));
  },
};

const store = Capacitor.isNativePlatform() ? phoneStore : browserStore;
const today = () => core.todayLocal();

// ---------- layout ----------
const TABS = [['#/', '📋', 'Board'], ['#/scan', '📷', 'Scan'], ['#/log', '🛠', 'Log'], ['#/add', '➕', 'Add'],
  ['#/monday', '✅', 'Monday'], ['#/machines', '🏥', 'Machines']];

async function hospitalName() {
  const m = ((await store.read('_shared/hospital.md')) || '').match(/Hospital name:\s*(.+)/);
  const name = m ? m[1].trim() : '';
  return name && name !== 'FILL IN' ? name : 'Equipment tracker';
}

async function render(tab, title, body) {
  stopCamera();
  const d = new Date();
  document.getElementById('hname').textContent = await hospitalName();
  document.getElementById('htitle').textContent = `${title} · ${d.toLocaleDateString('en-IN', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' })}`;
  document.getElementById('main').innerHTML = body;
  document.getElementById('nav').innerHTML = TABS.map(([h, i, n]) => `<a href="${h}" class="${h === tab ? 'on' : ''}"><span>${i}</span>${n}</a>`).join('');
  window.scrollTo(0, 0);
}

// ---------- screens ----------
async function showBoard(note = '') {
  const b = await core.buildBoard(store, today());
  await render('#/', 'Board', note + views.board(b));
}

async function showLog(values = {}, note = '') {
  await render('#/log', 'Log a service', note + views.logForm({ machines: await core.load(store), values, today: today() }));
}

async function showAdd(values = {}, note = '') {
  await render('#/add', 'Add a machine', note + views.addForm({ values }));
}

async function showMonday() {
  const b = await core.buildBoard(store, today());
  try {
    const m = await core.buildMonday(store, today());
    await render('#/monday', 'Monday list', views.monday({ act: m.act, later: m.later }));
  } catch (e) {
    if (!(e instanceof core.Refused)) throw e;
    await render('#/monday', 'Monday list', views.monday({ verdict: b.verdict, error: e.message }));
  }
}

async function showMachines() {
  await render('#/machines', 'All machines', views.machines({ machines: await core.load(store) }));
}

async function showLabels() {
  await render('#/machines', 'QR labels', views.labels({ machines: await core.load(store) }));
  document.querySelectorAll('.label').forEach(el => {
    const q = qrcode(0, 'M');
    q.addData(unescape(encodeURIComponent(el.dataset.qr)));
    q.make();
    el.querySelector('.q').innerHTML = q.createImgTag(4, 8);
  });
}

async function showScan(note = '') {
  await render('#/scan', 'Scan a QR code', note + views.scan());
  startScanner();
}

async function handleScanText(text) {
  const r = await core.scanResult(store, text);
  if (r.kind === 'error') return showScan(views.notice('err', r.message));
  if (r.kind === 'log') return showLog({ id: r.id }, views.notice('ok', `Scanned ${r.id}. Log its service below.`));
  let note = views.notice('ok', 'Scanned. Check the details below, then tap Add machine.');
  if (r.missing.length) note += views.notice('warn', `Still to fill in: ${r.missing.join(', ')}.`);
  return showAdd(r.fields, note);
}

// ---------- camera (R27) ----------
let stream = null, scanning = false, detector = null;
if ('BarcodeDetector' in window) { try { detector = new window.BarcodeDetector({ formats: ['qr_code'] }); } catch { detector = null; } }

function stopCamera() {
  scanning = false;
  if (stream) { stream.getTracks().forEach(t => t.stop()); stream = null; }
}

async function readFrom(src, w, h) {
  if (detector) { try { const r = await detector.detect(src); if (r.length) return r[0].rawValue; } catch { /* fall back */ } }
  const c = document.getElementById('c');
  if (!c) return null;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  c.width = w; c.height = h; ctx.drawImage(src, 0, 0, w, h);
  const q = jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: 'attemptBoth' });
  return q ? q.data : null;
}

function found(text) {
  if (!scanning && stream === null && !text) return;
  stopCamera();
  handleScanText(text);
}

async function startScanner() {
  const v = document.getElementById('v'), st = document.getElementById('st'), photo = document.getElementById('photo');
  photo.onchange = () => {
    const file = photo.files[0];
    if (!file) return;
    st.textContent = 'Reading the photo...';
    const img = new Image();
    img.onload = async () => {
      const s = Math.min(1, 1280 / Math.max(img.width, img.height));
      const t = await readFrom(img, Math.round(img.width * s), Math.round(img.height * s));
      URL.revokeObjectURL(img.src);
      if (t) found(t); else st.textContent = 'No QR code found in that photo. Try again closer, in good light.';
    };
    img.src = URL.createObjectURL(file);
  };
  if (!navigator.mediaDevices?.getUserMedia) { st.textContent = 'Camera not available here. Use Take a photo.'; return; }
  try {
    stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
    if (!document.body.contains(v)) { stopCamera(); return; }
    v.srcObject = stream;
    await v.play();
    scanning = true;
    st.textContent = 'Point the camera at the QR code.';
    const tick = async () => {
      if (!scanning) return;
      if (v.readyState >= 2 && v.videoWidth) {
        const s = Math.min(1, 640 / v.videoWidth);
        const t = await readFrom(v, Math.round(v.videoWidth * s), Math.round(v.videoHeight * s));
        if (t && scanning) return found(t);
      }
      setTimeout(tick, 200);
    };
    tick();
  } catch {
    st.textContent = 'Camera is blocked. Allow the camera for this app in phone Settings, or use Take a photo.';
  }
}

// ---------- forms ----------
document.addEventListener('submit', async e => {
  const form = e.target.closest('form[data-action]');
  if (!form) return;
  e.preventDefault();
  const values = Object.fromEntries(new FormData(form).entries());
  const action = form.dataset.action;
  try {
    if (action === 'log') {
      const res = await core.logService(store, values, today());
      let note = views.notice('ok', `Saved: ${values.id} serviced on ${values.date}.`);
      note += res.rows.map(r => views.notice('warn', `${r.state} ${r.name} (${r.id}, ${r.department}) - ${core.when(r.days)} - vendor ${r.vendor} ${r.vendorPhone}`)).join('');
      return showLog({}, note);
    }
    if (action === 'add') {
      await core.addMachine(store, values);
      return showAdd({}, views.notice('ok', `Added ${values.name || values.id}.`));
    }
    if (action === 'scan') return handleScanText(values.text || '');
  } catch (err) {
    if (!(err instanceof core.Refused)) throw err;
    const note = views.notice('err', err.message);
    return action === 'log' ? showLog(values, note) : showAdd(values, note);
  }
});

document.addEventListener('click', e => {
  if (e.target.closest('[data-print]')) {
    if (Capacitor.isNativePlatform()) {
      document.getElementById('main').insertAdjacentHTML('afterbegin',
        views.notice('warn', 'Printing from the phone app is not ready yet. Take a screenshot of the labels, or print them from a computer.'));
    } else window.print();
  }
});

// ---------- router ----------
async function route() {
  const [path, query = ''] = (location.hash || '#/').split('?');
  const q = Object.fromEntries(new URLSearchParams(query));
  const pages = { '#/': () => showBoard(), '#/scan': () => showScan(), '#/log': () => showLog(q), '#/add': () => showAdd(),
    '#/monday': showMonday, '#/machines': showMachines, '#/labels': showLabels };
  await (pages[path] || pages['#/'])();
}

window.addEventListener('hashchange', route);
await core.seed(store);
await route();
document.body.dataset.ready = '1';
