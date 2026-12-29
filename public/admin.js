(() => {
  const $ = (id) => document.getElementById(id);
  const api = async (path, body) => {
    const res = await fetch(path, body === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const out = await res.json().catch(() => ({}));
    if (res.status === 401 && out.error === 'login') { showLogin(); throw new Error(''); }
    if (!res.ok) { if (out.people) render(out); throw new Error(out.error || 'Something went wrong.'); }
    return out;
  };
  const when = (iso) => new Date(iso).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let toastT;
  const toast = (t) => { $('toast').textContent = t; $('toast').classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => $('toast').classList.remove('show'), 2600); };
  const error = (t) => { $('err').textContent = t; $('err').classList.toggle('show', !!t); if (t) $('err').scrollIntoView({ block: 'center', behavior: 'smooth' }); };

  // ---- pages: one per concern, switched by the address (#home, #people, …) ----
  const PAGES = ['home', 'people', 'settings', 'email', 'account'];
  function showPage() {
    const want = location.hash.slice(1);
    const name = PAGES.includes(want) ? want : 'home';
    for (const el of document.querySelectorAll('.page')) el.classList.toggle('hidden', el.dataset.page !== name);
    for (const a of document.querySelectorAll('.tabs a')) a.toggleAttribute('aria-current', a.dataset.tab === name);
    error('');
  }
  addEventListener('hashchange', () => { showPage(); scrollTo({ top: 0 }); });
  showPage();

  function showLogin() { $('dash').classList.add('hidden'); $('loginCard').classList.remove('hidden'); $('pw').focus(); }

  let S = null;
  let poll = null;
  let tzSent = false;
  function render(s) {
    S = s;
    // emails say times like "Friday, Dec 20, 6:00 PM MST": tell the server our time zone
    if (!tzSent) { tzSent = true; try { api('/api/admin/tz', { tz: Intl.DateTimeFormat().resolvedOptions().timeZone }).catch(() => {}); } catch {} }
    const existing = s.event.mode === 'existing';
    const open = !existing && s.event.join === 'open';
    $('loginCard').classList.add('hidden');
    $('dash').classList.remove('hidden');
    $('eventName').textContent = s.event.name;
    document.title = `${s.event.name} · Organizer`;
    if (document.activeElement !== $('shareLink')) $('shareLink').value = s.shareLink;

    // switches waiting on their heads-up email
    const pend = s.pending || [];
    const mixWaiting = pend.some((x) => x.id === '__mix');
    const pendIds = new Set(pend.map((x) => x.id));
    const done = s.people.filter((p) => p.answered).length;
    const lateWaiting = s.people.filter((p) => p.late && !p.answered).map((p) => p.name);
    $('summary').textContent = s.drawDone
      ? `Names are out! Everyone was emailed on ${when(s.drawAt)}.${pend.length ? ` ${pend.filter((x) => x.id !== '__mix').map((x) => x.name).join(', ')} will be slotted in after the heads-up (see below).` : ''}${lateWaiting.length ? ` Waiting on ${lateWaiting.join(', ')} to add an email, then they're slotted in.` : ''}`
      : mixWaiting ? `Everyone's in! The mix-in happens ${when(pend.find((x) => x.id === '__mix').due)}, after the heads-up.`
      : !s.people.length ? 'Start by adding everyone who is playing.'
        : `${done} of ${s.people.length} have answered.${s.waitingOn.length ? ` Still waiting on ${s.waitingOn.join(', ')}.` : ' Everyone is in!'}`;
    $('sending').classList.toggle('hidden', !s.busy);
    clearTimeout(poll);
    if (s.busy) poll = setTimeout(refresh, 2500);

    // Home: what to do next, as a checklist that links to the right page
    const steps = s.drawDone ? [
      [true, 'Names are drawn and everyone was emailed.', ''],
      [!s.people.some((p) => p.emailError), s.people.some((p) => p.emailError) ? 'Some emails failed. Fix the address and press Resend.' : 'All emails went out.', 'people'],
      [true, "Someone lost their email? Find them in People and press Resend.", 'people'],
    ] : [
      open
        ? [s.people.length >= 3, `People sign themselves up with the link (${s.people.length} so far)`, 'people']
        : [s.people.length >= 3, s.people.length ? `Add everyone who's playing (${s.people.length} so far)` : "Add everyone who's playing", 'people'],
      [s.mailReady, s.mailReady ? 'Email is set up' : 'Set up email, so people get their person', 'email'],
      [s.event.note !== '' || s.event.name !== 'Secret Santa', 'Optional: name it and add details (date, budget)', 'settings'],
      [s.anyAnswered, 'Share the link below in your group chat', ''],
      [s.people.length > 0 && !s.waitingOn.length, s.people.length ? `Wait for everyone to answer (${done} of ${s.people.length})` : 'Wait for everyone to answer', 'people'],
      [false, existing ? 'Press "Mix in & email everyone"' : 'Press "Draw names & email everyone"', ''],
    ];
    $('steps').innerHTML = steps.map(([ok, text, go]) => `<li class="${ok ? 'done' : ''}"><span class="tick" aria-hidden="true">${ok ? '✓' : ''}</span><span>${esc(text)}</span>${go ? `<a class="btn ghost" href="#${go}">Open ${go}</a>` : ''}</li>`).join('');
    $('peopleLede').textContent = open && !s.drawDone
      ? "People add themselves with the link, and show up here as they sign up. You can still add names yourself, fix emails, or remove people."
      : s.drawDone
      ? 'Fix an email and press Resend if someone lost theirs. Rename or remove people here too.'
      : 'Everyone on this list shows up on the form. Fix typos in emails any time, or press "Reset answer" so someone can fill in the form again.';

    $('people').innerHTML = s.people.map((p) => {
      const chips = [
        p.newcomer ? '<span class="chip new">new</span>' : '',
        p.late ? '<span class="chip new">joined late</span>' : '',
        pendIds.has(p.id) ? `<span class="chip">⏳ slotted in ${when((pend.find((x) => x.id === p.id) || {}).due)}</span>` : '',
        p.answered ? '<span class="chip ok">✓ answered</span>' : '<span class="chip">waiting</span>',
        p.emailedAt ? `<span class="chip ok">✉ sent ${when(p.emailedAt)}</span>` : '',
        p.emailError ? `<span class="chip err" title="${esc(p.emailError)}">✉ failed</span>` : '',
      ].join('');
      const acts = [
        s.drawDone && p.inChain ? `<button class="btn ghost" data-act="resend" data-id="${p.id}">Resend</button>` : '',
        !s.drawDone && p.answered ? `<button class="btn ghost" data-act="reset" data-id="${p.id}" title="Clear their answer so they can fill it in again">Reset answer</button>` : '',
        `<button class="btn ghost" data-act="rename" data-id="${p.id}">Rename</button>`,
        `<button class="btn ghost" data-act="remove" data-id="${p.id}">Remove</button>`,
      ].join('');
      // You can type someone's email yourself unless only they can answer (they have to say who they got)
      const canEdit = p.answered || (s.drawDone ? p.late : !existing || p.newcomer);
      return `<li class="person">
        <div class="who">${esc(p.name)} ${chips}</div>
        <div class="acts">${acts}</div>
        ${canEdit ? `<form class="meta" data-id="${p.id}">
          <input type="email" value="${esc(p.email)}" placeholder="${p.answered ? 'email' : 'or type their email here'}" aria-label="Email for ${esc(p.name)}">
          <button class="btn ghost">Save email</button>
        </form>` : `<p class="meta muted">Only ${esc(p.name)} can answer, because only they know who they got.</p>`}
      </li>`;
    }).join('');

    const lateOff = s.drawDone && s.event.late === 'off';
    $('addForm').classList.toggle('hidden', lateOff);
    $('lateOff').classList.toggle('hidden', !lateOff);
    $('addTitle').textContent = s.drawDone ? 'Add someone who joined late' : 'Add people';
    $('addKind').classList.toggle('hidden', !existing || s.drawDone);
    const how = { volunteer: 'one person who said yes to switching now gets them (or someone random, if nobody did)', random: 'one random person now gets them', redraw: 'names are drawn again for everyone' }[s.event.late];
    $('addHint').textContent = s.drawDone
      ? `They'll show up on the form. Once they (or you) add their email, ${s.notice ? `everyone gets a ${s.notice}-hour heads-up with a "keep my person" button. Then ` : ''}${how}. Everyone gets an update email.`
      : existing ? '"New this year" people pick "Nobody" on the form and get mixed in. Everyone else says who they already have.' : '';

    $('waitPanel').classList.toggle('hidden', !pend.length);
    $('waits').innerHTML = pend.map((x) => {
      const who = x.id === '__mix' ? 'The mix-in' : `${esc(x.name)} joining`;
      return `<li><span>${x.failed
        ? `<b>${who}</b> couldn't happen: the "can't draw" rules or the "keep my person" answers left no way to fit them in. Remove a rule in Settings, or remove them on People, then try again.`
        : `<b>${who}</b> happens <b>${when(x.due)}</b>. Everyone who could switch got an email with a "keep my person" button.`}</span>
        <button class="btn ghost" type="button" data-now="${x.id}">${x.failed ? 'Try again' : 'Do it now'}</button></li>`;
    }).join('');
    const firstNew = pend.find((x) => x.id !== '__mix');
    $('chatMsg').value = pend.length ? `Heads up! ${firstNew ? firstNew.name + ' is joining' : 'New people are joining'} Secret Santa. Check your email (and spam). If you already bought your gift, press the button in it to keep your person.` : '';

    $('drawPanel').classList.toggle('hidden', s.drawDone || mixWaiting);
    $('drawTitle').textContent = existing ? 'Mix in & send emails' : 'Draw names & send emails';
    const warn = existing && s.notice > 0;
    $('drawBtn').textContent = warn ? 'Send the heads-up' : existing ? 'Mix in & email everyone' : 'Draw names & email everyone';
    $('drawBtn').disabled = !s.canDraw || s.busy;
    $('drawText').textContent = s.drawProblem || (existing
      ? (warn
        ? `Everyone's in. First, everyone who said yes to rerolling gets an email with a "keep my person" button, in case they've bought their gift since. ${s.notice} hours later, they go in a hat with the new people and everyone is emailed their person.`
        : 'Everyone\'s in. This puts everyone who said yes in a hat with the new people, redraws them, then emails everyone their person.')
      : 'Everyone\'s in. This draws names (nobody gets themselves) and emails everyone their person.');

    if (!document.querySelector('[data-page=settings]').contains(document.activeElement)) {
      $('evName').value = s.event.name;
      $('evNote').value = s.event.note;
      for (const r of document.querySelectorAll('input[name=mode]')) { r.checked = r.value === s.event.mode; r.disabled = s.anyAnswered || s.drawDone; }
      for (const r of document.querySelectorAll('input[name=late]')) r.checked = r.value === s.event.late;
      for (const r of document.querySelectorAll('input[name=notice]')) r.checked = Number(r.value) === s.notice;
      for (const r of document.querySelectorAll('input[name=join]')) r.checked = r.value === (s.event.join || 'list');
      $('joinBlock').classList.toggle('hidden', existing);
      $('volLabel').textContent = existing ? 'Yes, switch someone who said yes to rerolling' : 'Yes, switch someone who offered';
      const opts = '<option value="">Pick someone…</option>' + s.people.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('');
      $('ruleA').innerHTML = opts; $('ruleB').innerHTML = opts;
      $('modeLock').textContent = s.anyAnswered || s.drawDone ? 'This is locked once people have answered. "Start over" on the Account page unlocks it.' : '';
    }
    if (!document.querySelector('[data-page=account]').contains(document.activeElement)) $('orgEmail').value = s.adminEmail;
    $('pwHint').textContent = s.ownPassword ? 'At least 8 characters.' : 'At least 8 characters. Until you change it here, the password is ADMIN_PASSWORD from the .env file.';
    const nm = (id) => (s.people.find((p) => p.id === id) || {}).name || '?';
    const rl = s.event.rules || [];
    $('rules').innerHTML = rl.length
      ? rl.map(([a, b], k) => `<li><span><b>${esc(nm(a))}</b> and <b>${esc(nm(b))}</b> won't draw each other</span><button class="btn ghost" type="button" data-rule="${k}">Remove</button></li>`).join('')
      : '<li class="muted">No rules. Anyone can draw anyone.</li>';
    $('mailText').textContent = s.mailReady
      ? `✓ Emails are on. They come from ${s.mailFrom}${s.mailFromEnv ? ' (set in the server\'s .env file)' : ''}.`
      : '⚠ Emails are off until you add a Resend API key. The form still works, but nobody gets emailed.';
    $('mailText').className = s.mailReady ? 'ok-text' : 'warn-text';
    $('mailHow').open = !s.mailReady && !$('mailHow').dataset.touched;
    if (!$('mailForm').contains(document.activeElement)) {
      $('mailKey').placeholder = s.mailKeyHint ? `saved key ${s.mailKeyHint} (type a new one to replace it)` : 're_…';
      $('mailFrom').value = s.mailFrom;
    }
    $('clearKey').classList.toggle('hidden', !s.mailKeyHint || s.mailFromEnv);
  }

  async function refresh() { try { render(await api('/api/admin/status')); } catch (e) { if (e.message) error(e.message); } }
  async function act(path, body, msg) {
    error('');
    try { render(await api(path, body)); if (msg) toast(msg); return true; } catch (e) { if (e.message) error(e.message); return false; }
  }
  const nameOf = (id) => (S.people.find((p) => p.id === id) || {}).name;

  $('loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const r = await api('/api/admin/login', { password: $('pw').value });
      $('pw').value = ''; $('loginErr').classList.remove('show'); $('loginOk').classList.add('hidden');
      await refresh();
      if (r.temp) { $('tempNote').classList.remove('hidden'); location.hash = '#account'; $('newPw').focus(); }
    }
    catch (err) { $('loginErr').textContent = err.message; $('loginErr').classList.add('show'); }
  });

  $('people').addEventListener('submit', (e) => {
    e.preventDefault();
    const id = e.target.dataset.id;
    act('/api/admin/email', { id, email: e.target.querySelector('input').value.trim() }, `Saved ${nameOf(id)}'s email`);
  });

  $('people').addEventListener('click', async (e) => {
    const b = e.target.closest('button[data-act]');
    if (!b) return;
    const { act: what, id } = b.dataset;
    const name = nameOf(id);
    if (what === 'rename') {
      const n = prompt(`New name for ${name}:`, name);
      if (n && n.trim() !== name) act('/api/admin/rename', { id, name: n.trim() }, 'Renamed');
      return;
    }
    if (what === 'reset' && !confirm(`Clear ${name}'s answer so they can fill the form in again?`)) return;
    if (what === 'remove') {
      const p = S.people.find((x) => x.id === id);
      const q = S.drawDone && p.inChain
        ? `Remove ${name}? Whoever had ${name} gets a new person, and everyone gets an update email.`
        : `Remove ${name} from the list?`;
      if (!confirm(q)) return;
    }
    b.disabled = true;
    const msgs = { resend: `Sent ${name}'s email again`, reset: `${name} can fill it in again`, remove: `Removed ${name}` };
    if (!(await act(`/api/admin/${what}`, { id }, msgs[what]))) b.disabled = false;
  });

  $('addForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (await act('/api/admin/add', { names: $('addNames').value, newcomer: $('addKind').value === 'new' }, 'Added')) $('addNames').value = '';
  });

  $('drawBtn').addEventListener('click', async () => {
    const warn = S.event.mode === 'existing' && S.notice > 0;
    if (!confirm(warn ? `Send the heads-up now? The mix-in happens ${S.notice} hours later.` : `${$('drawBtn').textContent} now? This can only be done once.`)) return;
    const b = $('drawBtn'); b.disabled = true; b.textContent = 'Sending…';
    await act('/api/admin/draw', {}, warn ? 'Heads-up sent!' : 'Done! Everyone has been emailed.');
  });
  $('waits').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-now]'); if (!b) return;
    if (b.textContent === 'Do it now' && !confirm('Skip the rest of the wait and switch now? Anyone who hasn\'t pressed "keep my person" yet could be switched.')) return;
    act('/api/admin/now', { id: b.dataset.now }, 'Done! Everyone has been emailed.');
  });
  $('copyMsg').addEventListener('click', () => { navigator.clipboard.writeText($('chatMsg').value).then(() => { $('copyMsg').textContent = 'Copied!'; setTimeout(() => { $('copyMsg').textContent = 'Copy message'; }, 1500); }); });

  $('eventForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const m = document.querySelector('input[name=mode]:checked');
    const l = document.querySelector('input[name=late]:checked');
    const jn = document.querySelector('input[name=join]:checked');
    const nt = document.querySelector('input[name=notice]:checked');
    act('/api/admin/event', { name: $('evName').value, note: $('evNote').value, mode: m ? m.value : S.event.mode, late: l ? l.value : S.event.late, join: jn ? jn.value : 'list', notice: nt ? Number(nt.value) : S.notice }, 'Settings saved');
  });

  // switching to "already drawn" hides the sign-up question right away
  $('modeSet').addEventListener('change', () => { const m = document.querySelector('input[name=mode]:checked'); $('joinBlock').classList.toggle('hidden', m && m.value === 'existing'); });

  $('ruleForm').addEventListener('submit', (e) => { e.preventDefault(); act('/api/admin/rules', { a: $('ruleA').value, b: $('ruleB').value }, 'Rule added'); });
  $('rules').addEventListener('click', (e) => { const b = e.target.closest('button[data-rule]'); if (b) act('/api/admin/rules', { remove: Number(b.dataset.rule) }, 'Rule removed'); });

  // show / hide password
  document.addEventListener('click', (e) => {
    const b = e.target.closest('.eye'); if (!b) return;
    const input = b.parentElement.querySelector('input');
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    b.classList.toggle('on', show);
    b.setAttribute('aria-label', show ? 'Hide password' : 'Show password'); b.title = b.getAttribute('aria-label');
  });

  $('forgot').addEventListener('click', async () => {
    $('loginErr').classList.remove('show'); $('loginOk').classList.add('hidden');
    try {
      const r = await api('/api/admin/forgot', {});
      $('loginOk').textContent = `We emailed a temporary password to ${r.sentTo}. It works once, for 30 minutes. Type it in above.`;
      $('loginOk').classList.remove('hidden'); $('pw').focus();
    } catch (err) { if (err.message) { $('loginErr').textContent = err.message; $('loginErr').classList.add('show'); } }
  });

  $('orgForm').addEventListener('submit', (e) => { e.preventDefault(); act('/api/admin/organizer', { email: $('orgEmail').value.trim() }, 'Saved your email'); });
  $('pwForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (await act('/api/admin/password', { password: $('newPw').value }, 'Password changed')) { $('newPw').value = ''; $('tempNote').classList.add('hidden'); }
  });

  $('mailHow').addEventListener('toggle', () => { $('mailHow').dataset.touched = '1'; });
  $('mailForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (await act('/api/admin/mail', { key: $('mailKey').value.trim(), from: $('mailFrom').value.trim() }, 'Email settings saved')) $('mailKey').value = '';
  });
  $('clearKey').addEventListener('click', () => {
    if (confirm('Remove the saved Resend key? Emails stop until you add one again.')) act('/api/admin/mail', { clearKey: true, from: $('mailFrom').value.trim() }, 'Key removed');
  });

  $('copyLink').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText($('shareLink').value); toast('Link copied'); }
    catch { $('shareLink').select(); }
  });

  $('testForm').addEventListener('submit', async (e) => {
    e.preventDefault(); error('');
    try { const r = await api('/api/admin/test-email', { to: $('testTo').value.trim() }); toast(r.sent ? 'Test email sent. Check your inbox (and spam).' : 'Not sent: add a Resend API key first'); }
    catch (err) { if (err.message) error(err.message); }
  });

  $('newRound').addEventListener('click', () => {
    if (!confirm('Start a new Secret Santa? This keeps the names but clears every answer, email and the draw. It can\'t be undone.')) return;
    act('/api/admin/new-round', {}, 'Fresh start! Share the link when you\'re ready.');
  });

  $('logout').addEventListener('click', async () => { await fetch('/api/admin/logout', { method: 'POST' }); location.hash = ''; showLogin(); });
  refresh();
})();
