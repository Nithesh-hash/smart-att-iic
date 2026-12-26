# Smart Attendance Segregator

> **Office of Innovation, Startup & Technology Transfer (VIT-IST) · Vellore Institute of Technology**  
> Live Portal: https://smart-att-iic.web.app

A full-stack institutional event attendance, OD segregation, mobile ID barcode scanning, Student OD tracking, and **Innovation Week 2027** event management platform built with **React + Vite**, **Express (Firebase Cloud Functions 2nd Gen)**, **Cloud Firestore**, and **Firebase Hosting**.

---

## System Overview & Modules

### 1. Excel Attendance & OD Segregation
- **Multi-File Excel Parsing (Drag & Drop)**: Upload one or more `.xlsx` / `.xls` files (up to **20 MB** per request), processed in memory with `exceljs` / `multer`.
- **Single & Multi-Event Batching**: Handles stacked event blocks per sheet, normalizes complex date/time strings to `DD Mon YYYY` and `H:MM AM/PM – H:MM AM/PM`, and drops venue noise from output files.
- **Validation & Deduplication**: Validates VIT registration numbers (`/^\d\d[A-Za-z]{3}\d{4}$/`), removes duplicate entries per event block, and skips identical duplicate files.
- **Branch-to-School Segregation**: Maps characters 3–5 of each registration number using `functions/config/schools.json` (plus custom UI mappings persisted in `localStorage`). Unrecognized codes go to `UNKNOWN_SCHOOL.xlsx`.
- **Styled School-Wise Output & ZIP Archive**: Generates `SCOPE.xlsx`, `SENSE.xlsx`, … + `SEGREGATION_SUMMARY.txt` inside `all_schools_<firstDate>_to_<lastDate>.zip`:
  - Row 1: Event Name (`Calibri 12`, Bold)
  - Row 2: `Date <date> | Time : <time>` (`#D9E1F2` fill in Column A)
  - Row 3: Branch codes side-by-side (`Calibri 11`, Bold, `#FFE699` fill)
  - Row 4+: Registration numbers sorted by year prefix then numeric suffix
- **Segregation History**: Persists processed segregation records for auditing, reporting, and downstream Student OD lookup.

### 2. Event Registration & Admin Panel
- **Event Management**: Create, edit (`EditEventModal`), schedule timings, archive, and manage registered events.
- **Coordinator Assignment**: Assign and revoke `@vitstudent.ac.in` coordinators per event (`AssignCoordinatorsModal`) with strict event-scoped authorization.
- **Live Student Portal & Management**: Searchable, paginated portal supporting large student cohorts (`5,000+`) with involvement history and authenticated `.xlsx` exports.
- **IIC Member Status Tracking**: Upload raw attendance Excel sheets and map attendance against the official IIC member directory (`IICMembersTab`, `IICMemberStatusModal`).
- **Analytics Dashboard**: Event and segregation insights powered by `chart.js`.

### 3. Mobile ID Card Barcode Scanner (Try ID Scanning)
- **Live Camera & Manual Entry**: Built with `html5-qrcode` and `@zxing/library` (`MobileIDScanner`) with rear-camera preference, flashlight toggle, audio feedback, and duplicate blocking.
- **Student List & On-Spot Mode (`RosterManagerModal`)**:
  - Upload registered student Excel sheets (Registration Number, Name, Email ID) saved to Firestore (`event_rosters`).
  - Toggle **Onspot** mode (`ON` allows any valid ID card; `OFF` verifies against the uploaded Excel roster). Admin-only controls for upload, toggle, and deletion.
- **Live Attendance Breakdown (`AttendanceBreakdownModal`)**: View **Total Scanned**, **Scan Date**, **Latest Scan Time**, plus clickable lists for **Registered**, **Registered Attended**, **Onspot Attended**, and **Registered - Didn't Attend**.
- **Excel Export**: Instant attendance workbook export with formula-injection protection.

