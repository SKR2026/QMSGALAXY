# Acceptance checklist
"Local" = automated tests here with an in-memory database and Chromium. "UAT" = must still be checked on your real Firebase project.

| Criterion | Local | UAT |
|---|---|---|
| Multiple companies and applications | Passed | ☐ |
| New app added from the panel, no code change | Passed | ☐ |
| Each app receives its own license data | Passed | ☐ |
| Badge does not overlap header content | Passed on 7 sample headers | ☐ each real app |
| Desktop, tablet, mobile widths | Passed (Chromium) | ☐ Safari, Firefox, real phones |
| Badge hidden when no safe space | Passed | ☐ |
| Expiry calculations | Passed | ☐ |
| Emails at configured intervals | Logic passed with a fake mailer | ☐ real SMTP and schedule |
| No duplicate notifications | Passed | ☐ |
| Expired/suspended follow policy | Passed (browser) | ☐ server rules per app |
| Existing apps unaffected | Policies off until Live | ☐ |
| Unauthorized users cannot modify | Role checks passed | ☐ deployed rules |
| Secure validation | Signature, origin, secret tests passed | ☐ penetration test |
| GitHub deploys to Firebase | Not run | ☐ |
| Backup restore rehearsed | Not run | ☐ |
