'use strict';
// Sends email through Resend (https://resend.com). Any provider with an HTTP API would work the same way.
// The key and sender come from the organizer page (saved encrypted) or from .env (RESEND_API_KEY, MAIL_FROM).
// Without a key nothing is sent. Bodies are only printed when DEV=1, so names never land in server logs.
const env = process.env;
let getConfig = () => ({});
const setConfigSource = (fn) => { getConfig = fn; };
const KEY = () => getConfig().key || env.RESEND_API_KEY || '';
const FROM = () => getConfig().from || env.MAIL_FROM || 'Secret Santa <onboarding@resend.dev>';
const configured = () => !!KEY();

async function sendMail({ to, subject, text, html }) {
  if (!configured()) {
    console.log(`[mail not sent: no Resend API key] to ${to}`);
    if (env.DEV === '1') console.log(subject);
    if (env.DEV === '1') console.log(text + '\n');
    return false;
  }
  const res = await fetch(env.RESEND_API_URL || 'https://api.resend.com/emails', {
    method: 'POST',
    headers: { authorization: `Bearer ${KEY()}`, 'content-type': 'application/json' },
    body: JSON.stringify({ from: FROM(), to: [to], subject, text, html }),
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`Resend answered ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return true;
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const joinNames = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);

// Email version of the website: night sky, string lights, gold foil title, neon script,
// gilded parchment card and a paper-cut tree line with snow. Built from tables and inline
// styles only (no images, no SVG), so it holds together in Gmail, Outlook and Apple Mail.
// Web fonts load in Apple Mail / iOS; elsewhere they fall back to Georgia.
const F = {
  deco: "'Cinzel Decorative',Georgia,'Times New Roman',serif",
  serif: "'Cormorant Garamond',Georgia,'Times New Roman',serif",
  script: "'Great Vibes','Yellowtail','Brush Script MT',cursive",
  neon: "'Yellowtail','Brush Script MT',cursive",
  sans: "'Jost','Helvetica Neue',Arial,sans-serif",
};
const NIGHT = '#0a1428';

// a sagging wire of glowing bulbs, like the site's header
function lights() {
  const colors = ['#ff3b4f', '#ffd34d', '#3ddc84', '#4da3ff', '#ff8a3d', '#e05cff'];
  const n = 13;
  const cells = Array.from({ length: n }, (_, k) => {
    const t = (k + 0.5) / n;
    const sag = Math.round(Math.sin(Math.PI * t) * 16); // lower in the middle
    const c = colors[k % colors.length];
    return `<td align="center" valign="top" style="padding-top:${sag}px">
      <div style="width:6px;height:5px;background:#2f3a33;border-radius:1px;margin:0 auto"></div>
      <div style="width:11px;height:15px;background:${c};border-radius:50% 50% 50% 50% / 60% 60% 42% 42%;margin:0 auto;box-shadow:0 0 6px ${c},0 0 14px ${c}"></div>
    </td>`;
  }).join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;border-top:2px solid #13251b"><tr>${cells}</tr></table>`;
}

// paper-cut pine trees standing in snow, like the village at the bottom of the site
function treeLine() {
  const trees = [[22, 38, '#23406f'], [16, 26, '#172d52'], [28, 50, '#172d52'], [14, 22, '#23406f'], [20, 34, '#0d1a33'],
    [30, 56, '#23406f'], [18, 30, '#0d1a33'], [24, 42, '#172d52'], [14, 24, '#23406f'], [26, 46, '#0d1a33'], [18, 30, '#172d52']];
  const cells = trees.map(([w, h, c], k) => `<td valign="bottom" align="center" style="font-size:0;line-height:0">
      ${k === 5 ? '<div style="color:#ffe07a;font-size:14px;line-height:14px;text-shadow:0 0 8px #ffd34d,0 0 16px #ffb000">★</div>' : ''}
      <div style="width:0;height:0;margin:0 auto;border-left:${Math.round(w*0.55)}px solid transparent;border-right:${Math.round(w*0.55)}px solid transparent;border-bottom:${Math.round(h*0.8)}px solid ${c}"></div>
      <div style="width:4px;height:5px;margin:0 auto;background:#0a1428"></div>
    </td>`).join('');
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;margin-top:26px"><tr>${cells}</tr></table>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px"><tr><td style="height:16px;background:#e6eef9;border-radius:50% 50% 0 0 / 100% 100% 0 0;font-size:0;line-height:0">&nbsp;</td></tr></table>`;
}

// <b>…</b> in our own sentences becomes bold (everything else is escaped)
const bold = (s) => esc(s).replace(/&lt;b&gt;/g, '<b>').replace(/&lt;\/b&gt;/g, '</b>');
const plain = (s) => String(s).replace(/<\/?b>/g, '');
const para = (l) => `<p style="margin:0 0 14px;font-family:${F.serif};font-size:19px;line-height:1.5;color:#2a1a10">${bold(l)}</p>`;

function card({ title = 'Secret Santa', eyebrow, neon, lines, big, bigLabel = 'your person', button, after, note, url, secret = true }) {
  const text = [eyebrow, '', ...lines.map(plain), big ? `\n>>> ${big} <<<\n` : '', button ? `\n${button.label}: ${button.href}\n` : '', ...(after || []).map(plain), note ? `\n${note}` : '', url ? `\n${url}` : '', secret ? '\nShh. Keep it secret.' : ''].join('\n');
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light only">
<link href="https://fonts.googleapis.com/css2?family=Cinzel+Decorative:wght@700&family=Cormorant+Garamond:ital,wght@0,500;0,600;1,500&family=Jost:wght@400;500&family=Yellowtail&family=Great+Vibes&display=swap" rel="stylesheet">
</head><body style="margin:0;padding:0;background:${NIGHT}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${NIGHT}" style="background:${NIGHT};background-image:linear-gradient(180deg,#0a1428 0%,#16294d 75%,#2b2a55 100%)"><tr><td align="center" style="padding:0 12px">

  ${lights()}

  <div style="padding:30px 0 4px;font-family:${F.deco};font-size:40px;line-height:1.05;font-weight:700;color:#e9c766;letter-spacing:1px;text-shadow:0 2px 0 #5a3d0c,0 0 18px rgba(246,226,122,.35)">${esc(title)}</div>
  <div style="padding:0 0 26px;font-family:${F.neon};font-size:30px;line-height:1.2;color:#fff0f3;text-shadow:0 0 4px #fff,0 0 10px #ff4d6d,0 0 22px #ff1f4b,0 0 40px #d6002f">${esc(neon || eyebrow)}</div>

  <!-- gilded card: dark gold line, parchment gap, gold line, parchment, fine inner rule -->
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;border:2px solid #8a6420;border-radius:6px;background:#f7eedb"><tr><td style="padding:4px">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:2px solid #c99a3a;border-radius:4px;background:#f7eedb;background-image:linear-gradient(160deg,#fbf5e8 0%,#efe0c0 100%)"><tr><td style="padding:8px">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #dcc390;border-radius:3px"><tr><td align="center" style="padding:26px 24px 24px">

    <div style="font-family:${F.sans};font-size:12px;letter-spacing:3px;text-transform:uppercase;color:#9b7424">${esc(eyebrow)}</div>
    <div style="font-family:${F.serif};color:#c99a3a;font-size:20px;line-height:1;margin:8px 0 16px">&#10086;</div>

    ${lines.map(para).join('')}

    ${big ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:10px auto 22px"><tr><td style="border:2px solid #c99a3a;border-radius:6px;padding:3px;background:#f7eedb">
      <table role="presentation" cellpadding="0" cellspacing="0" width="100%"><tr><td align="center" bgcolor="#8f1124" style="min-width:180px;padding:14px 22px 18px;border-radius:4px;background:#8f1124;background-image:radial-gradient(circle at 40% 30%,#a3142b,#6e0a1b 75%)">
        <div style="font-family:${F.sans};font-size:11px;letter-spacing:3px;text-transform:uppercase;color:#e9c766">${esc(bigLabel)}</div>
        <div style="font-family:${F.deco};font-size:${big && big.length > 14 ? 22 : 34}px;line-height:1.2;font-weight:700;color:#f3d77a;padding-top:4px;text-shadow:0 1px 0 #3d0510,0 0 10px rgba(246,226,122,.45)">${esc(big)}</div>
      </td></tr></table>
    </td></tr></table>` : ''}

    ${button ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px auto 22px"><tr><td align="center" bgcolor="#8f1124" style="border-radius:999px;background:#8f1124;background-image:linear-gradient(180deg,#b3172f,#7d0d1f);box-shadow:0 0 0 2px #c99a3a">
      <a href="${esc(button.href)}" style="display:inline-block;padding:14px 26px;font-family:${F.sans};font-size:16px;font-weight:600;color:#fff4d6;text-decoration:none">${esc(button.label)}</a></td></tr></table>` : ''}

    ${(after || []).map(para).join('')}

    ${note ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-top:6px"><tr><td style="border-top:1px solid #dcc390;padding-top:14px;font-family:${F.serif};font-size:17px;line-height:1.45;color:#6b5236;text-align:center">
      <span style="font-family:${F.sans};font-size:11px;letter-spacing:3px;text-transform:uppercase;color:#9b7424">The details</span><br>${esc(note)}</td></tr></table>` : ''}

    ${secret ? `<div style="margin-top:18px;font-family:${F.script};font-size:28px;line-height:1.1;color:#a3142b">Shh, keep it secret</div>` : ''}
  </td></tr></table>
  </td></tr></table>
  </td></tr></table>

  ${url ? `<p style="margin:18px 0 0;font-family:${F.sans};font-size:13px"><a href="${esc(url)}" style="color:#e9c766;text-decoration:none">${esc(url.replace(/^https?:\/\//, '').replace(/\/$/, ''))}</a></p>` : ''}

  ${treeLine()}
</td></tr></table></body></html>`;
  return { text, html };
}

// What each email says. kind comes from the draw (see server.js); about = the names it's about.
const TEXT = {
  drawn: () => ({ subject: 'your Secret Santa person', neon: 'names are drawn!',
    lines: ['The names are drawn! Your Secret Santa person is:'], after: ['Nobody else knows who you have, not even the organizer.'] }),
  newcomer: ({ name }) => ({ subject: "welcome in! Here's your Secret Santa person", neon: `welcome, ${name}!`,
    lines: ["You're officially in this year's Secret Santa. Someone in the group is now shopping for you, and your person is:"], after: ['Nobody else knows, not even the organizer.'] }),
  changed: ({ nc }) => ({ subject: 'your NEW Secret Santa person', neon: 'the hat has spoken!',
    lines: [`You said you were down to reroll, so you went in the hat with ${nc}. Your new Secret Santa person is:`], after: ["Your old person is covered, so don't worry about them. Thanks for being a good sport!"] }),
  kept: ({ nc }) => ({ subject: 'your Secret Santa person (same as before!)', neon: 'same person, still yours!',
    lines: [`You went in the hat with ${nc}, and you drew the same person again. You still have:`], after: ['Keep those gift plans going.'] }),
  same: ({ nc, many }) => ({ subject: 'your Secret Santa person (no change)', neon: 'nothing changes for you!',
    lines: [`${nc} ${many ? 'are' : 'is'} joining Secret Santa! You said no to rerolling, so nothing changes for you. You still have:`], after: ['Keep those gift plans going.'] }),
  'late-new': ({ name }) => ({ subject: "you're in! Here's your Secret Santa person", neon: `welcome, ${name}!`,
    lines: ["You joined a little late, so we slotted you into the draw. Your Secret Santa person is:"], after: ['Nobody else knows, not even the organizer.'] }),
  'late-switch': ({ nc, picked }) => ({ subject: 'your NEW Secret Santa person', neon: 'plot twist!',
    lines: [`${nc} just joined Secret Santa! ${picked ? 'You were picked at random to make room for them' : 'You said you were okay with a switch'}, so your new person is:`], after: ["Your old person is covered, so don't worry about them. Thanks for being a good sport!"] }),
  'late-redraw': ({ nc }) => ({ subject: 'your Secret Santa person (names were redrawn)', neon: 'the hat has spoken!',
    lines: [`${nc} just joined Secret Santa, so names were drawn again. Your Secret Santa person is now:`], after: ['It might be the same person as before, or someone new. Thanks for rolling with it!'] }),
  'late-same': ({ nc }) => ({ subject: 'your Secret Santa person (no change)', neon: 'nothing changes for you!',
    lines: [`${nc} just joined Secret Santa! Nothing changes for you. You still have:`], after: ['Keep those gift plans going.'] }),
  'drop-switch': ({ nc }) => ({ subject: 'your NEW Secret Santa person', neon: 'plot twist!',
    lines: [`${nc} had to drop out of Secret Santa, so your person changed. Your new person is:`], after: ['Sorry for the switch, and thanks for rolling with it!'] }),
  'drop-same': ({ nc }) => ({ subject: 'your Secret Santa person (no change)', neon: 'nothing changes for you!',
    lines: [`${nc} had to drop out of Secret Santa. Nothing changes for you. You still have:`], after: ['Keep those gift plans going.'] }),
};

function santaEmail({ name, recipient, kind, about = [], picked, resent, event, note, url, rules }) {
  const t = (TEXT[kind] || TEXT.drawn)({ name, nc: joinNames(about), many: about.length > 1, picked });
  return {
    subject: resent ? `🎅 ${name}, here's your Secret Santa person again` : `🎅 ${name}, ${t.subject}`,
    ...card({ title: event, eyebrow: `Hey ${name}`, neon: t.neon, lines: t.lines, big: recipient, note, url,
      after: [...(t.after || []), ...(rules ? ["Heads up: the organizer set a few \"can't draw\" rules this year (like for people who don't know each other yet), and the draw followed them."] : [])] }),
  };
}