### 4. Student OD Tracking Portal
- **VIT Student Email Authentication**: Restricted strictly to `@vitstudent.ac.in` accounts with uppercase-normalized registration number handling (`StudentLogin`, `StudentRegister`, `StudentDashboard`).
- **Deduplicated OD History**: Displays each student's unique OD records (event name, date, start time, end time) sourced from processed **Segregation History** files without mixing unrelated collections.

### 5. Innovation Week 2027 Module (`/innovation-week-2027`)
Dedicated, isolated module integrated into the portal (public listing + coordinator scanning + admin management):
- **Public Landing & Countdown**: Light frosted digital countdown (`DSEG7-Classic` falling-digit animation) targeting `15 March 2027, 09:00 AM IST` framed by slanted parallel `Unbounded` kinetic typography (`KineticTypographyBand`).
- **Editorial 5-Day Timeline**: Connected monochrome white timeline rail with a glowing black interval sweep (`15–19 March 2027`). Clicking any day (`15`–`19`) displays that day's official summary readout without hiding events below.
- **Event Marquee & 24 Official Events**:
  - Continuous left-to-right marquee styled in `Barlow Condensed` (weight `800`, uppercase).
  - Status (`All Statuses`, `Active`, `Upcoming`, `Completed`) and Date (`All Dates`, `15–19 Mar 2027`) dropdown filters + search + category tabs.
  - Centered single-column event cards featuring large banner photos above stacked details, pill-rounded **View Event Details** buttons, and full-height opposing vertical side marquees on wide displays (automatically hidden below `1120px`).
  - Includes a bundled static catalog fallback (`frontend/src/data/officialIW2027Events.js`) so all **24 official events** render immediately on static Firebase Hosting even when `/api/iw2027` is not mounted.
