# Secret Santa 🎅

A small, self-hosted Secret Santa site with a Christmas card look. Everyone fills in one short form, the site
draws names and emails each person who they're buying for, and **the organizer never sees who has whom**, so
they can play too.

<p align="center">
  <img src="docs/form.jpg" alt="The sign-up form" width="32%">
  <img src="docs/admin.jpg" alt="The organizer page" width="32%">
  <img src="docs/email.jpg" alt="The email everyone gets" width="32%">
</p>

- **Two ways to draw.** Draw names from scratch, or slot new people into names you already drew (from a hat, in person).
- **Two ways to sign up.** Type everyone's names yourself, or just share the link and let people type their own.
- **"Can't draw" rules.** Keep two people from getting each other, like people who haven't met yet.
- **Late joiners and dropouts.** Add or remove people after the draw without starting over. Late joiners are optional.
- **A simple organizer area** (`/admin`): Home (a checklist of what to do next), People, Settings, Email and Account. Each setting has a "What does this mean?" explanation.
- **Private by design.** Answers are encrypted on disk, and the organizer page is never sent who has whom.
- **Reusable.** One button clears everything for next year and keeps the names.
- **No dependencies.** One Node.js file and a static page. Runs with Docker or plain `node`.

## Contents

- [How it works](#how-it-works)
- [Privacy](#privacy)
- [Setup](#setup)
- [Setting up email](#setting-up-email)
- [Running it](#running-it)
- [Settings reference](#settings-reference)
- [Make it yours](#make-it-yours)
- [FAQ](#faq)

## How it works

1. The organizer shares the link. Either they've typed everyone's names on `/admin` first, or people type their own.
2. Each person opens the link, picks (or types) their name, adds their email and presses send. There's a review
   screen first, and each name leaves the list once that person answers, so nobody picks the wrong name.
3. When everyone is in, the organizer presses **Draw names & email everyone**. Each person gets an email with
   their person. Nobody gets themselves.

### Two types of draw

Choose on `/admin` → **Settings → Have you already drawn names?**

| Type | Use it when | The form asks |
|---|---|---|
| **Draw names from scratch** | You're starting a new Secret Santa. | Name, email. |
| **Names are already drawn, add new people** | You already drew names (in person, from a hat) and someone new wants in. | Name, who you already have, email, and *"Down to reroll?"* |

With **names already drawn**, mark the new people "New this year" when you add them. They pick "Nobody" on the
form. When you press **Mix in**, everyone who said yes to rerolling goes in a hat with the new people and gets
redrawn. They might get the same person again. Everyone who said no keeps their person, so it's fine to say no
if you've already bought a gift. Before the mix-in, everyone who said yes gets a heads-up email too
([see below](#a-heads-up-before-anyone-switches)).

### How people get on the list

Choose on `/admin` → **Settings → How do people get on the list?**

- **I'll type everyone's names.** Add them on the People page. Each person picks their name from a list.
- **Everyone types their own name.** Just share the link. People show up on the People page as they sign up.
  When everyone's in, press **Draw names**. If two people share a name, the second is asked to add a last initial.

### "Can't draw" rules

On `/admin` → **Settings → Who can't draw who**, pick two people who should never get each other (in either
direction), like people who haven't met, couples or siblings. Every draw, late joiner and dropout follows the
rules. If the rules make a draw impossible, the site says so instead of drawing.

When there are rules, everyone's email mentions that the organizer set some, but not who they're about.

### Late joiners (optional)

Most groups never need this, so it's **off** by default. Turn it on in **Settings → Can people join after names are drawn?** and choose what
happens when someone joins after the draw:

| Option | What happens |
|---|---|
| **Off** | Nobody can be added after the draw. |
| **Switch someone who's okay with it** | The form also asks *"If someone joins late, is a switch okay?"* One person who said yes now gives to the late joiner, and the late joiner takes their old pick. Nobody else changes. If nobody said yes, someone is picked at random. Turn this on **before** people sign up, so the question is asked. |
| **Switch someone at random** | Same as above, but the person is picked at random. The form asks nothing extra. |
| **Redraw everyone** | Names are drawn again with the late joiner included. |

To add a late joiner, add their name on the People page after the draw (or, with open sign-up, they just use the
link). They appear on the form. Once they add their email (or you type it in for them), the heads-up below starts.

### A heads-up before anyone switches

Someone might say "sure, switch me", then go buy their gift. So nobody is ever switched without warning:

1. Everyone who could be switched gets an email with a button: **"I already bought my gift, keep my person."**
   The late joiner gets an email saying when their person is coming.
2. The organizer gets an email too, with a ready-to-paste message for the group chat. The Home page shows the
   wait and a **Do it now** button.
3. When the time is up, the switch happens only among people who didn't press the button. Then everyone gets
   an email with who they have.

The same heads-up goes to everyone who said yes to rerolling before an "already drawn" mix-in. Choose how long
in **Settings → How much warning before anyone switches?** (none, 12, 24 or 48 hours; 24 by default). Nobody,
including the organizer, can see who pressed the button. If everyone presses it, the organizer is emailed and
nothing changes. Times in emails use the organizer's time zone (taken from their browser).

### Dropouts

Press ✕ next to someone's name. After the draw, their Santa gets their old pick, so nobody is left without a
person. If the two had each other, one random person also swaps.

### Next year

Press **Start over** on `/admin`. It keeps the names, the email setup and the late-joiner setting, and clears every
answer, email address and the draw. The type of draw goes back to "from scratch". Share the same link again.

## Privacy

The point of the site is that **nobody, including the organizer, can see who has whom.**

| The organizer page shows | Never shown |
|---|---|
| Names | Who has whom |
| Email addresses (so they can be fixed) | Who someone said they already had |
| Who has answered | Who said yes to rerolling or switching, or pressed "keep my person" |
| When emails went out, and failures | What the emails say |

How that's done:
- Each person's email address and answers are stored together, encrypted with AES-256-GCM, in
  `data/state.json`. The key comes from `SECRET_KEY`. Without it, the file is unreadable.
- The organizer page asks the server for names and emails only. Assignments are never sent to it.
- Whenever the draw changes (a late joiner or a dropout), **everyone** gets an email, most saying "nothing changes
  for you". Otherwise, the organizer could tell who switched by watching who got emailed.
- Server logs show only the address each email went to, never its contents. Don't open your email provider's
  sent log, though: it shows what each email said.

This keeps an honest organizer from finding out by accident. Someone with access to the server *and* the
`SECRET_KEY` could still decrypt the file, so if you want to be extra sure, have someone else host it.

## Setup

You need:
- A computer or server that stays on during Secret Santa, with **Docker** (or **Node.js 22+**).
- A web address with **HTTPS** pointing at it. Cloudflare Tunnel, Caddy, Nginx Proxy Manager and similar tools all work.
- Optionally, a free **[Resend](https://resend.com)** account to send the emails ([see below](#setting-up-email)).

### 1. Download it and make the settings file

```bash
git clone https://github.com/kyurzik/secret-santa.git santa
cd santa
cp .env.example .env
```

### 2. Fill in the two required settings

Make a random key and a join code:

```bash
openssl rand -hex 32   # copy this for SECRET_KEY
openssl rand -hex 4    # copy this for JOIN_KEY
```

Open `.env` (`nano .env`) and fill in:

```ini
SECRET_KEY=the long code
ADMIN_PASSWORD=a password for the organizer page
JOIN_KEY=the short code
PUBLIC_URL=https://santa.yourdomain.com
```

Only `SECRET_KEY` and `ADMIN_PASSWORD` are required. **Don't change `SECRET_KEY` once people have answered**,
or their answers can't be read anymore.

### 3. Start it

```bash
docker compose up -d --build
```

The site is now on port **3002** of that machine (change `HOST_PORT` in `.env` to use another port). Point your
web address at it. For example, in a Cloudflare Tunnel, add a public hostname with the service
`http://<machine's IP>:3002`.

### 4. Set it up on the organizer page

Open `https://santa.yourdomain.com/admin`, log in with `ADMIN_PASSWORD`, then:

1. **Settings:** the name (e.g. "Secret Santa 2027"), details (date, budget), and the questions below it. Each has a "What does this mean?" button.
2. **Email:** paste your Resend key and press **Send test** ([how to get a key](#setting-up-email)).
   On **Account**, add your email so **Forgot password?** works.
3. **People:** type everyone's names, separated by commas (skip this if people type their own).
4. **Share the link** shown on Home in your group chat. It includes the join code, so strangers can't use the form.
5. When everyone has answered, press **Draw names & email everyone** on Home.

## Setting up email

The site sends email through [Resend](https://resend.com). It's free for up to 3,000 emails a month, which is
plenty. Without it, the site still works, but nobody gets emailed.

1. Sign up at [resend.com](https://resend.com).
2. Go to **Domains → Add Domain** and type your domain (or a subdomain of it). Resend shows a few DNS records.
   Add them where your domain's DNS is managed. If that's Cloudflare, Resend can add them for you in one click.
   Press **Verify**. It usually takes a few minutes.
3. Go to **API Keys → Create API Key**. Pick "Sending access" and copy the key. It starts with `re_` and is only
   shown once.
4. On `/admin` → **Email**, paste the key, and set the sender to an address on your domain:
   `Secret Santa <santa@yourdomain.com>`. Press **Save email settings**.
5. Type your own email under **Send a test**. If it lands in spam, mark it "not spam" so the real emails don't.

**No domain?** Leave the sender as `Secret Santa <onboarding@resend.dev>`. It works without verifying anything,
but Resend only lets it send to the email address you signed up with. That's good for a test, not for the group.

The key is saved encrypted. You can also put it in `.env` as `RESEND_API_KEY` and `MAIL_FROM` instead. If both
are set, the organizer page wins.

## Running it

**Update to a new version.** Your data lives in the `santa-data` Docker volume and survives updates.

```bash
git pull
docker compose up -d --build
```

**Without Docker.** Fill in `.env` as above, then:

```bash
node server.js      # serves on port 3000, data goes in ./data
```

**Take it down.** This stops the site and **deletes all data**:

```bash
docker compose down -v
```

**Logs.** `docker logs santa` shows the share link when the site starts, plus any email errors.

## Settings reference

Settings in `.env`. Everything else is on `/admin`.

| Variable | |
|---|---|
| `SECRET_KEY` | **Required.** Encrypts all stored data. 24+ characters. Never change it mid-event. |
| `ADMIN_PASSWORD` | **Required.** First password for `/admin`, 6+ characters. You can change it on `/admin` later. |
| `JOIN_KEY` | Recommended. Code in the share link (`/?k=CODE`). Without it, anyone who finds the address can use the form. |
| `PUBLIC_URL` | Your site's address. Used in emails and the share link. |
| `ADMIN_EMAIL` | Optional. Where password resets go. Can also be set on `/admin`. |
| `HOST_PORT` | Port Docker serves on (default `3002`). |
| `RESEND_API_KEY`, `MAIL_FROM` | Email, if you'd rather set it here than on `/admin`. |
| `PEOPLE`, `NEWCOMERS` | Comma-separated names to start with on the very first run. Optional. |
| `PORT`, `DATA_DIR` | For running without Docker: port (default `3000`) and data folder (default `./data`). |

## Make it yours

Most things (the name, details, how people sign up, late joiners, rules, warning time) are settings on
`/admin`, so you don't need to touch any code. If you want to go further, it's plain HTML, CSS and JavaScript with
**no dependencies and no build step**. Edit a file, restart (`docker compose up -d --build`, or `npm start`), done.

| To change | Edit |
|---|---|
| Colors | The variables at the top of `public/style.css` (`--night` for the sky, `--red`, `--gold`, `--parch` for the card, …) |
| Fonts | The Google Fonts link in `public/index.html` / `admin.html` / `optout.html`, and `--serif` / `--sans` in `public/style.css` |
| Words on the form | `words()` in `public/app.js` |
| Email wording | `TEXT` and the `…Email()` functions in `mail.js` |
| Email colors | The `card()` function in `mail.js` (emails need inline styles, so colors are written out there) |
| Snow, trees, lights | `public/decor.js` |
| How names are drawn | `drawFresh`, `drawExisting`, `spliceIn`, `spliceOut` in `server.js` |
| Port | `HOST_PORT` in `.env` |

Not a Christmas group? Change the colors, the words in `app.js` and `mail.js`, and remove `decor.js` from the
HTML files, and it works for any gift swap.

Fork it, change anything you like, and send a pull request if you make something others could use.

## FAQ

**Someone picked the wrong name or a typo'd email.** Before the draw: press **Reset** next to their name, and they
fill in the form again. Email typos can be fixed any time in the box under their name. After the draw, fix the
email and press **Resend**.

**I forgot the organizer password.** Press **Forgot password?** on the login page. If you've saved your
email on the **Account** page (and email is set up), a temporary password arrives that works once, for 30
minutes, and the page asks you to pick a new one. Otherwise, `ADMIN_PASSWORD` in the `.env` file on the server
still works, as long as you haven't changed the password on `/admin`.

**Someone can't find their email.** Have them check spam, then press **Resend** next to their name.

**Can the organizer play?** Yes. That's what it's for. Just don't open the server's data with the key, or your
email provider's sent log.

**Can two people have each other?** Yes, it can happen, like drawing from a hat.

**How many people?** Up to 100. At least 3 for a draw.

**Is the data from version 1 kept?** Yes. It's converted automatically when you update, and the old file is
kept next to it as `state.json.v1.bak`.

## License

[MIT](LICENSE). Use it, change it, share it.
