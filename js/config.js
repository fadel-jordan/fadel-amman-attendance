// ─────────────────────────────────────────────────────────────
//  FADEL Amman Office Attendance Portal: configuration
// ─────────────────────────────────────────────────────────────
//  1. Create a free Firebase project (see README.md).
//  2. Paste your web-app config below, replacing the YOUR_ values.
//  While the values still say YOUR_..., the site runs in DEMO MODE
//  (data is kept only in this browser), which is handy for trying it out.
// ─────────────────────────────────────────────────────────────

export const firebaseConfig = {
  apiKey: "AIzaSyC6sIRxPn-GNPxiO1jBtHj-gT9pM8qBBFE",
  authDomain: "fadel-amman-attendance.firebaseapp.com",
  projectId: "fadel-amman-attendance",
  storageBucket: "fadel-amman-attendance.firebasestorage.app",
  messagingSenderId: "853509838122",
  appId: "1:853509838122:web:8b61814667deed791b7a53",
};

// Only e-mail addresses on this domain can register.
// (Also enforced server-side in firestore.rules: change it there too.)
export const ALLOWED_DOMAIN = "fadel.com";

// Teams shown in the sign-up and profile drop-downs.
export const TEAMS = [
  "Product Management",
  "Quality Assurance Engineers",
  "Development Engineers",
  "CloudOps Engineers",
  "Other",
];

// Short names accepted when pasting people into Admin → Team list.
export const TEAM_ALIASES = {
  product: "Product Management",
  pm: "Product Management",
  qa: "Quality Assurance Engineers",
  dev: "Development Engineers",
  development: "Development Engineers",
  cloudops: "CloudOps Engineers",
};

// The team list itself is NOT kept in this file (the repo is public).
// The admin adds people from Admin → People (paste "Name, Team" lines).
// For local testing, a git-ignored roster.local.json is loaded if present.

// Weekly office-day requirement per person:
//   • a normal week                                   → EXPECTED_OFFICE_DAYS (2)
//   • any national holiday, vacation or sick day in it → REDUCED_OFFICE_DAYS (1)
//   • the whole week off                              → 0
// The portal starts here. Earlier attendance lives in the old Google Sheet.
export const START_WEEK = "2026-11-16";
export const OLD_DATA_URL = "https://docs.google.com/spreadsheets/d/1AOYQx2y7gK4DJb-o5mRzRqtHJjhANs1-M-VB8Zaa-EE/edit?gid=0#gid=0";

export const EXPECTED_OFFICE_DAYS = 2;
export const REDUCED_OFFICE_DAYS = 1;

// Default public holidays (Jordan 2026 + New Year 2027).
// Admins can add or remove holidays from the Admin page; once saved there,
// the saved list replaces this one.
// type: "national" locks the day as Holiday, "optional" only shows a badge.
export const DEFAULT_HOLIDAYS = [
  { date: "2026-01-01", name: "New Year's Day", type: "national" },
  { date: "2026-03-19", name: "Eid al-Fitr", type: "national" },
  { date: "2026-03-20", name: "Eid al-Fitr Holiday", type: "national" },
  { date: "2026-04-13", name: "Orthodox Easter Monday", type: "optional" },
  { date: "2026-05-01", name: "Labour Day", type: "national" },
  { date: "2026-05-25", name: "Independence Day", type: "national" },
  { date: "2026-05-26", name: "Arafah", type: "national" },
  { date: "2026-05-27", name: "Eid al-Adha", type: "national" },
  { date: "2026-05-28", name: "Eid al-Adha Holiday", type: "national" },
  { date: "2026-05-29", name: "Eid al-Adha Holiday", type: "national" },
  { date: "2026-06-16", name: "Islamic New Year (Muharram)", type: "national" },
  { date: "2026-08-25", name: "Prophet's Birthday", type: "national" },
  { date: "2026-12-25", name: "Christmas Day", type: "national" },
  { date: "2026-12-26", name: "Boxing Day", type: "optional" },
  // 2027 (Islamic dates are tentative)
  { date: "2027-01-01", name: "New Year's Day", type: "national" },
  { date: "2027-03-09", name: "Eid al-Fitr", type: "national" },
  { date: "2027-03-10", name: "Eid al-Fitr Holiday", type: "national" },
  { date: "2027-03-11", name: "Eid al-Fitr Holiday", type: "national" },
  { date: "2027-03-12", name: "Eid al-Fitr Holiday", type: "national" },
  { date: "2027-05-01", name: "Labour Day", type: "national" },
  { date: "2027-05-02", name: "Orthodox Easter Day", type: "optional" },
  { date: "2027-05-03", name: "Orthodox Easter Monday", type: "optional" },
  { date: "2027-05-15", name: "Arafah", type: "national" },
  { date: "2027-05-16", name: "Eid al-Adha", type: "national" },
  { date: "2027-05-17", name: "Eid al-Adha Holiday", type: "national" },
  { date: "2027-05-18", name: "Eid al-Adha Holiday", type: "national" },
  { date: "2027-05-19", name: "Eid al-Adha Holiday", type: "national" },
  { date: "2027-05-25", name: "Independence Day", type: "national" },
  { date: "2027-06-06", name: "Islamic New Year (Muharram)", type: "national" },
  { date: "2027-08-14", name: "Prophet's Birthday", type: "national" },
  { date: "2027-12-25", name: "Christmas Day", type: "national" },
  { date: "2027-12-26", name: "Boxing Day", type: "optional" },
];

export const isDemo = Object.values(firebaseConfig).some((v) => String(v).includes("YOUR_"));
