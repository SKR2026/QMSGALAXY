# Acceptance checklist

"Local" = verified before delivery with in-memory storage (`npm test`, `tests/ui_test.py`).
"Dev" = **still to do** on your Firebase dev project. Do not sign a row off until Dev is ticked.

| # | Test | Local | Dev | What to do on Dev |
|---|---|---|---|---|
| 1 | Login for every role | Partly (stand-in sign-in; admin, maker, checker, management) | ☐ | Sign in as each of the 5 roles; reset a password; deactivate a user |
| 2 | Plant access restrictions | Passed | ☐ | As a Maker of plant A, confirm nothing of plant B appears |
| 3 | KPI-wise assignment | Passed | ☐ | Assign, reassign, repeat 12 months |
| 4 | Bulk user upload | Logic passed (preview, row errors) | ☐ | Upload 10 users; check mail |
| 5 | Bulk KPI upload | Passed | ☐ | Upload the template |
| 6 | Maker data entry | Passed | ☐ | Include a formula KPI and a file |
| 7 | Submission locking | Passed | ☐ | Try to edit after submit |
| 8 | Checker approval | Passed | ☐ | |
| 9 | Checker rejection | Passed | ☐ | Try without remarks |
| 10 | Resubmission | Passed | ☐ | Check both versions are listed |
| 11 | Final approval | Passed | ☐ | Then reopen and re-approve |
| 12 | Gmail notifications | Message generation and no-duplicate only | ☐ | `redirect` mode: walk one record through; run the scheduler job from Cloud Console |
| 13 | Excel export | Passed (all 12 types) | ☐ | Open in Excel |
| 14 | PDF export | Passed (all 12 types) | ☐ | Check logo and sign-off |
| 15 | Logo restriction | Passed | ☐ | |
| 16 | Demo data | Passed | ☐ | Time it; 120 entries |
| 17 | Start Fresh | Passed | ☐ | Both options |
| 18 | Audit trail | Passed | ☐ | |
| 19 | Mobile | Dashboard at 390 px | ☐ | Data entry and approval on a real phone and tablet |
| 20 | Firebase deployment | Not run | ☐ | DEPLOYMENT.md §1–3 |
| 21 | GitHub deployment | Not run | ☐ | Push to `develop` |
| 22 | Backup and recovery | Logic passed | ☐ | Restore a backup into an empty project |

Also before production: security rules (try a direct Firestore read from the browser console; it must be refused),
and a load test with your expected plants × KPIs × months.
