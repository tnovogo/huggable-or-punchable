# Huggable or Punchable — standalone

A phone-first web app: players swipe prompts right (hug) or left (punch), add their own prompts, and see shared rankings. No sign-up for players: each browser gets an anonymous session automatically.

**Stack:** static HTML/JS (no build step) + Supabase (Postgres, anonymous auth, row-level security). Host on any static host.

## Files
| File | Purpose |
|---|---|
| `index.html` | App shell and styles |
| `app.js` | App logic |
| `config.js` | Your Supabase URL and anon key (the only file you edit) |
| `schema.sql` | Tables, security rules, the 8 starting options |
| `manifest.webmanifest`, `icons/` | Add-to-home-screen support |
| `vendor/` | Supabase JS client 2.45.4, bundled locally (MIT) |

## Setup (about 15 minutes)

### 1. Create the database
1. Create a free account at supabase.com with a **personal** email, then create a new project.
2. **SQL Editor → New query** → paste all of `schema.sql` → **Run**.
3. **Authentication → Sign In / Providers** → turn on **Allow anonymous sign-ins** → Save.
4. Get your two values:
   - **Project URL:** click **Connect** at the top of the project dashboard. If you don't see it there, build it from the project ref in your browser's address bar (`supabase.com/dashboard/project/<ref>`): it's `https://<ref>.supabase.co`.
   - **Key:** go to **Project Settings → API Keys**. Use the **anon** key from the **Legacy API keys** tab if your project has one. Otherwise use the **publishable** key (`sb_publishable_...`). Never use a secret or `service_role` key.

### 2. Configure the app
Open `config.js` and paste both values (the key goes in `SUPABASE_ANON_KEY`). The anon or publishable key is meant to be public. The row-level security rules in `schema.sql` protect the data.

### 3. Publish it
Use any static host. Two easy options:
- **Netlify:** create a free account → **Add new site → Deploy manually** → drag the whole folder in. Rename the site under Site settings to get a URL like `huggable-or-punchable.netlify.app`.
- **GitHub Pages:** push the folder to a public repo → **Settings → Pages** → deploy from the `main` branch.

### 4. Make yourself admin
1. Open the live site and go to the **Add** tab. Copy **Your player ID** from the bottom of the page.
2. In the Supabase SQL Editor, run:
   ```sql
   insert into public.admins (user_id) values ('PASTE-YOUR-PLAYER-ID-HERE');
   ```
3. Reload the app. "Admin" appears top right, and each prompt in Rankings gets a **Hide** link.

### 5. Share it
Send friends the link. On iPhone they can use **Share → Add to Home Screen**, and on Android **⋮ → Add to Home screen**, to get an app icon.

## Security model
- **Players** read visible prompts and aggregate tallies only. Individual votes are private to each player.
- **Players** can add prompts (3 to 80 characters, max 50 each, duplicates blocked) and delete only their own.
- **Admins** can hide prompts, which removes them from decks and rankings, or delete any prompt.
- **Logged-out visitors** can't read anything. The app signs every visitor in anonymously first.
- These rules were tested against Postgres 16: spoofed owners, cross-user votes, non-admin hides, admin self-grants and over-limit inserts are all rejected.

## Things to know
- **Identity is per browser.** If someone clears their browser data or switches phones, they start fresh with a new player ID. If that happens to you, re-run step 4 with the new ID.
- **Free Supabase projects pause after about a week with no activity.** Restore the project from the dashboard if that happens. The data is kept.
- **Moderation:** to delete a prompt outright, use the Supabase Table Editor → `prompts`. To review everything that's been hidden: `select * from prompts where hidden;`
- **Abuse hardening (optional):** if the link gets passed around widely, turn on CAPTCHA under Authentication → Attack Protection. The app would then need a small update to pass the CAPTCHA token when it signs players in.
- **Reset all votes:** `truncate public.votes;`
