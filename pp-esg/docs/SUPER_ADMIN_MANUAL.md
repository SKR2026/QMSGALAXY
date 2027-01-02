# Super Admin manual

## First-time setup, in order
1. **Settings → Company**: name, address, logo, theme colour, financial year start.
2. **Plant Management**: add each plant. Deactivate rather than delete.
3. **ESG KPI Master**: *Load standard KPI library*, then edit targets, evidence requirement and applicable plants; add your own.
4. **User Management** (or **Bulk Upload**): create users, choose roles and plants.
5. **KPI Assignment**: plant → tick KPIs → Maker → Checker → frequency → start month → due day. This is done once; new periods open by themselves.
6. **Settings → Workflow and reminders**.

## KPI formulas
Use names and `+ - * / ( )`, e.g. `recycled / generated * 100`, and give each name a label.
Unit, value type and formula are fixed once data exists; create a new KPI instead.

## Approvals
**Super Admin Approvals** holds Checker-approved entries. Approve (locks the record) or return with remarks.
To correct an approved record: open it from **All Submissions** → *Reopen for correction* with a reason.

## Changing people
**KPI Assignment → Change** for one record.

When someone is replaced: **User Management** (or **KPI Assignment**) → **Transfer KPIs by user ID**. Create the new user first, type the old and new Employee ID, press **Check**, then **Confirm transfer**.
- Every record not yet finally approved moves, including those waiting with the Checker or Super Admin.
- The new user is given the Maker/Checker role and plant access needed; the check lists this before you confirm.
- A record where the new user would be both Maker and Checker stays where it is and is listed.
- Tick *deactivate* to close the old login in the same step. Approved records keep the old name.

## Sub-menus and graphs
Dashboard → Environment / Social / Governance has one sub-menu per topic, with views by location, month, quarter and year.
1. **ESG KPI Master → Load ESG graph-list KPIs** adds the data KPIs behind the graph list. Deactivate those you do not report.
2. **KPI Assignment**: the *Sub-menu* box narrows the KPI list.
3. A KPI's **Sub-menu** and **Pie chart** fields decide where it appears. Slices are written `Chart name=Slice`.

## Conversion factors
Only the Super Admin can add, change or delete them (**Conversion Factors**). Energy (GJ) and GHG (tCO2e) are calculated from approved source figures with the factor in force for that month.
- Nothing is applied until you save it. Check the suggested figures against your bills and reporting standard; fuel densities are assumptions and fuel emissions are CO2 only.
- For a new year, add a new factor with its starting month. Do not overwrite the old one.
- Do not give a factor to two KPIs that record the same energy (for example *Electricity consumption* and *Electricity purchased*), or it is counted twice.
- **KPI Assignment**: choose plant, KPIs, Maker, Checker, a frequency (monthly, quarterly, half-yearly or yearly), a start month and the due day. New periods then open by themselves until you press **Stop**.
- **Excel / PDF**: the buttons at the top export the lists on the open screen (all pages, current filters). Charts are not included. **Reports** and **BRSR Report** keep their own buttons.
- **KPI search**: *All Submissions* or *ESG KPI Master* → type a code or name.
- **Entering for a Maker**: **Data Entry** lists every open entry (filter by plant, Maker, KPI). **Bulk Upload → KPI data** does the same by Excel. It is marked as entered by you, goes to the Checker, and you can then approve it. Approved entries must be unlocked first.
- **Approving directly**: the Super Admin can skip the Maker and Checker steps: **Save and approve** on an entry, tick entries and **Approve selected** (Data Entry, Checker Approvals), or tick **Approve KPI data directly** in Bulk Upload. The history and audit trail show a direct approval.
- **Locked entries**: finally approved entries show a lock. The Maker opens one (My Submissions) and presses **Request unlock** with a reason. You see it under Super Admin Approvals → **Unlock requests**: unlock or reject. An unlocked entry goes through Checker and Super Admin again.
- **Super Admin Approvals**: open an entry to approve or return it, or tick several and press **Approve selected**.
- Calculated GJ and tCO2e appear on the dashboard only; they are not in the PDF/Excel reports and do not affect scores.

## Reports, audit, mail
**Reports**: twelve report types in PDF and Excel. **Audit Trail**: who did what, with old and new values.
**Settings → Email notification log**: sent, failed (retried daily, except password links) and suppressed mail.

## Demo data
Settings → *Add demo data*. The demo login password is created for you and shown once. The view switches to **Data: Demo**.
Demo and live data never mix and demo users get no email. Prefer the separate demo project for training.

