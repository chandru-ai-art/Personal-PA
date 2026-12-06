# Personal PA — Installable Personal Assistant (Google Sheets + Drive Backups + PWA)

A lightweight, privacy-first, offline-capable Progressive Web App (PWA) built purely with **HTML5, CSS3, and Vanilla JavaScript (ES6+ modules)** — hosted free on **GitHub Pages**, backed locally by **IndexedDB**, synchronized with **Google Sheets API v4** as the primary cloud database, and backed up daily to **Google Drive API v3** (`Personal-PA-Backups`).

---

## 1. Architecture Overview

- **Primary Cloud Database:** Google Sheets (`Personal PA Database`) with 10 structured tabs (`Schedules`, `Todos`, `Events`, `Projects`, `Notes`, `Habits`, `Habit_Logs`, `Settings`, `Activity_Log`, `Sync_Metadata`). Each record maps to typed columns with a unique `id` in column A and soft-deletion via `deleted_at`.
- **Local Offline-First Database:** IndexedDB (`personal_pa_db`, v2) caches all cloud tables locally, executes instant non-blocking CRUD operations, persists across restarts, and queues pending sync operations.
- **Backup Storage:** Google Drive folder `Personal-PA-Backups` stores daily automatic and manual JSON snapshots using the minimal `drive.file` scope.
- **PWA & Offline Support:** `manifest.json`, `service-worker.js`, `offline.html`, and PNG/SVG icons enable installation on desktop and mobile and full offline operation under GitHub Pages subdirectory URLs.
- **Zero-Cost Stack:** ₹0 hosting (GitHub Pages), ₹0 database (Google Sheets + IndexedDB), ₹0 backup storage (Google Drive).

---

## 2. Folder Structure

```text
/
├── index.html
├── offline.html
├── manifest.json
├── service-worker.js
├── .nojekyll
├── .gitignore
├── README.md
├── assets/
│   └── icons/
│       ├── logo.svg
│       ├── icon-192.png
│       └── icon-512.png
├── css/
│   ├── reset.css
│   ├── variables.css
│   ├── light-theme.css
│   ├── dark-theme.css
│   ├── layout.css
│   ├── components.css
│   ├── dashboard.css
│   ├── calendar.css
│   ├── modules.css
│   └── responsive.css
└── js/
    ├── app.js
    ├── config.js
    ├── router.js
    ├── auth/
    │   └── google-auth.js
    ├── cloud/
    │   ├── backup-manager.js
    │   ├── conflict-manager.js
    │   ├── drive-api.js
    │   ├── drive-files.js
    │   └── sync-manager.js
    ├── services/
    │   └── sheets-service.js
    ├── database/
    │   ├── indexeddb.js
    │   ├── migration.js
    │   └── storage-service.js
    ├── modules/
    │   ├── analytics.js
    │   ├── calendar.js
    │   ├── dashboard.js
    │   ├── events.js
    │   ├── habits.js
    │   ├── my-day.js
    │   ├── notes.js
    │   ├── notifications.js
    │   ├── projects.js
    │   ├── schedules.js
    │   ├── search.js
    │   ├── settings.js
    │   └── todos.js
    ├── ui/
    │   ├── charts.js
    │   ├── components.js
    │   ├── dialogs.js
    │   ├── icons.js
    │   ├── navigation.js
    │   ├── theme.js
    │   └── toast.js
    └── utils/
        ├── constants.js
        ├── dates.js
        ├── helpers.js
        └── validation.js
```

---

## 3. Google Cloud Setup (Sheets API + Drive API + OAuth 2.0)

