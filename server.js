'use strict';
// Secret Santa: a small self-hosted site that draws names (or slots newcomers into names you already drew)
// and emails everyone their person. Everything private (emails, who has whom, who is okay switching) is stored
// ENCRYPTED (AES-256-GCM) on disk, and the organizer pages never receive who has whom.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// ---- tiny .env loader for running without Docker ----
const dotenv = path.join(__dirname, '.env');
if (fs.existsSync(dotenv)) {
  for (const line of fs.readFileSync(dotenv, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
}
const env = process.env;
const mail = require('./mail');

const PORT = Number(env.PORT || 3000);
const DATA_DIR = path.resolve(__dirname, env.DATA_DIR || 'data');
const JOIN_KEY = (env.JOIN_KEY || '').trim();
const PUBLIC_URL = (env.PUBLIC_URL || '').replace(/\/$/, '');
const list = (s) => (s || '').split(',').map((x) => x.trim()).filter(Boolean);

function fail(msg) { console.error(`\n  Setup problem: ${msg}\n`); process.exit(1); }
if (!env.SECRET_KEY || env.SECRET_KEY.length < 24) fail('SECRET_KEY must be a long random string (openssl rand -hex 32).');

// ---- encryption ----
const KEY = crypto.scryptSync(env.SECRET_KEY, 'secret-santa/v1', 32);
function seal(obj) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', KEY, iv);
  const ct = Buffer.concat([c.update(JSON.stringify(obj), 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64');
}
function open(b64) {
  const buf = Buffer.from(b64, 'base64');
  const d = crypto.createDecipheriv('aes-256-gcm', KEY, buf.subarray(0, 12));
  d.setAuthTag(buf.subarray(12, 28));
  return JSON.parse(Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString('utf8'));
}

// ---- storage: data/state.json ----
// state = { v: 2, event: { name, note, mode, late }, people: [Person], draw: { at } | null, mail?: <encrypted { key, from }> }
//   mode: 'fresh' (draw from scratch) | 'existing' (names already drawn, add new people)
//   late: what happens when someone joins after the draw: 'off' | 'volunteer' | 'random' | 'redraw'
// Person = { id, name, newcomer?, late?, blob?, submittedAt, emailedAt, emailError }
// blob (encrypted) = { email, recipient, willing, final, msg: { kind, about, picked } }
//   recipient: who they said they already had ('existing' mode), final: who they have now (both are person ids)
//   willing:   okay being switched (said yes to the reroll, or yes to "switch me if someone joins late")
fs.mkdirSync(DATA_DIR, { recursive: true });
const FILE = path.join(DATA_DIR, 'state.json');
const newId = () => crypto.randomBytes(6).toString('hex');

function seed() {
  const newcomers = list(env.NEWCOMERS || env.NEWCOMER);
  const people = [...list(env.PEOPLE).map((name) => ({ name })), ...newcomers.map((name) => ({ name, newcomer: true }))];
  return {
    v: 2,
    event: { name: env.EVENT_NAME || 'Secret Santa', note: env.EVENT_NOTE || '', mode: newcomers.length ? 'existing' : 'fresh', late: 'off' },
    people: people.map((p) => ({ id: newId(), ...p })),
    draw: null,
  };
}

// version 1 kept people by name; turn it into version 2 (a backup of the old file is kept)
function migrateV1(old) {
  const s = seed();
  for (const name of Object.keys(old.people || {})) if (!s.people.some((p) => p.name === name)) s.people.push({ id: newId(), name });
  const idOf = (n) => (s.people.find((p) => p.name === n) || {}).id || null;
  const about = s.people.filter((p) => p.newcomer).map((p) => p.name);
  for (const p of s.people) {
    const r = (old.people || {})[p.name];
    if (!r) continue;
    Object.assign(p, { submittedAt: r.submittedAt || null, emailedAt: r.emailedAt || null, emailError: r.emailError || null });
    if (!r.blob) continue;
    const i = open(r.blob);
    const kind = p.newcomer ? 'newcomer' : !i.rerolled ? 'same' : i.changed ? 'changed' : 'kept';
    p.blob = seal({ email: i.email, recipient: idOf(i.recipient), willing: i.reroll === true, final: i.final ? idOf(i.final) : null, msg: i.final ? { kind, about } : null });
  }
  s.draw = old.draw || null;
  if (about.length) s.event.mode = 'existing';
  s.event.late = 'volunteer'; // people already answered the reroll question
  fs.copyFileSync(FILE, FILE + '.v1.bak');
  return s;
}

let state = fs.existsSync(FILE) ? JSON.parse(fs.readFileSync(FILE, 'utf8')) : seed();
if (state.v !== 2) state = migrateV1(state);
if (!state.event.late) state.event.late = 'off';
function save() {
  fs.writeFileSync(FILE + '.tmp', JSON.stringify(state, null, 1));
  fs.renameSync(FILE + '.tmp', FILE);
}
if (!(state.admin && state.admin.hash) && (!env.ADMIN_PASSWORD || env.ADMIN_PASSWORD.length < 6)) fail('ADMIN_PASSWORD must be set (6+ characters).');
save();

// email settings typed on the organizer page win over .env
const mailCfg = () => (state.mail ? open(state.mail) : {});
mail.setConfigSource(mailCfg);

const byId = (id) => state.people.find((p) => p.id === id);
const nameOf = (id) => (byId(id) || {}).name || '';
const info = (p) => (p && p.blob ? open(p.blob) : null);
const setInfo = (p, obj) => { p.blob = seal(obj); };
const answered = (p) => !!p.blob;
const drawn = () => !!state.draw;
const mode = () => state.event.mode;
const lateMode = () => state.event.late || 'off';
// The form asks "okay to switch if someone joins late?" only when that answer will be used
const asksWilling = (p) => !p.newcomer && !p.late && (mode() === 'existing' || lateMode() === 'volunteer');
const LATE_MODES = ['off', 'volunteer', 'random', 'redraw'];
// 'list': the organizer types the names, people pick theirs. 'open': people type their own name (draw-from-scratch only).
const joinMode = () => (mode() === 'fresh' && state.event.join === 'open' ? 'open' : 'list');
const originals = () => state.people.filter((p) => !p.newcomer && !p.late);
const newcomers = () => state.people.filter((p) => p.newcomer);
const inChain = () => state.people.filter((p) => { const i = info(p); return i && i.final; });
const takenRecipients = () => originals().map(info).filter(Boolean).map((i) => i.recipient).filter(Boolean);
const now = () => new Date().toISOString();

// ---- helpers ----
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function send(res, code, body, headers = {}) {
  const json = typeof body !== 'string';
  res.writeHead(code, { 'content-type': json ? 'application/json' : 'text/plain; charset=utf-8', 'cache-control': 'no-store', ...headers });
  res.end(json ? JSON.stringify(body) : body);
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > 20000) { reject(new Error('too big')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch { reject(new Error('bad json')); } });
    req.on('error', reject);
  });
}
const ipOf = (req) => (req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress;
const hits = new Map(); // simple rate limit: key -> [count, resetAt]
function limited(key, max, windowMs) {
  const t = Date.now(); const h = hits.get(key);
  if (!h || h[1] < t) { hits.set(key, [1, t + windowMs]); return false; }
  return ++h[0] > max;
}
const safeEq = (a, b) => { const x = Buffer.from(String(a)); const y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = crypto.randomInt(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }
const pick = (a) => a[crypto.randomInt(a.length)];
function cleanName(s) {
  const n = String(s || '').replace(/\s+/g, ' ').trim();
  if (!n || n.length > 40 || /[,<>]/.test(n)) return null;
  return n;
}
const nameTaken = (n, except) => state.people.some((p) => p !== except && p.name.toLowerCase() === n.toLowerCase());

// ---- admin session cookie ----
// ---- organizer password ----
// Starts as ADMIN_PASSWORD from .env. Changing it on /admin stores a salted scrypt hash in the state file, which wins.
// "Forgot password?" emails a one-time temporary password (30 minutes) to the organizer's email.
const hashPw = (pw, salt) => crypto.scryptSync(String(pw), salt, 32).toString('hex');
const adminInfo = () => state.admin || {};
const adminEmail = () => adminInfo().email || (env.ADMIN_EMAIL || '').trim().toLowerCase();
function passwordOk(pw) {
  const a = adminInfo();
  if (a.hash) return safeEq(hashPw(pw, a.salt), a.hash);
  return !!env.ADMIN_PASSWORD && safeEq(pw, env.ADMIN_PASSWORD);
}
let tempPw = null; // { hash, salt, exp } — kept in memory only, one use
function tempOk(pw) {
  if (!tempPw || tempPw.exp < Date.now() || !safeEq(hashPw(pw, tempPw.salt), tempPw.hash)) return false;
  tempPw = null;
  return true;
}
const maskEmail = (e) => e.replace(/^(.)[^@]*(@.*)$/, (m, a, b) => `${a}•••${b}`);
// sessions are signed with the current password, so changing it logs everyone else out
const ADMIN_MAC = (exp) => crypto.createHmac('sha256', KEY).update(`admin:${exp}:${adminInfo().hash || env.ADMIN_PASSWORD}`).digest('hex');
const adminCookie = () => { const exp = Date.now() + 7 * 864e5; return `${exp}.${ADMIN_MAC(exp)}`; };
function isAdmin(req) {
  const m = (req.headers.cookie || '').match(/(?:^|;\s*)santa_admin=([^;]+)/);
  if (!m) return false;
  const [exp, mac] = m[1].split('.');
  return Number(exp) > Date.now() && safeEq(mac || '', ADMIN_MAC(exp));
}

// ---- the draws ----
// Derange `hat` against `givers`: nobody gets themselves. Always possible when there are 2+ givers.
// "Can't draw" rules: pairs of people who never draw each other, in either direction.
const rules = () => state.event.rules || [];
const allowed = (g, r) => g !== r && !rules().some(([a, b]) => (a === g && b === r) || (a === r && b === g));
class DrawError extends Error {}
const RULES_TOO_TIGHT = "The \"can't draw\" rules leave no way to draw names. Remove a rule in Settings, or add more people.";

// Match `hat` to `givers` so nobody gets themselves or breaks a rule. Tries random shuffles; gives up if the
// rules make it (practically) impossible.
function derange(givers, hat) {
  for (let t = 0; t < 50000; t++) {
    const out = shuffle([...hat]);
    if (out.every((r, k) => allowed(givers[k], r))) return out;
  }
  throw new DrawError(RULES_TOO_TIGHT);
}

// 'fresh': everyone is drawn from scratch.
function drawFresh() {
  const ids = state.people.map((p) => p.id);
  const got = derange(ids, ids);
  state.people.forEach((p, k) => setInfo(p, { ...info(p), final: got[k], msg: { kind: 'drawn' } }));
}

// 'existing': names were already drawn. Everyone who said yes to the reroll goes in a hat with the newcomers and
// gets redrawn (maybe the same person again); everyone who said no keeps their person.
function drawExisting() {
  const map = {};
  for (const p of originals()) map[p.id] = info(p).recipient;
  const yes = originals().filter((p) => info(p).willing).map((p) => p.id);
  const nc = newcomers().map((p) => p.id);
  const givers = [...yes, ...nc];
  const got = derange(givers, [...yes.map((id) => map[id]), ...nc]);
  const before = { ...map };
  givers.forEach((g, k) => { map[g] = got[k]; });
  const about = newcomers().map((p) => p.name);
  for (const p of state.people) {
    const i = info(p);
    const kind = p.newcomer ? 'newcomer' : !yes.includes(p.id) ? 'same' : before[p.id] !== map[p.id] ? 'changed' : 'kept';
    setInfo(p, { ...i, final: map[p.id], msg: { kind, about } });
  }
}

// After the draw: slot a late joiner L in. One person G now gives to L, and L gives to G's old pick. Nobody else
// changes. G is someone who said they're okay switching (late = 'volunteer', if anyone did) or anyone at random.
// With late = 'redraw', everyone (including L) is drawn again from scratch instead.
// Works out every change first and throws DrawError before touching anything if the rules make it impossible.
// `canChange`: ids of people who may be switched (everyone who got the notice and didn't opt out).
function spliceIn(L, canChange = null) {
  const chain = inChain().filter((p) => p !== L);
  const may = (p) => !canChange || canChange.has(p.id);
  if (lateMode() === 'redraw') {
    // everyone who may change goes back in the hat with L; the rest keep their person
    const movers = chain.filter(may);
    const givers = [...movers.map((p) => p.id), L.id];
    const got = derange(givers, [...movers.map((p) => info(p).final), L.id]);
    const map = Object.fromEntries(givers.map((g, k) => [g, got[k]]));
    setInfo(L, { ...info(L), final: map[L.id], msg: { kind: 'late-new' } });
    for (const p of chain) setInfo(p, { ...info(p), ...(p.id in map ? { final: map[p.id] } : {}), msg: { kind: p.id in map ? 'late-redraw' : 'late-same', about: [L.name] } });
    return;
  }
  const fits = chain.filter((p) => may(p) && allowed(p.id, L.id) && allowed(L.id, info(p).final));
  if (!fits.length) throw new DrawError(canChange
    ? `Nobody could be switched to make room for ${L.name}: everyone opted out, or the "can't draw" rules don't allow it.`
    : `The "can't draw" rules leave no way to slot ${L.name} in. Remove a rule in Settings and try again.`);
  const willing = lateMode() === 'volunteer' ? fits.filter((p) => info(p).willing) : [];
  const G = pick(willing.length ? willing : fits);
  const gi = info(G);
  setInfo(L, { ...info(L), final: gi.final, msg: { kind: 'late-new' } });
  setInfo(G, { ...gi, final: L.id, msg: { kind: 'late-switch', about: [L.name], picked: !willing.length } });
  for (const p of chain) if (p !== G) setInfo(p, { ...info(p), msg: { kind: 'late-same', about: [L.name] } });
}

// ---- late joiners with notice ----
// Instead of switching someone right away, everyone gets a heads-up email with a "keep my person" button
// (in case they already bought their gift). After the notice period, the switch happens among the people
// who didn't opt out. The pending list is encrypted, because who opted out says who bought a gift.
// pending = [{ id: L.id, due, tokens: { sha256(token): personId }, opted: [personId], failed? }]
const noticeHours = () => (state.event.notice === undefined ? 24 : state.event.notice);
const NOTICE_CHOICES = [0, 12, 24, 48];
const pendingList = () => (state.pending ? open(state.pending) : []);
const setPending = (l) => { if (l.length) state.pending = seal(l); else delete state.pending; };
const sha = (t) => crypto.createHash('sha256').update(String(t)).digest('hex');
const isPending = (p) => pendingList().some((x) => x.id === p.id);
// times in emails use the organizer's time zone (their browser tells us on the organizer page)
const validTz = (tz) => { try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return true; } catch { return false; } };
const fmtWhen = (ms) => new Date(ms).toLocaleString('en-US', {
  weekday: 'long', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short',
  timeZone: state.event.tz || process.env.TZ || 'UTC' });

const joinNames = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);
const MIX = '__mix'; // the "already drawn" mix-in waiting on its notice
function startNotice(L) {
  const due = Date.now() + noticeHours() * 3600e3;
  const tokens = {}; const links = [];
  const who = L === MIX ? originals().filter((p) => info(p) && info(p).willing) : inChain().filter((x) => x !== L);
  for (const p of who) {
    const t = crypto.randomBytes(16).toString('hex');
    tokens[sha(t)] = p.id;
    links.push([p.id, t]);
  }
  const id = L === MIX ? MIX : L.id;
  setPending([...pendingList().filter((x) => x.id !== id), { id, due, tokens, opted: [] }]);
  save();
  sendNotices(L, links, due).catch((e) => console.error('notice emails failed:', e.message));
}

async function sendNotices(L, links, due) {
  busy = true;
  try {
    const when = fmtWhen(due);
    // links in emails need the full address: PUBLIC_URL, or where the organizer page was last opened
    const base = PUBLIC_URL || state.event.base || '';
    for (const [id, t] of links) {
      const p = byId(id); const i = info(p);
      if (!p || !i || !i.email) continue;
      try {
        const sent = await mail.sendMail({ to: i.email, ...mail.noticeEmail({ name: p.name, mix: L === MIX, joiner: L === MIX ? joinNames(newcomers().map((x) => x.name)) : L.name, when, late: lateMode(), optOutUrl: `${base}/optout?t=${t}`, event: state.event.name, url: PUBLIC_URL }) });
        if (!sent) throw new Error('not sent: no Resend API key yet');
        Object.assign(p, { emailedAt: now(), emailError: null });
      } catch (e) { p.emailError = String(e.message || e).slice(0, 160); }
      save(); await sleep(600);
    }
    if (L === MIX) { await tellOrganizer(mail.organizerEmail({ kind: 'mix-notice', when, event: state.event.name })); return; }
    const li = info(L);
    if (li && li.email) await mail.sendMail({ to: li.email, ...mail.waitEmail({ name: L.name, when, event: state.event.name, note: state.event.note }) }).catch(() => {});
    await tellOrganizer(mail.organizerEmail({ kind: 'notice', joiner: L.name, when, event: state.event.name }));
  } finally { busy = false; }
}

async function tellOrganizer(msg) {
  const to = adminEmail();
  if (to) await mail.sendMail({ to, ...msg }).catch((e) => console.error('organizer email failed:', e.message));
}

// Runs every minute: carries out any switch whose notice is over.
async function processDue() {
  if (busy) return;
  const due = pendingList().find((x) => x.due <= Date.now() && !x.failed);
  if (!due) return;
  if (due.id === MIX) return finishMix(due);
  const L = byId(due.id);
  if (!L || !info(L)) { setPending(pendingList().filter((x) => x !== due && x.id !== due.id)); save(); return; }
  const canChange = new Set(Object.values(due.tokens).filter((id) => !due.opted.includes(id) && byId(id)));
  try {
    spliceIn(L, canChange);
  } catch (e) {
    if (!(e instanceof DrawError)) throw e;
    setPending(pendingList().map((x) => (x.id === due.id ? { ...x, failed: true } : x))); save();
    await tellOrganizer(mail.organizerEmail({ kind: 'failed', joiner: L.name, reason: e.message, event: state.event.name }));
    return;
  }
  setPending(pendingList().filter((x) => x.id !== due.id)); save();
  await emailEveryone();
  await tellOrganizer(mail.organizerEmail({ kind: 'done', joiner: L.name, event: state.event.name }));
}
async function finishMix(due) {
  // people who pressed "keep my person" count as a no to rerolling
  for (const id of due.opted) { const p = byId(id); if (p && info(p)) setInfo(p, { ...info(p), willing: false }); }
  try { drawExisting(); } catch (e) {
    if (!(e instanceof DrawError)) throw e;
    setPending(pendingList().map((x) => (x.id === MIX ? { ...x, failed: true } : x))); save();
    await tellOrganizer(mail.organizerEmail({ kind: 'failed', joiner: joinNames(newcomers().map((x) => x.name)), reason: e.message, event: state.event.name }));
    return;
  }
  setPending(pendingList().filter((x) => x.id !== MIX));
  state.draw = { at: now() }; save();
  await emailEveryone();
  await tellOrganizer(mail.organizerEmail({ kind: 'done', joiner: joinNames(newcomers().map((x) => x.name)), event: state.event.name }));
}
setInterval(() => processDue().catch((e) => console.error('switch failed:', e)), 60e3).unref();

// A late joiner just gave their email. Returns an error message, or null.
function joinLate(L) {
  if (noticeHours() === 0) {
    try { spliceIn(L); } catch (e) { if (e instanceof DrawError) return e.message; throw e; }
    save();
    emailEveryone().catch((e) => console.error('emails failed:', e.message));
    return null;
  }
  startNotice(L);
  return null;
}

// After the draw: take X out. X's Santa (G) gets X's old pick (R). If that's G themselves or breaks a rule, a third
// person H hands their pick to G and takes R instead.
function spliceOut(X) {
  const xi = info(X);
  const rest = inChain().filter((p) => p !== X);
  const G = rest.find((p) => info(p).final === X.id);
  if (!xi || !xi.final || !G) return []; // was never in the chain
  const R = xi.final;
  const changed = [G];
  if (allowed(G.id, R)) {
    setInfo(G, { ...info(G), final: R });
  } else {
    const Hs = rest.filter((h) => h !== G && allowed(G.id, info(h).final) && allowed(h.id, R));
    if (!Hs.length) throw new DrawError(`The "can't draw" rules leave no way to take ${X.name} out. Remove a rule in Settings and try again.`);
    const H = pick(Hs);
    const hi = info(H);
    setInfo(G, { ...info(G), final: hi.final });
    setInfo(H, { ...hi, final: R });
    changed.push(H);
  }
  for (const p of rest) setInfo(p, { ...info(p), msg: { kind: changed.includes(p) ? 'drop-switch' : 'drop-same', about: [X.name] } });
  return changed;
}

// ---- email ----
async function emailPerson(p, resent = false) {
  const i = info(p);
  if (!i || !i.email || !i.final) throw new Error('nothing to send yet');
  const m = i.msg || { kind: 'drawn' };
  try {
    const sent = await mail.sendMail({ to: i.email, ...mail.santaEmail({
      name: p.name, recipient: nameOf(i.final), kind: m.kind, about: m.about || [], picked: !!m.picked, resent,
      event: state.event.name, note: state.event.note, url: PUBLIC_URL, rules: rules().length > 0,
    }) });
    if (!sent) throw new Error('not sent: no Resend API key yet');
    Object.assign(p, { emailedAt: now(), emailError: null });
  } catch (e) {
    Object.assign(p, { emailError: String(e.message || e).slice(0, 160) });
  }
  save();
}
// Everyone in the chain gets an email each time it changes, so the organizer can't tell who switched.
let busy = false;
async function emailEveryone() {
  busy = true;
  try { for (const p of inChain()) { await emailPerson(p); await sleep(600); } } finally { busy = false; }
}

// ---- what the organizer is allowed to see: names, emails and email status. Never who has whom. ----
function drawProblem() {
  const ps = state.people;
  const waiting = ps.filter((p) => !answered(p)).map((p) => p.name);
  if (mode() === 'fresh') {
    if (ps.length < 3) return joinMode() === 'open' ? 'Waiting for at least 3 people to sign up.' : 'Add at least 3 people.';
    if (waiting.length) return `Still waiting on ${waiting.join(', ')}. Wait for them, or remove anyone who isn't playing.`;
    return null;
  }
  if (!newcomers().length) return 'Add the new people first ("New this year"), or switch to "Draw names from scratch" in Settings.';
  if (originals().length < 2) return 'Add the people who were already in the draw.';
  if (waiting.length) return `Still waiting on ${waiting.join(', ')}.`;
  const taken = takenRecipients();
  const ids = new Set(originals().map((p) => p.id));
  if (new Set(taken).size !== ids.size || !taken.every((id) => ids.has(id))) return "The answers don't add up (two people picked the same person). Reset everyone's answers and have them redo it.";
  if (!originals().some((p) => info(p).willing)) return "Nobody said they're down to reroll. Ask the group if anyone will go in the hat, press Reset on their name, and have them answer again with Yes.";
  return null;
}

function baseUrl(req) {
  if (PUBLIC_URL) return PUBLIC_URL;
  const proto = (req.headers['x-forwarded-proto'] || 'http').split(',')[0];
  return `${proto}://${req.headers['x-forwarded-host'] || req.headers.host}`;
}

const keyHint = () => { const k = mailCfg().key || env.RESEND_API_KEY || ''; return k ? `…${k.slice(-4)}` : ''; };

function adminStatus(req) {
  const people = state.people.map((p) => {
    const i = info(p);
    return {
      id: p.id, name: p.name, newcomer: !!p.newcomer, late: !!p.late, answered: !!i, email: i ? i.email : '',
      inChain: !!(i && i.final), submittedAt: p.submittedAt || null, emailedAt: p.emailedAt || null, emailError: p.emailError || null,
    };
  });
  const problem = drawn() ? null : drawProblem();
  return {
    event: state.event, people, drawDone: drawn(), drawAt: drawn() ? state.draw.at : null, busy,
    waitingOn: people.filter((p) => !p.answered).map((p) => p.name),
    canDraw: !drawn() && !problem, drawProblem: problem, anyAnswered: people.some((p) => p.answered),
    pending: pendingList().map((x) => ({ id: x.id, name: x.id === MIX ? '' : nameOf(x.id), due: x.due, failed: !!x.failed })), notice: noticeHours(),
    mailReady: mail.mailConfigured(), mailFrom: mail.mailFrom(), mailKeyHint: keyHint(), mailFromEnv: !mailCfg().key && !!env.RESEND_API_KEY, adminEmail: adminEmail(), ownPassword: !!adminInfo().hash, shareLink: `${baseUrl(req)}/${JOIN_KEY ? `?k=${encodeURIComponent(JOIN_KEY)}` : ''}`,
  };
}

// ---- static files ----
const PUB = path.join(__dirname, 'public');
const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };
const ASSET_VERSION = crypto.createHash('sha256').update(fs.readdirSync(PUB).sort().filter((f) => fs.statSync(path.join(PUB, f)).isFile()).map((f) => fs.readFileSync(path.join(PUB, f))).join('')).digest('hex').slice(0, 10);
function serveStatic(req, res, pathname) {
  const url = new URL(req.url, 'http://x');
  if (pathname === '/') pathname = '/index.html';
  if (pathname === '/admin') pathname = '/admin.html';
  if (pathname === '/optout') pathname = '/optout.html';
  const file = path.normalize(path.join(PUB, pathname));
  if (!file.startsWith(PUB) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return send(res, 404, 'Not found');
  const type = TYPES[path.extname(file)] || 'application/octet-stream';
  if (path.extname(file) === '.html') {
    // stamp the CSS/JS links with a version, so browsers and CDNs (which may cache them for hours) load new ones after an update
    const html = fs.readFileSync(file, 'utf8').replace(/((?:href|src)="\/[\w.-]+\.(?:css|js))"/g, `$1?v=${ASSET_VERSION}"`);
    res.writeHead(200, { 'content-type': type, 'cache-control': 'no-cache' });
    return res.end(html);
  }
  res.writeHead(200, { 'content-type': type, 'cache-control': url.searchParams.has('v') ? 'public, max-age=31536000, immutable' : 'no-cache' });
  fs.createReadStream(file).pipe(res);
}

// ---- public routes ----
function publicOptions() {
  const open = state.people.filter((p) => !answered(p) && (!drawn() || p.late));
  const taken = new Set(takenRecipients());
  return {
    event: { name: state.event.name, note: state.event.note, mode: mode(), late: lateMode(), join: joinMode(), notice: noticeHours() },
    drawDone: drawn(), nobodyYet: !state.people.length && joinMode() === 'list',
    people: open.map((p) => ({ id: p.id, name: p.name, newcomer: !!p.newcomer, late: !!p.late })),
    available: mode() === 'existing' && !drawn() ? originals().filter((p) => !taken.has(p.id)).map((p) => ({ id: p.id, name: p.name })) : [],
    newcomers: newcomers().map((p) => p.name),
    late: state.people.filter((p) => p.late && !answered(p)).map((p) => p.name),
  };
}

async function submit(req, res) {
  if (limited('sub:' + ipOf(req), 20, 15 * 60e3)) return send(res, 429, { error: 'Too many tries. Wait a few minutes.' });
  const b = await readBody(req);
  let p = byId(b.id);
  let isNewPerson = false;
  if (!p && joinMode() === 'open') {
    const name = cleanName(b.name);
    if (!name) return send(res, 400, { error: 'Type your name (40 characters max, no commas).' });
    if (drawn() && lateMode() === 'off') return send(res, 409, { error: 'The names are already out, so nobody new can join. Ask the organizer.' });
    // the organizer may have typed this name already: then this is them
    const ex = state.people.find((x) => x.name.toLowerCase() === name.toLowerCase() && !answered(x) && (!drawn() || x.late));
    if (ex) p = ex;
    else if (nameTaken(name)) return send(res, 409, { error: `Someone named ${name} already signed up. If that's not you, add your last initial, like "${name} ${'B'}."` });
    else if (state.people.length >= 100) return send(res, 409, { error: 'The list is full (100 people).' });
    else { p = { id: newId(), name, ...(drawn() ? { late: true } : {}) }; isNewPerson = true; }
  }
  const email = String(b.email || '').trim().toLowerCase();
  if (!p) return send(res, 400, { error: 'Pick who you are.' });
  if (answered(p)) return send(res, 409, { error: `${p.name} already answered. If that wasn't you, tell the organizer.` });
  if (!EMAIL_RE.test(email) || email.length > 200) return send(res, 400, { error: "That email doesn't look right." });
  if (busy) return send(res, 409, { error: 'Emails are going out right now. Try again in a minute.' });

  if (drawn()) {
    if (!p.late) return send(res, 409, { error: 'The names are already out. Check your email, or ask the organizer to resend it.' });
    if (isNewPerson) state.people.push(p);
    setInfo(p, { email, recipient: null, willing: false, final: null });
    p.submittedAt = now();
    const problem = joinLate(p);
    if (problem) {
      if (isNewPerson) state.people = state.people.filter((x) => x !== p); else for (const k of ['blob', 'submittedAt']) delete p[k];
      return send(res, 409, { error: "You can't be slotted in right now. Ask the organizer." });
    }
    save();
    return send(res, 200, { ok: true, late: true, notice: noticeHours(), when: noticeHours() ? fmtWhen(Date.now() + noticeHours() * 3600e3) : null });
  }

  let recipient = null; let willing = false;
  if (mode() === 'existing' && !p.newcomer) {
    const r = originals().find((x) => x.id === b.recipient);
    if (!r) return send(res, 400, { error: 'Pick who you got.' });
    if (r === p) return send(res, 400, { error: "You can't have yourself!" });
    if (takenRecipients().includes(r.id)) return send(res, 409, { error: `Someone already said they have ${r.name}. Double-check your name, or tell the organizer.` });
    recipient = r.id;
  }
  if (asksWilling(p)) {
    if (typeof b.willing !== 'boolean') return send(res, 400, { error: mode() === 'existing' ? "Tell us if you're down to reroll." : 'Tell us if a switch is okay.' });
    willing = b.willing;
  }
  if (isNewPerson) state.people.push(p);
  setInfo(p, { email, recipient, willing, final: null });
  p.submittedAt = now(); save();
  mail.sendMail({ to: email, ...mail.welcomeEmail({ name: p.name, mode: mode(), isNew: !!p.newcomer, newcomers: newcomers().map((x) => x.name), event: state.event.name }) })
    .catch((e) => console.error('welcome mail failed:', e.message));
  return send(res, 200, { ok: true });
}

// ---- admin routes ----
async function admin(req, res, p) {
  if (!isAdmin(req)) return send(res, 401, { error: 'login' });
  if (!PUBLIC_URL && state.event.base !== baseUrl(req)) { state.event.base = baseUrl(req); save(); }
  const ok = () => send(res, 200, adminStatus(req));
  const no = (code, error) => send(res, code, { error, ...adminStatus(req) });
  if (req.method === 'GET' && p === '/api/admin/status') return ok();
  if (req.method !== 'POST') return send(res, 405, { error: 'method' });
  const b = await readBody(req);
  if (p === '/api/admin/tz') {
    if (typeof b.tz === 'string' && b.tz.length < 60 && validTz(b.tz) && state.event.tz !== b.tz) { state.event.tz = b.tz; save(); }
    return send(res, 200, { ok: true });
  }
  if (busy && p !== '/api/admin/test-email') return no(409, 'Emails are still going out. Try again in a minute.');
  const person = byId(b.id);

  if (p === '/api/admin/event') {
    const name = String(b.name || '').trim().slice(0, 60) || 'Secret Santa';
    const note = String(b.note || '').trim().slice(0, 300);
    const m = b.mode === 'existing' ? 'existing' : 'fresh';
    const late = LATE_MODES.includes(b.late) ? b.late : lateMode();
    const join = m === 'fresh' && b.join === 'open' ? 'open' : 'list';
    const notice = NOTICE_CHOICES.includes(Number(b.notice)) ? Number(b.notice) : noticeHours();
    if (m !== mode() && (drawn() || state.people.some(answered))) return no(409, "The draw type can't change once people have answered. Use \"Start a new Secret Santa\" to begin again.");
    if (m === 'fresh') for (const x of state.people) delete x.newcomer;
    Object.assign(state.event, { name, note, mode: m, late, join, notice }); save();
    return ok();
  }

  if (p === '/api/admin/rules') {
    const list2 = rules().slice();
    if (b.remove !== undefined) list2.splice(Number(b.remove), 1);
    else {
      const [a, c] = [byId(b.a), byId(b.b)];
      if (!a || !c) return no(400, 'Pick two people.');
      if (a === c) return no(400, 'Pick two different people.');
      if (!allowed(a.id, c.id)) return no(400, `There's already a rule for ${a.name} and ${c.name}.`);
      list2.push([a.id, c.id]);
    }
    state.event.rules = list2; save();
    return ok();
  }

  if (p === '/api/admin/add') {
    const names = list(b.names).map(cleanName);
    if (!names.length || names.some((n) => !n)) return no(400, 'Type one or more names, separated by commas (40 characters max each).');
    const dupe = names.find((n, k) => nameTaken(n) || names.findIndex((x) => x.toLowerCase() === n.toLowerCase()) !== k);
    if (dupe) return no(400, `${dupe} is already on the list. Add a last initial to tell them apart.`);
    if (state.people.length + names.length > 100) return no(400, 'That would be more than 100 people.');
    if (drawn() && lateMode() === 'off') return no(409, 'Late joiners are turned off. Turn them on in Settings first.');
    for (const name of names) {
      const x = { id: newId(), name };
      if (drawn()) x.late = true;
      else if (mode() === 'existing' && b.newcomer) x.newcomer = true;
      state.people.push(x);
    }
    save();
    return ok();
  }

  if (!person && p !== '/api/admin/draw' && p !== '/api/admin/test-email' && p !== '/api/admin/new-round' && p !== '/api/admin/mail' && p !== '/api/admin/organizer' && p !== '/api/admin/password' && p !== '/api/admin/rules' && !(p === '/api/admin/now' && b.id === MIX)) return no(400, 'Unknown person.');

  if (p === '/api/admin/rename') {
    const name = cleanName(b.name);
    if (!name) return no(400, 'Names can be up to 40 characters, without commas.');
    if (nameTaken(name, person)) return no(400, `${name} is already on the list.`);
    person.name = name; save();
    return ok();
  }

  if (p === '/api/admin/remove') {
    if (!drawn()) {
      if (mode() === 'existing' && !person.newcomer) return no(409, `Someone already has ${person.name} from the original draw, so they can't be removed before the mix-in. Mix in first, then remove them (their Santa gets a new person).`);
      state.people = state.people.filter((x) => x !== person);
      state.event.rules = rules().filter((rl) => !rl.includes(person.id)); save();
      return ok();
    }
    if (isPending(person)) setPending(pendingList().filter((x) => x.id !== person.id));
    const wasIn = !!(info(person) && info(person).final);
    if (wasIn && inChain().length - 1 < 3) return no(409, 'There have to be at least 3 people left.');
    if (wasIn) { try { spliceOut(person); } catch (e) { if (e instanceof DrawError) return no(409, e.message); throw e; } }
    state.people = state.people.filter((x) => x !== person);
    state.event.rules = rules().filter((rl) => !rl.includes(person.id)); save();
    if (wasIn) emailEveryone().catch((e) => console.error('emails failed:', e.message));
    return ok();
  }

  if (p === '/api/admin/email') {
    const email = String(b.email || '').trim().toLowerCase();
    if (!EMAIL_RE.test(email) || email.length > 200) return no(400, "That email doesn't look right.");
    const i = info(person);
    if (i) { setInfo(person, { ...i, email }); save(); return ok(); }
    if (!drawn() && mode() === 'existing' && !person.newcomer) return no(400, `${person.name} has to fill in the form (only they know who they got).`);
    if (drawn() && !person.late) return no(400, 'Unknown person.');
    // signing someone up yourself: they count as "keep my person" (not willing to switch)
    setInfo(person, { email, recipient: null, willing: false, final: null });
    person.submittedAt = now();
    if (drawn()) {
      const problem = joinLate(person);
      if (problem) { for (const k of ['blob', 'submittedAt']) delete person[k]; return no(409, problem); }
      save(); return ok(); }
    save();
    return ok();
  }

  if (p === '/api/admin/now') {
    // skip the rest of the notice (or try again after fixing a rule)
    const id = b.id === MIX ? MIX : person && person.id;
    const l = pendingList();
    const x = l.find((y) => y.id === id);
    if (!x) return no(409, 'Nothing is waiting.');
    x.due = Date.now(); x.failed = false; setPending(l); save();
    await processDue();
    const after = pendingList().find((y) => y.id === id);
    return after && after.failed ? no(409, "That still didn't work. Check the \"can't draw\" rules in Settings, or remove someone.") : ok();
  }

  if (p === '/api/admin/reset') {
    if (drawn()) return no(409, "Names are already out, so answers can't be reset.");
    for (const k of ['blob', 'submittedAt', 'emailedAt', 'emailError']) delete person[k];
    save();
    return ok();
  }

  if (p === '/api/admin/resend') {
    if (!drawn() || !info(person) || !info(person).final) return no(409, 'Nothing to send them yet.');
    await emailPerson(person, true);
    return person.emailError ? no(502, `Email failed: ${person.emailError}`) : ok();
  }

  if (p === '/api/admin/draw') {
    if (drawn()) return no(409, 'Already done. Use Resend for anyone who needs it again.');
    const problem = drawProblem();
    if (problem) return no(409, problem);
    if (mode() === 'existing' && noticeHours() > 0 && originals().some((x) => info(x) && info(x).willing)) {
      // give everyone who said "reroll me" a chance to back out first
      if (pendingList().some((x) => x.id === MIX)) return no(409, 'The mix-in is already scheduled.');
      startNotice(MIX);
      return ok();
    }
    try { if (mode() === 'fresh') drawFresh(); else drawExisting(); }
    catch (e) { if (e instanceof DrawError) return no(409, e.message); throw e; }
    state.draw = { at: now() }; save();
    await emailEveryone();
    return ok();
  }

  if (p === '/api/admin/new-round') {
    for (const x of state.people) for (const k of ['blob', 'submittedAt', 'emailedAt', 'emailError', 'newcomer', 'late']) delete x[k];
    state.draw = null;
    delete state.pending;
    state.event.mode = 'fresh';
    save();
    return ok();
  }

  if (p === '/api/admin/organizer') {
    const email = String(b.email || '').trim().toLowerCase();
    if (email && (!EMAIL_RE.test(email) || email.length > 200)) return no(400, "That email doesn't look right.");
    state.admin = { ...adminInfo(), email }; save();
    return ok();
  }

  if (p === '/api/admin/password') {
    const next = String(b.password || '');
    if (next.length < 8) return no(400, 'Use at least 8 characters.');
    if (next.length > 200) return no(400, 'That password is too long.');
    const salt = crypto.randomBytes(16).toString('hex');
    state.admin = { ...adminInfo(), salt, hash: hashPw(next, salt) }; save();
    const secure = (req.headers['x-forwarded-proto'] || '').includes('https') ? '; Secure' : '';
    return send(res, 200, adminStatus(req), { 'set-cookie': `santa_admin=${adminCookie()}; HttpOnly; SameSite=Strict; Path=/; Max-Age=604800${secure}` });
  }

  if (p === '/api/admin/mail') {
    const cur = mailCfg();
    const key = String(b.key || '').trim();
    const from = String(b.from || '').trim().slice(0, 200);
    if (key && !/^re_[A-Za-z0-9_]{10,}$/.test(key)) return no(400, 'That doesn\'t look like a Resend API key (it starts with re_).');
    if (from && !/^[^<>]*<[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+>$|^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(from)) return no(400, 'Sender should look like  Secret Santa <santa@yourdomain.com>');
    const next = { key: b.clearKey ? '' : key || cur.key || '', from: from || cur.from || '' };
    state.mail = seal(next); save();
    return ok();
  }

  if (p === '/api/admin/test-email') {
    const to = String(b.to || '').trim();
    if (!EMAIL_RE.test(to)) return send(res, 400, { error: 'Type an email to send the test to.' });
    try { const sent = await mail.sendMail({ to, ...mail.testEmail(state.event.name) }); return send(res, 200, { ok: true, sent }); }
    // Resend explains what's wrong (unverified domain, bad key); pass that on
    catch (e) { return send(res, 502, { error: `Email failed: ${e.message}` }); }
  }
  return send(res, 404, { error: 'not found' });
}

async function handle(req, res) {
  const p = new URL(req.url, 'http://x').pathname;
  if (p === '/healthz') return send(res, 200, 'ok');
  if (!p.startsWith('/api/')) return serveStatic(req, res, p);
  const joinOk = !JOIN_KEY || safeEq(req.headers['x-join-key'] || '', JOIN_KEY);

  if (p === '/api/options' && req.method === 'GET') return joinOk ? send(res, 200, publicOptions()) : send(res, 403, { error: 'link' });
  if (p === '/api/optout' && req.method === 'POST') {
    if (limited('opt:' + ipOf(req), 30, 15 * 60e3)) return send(res, 429, { error: 'Too many tries. Wait a few minutes.' });
    const b = await readBody(req);
    const h = sha(b.t || '');
    const list2 = pendingList();
    const entry = list2.find((x) => x.tokens[h]);
    if (!entry) return send(res, 404, { error: "This link has expired. The switch already happened (check your email), or it was cancelled." });
    const who = entry.tokens[h];
    const joiner = entry.id === MIX ? joinNames(newcomers().map((x) => x.name)) : nameOf(entry.id);
    if (b.peek) return send(res, 200, { joiner, when: fmtWhen(entry.due), done: entry.opted.includes(who), event: state.event.name });
    if (!entry.opted.includes(who)) entry.opted.push(who);
    setPending(list2); save();
    return send(res, 200, { ok: true, joiner, event: state.event.name });
  }
  if (p === '/api/submit' && req.method === 'POST') return joinOk ? submit(req, res) : send(res, 403, { error: 'This page needs the link from the group chat.' });

  if (p === '/api/admin/login' && req.method === 'POST') {
    if (limited('login:' + ipOf(req), 10, 15 * 60e3)) return send(res, 429, { error: 'Too many tries. Wait 15 minutes.' });
    const b = await readBody(req);
    const pw = String(b.password || '');
    const temp = !passwordOk(pw) && tempOk(pw);
    if (!temp && !passwordOk(pw)) return send(res, 401, { error: 'Wrong password.' });
    const secure = (req.headers['x-forwarded-proto'] || '').includes('https') ? '; Secure' : '';
    return send(res, 200, { ok: true, temp }, { 'set-cookie': `santa_admin=${adminCookie()}; HttpOnly; SameSite=Strict; Path=/; Max-Age=604800${secure}` });
  }
  if (p === '/api/admin/forgot' && req.method === 'POST') {
    if (limited('forgot:' + ipOf(req), 3, 60 * 60e3) || limited('forgot', 6, 60 * 60e3)) return send(res, 429, { error: 'Too many resets. Wait an hour, or look up ADMIN_PASSWORD in the .env file on the server.' });
    const to = adminEmail();
    if (!to) return send(res, 400, { error: "No organizer email is set up, so a reset can't be sent. Look up ADMIN_PASSWORD in the .env file on the server." });
    if (!mail.mailConfigured()) return send(res, 400, { error: "Email isn't set up, so a reset can't be sent. Look up ADMIN_PASSWORD in the .env file on the server." });
    const pw = Array.from({ length: 3 }, () => crypto.randomBytes(3).toString('hex')).join('-');
    const salt = crypto.randomBytes(16).toString('hex');
    tempPw = { hash: hashPw(pw, salt), salt, exp: Date.now() + 30 * 60e3 };
    try { await mail.sendMail({ to, ...mail.resetEmail(pw, state.event.name) }); }
    catch (e) { tempPw = null; return send(res, 502, { error: `Couldn't send the email: ${e.message}` }); }
    return send(res, 200, { ok: true, sentTo: maskEmail(to) });
  }
  if (p === '/api/admin/logout' && req.method === 'POST') return send(res, 200, { ok: true }, { 'set-cookie': 'santa_admin=; Path=/; Max-Age=0' });
  if (p.startsWith('/api/admin/')) return admin(req, res, p);
  return send(res, 404, { error: 'not found' });
}

http.createServer((req, res) => {
  handle(req, res).catch((e) => { console.error(e); if (!res.headersSent) send(res, 500, { error: 'Something broke. Try again.' }); });
}).listen(PORT, () => {
  console.log(`Secret Santa on http://localhost:${PORT}  (${state.people.length} people, organizer page at /admin)`);
  if (JOIN_KEY) console.log(`Share this link:  ${PUBLIC_URL || `http://localhost:${PORT}`}/?k=${JOIN_KEY}`);
  if (!mail.mailConfigured()) console.log('No Resend API key yet: emails will NOT be sent. Add one on /admin or in .env.');
  processDue().catch((e) => console.error('switch failed:', e));
});