## Start Fresh
Sign in again first (needed within 5 minutes).
- **Clear demo data**: type `CLEAR DEMO DATA`.
- **Complete reset**: take the backup, tick what else to remove, type `RESET ALL DATA`. Audit logs and Super Admins remain.
  The backup does not contain evidence files; see DEPLOYMENT.md §6.

## Deleting entries and users
- *All Submissions*: tick entries → **Delete selected** → type `DELETE`. Removes the entry, its assignment, history and documents. The audit trail keeps the figures.
- *User Management*: **Delete** or **Delete selected**. A user who is still Maker or Checker on open entries cannot be deleted.

## Bulk upload of past data
*Bulk Upload → Past data*: for periods already ended. Saved as finally approved without Maker/Checker review; replaces the existing figure for the same plant, KPI and period.

## Notification bell
The bell at the top shows each user their own notifications (assignments, submissions, returns, approvals, reminders), whether or not email is switched on. Click one to open the record.

## BRSR report
**BRSR Report** (Super Admin, Management, Plant Admin): Section A, Section B and the nine principles of Section C, for the chosen year and the one before, with PDF and Excel download.
- Figures fill from finally approved KPI data. Text items are typed by the Super Admin with **Enter responses for this section**.
- Enter turnover under Section A to get intensity figures (shown per INR crore, company-wide view only).
- Items with nothing to show are marked *Not reported*.
- It lists the essential indicators, not the leadership indicators. It is a working draft: some SEBI tables need more detail than the KPIs hold, and there is no XBRL file. Check it against the current SEBI format before filing.

## Sankey Flow and Net-Zero Tracker
- **Sankey Flow**: energy, GHG, water and waste flows for one year, from approved data. Energy and GHG need conversion factors.
- **Net-Zero Tracker**: the Super Admin sets base year, target year and percentage reduction. Each completed year is compared with a straight-line pathway. Emissions come from your conversion factors; if none apply to the base year, from ENV-005 and ENV-006. Offsets are not counted.

## Running for many years
- Lists show 100 records a page, and approval queues read only what is waiting, so old years do not slow them.
- The Dashboard reads the chosen year and the year before. It grows with entries per year, not with total history.
- Screens reuse figures for a short time. Your own changes show at once; other people's within a minute on work queues and five minutes on charts and reports.
- The server keeps record lists in memory until something changes. If you edit data in the Firebase console, allow ten minutes.
- The in-app backup reads the whole database and large files stay in Storage only. As data grows, rely on scheduled Firestore backups (DEPLOYMENT.md §6).
- Evidence files are the main storage growth.

## Calculated totals are not assigned

Once a conversion factor is saved, the app calculates these from the source figures and leaves them out of KPI Assignment: ENV-001 total energy, ENV-002 renewable energy, ENV-004 fuel consumption, ENV-005 Scope 1, ENV-006 Scope 2 and ENV-008 carbon footprint. Each is left out only after a factor that feeds it is saved. Scope 3 (ENV-007) is still assigned and entered. Delete any assignments of these made earlier.

## Load default factors

**Conversion Factors → Load default factors** lists the built-in figures: fuels, electricity and refrigerants, other countries' grids, water and waste, raw materials, transport, downstream use, commuting and business travel. Tick what you need, choose the KPI that holds each quantity (or let it create one), and press **Save ticked factors**. Saved figures are never overwritten. Figures marked "CarbonOps GHG calculator" come from the file supplied by the company and should be verified before reporting. Scope 3 factors add to total GHG emissions.

## Supplier factors for purchased materials
A material bought from a supplier has an average **Scope 3** factor in Conversion Factors. When entering data for such a KPI, choose **Emission factor to use**:
- **Average**: enter only the weight.
- **Supplier's own factor**: enter the weight, the supplier's factor, the supplier name and document, and (if the supplier supplied only part) the quantity from that supplier.

The supplier's factor replaces the average for that quantity; the rest uses the average, so nothing is counted twice. One entry holds one supplier factor: for several suppliers, enter their weighted average and combined quantity. Attach the supplier's declaration as the supporting document. Own fuel and electricity (Scope 1 and 2) always use the factors set by the Super Admin.

## Vehicle fuel from VEMS
1. Create KPIs for vehicle Diesel, Petrol (L or KL) and CNG (kg or MT), add their Scope 1 factors and assign them monthly.
2. **Bulk Upload → VEMS link settings**: choose the KPIs, match the plants, choose which vehicles count, save.
3. Choose a month that has ended, press **Preview**, then **Import as drafts**. The Maker reviews and submits as usual.

A figure typed by a person, and a submitted or approved entry, are never replaced. With automatic filling on, last month's untouched drafts are refreshed every morning.