1. Open [Google Cloud Console](https://console.cloud.google.com/) and create a project (e.g., `Personal-PA`).
2. Go to **APIs & Services → Library** and enable **both**:
   - **Google Sheets API**
   - **Google Drive API**
3. Go to **APIs & Services → OAuth consent screen**:
   - Select **External**, fill in App Name (`Personal PA`) and your support/developer email.
   - Under **Scopes**, add:
     - `https://www.googleapis.com/auth/drive.file`
     - `openid`
     - `email`
     - `profile`
   - Under **Test users**, add your own Google account email while the app is in **Testing** mode.
4. Go to **APIs & Services → Credentials → + Create Credentials → OAuth client ID**:
   - Application type: **Web application**.
   - **Authorized JavaScript origins** (exact origins without trailing slashes):
     - Local testing: `http://localhost:8080`, `http://127.0.0.1:8080`
     - GitHub Pages: `https://USERNAME.github.io`
   - Copy the generated **Client ID** (`...apps.googleusercontent.com`).

> **Security Rule:** Never create or commit a Client Secret, password, or OAuth token in source code or GitHub commits. Static SPAs authenticate solely with the public Web Client ID.

---

## 4. Configuring the OAuth Client ID

- **Option A (UI):** Open **Settings → Google Account**, paste your public Web Client ID into **Google OAuth 2.0 Web Client ID**, and click **Save Client ID**.
- **Option B (Code):** Update `GOOGLE_CLIENT_ID` in `js/config.js` before deploying.

---

## 5. Google Sheets Schema (`Personal PA Database`)

On first sign-in, Personal PA automatically creates a private spreadsheet owned by you named **`Personal PA Database`** with 10 tabs:

1. `Schedules`: `id, title, description, date, start_time, end_time, category, priority, location, status, reminder_minutes, created_at, updated_at, deleted_at`
2. `Todos`: `id, title, description, priority, status, due_date, due_time, category, project_id, my_day, important, completed_at, created_at, updated_at, deleted_at`
3. `Events`: `id, title, description, start_date, end_date, start_time, end_time, location, category, priority, reminder_minutes, status, created_at, updated_at, deleted_at`
4. `Projects`: `id, title, description, category, start_date, deadline, priority, status, progress, created_at, updated_at, deleted_at`
5. `Notes`: `id, title, content, description, category, tags, pinned, status, created_at, updated_at, deleted_at`
6. `Habits`: `id, title, description, frequency, target, start_date, category, reminder_time, status, created_at, updated_at, deleted_at`
7. `Habit_Logs`: `id, habit_id, date, completed, notes, status, created_at, updated_at, deleted_at`
8. `Settings`: `id, title, theme, accent_color, sidebar_collapsed, date_format, time_format, week_start, default_calendar_view, notifications_enabled, browser_notifications_enabled, default_reminder_minutes, daily_backup_enabled, sync_interval_minutes, custom_schedule_categories, status, created_at, updated_at, deleted_at`
9. `Activity_Log`: `id, title, description, action, target_collection, target_id, status, created_at, updated_at, deleted_at`
10. `Sync_Metadata`: `id, collection, last_synced_at, device_id, schema_version, record_count, status, created_at, updated_at, deleted_at`

---

## 6. Running Locally

```bash
python3 -m http.server 8080
```

Open `http://localhost:8080` in Chrome/Edge/Firefox.

---

## 7. Deploying to GitHub Pages

1. Push this repository to GitHub (e.g., `https://github.com/USERNAME/PERSONAL-PA`).
2. In your GitHub repository, open **Settings → Pages**.
3. Under **Build and deployment**, set **Source** to **Deploy from a branch**, select your `main` branch and `/ (root)` folder, and click **Save**.
4. Wait ~1 minute for GitHub Pages to publish at:
   `https://USERNAME.github.io/PERSONAL-PA/`
5. Verify that `https://USERNAME.github.io` is listed under **Authorized JavaScript origins** in Google Cloud Console.
6. All relative assets (`./manifest.json`, `./service-worker.js`, `./offline.html`, `./css/*`, `./js/*`, `./assets/*`) and `.nojekyll` are pre-configured for subdirectory GitHub Pages URLs.

---

## 8. Data Migration, Backups & Recovery

- **Automatic v1 → v2 Migration:** Existing v1 `habits.completions` arrays are safely normalized into `Habit_Logs` records with deterministic IDs after saving a pre-migration snapshot.
- **Legacy LocalStorage Migration:** Use **Settings → Sheets Sync & Backups → Check / Preview Migration** to detect, preview, back up, import, and verify legacy LocalStorage data without deleting original keys.
- **Google Drive Backups (`Personal-PA-Backups`):** Daily automatic snapshots (at most 1 per day) and manual backups are uploaded as JSON files to `My Drive/Personal-PA-Backups/`.
- **JSON Export / Import:** Export a portable JSON archive anytime or import with schema validation, duplicate detection, preview, and pre-import safety backup.

---

## 9. Static PWA Notes & Troubleshooting

- **`access_denied` during OAuth:** Add your email under **OAuth consent screen → Test users**.
- **`origin_mismatch`:** Ensure `https://USERNAME.github.io` (without trailing slash or repository path) is in **Authorized JavaScript origins**.
- **Notifications:** Scheduled reminders run while the Personal PA tab is open; as a static GitHub Pages PWA with no backend push server, reminders cannot fire when the browser is closed.
# Personal-PA
