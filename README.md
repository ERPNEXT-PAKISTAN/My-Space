# My Space

<img src="my_space/public/images/my-space-check.svg" alt="My Space icon" width="88">

A personal workspace for Frappe and ERPNext v16: document entry, approvals, business reporting, employee information, and attendance in one place.

**App package:** `my_space` · **Main route:** `/welcomes` · **License:** MIT

## Features

| Tab | What it provides |
| --- | --- |
| **My workspace** | Permission-aware module navigation, common work shortcuts, document creation, recent drafts, open assignments, personal Expense Claims, and a setup checklist. |
| **Your team** | Employee ID card, organizational details, permitted manager and direct-report profiles, and the team list. |
| **Shift & attendance** | Assigned shift, today at a glance, employee check-in/out, daily IN/OUT report, and personal HRMS leave balances. |
| **Document Center** | Document search, separate entry/document statuses, inline review, approval selection, and native document actions. |
| **Business Flow** | Reporting tables grouped by business process, linked document references, date filters, and selectable columns. |

- Light and dark themes with responsive layouts.
- Dedicated Sales Order, Purchase Order, Sales Invoice, and Purchase Invoice forms.
- Explicit Save, continued draft editing, same-page Submit, and read-only submitted documents.
- Item lookup, barcode entry, quantity controls, company-filtered tax templates, and invoice Update Stock.
- Native Frappe permissions and ERPNext validations, with stale-document protection on draft updates and submission.
- Reporting defaults to **Today**, with **This week**, **This month**, **This year**, and **Custom range** options. Lists use 20-row pages; custom date ranges include at most 366 calendar dates, enforced on the server.
- Business Flow stays focused on reporting; entry and workflow actions remain in their dedicated interfaces.

## Screenshots

These pictures render the app's actual templates, styles, and UI rendering code with **synthetic demonstration data**. They are documentation previews, not captures of production employee or accounting records.

### My workspace

![My workspace: modules, document creation, drafts, and assignments](docs/screenshots/my-workspace.png)

### Your team

![Your team: employee ID card and direct reports](docs/screenshots/your-team.png)

### Shift & attendance

