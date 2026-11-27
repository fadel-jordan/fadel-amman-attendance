# FADEL Amman: Office Attendance Portal

One simple page that shows **who is in the Amman office**, by week or by month.

- **Everyone** can open the page and see the log. No login.
- **Each person** has a **private link**. Opening it once on their laptop or phone lets them set their **usual office days** (used automatically every week) or change a specific week.
- **You (the admin)** have your own private link. With it you can click any cell to override it, copy an image, or download PNG, PDF or Excel for HR, manage people and their links, and manage public holidays.

**Free to run:** hosted on **GitHub Pages**, data in **Firebase** (free "Spark" plan, no credit card).

## Rules

- **2 office days a week.** In a week with a public holiday or leave, it's 1. If the whole week is off, it's 0.
- **Usual days** apply automatically. Changing them affects this week onwards, so earlier weeks never change.
- After saving a specific week, a person can change it **2 more times**, then it's locked. **Past weeks are read-only** for everyone except the admin.
- Both rules are enforced by the database rules, not just the page.

Excel export: **Summary** (weeks met per person per month, compliance %), **Weekly Compliance**, a tab per month in the old sheet's layout, and **Raw Data**. PDF: one page per month.

---

## One-time setup (about 10 minutes)

### 1. Firebase (free)

1. <https://console.firebase.google.com> → **Create a project** (Analytics can be off).
2. **Build → Authentication → Get started → Sign-in method → Anonymous → Enable.** (That's the only sign-in type needed; people never see it.)
3. **Build → Firestore Database → Create database** → pick a location → **production mode**.
4. Firestore → **Rules** → paste all of [`firestore.rules`](firestore.rules) → **Publish**.
5. **Project settings → General → Your apps → `</>` Web** → register an app → copy the `firebaseConfig` values into [`js/config.js`](js/config.js) in place of the `YOUR_...` placeholders.

### 2. Your admin link

In Firestore → **Data → Start collection**:
- Collection ID: `links`
- Document ID: a long random code (24+ letters and numbers; treat it like a password)
- Fields: `admin` (boolean) = `true`, and `personId` (string) = `issa-nijmeh`

Your admin link is then: `https://<your-site>/#k=<that code>`. Bookmark it and don't share it.

### 3. GitHub Pages (free)

1. Create a **public** GitHub repo (Pages on a private repo needs a paid plan).
2. Push this folder:
   ```powershell
   git remote add origin https://github.com/<your-user>/fadel-amman-attendance.git
   git push -u origin main
   ```
3. Repo **Settings → Pages → Deploy from a branch → `main` / root → Save**. The site goes live at `https://<your-user>.github.io/fadel-amman-attendance/`.
4. Firebase → **Authentication → Settings → Authorized domains → Add** `<your-user>.github.io`.

### 4. Add the team and send links

Open your admin link, then scroll to **Admin → People & personal links**:
1. Click **Add from roster.local.json** (only appears on your own computer), or paste `Name, Team` lines (Team can be Product, QA, Dev or CloudOps) → **Add**.
2. Click **Create link** next to each person. A ready-to-send message with their link is copied to your clipboard. Paste it to them in Teams.
3. Lost or leaked link? Click **New link**; the old one stops working immediately.

The team names are **not** stored in this public repo; they live only in your Firebase database and the git-ignored `roster.local.json`.

---

## Notes

- **The page is public to anyone who has its address.** It's marked `noindex` so search engines skip it, but don't post the address publicly.
- Personal links only decide **who can edit**. If someone opens a colleague's link, they could edit that colleague's days, so links should be sent privately.
- **"Not you?"** at the top right makes a device forget a link (e.g. on a shared computer).

## Customising ([`js/config.js`](js/config.js))

- `TEAMS` / `TEAM_ALIASES`: team names, order and short names
- `EXPECTED_OFFICE_DAYS` / `REDUCED_OFFICE_DAYS`: 2 and 1
- `DEFAULT_HOLIDAYS`: Jordan 2026 and 2027; the admin can add or remove holidays on the page
- The 2-changes limit is `MAX_CHANGES` in `js/app.js` **and** `edits <= 2` in `firestore.rules`

## Demo mode

While `js/config.js` has `YOUR_...` placeholders, the site runs in **demo mode** (data saved in your browser only). Use the banner's **Open the demo admin link**. To preview locally:

```powershell
npx --yes serve .
```

## Files

```
index.html          the page
css/styles.css      FADEL theme (light and dark); the HR sheet is always light
js/app.js           the page logic (log, My days, admin)
js/store.js         data layer (Firebase or demo) + personal links
js/sheet.js         month sheet + image/PDF (html2canvas, jsPDF)
js/export.js        Excel export (xlsx-js-style)
js/compliance.js    the weekly requirement and usual-days rules
js/dates.js         week/date helpers
js/config.js        settings
firestore.rules     database security rules → paste into Firebase
roster.local.json   your team list (git-ignored, never published)
```