function welcomeEmail({ name, mode, isNew, newcomers, event }) {
  const next = mode === 'fresh'
    ? "Once everyone's in, names get drawn and you'll get one more email with your Secret Santa person."
    : isNew
      ? "Once everyone's answered, you'll get another email with your Secret Santa person."
      : `Once everyone's answered, ${joinNames(newcomers)} gets mixed in and you'll get one more email with your person (if you said no to rerolling, it's the same one).`;
  return { subject: `🎄 Got it, ${name}! You're on the list`, ...card({
    title: event, eyebrow: `Thanks, ${name}`, neon: "you're on the list!", lines: ['This email just checks your address works.', next],
  }) };
}

const testEmail = (event) => ({ subject: `🎄 ${event || 'Secret Santa'} test email`, ...card({ title: event, eyebrow: 'Test email', neon: 'it works!', lines: ['If you can read this, Secret Santa emails are working.'] }) });

const resetEmail = (pw, event) => ({ subject: `🔑 ${event || 'Secret Santa'} organizer password reset`, ...card({
  title: event, eyebrow: 'Password reset', neon: 'locked out? no problem!',
  lines: ['Someone asked to reset the organizer password. Log in on the organizer page with this temporary password:'],
  big: pw, bigLabel: 'temporary password',
  after: ["It works once and expires in 30 minutes. After you log in, you'll be asked to pick a new password.", "If this wasn't you, ignore this email. Your current password still works."],
}) });