![Shift and attendance: shift schedule and today's IN/OUT report](docs/screenshots/shift-attendance.png)

### Document Center

![Document Center: modules, date filters, document statuses, and inline review controls](docs/screenshots/document-center.png)

### Business Flow

![Business Flow: process navigation, bounded reporting, and document references](docs/screenshots/business-flow.png)

### Dark theme

![Business Flow in dark mode](docs/screenshots/business-flow-dark.png)

## Requirements

- A working Frappe / ERPNext v16 bench. The declared dependency is `erpnext`.
- **HRMS** for employee, shift, and attendance features.
- Appropriate Desk roles and document permissions. Available modules, records, and actions follow the signed-in user's access.

**Flow is not required.** My Space includes its own visual assets, guide illustration, preferences, review code, and personal check-in APIs. Authentication uses the site's normal Frappe login page; My Space does not replace the global login page.

## Installation

The examples below use `~/frappe-bench` and the site name **`site1.local`**. Use your actual bench directory and existing site name consistently. `site1.local` and `sites1.local` are different names; `/path/to/frappe-bench` is only a placeholder.

With Frappe and ERPNext v16 already installed:

```bash
cd ~/frappe-bench
bench --site site1.local backup --with-files
bench get-app --branch main https://github.com/ERPNEXT-PAKISTAN/My-Space.git
bench --site site1.local install-app my_space
bench build --app my_space
bench --site site1.local migrate
bench --site site1.local clear-cache
bench --site site1.local clear-website-cache
bench restart
bench --site site1.local list-apps
```

If My Space has already been fetched into `apps/my_space`, skip `get-app` and follow the failed-installation recovery section below to pull the latest code first.

Open `/welcomes` on your site or select **My Space** on ERPNext Desktop. Guests are sent through the site's normal login page and returned to My Space.

For employee views, link an active Employee to the user's account, configure its shift, and set **Reports To** on team members. Check-ins record events; finalized Attendance remains subject to HRMS processing and configuration.

## Update an already-installed server

For a site where My Space is already installed and the checkout tracks `main`, update its existing checkout. `git pull --ff-only` uses the configured tracking remote, whether Bench named it `upstream` or you named it `origin`.

```bash
cd ~/frappe-bench
bench --site site1.local backup --with-files
git -C apps/my_space status --short
git -C apps/my_space pull --ff-only
bench pip install -e apps/my_space
bench build --app my_space
bench --site site1.local migrate
bench --site site1.local clear-cache
bench --site site1.local clear-website-cache
bench restart
bench --site site1.local list-apps
```

Preserve any local customizations before pulling. A normal update does not require another `get-app`, `install-app`, or `uninstall-app`. Refresh the browser with **Ctrl+Shift+R** after the update.

An installation still registered as `arabic` needs the coordinated rename migration described below, rather than these normal update commands.

## Recover from a failed installation

### Incorrect directory or site name

`cd: /path/to/frappe-bench: No such file or directory` means the example placeholder was copied literally. For the usual `frappe` account layout, use `cd ~/frappe-bench`.

`404 Not Found: sites1.local does not exist` means that exact site name is absent. Check the actual site directories:

```bash
cd ~/frappe-bench
find sites -mindepth 2 -maxdepth 2 -name site_config.json -printf '%h\n'
```

Use the same existing site name for installation, migration, and cache clearing.

### `InvalidRemoteException` from an older My Space checkout

Earlier releases accidentally declared a dependency on `flow`. A client bench without Flow could then fail in Frappe's `fetch_details_from_tag` / `find_org` dependency lookup. This dependency has been removed. **Do not install Flow to resolve this error.** Pull the current My Space version and retry installation:

```bash
cd ~/frappe-bench
bench --site site1.local backup --with-files
git -C apps/my_space pull --ff-only
bench pip install -e apps/my_space
bench --site site1.local clear-cache
bench --site site1.local install-app my_space
bench build --app my_space
bench --site site1.local migrate
bench --site site1.local clear-cache
bench --site site1.local clear-website-cache
bench restart
bench --site site1.local list-apps
```

`bench version` shows apps downloaded into the bench; `bench --site site1.local list-apps` shows apps actually installed on that site. Seeing `my_space` only in `bench version` means it still needs `install-app` on the target site.

## Routes

| Route | Purpose |
| --- | --- |
| `/welcomes` | Main My Space application |
| `/my-space-process` | Opens the Business Flow tab |
| `/my-space-sales-order` | Sales Order form |
| `/my-space-purchase-order` | Purchase Order form |
| `/my-space-sales-invoice` | Sales Invoice form |
| `/my-space-purchase-invoice` | Purchase Invoice form |

Use `?name=DOCUMENT-NUMBER` on an entry route to reopen an existing permitted document. Drafts remain editable when allowed; submitted and cancelled documents are read-only in these forms.

## Existing installations named `arabic`

The internal package is now **`my_space`** and the display name is **My Space**. A legacy installation requires a coordinated migration of its package, installed-app registry, module records, imports, and assets. Do not uninstall the old app as a rename procedure. Take a full site backup and preserve existing standard records during migration.

Legacy whitelisted API URLs are mapped to the new namespace in `my_space/compatibility.py` for clients opened before the rename. All current application code uses the `my_space` namespace.

## Development

The main website lives in `my_space/www/welcomes.*`. Shared entry forms use `my_space/entry.py` and `my_space/public/js/entry.js`; reporting uses `my_space/process.py`; document review is under `my_space/review/`.

After changes, rebuild bundled assets where needed, clear the site's cache, and restart web/workers after Python changes. Deployment checks should include intended-user permissions, draft save/update/submit behavior, report date limits, and light/dark/mobile views.

### Release checklist

- Run `bench --site <site> run-tests --module my_space.tests.test_standalone` and any focused ERPNext/HRMS integration tests affected by the change.
- Check the affected APIs as a user with the intended roles, including denied read/create/write/submit access and stale-document updates.
- For entry forms, verify draft create, edit, reload, submit/workflow actions, and validation failures without bypassing native ERPNext controllers.
- For reporting, verify date boundaries, paging, search, document references, and permission filtering on a representative site dataset.
- If HRMS is installed, verify linked employee self-service, leave balances, shift assignment, and check-in behavior. Also verify the app renders clearly when HRMS features are absent.
- Review keyboard and screen-reader behavior, narrow mobile layouts, light and dark themes, and loading, empty, and error states.
- Rebuild app assets, clear website/cache data, restart web/workers after Python changes, and never include site data or credentials in the app repository.

## License

[MIT](license.txt). Shared visual asset origins are noted in [Attribution](docs/ATTRIBUTION.md).