- **Coordinator Scanner Sign-In & Console (`CoordinatorScannerView`)**:
  - Direct **Sign In** using **VIT Mail ID** (username) and **Register Number** (password, hashed server-side with `bcryptjs`). No self-activation form — credentials are managed by Admin.
  - Seeded Admin credential (`nitheshkumar.t2024@vitstudent.ac.in` / `24MIS0319`) has access across **all** Innovation Week events; standard coordinators are strictly scoped to their `assignedEventIds`.
  - Features the streamlined KPI strip (**Total Scanned**, **Scan Date**, **Latest Scan Time**, **Download Excel**), breakdown row (**Registered**, **Registered Attended**, **Onspot Attended**, **Registered - Didn't Attend**), **Student list** modal, duplicate-safe scanning, and **Scanned Attendance Log** (`# | Reg. No | Name | Date | Time`, plus Admin-only delete).
  - Clean `.xlsx` export format: Row 1 = Event Name, Row 2 = `Date | Time | Venue`, Row 4 headers = `Reg. No | Name | Date | Time` (no extra school/team columns).
- **Mobile Responsive**: All views, filters, scanner controls, KPIs (2×2 grid), and tables adapt cleanly to mobile screens.

### 6. Floating Developer Badge
- Interactive bottom-left `</>` badge (`DeveloperBadge`) featuring distinct system typography (`Unbounded`, `Space Grotesk`, `Bricolage Grotesque`) and a glossy 3D LinkedIn link button.

---

## Project Structure

```text
├── firebase.json                     # Firebase Hosting & Firestore config
├── firebase.blaze.json               # Alternate Blaze config with Functions rewrites
├── .firebaserc                       # Firebase project alias (smart-att-iic)
├── firestore.rules                   # Firestore security rules
├── firestore.indexes.json            # Firestore composite indexes
├── package.json                      # Root scripts (build, start, deploy)
├── README.md
│
├── functions/                        # Express Backend (Cloud Functions 2nd Gen / Local)
│   ├── index.js                      # Express app & local server / Cloud Function export
│   ├── parser.js                     # Excel parsing & date/time normalization
│   ├── segregate.js                  # School bucketing, dedup, chronological sort
│   ├── excelWriter.js                # Styled school-wise Excel workbook writer
│   ├── summary.js                    # SEGREGATION_SUMMARY.txt generator
│   ├── test-e2e.js                   # End-to-end segregation test
│   ├── auth/                         # Password hashing (bcryptjs) & JWT middleware
│   ├── config/schools.json           # Centralized branch-to-school mapping
│   ├── db/                           # Firebase Admin + local persistent dev DB fallback
│   ├── routes/
│   │   ├── authRoutes.js             # Portal login / session routes
│   │   ├── eventRoutes.js            # Events & coordinator assignments
│   │   ├── scannerRoutes.js          # Scanner attendance APIs
│   │   ├── studentDirectoryRoutes.js # Live 5,000+ student portal APIs
│   │   ├── exportRoutes.js           # Authenticated Excel exports
│   │   └── innovationWeekRoutes.js   # /api/iw2027/* public, coordinator & admin APIs
│   ├── seed/
│   │   ├── seedAdmin.js              # Idempotent admin seed & event auto-assignment
│   │   └── officialIW2027Events.js   # 24 official Innovation Week 2027 events seed
│   ├── services/
│   │   └── innovationWeekService.js  # Atomic scan validation, RBAC, bulk segregation
│   └── tests/
│       ├── auth-and-rbac.test.js
│       ├── load-burst-test.js
│       └── iw2027.test.js
│
└── frontend/                         # React 19 + Vite 8 Frontend
    ├── index.html                    # Fonts: Manrope, Unbounded, Bricolage Grotesque, Space Grotesk
    ├── vite.config.js                # Dev server proxy (/api -> http://localhost:5000)
    ├── public/                       # Logos, favicon, sw.js, iw2027-events/*.webp
    └── src/
        ├── App.jsx
        ├── index.css
        ├── main.jsx
        ├── data/
        │   └── officialIW2027Events.js  # Bundled static fallback for 24 IW2027 events
        ├── services/                 # apiClient, iw2027Service, eventAttendanceService, etc.
        └── components/
            ├── DeveloperBadge.jsx
            ├── EventRegistration.jsx
            ├── InnovationWeek2027.jsx
            ├── MultiEventBatch.jsx
            ├── QuickSegregation.jsx
            ├── admin/                # AdminPanel, AnalyticsDashboard, EventsManagement, IIC, etc.
            ├── innovationWeek/       # EventsListingView, CoordinatorScannerView, IWAdminDashboard,
            │                         # KineticTypographyBand, innovationWeek.css
            ├── scanner/              # MobileIDScanner, RosterManagerModal, AttendanceBreakdownModal,
            │                         # LiveAttendanceDashboard, EventScannerPortal, ScannerAuthScreen
            └── student/              # StudentPortal, StudentLogin, StudentRegister, StudentDashboard
```

---

## Tech Stack

| Layer | Technologies |
|---|---|
| **Frontend** | React 19, Vite 8, Vanilla CSS, Lucide React, `oxlint` |
| **Typography** | Manrope, Unbounded, Bricolage Grotesque, Space Grotesk, Barlow Condensed (`@fontsource/barlow-condensed`), Bebas Neue (`@fontsource/bebas-neue`), Big Shoulders Display (`@fontsource/big-shoulders-display`), `DSEG7-Classic` (`dseg`) |
| **Scanning** | `html5-qrcode`, `@zxing/library`, `@zxing/browser` |
| **Spreadsheets & PDF** | `exceljs`, `xlsx` (SheetJS), `jszip`, `archiver`, `jspdf`, `chart.js` |
| **Backend** | Node.js ≥ 18, Express 4, `bcryptjs`, `jsonwebtoken`, `cookie-parser`, `multer`, `cors` |
| **Cloud & Data** | Firebase Hosting, Cloud Firestore, Firebase Auth, Firebase Cloud Functions 2nd Gen (with automatic local persistent JSON DB fallback for offline dev) |

---

## Default Branch-to-School Mapping

Configured in `functions/config/schools.json`:

| School | Registered Branch Codes |
|---|---|
| **SENSE** | `BVD`, `BEC`, `BML`, `BLC` |
| **SCOPE** | `BBS`, `BDS`, `BCT`, `BCB`, `MIC`, `BAI`, `MID`, `BCI`, `BKT`, `BCE` |
| **SCORE** | `BIT`, `BCA`, `BCS`, `MCA`, `MAG`, `BYB`, `BDE`, `MIS` |
| **SAS** | `MDT`, `MSP` |
| **SELECT** | `BEE`, `BEL`, `BEI`, `MAC` |
| **SMEC** | `MMT`, `BMV`, `BST`, `BMA`, `BME`, `BMM` |
| **SBST** | `BBT`, `MSI`, `MFI` |
| **SCE** | `BCL`, `BCV` |
| **SHINE** | `BHT` |
| **SCHEME** | `BCM` |
| **VAIAL** | `BAG` |
| **SSL** | `BFN`, `BBC`, `BCC`, `BBP` |
| **VITBS** | `BBA`, `MBA` |
| **HOT** | `BHA` |
| **VSMART** | `BVC`, `BAM` |
| **V-SIGN** | `BID` |
| **V-SPARC** | `BARC` |
| **UNKNOWN_SCHOOL** | Any unrecognized branch code |

---

## Local Development

### Prerequisites
- **Node.js 18+** and **npm**
- Optional: Firebase CLI (`firebase-tools`) for deployments

### Install Dependencies
```bash
npm install
npm install --prefix frontend
npm install --prefix functions
```

### Run Backend & Frontend Locally
Open two terminals at the repository root:

```bash
# Terminal 1 — Express backend (http://localhost:5000)
# Uses functions/.local-dev-db.json automatically when no GCP credentials are configured
npm run start:backend

# Terminal 2 — Vite frontend (http://localhost:3000, proxies /api -> localhost:5000)
npm run start:frontend
```

### Linting, Build & Tests
```bash
# Frontend lint & production build
cd frontend
npm run lint
npm run build

# Backend E2E, RBAC, load/burst, and Innovation Week tests
cd ../functions
npm test
```

---

## Security & Access Control
- Passwords and initial credentials are hashed with `bcryptjs` — never stored in plaintext.
- Sessions use `HttpOnly` JWT cookies with server-side RBAC enforcement.
- **Innovation Week 2027**:
  - Public event listing exposes zero coordinator credentials or private attendance data.
  - Seeded admin (`nitheshkumar.t2024@vitstudent.ac.in` / `24MIS0319`) can view and scan all Innovation Week events and delete scans.
  - Assigned coordinators can access **only** events in their `assignedEventIds` (`403` otherwise) and cannot delete recorded attendance.
- **Duplicate Prevention**: Atomic composite key (`eventId__sessionId__regNo`) blocks duplicate scans at the database transaction layer (`409 Conflict`).
- **Excel Formula Injection Protection**: Export cells starting with `=`, `+`, `-`, or `@` are sanitized before writing.

---

## Deployment

### Firebase Hosting (Frontend)
```bash
npm run build
firebase deploy --only hosting
```
- Publishes `frontend/dist` to `https://smart-att-iic.web.app`.
- The public Innovation Week 2027 catalog falls back automatically to the bundled 24 official events (`frontend/src/data/officialIW2027Events.js`) when `/api/iw2027` is not mounted on static hosting.

### Firestore Rules
```bash
firebase deploy --only firestore:rules
```

### Backend (Firebase Cloud Functions 2nd Gen — Optional Blaze Plan)
To enable live `/api/iw2027/coordinator/*` sign-in, backend scan writes, and admin mutations on the deployed domain, deploy `functions/` and configure `/api/**` rewrites in `firebase.json` (see `firebase.blaze.json` for reference):
```bash
firebase deploy --only functions
```

---

## Maintainer
Developed for **VIT-IST — Office of Innovation, Startup & Technology Transfer** by **Nithesh Kumar T**.