// Heads-up before a late joiner is slotted in: a chance to opt out if you already bought your gift.
function noticeEmail({ name, joiner, mix, when, late, optOutUrl, event, url }) {
  if (mix) return { subject: `🎁 ${name}, still okay to reroll? (${joiner} is joining)`, ...card({
    title: event, eyebrow: `Hey ${name}`, neon: 'heads up!',
    lines: [`You said you're okay to reroll when ${joiner} joins Secret Santa. The hat gets shaken on <b>${when}</b>.`,
      "<b>Bought your gift since then?</b> Press the button and you'll keep your person."],
    button: { label: 'I already bought my gift, keep my person', href: optOutUrl },
    after: ["Still happy to reroll? You don't need to do anything.", `After ${when}, everyone gets an email saying who they have. Nobody sees who pressed the button, not even the organizer.`], url,
  }) };
  const what = late === 'redraw'
    ? 'names will be drawn again, so you could get a new person'
    : 'one person in the group will be switched to buy for them instead, and it could be you';
  return { subject: `🎁 ${name}, ${joiner} is joining Secret Santa: already bought your gift?`, ...card({
    title: event, eyebrow: `Hey ${name}`, neon: 'heads up!',
    lines: [`${joiner} is joining Secret Santa! To fit them in, ${what}.`,
      `<b>Already bought your gift (or part of it)?</b> Press the button before <b>${when}</b> and you'll keep your person, no matter what.`],
    button: { label: 'I already bought my gift, keep my person', href: optOutUrl },
    after: ["Haven't bought anything yet? You don't need to do anything.", `After ${when}, everyone gets an email saying who they have. Nobody sees who pressed the button, not even the organizer.`],
    url,
  }) };
}

