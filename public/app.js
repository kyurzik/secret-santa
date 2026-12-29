(() => {
  const $ = (id) => document.getElementById(id);
  const params = new URLSearchParams(location.search);
  if (params.get('k')) { localStorage.setItem('santaKey', params.get('k')); history.replaceState(null, '', location.pathname); }
  const key = localStorage.getItem('santaKey') || '';
  const api = (path, opts = {}) => fetch(path, { ...opts, headers: { 'content-type': 'application/json', 'x-join-key': key, ...(opts.headers || {}) } });
  const joinNames = (a) => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);

  let data = null;
  let flow = 'fresh'; // fresh | existing | late
  const show = (id) => ['formCard', 'reviewCard', 'doneCard', 'msgCard'].forEach((c) => $(c).classList.toggle('hidden', c !== id));
  const message = (text) => { $('msgText').textContent = text; show('msgCard'); };
  const error = (text) => { $('err').textContent = text; $('err').classList.toggle('show', !!text); if (text) $('err').scrollIntoView({ block: 'center', behavior: 'smooth' }); };
  const opt = (value, label, disabled) => { const o = document.createElement('option'); o.value = value; o.textContent = label; o.disabled = !!disabled; return o; };

  // Illuminated first letter (calligraphy) in a red box that spans exactly the lines of the paragraph
  function dropCap() {
    const p = $('intro'); const text = p.textContent;
    const cap = document.createElement('span'); cap.className = 'dropcap'; cap.setAttribute('aria-hidden', 'true');
    cap.innerHTML = '<span></span>'; cap.firstChild.textContent = text[0];
    const rest = document.createTextNode(text.slice(1));
    p.textContent = ''; p.append(cap, rest);
    p.setAttribute('aria-label', text);
    const fit = () => {
      const lh = parseFloat(getComputedStyle(p).lineHeight);
      const range = document.createRange(); range.selectNodeContents(rest);
      for (let k = 2; k <= 3; k++) {
        const size = Math.round(k * lh - 8);
        cap.style.height = cap.style.width = size + 'px';
        cap.style.fontSize = Math.round(size * 0.68) + 'px';
        const lines = new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
        if (lines <= k) break;
      }
    };
    fit();
    document.fonts.ready.then(fit);
    addEventListener('resize', fit);
  }

  // Words for each kind of round
  function words() {
    const nc = joinNames(data.newcomers);
    const late = joinNames(data.late);
    if (flow === 'late') return {
      neon: late ? `welcome, ${late}!` : 'welcome, everyone!',
      intro: openJoin
        ? "Names are already drawn, but you can still jump in! Add your name and email, and you'll be slotted into the draw right away. Your person comes by email."
        : "Names are already drawn, but you can still jump in! Pick your name and add your email, and you'll be slotted into the draw right away. Your person comes by email.",
    };
    if (flow === 'existing') return {
      neon: nc ? `welcome, ${nc}!` : 'welcome, everyone!',
      intro: `${nc || 'Someone new'} ${data.newcomers.length > 1 ? 'are' : 'is'} joining Secret Santa! Fill this in once so we can slide them into the draw. It only takes a minute, and nobody sees your answers.`,
      legend: 'Down to reroll?', yes: "Yes, I'm down",
      blurb: `Rerolling means going back in the hat. Everyone who says yes gets drawn again along with ${nc || 'the new people'}, so you might get someone new (or the same person again). Saying no is totally fine, especially if you've already bought a gift, part of one, or have a great idea. You'll just keep your person.${data.event.notice ? ` If you say yes, you'll still get an email before the hat gets shaken, with a button to change your mind.` : ''}`,
    };
    return {
      neon: 'welcome, everyone!',
      intro: openJoin
        ? "It's Secret Santa time! Add your name and email. Once everyone's in, names get drawn and you'll get your person by email. Nobody sees who has whom, not even the organizer."
        : "It's Secret Santa time! Pick your name and add your email. Once everyone's in, names get drawn and you'll get your person by email. Nobody sees who has whom, not even the organizer.",
      legend: 'Okay with a switch if someone joins late?', yes: 'Sure, switch me',
      blurb: `Sometimes someone joins after names are drawn. If you say yes, you might be switched to buy for them instead.${data.event.notice ? ` You'll always get an email ${data.event.notice} hours before, with a button to keep your person if you've already bought your gift.` : ''} Say no if you'd rather keep whoever you draw, no matter what.`,
    };
  }

  async function load() {
    const res = await api('/api/options').catch(() => null);
    if (!res) return message("Can't reach the North Pole right now. Try again in a minute.");
    if (res.status === 403) return message("Hmm, this page needs the link from the group chat. Open that link and you'll be all set.");
    data = await res.json();
    flow = data.drawDone ? 'late' : data.event.mode;
    openJoin = data.event.join === 'open' && (!data.drawDone || data.event.late !== 'off');
    const w = words();
    document.title = data.event.name;
    $('eventName').textContent = data.event.name;
    $('neon').textContent = w.neon;
    $('intro').textContent = w.intro;
    if (w.legend) { $('rerollLegend').textContent = w.legend; $('yesLabel').textContent = w.yes; $('blurb').textContent = w.blurb; }
    if (data.event.note) { $('details').textContent = data.event.note; $('details').classList.remove('hidden'); }
    dropCap();
    // open sign-up: people type their own name instead of picking it
    if (openJoin) {
      $('name').classList.add('hidden'); $('name').required = false;
      $('nameText').classList.remove('hidden'); $('nameText').required = true;
      onName();
      return;
    }
    if (data.drawDone && !data.people.length) {
      return message('The names are out! Check your email (and spam folder) for your Secret Santa person. If it never showed up, ask the organizer to resend it.');
    }
    if (data.nobodyYet) return message("The organizer hasn't added anyone yet. Check back soon!");
    if (!data.people.length) return message("Everyone's answered! Hang tight, your Secret Santa email is on its way soon.");
    for (const p of data.people) $('name').append(opt(p.id, p.newcomer ? `${p.name}  (new this year)` : p.name));
    onName();
  }

  let openJoin = false;
  const me = () => (openJoin
    ? ($('nameText').value.trim() ? { id: null, name: $('nameText').value.trim().replace(/\s+/g, ' '), newcomer: false, late: data.drawDone } : null)
    : data.people.find((p) => p.id === $('name').value));
  const asksRecipient = (p) => flow === 'existing' && p && !p.newcomer;
  const asksSwitch = (p) => flow !== 'late' && !(p && p.newcomer) && (flow === 'existing' || data.event.late === 'volunteer');

  function onName() {
    error('');
    const p = me();
    const r = $('recipient');
    r.innerHTML = '';
    $('recipientField').classList.toggle('hidden', flow !== 'existing');
    $('rerollSet').classList.toggle('hidden', !asksSwitch(p));
    if (flow !== 'existing') return;
    if (!p) { r.append(opt('', 'Pick your name first')); r.disabled = true; return; }
    if (p.newcomer) {
      r.append(opt('nobody', "Nobody — I'm new this year"));
      r.disabled = true;
      $('recipientHint').textContent = "You'll get your person by email once everyone's answered.";
      return;
    }
    r.disabled = false;
    $('recipientHint').textContent = 'Only you will ever see this. Not even the organizer.';
    r.append(opt('', 'Choose who you got…'));
    const choices = data.available.filter((x) => x.id !== p.id);
    for (const x of choices) r.append(opt(x.id, x.name));
    if (!choices.length) r.append(opt('', 'Everyone is taken. Tell the organizer.', true));
  }

  let pending = null;
  function review(e) {
    e.preventDefault();
    error('');
    const p = me();
    const pick = (document.querySelector('input[name=reroll]:checked') || {}).value;
    const r = $('recipient');
    const body = openJoin ? { name: p && p.name, email: $('email').value.trim() } : { id: $('name').value, email: $('email').value.trim() };
    if (!p) return error(openJoin ? 'Type your name.' : 'Pick who you are.');
    if (asksRecipient(p)) { body.recipient = r.value; if (!body.recipient) return error('Pick who you got.'); }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(body.email)) return error("That email doesn't look right.");
    if (asksSwitch(p)) { if (!pick) return error(flow === 'existing' ? "Tell us if you're down to reroll." : 'Tell us if a switch is okay.'); body.willing = pick === 'yes'; }
    pending = { body, p };
    const rows = [['You are', p.name]];
    if (flow === 'existing') rows.push(['You got', p.newcomer ? "Nobody (I'm new)" : r.options[r.selectedIndex].textContent]);
    rows.push(['Your email', body.email]);
    if (asksSwitch(p)) rows.push([words().legend, pick === 'yes' ? words().yes : 'No, keep my person']);
    const dl = $('review'); dl.innerHTML = '';
    for (const [k, v] of rows) {
      const row = document.createElement('div'); const dt = document.createElement('dt'); const dd = document.createElement('dd');
      dt.textContent = k; dd.textContent = v; row.append(dt, dd); dl.append(row);
    }
    $('err2').classList.remove('show');
    show('reviewCard');
    scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function send() {
    const { body, p } = pending;
    const btn = $('submit');
    btn.disabled = true; btn.textContent = 'Sending…';
    try {
      const res = await api('/api/submit', { method: 'POST', body: JSON.stringify(body) });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(out.error || 'Something went wrong. Try again.');
      $('doneTitle').textContent = `You're on the list, ${p.name}!`;
      if (out.late) $('doneText').textContent = out.notice
        ? `You're in! Everyone gets a heads-up first (in case someone already bought their gift), so your Secret Santa person comes by email on ${out.when}.`
        : "You're in! Your Secret Santa person is on its way to your inbox right now (check spam too).";
      else if (flow === 'fresh') $('doneText').textContent = `Check your inbox for a quick "got it" email. Once everyone's in, names get drawn and you'll get your Secret Santa person by email.`;
      else if (p.newcomer) $('doneText').textContent = `Welcome in! Check your inbox for a quick "got it" email. Once everyone's answered, you'll get your Secret Santa person by email.`;
      show('doneCard');
      scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      $('err2').textContent = err.message; $('err2').classList.add('show');
      btn.disabled = false; btn.textContent = 'Yes, send it to the North Pole ✦';
    }
  }

  $('edit').addEventListener('click', () => { show('formCard'); scrollTo({ top: 0, behavior: 'smooth' }); });
  $('submit').addEventListener('click', send);
  $('name').addEventListener('change', onName);
  $('form').addEventListener('submit', review);
  load();
})();
