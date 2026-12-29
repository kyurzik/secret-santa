// "I already bought my gift, keep my person" link from the heads-up email.
(() => {
  const $ = (id) => document.getElementById(id);
  const t = new URLSearchParams(location.search).get('t') || '';
  const post = (body) => fetch('/api/optout', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ t, ...body }) })
    .then(async (r) => ({ ok: r.ok, ...(await r.json().catch(() => ({}))) }));
  const done = (joiner) => {
    $('neon').textContent = 'all set!';
    $('text').textContent = `Got it! You'll keep your Secret Santa person. When ${joiner || 'the new person'} is slotted in, you'll get an email confirming who you have.`;
    $('keep').classList.add('hidden'); $('small').classList.remove('hidden');
  };
  post({ peek: true }).then((r) => {
    if (r.event) { $('eventName').textContent = r.event; document.title = 'Keep my person · ' + r.event; }
    if (!r.ok) { $('text').textContent = r.error || 'This link is not working.'; return; }
    if (r.done) return done(r.joiner);
    $('text').textContent = `${r.joiner} is joining Secret Santa, and the switch happens ${r.when}. Already bought your gift? Press the button and you'll keep your person, no matter what.`;
    $('keep').classList.remove('hidden'); $('small').classList.remove('hidden');
  }).catch(() => { $('text').textContent = "Can't reach the North Pole right now. Try again in a minute."; });
  $('keep').addEventListener('click', () => {
    $('keep').disabled = true;
    post({}).then((r) => (r.ok ? done(r.joiner) : ($('err').textContent = r.error || 'That didn\'t work. Try again.', $('keep').disabled = false)))
      .catch(() => { $('err').textContent = "Can't reach the North Pole right now. Try again."; $('keep').disabled = false; });
  });
})();