function waitEmail({ name, when, event, note }) {
  return { subject: `🎄 Got it, ${name}! Your person comes ${when}`, ...card({
    title: event, eyebrow: `Thanks, ${name}`, neon: "you're almost in!",
    lines: ["Names were already drawn, so everyone's getting a day's notice before someone switches to you (in case they already bought their gift).",
      `You'll get your Secret Santa person by email on <b>${when}</b>.`], note,
  }) };
}

// To the organizer, so they can tell the group what's happening.
function organizerEmail({ kind, joiner, when, reason, event }) {
  const t = {
    notice: { s: `${joiner} is joining. The switch happens ${when}`, neon: 'someone new!', lines: [
      `${joiner} just signed up after names were drawn. Everyone got an email with a button to keep their person if they already bought a gift.`,
      `On <b>${when}</b> the switch happens and everyone gets an email with who they have.`,
      "<b>It's a good idea to tell the group chat</b>, so nobody misses the email. Something like: \"Heads up, someone new joined Secret Santa! Check your email, and if you already bought your gift, press the button so you keep your person.\""] },
    'mix-notice': { s: `The mix-in happens ${when}`, neon: 'almost there!', lines: [
      'Everyone who said yes to rerolling got an email with a button to keep their person, in case they bought their gift since answering.',
      `On <b>${when}</b> the hat gets shaken and everyone gets an email with who they have.`,
      "<b>It's a good idea to tell the group chat</b> to check their email."] },
    done: { s: `${joiner} is in`, neon: 'all slotted in!', lines: [`${joiner} is in, and everyone got an email with who they have now.`, 'You might want to tell the group chat to check their email (and spam folder).'] },
    failed: { s: `${joiner} couldn't be slotted in`, neon: 'needs a hand', lines: [`${joiner} couldn't be slotted in: ${reason}`, 'Nothing changed for anyone. On the organizer page you can remove a "can\'t draw" rule and press Try again, or remove them.'] },
  }[kind];
  return { subject: `🎅 ${t.s}`, ...card({ title: event, eyebrow: 'For the organizer', neon: t.neon, lines: t.lines, secret: false }) };
}

module.exports = { noticeEmail, waitEmail, organizerEmail,  sendMail, santaEmail, welcomeEmail, testEmail, resetEmail, mailConfigured: configured, mailFrom: FROM, setConfigSource };
