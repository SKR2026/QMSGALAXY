# Migrating existing applications
Old license panels stay untouched until you approve retiring them. Move one application at a time.

| Stage | What to do | Enforcement | Move on when |
|---|---|---|---|
| Registered | Enter the app and copy its current license dates exactly | none | Dates match the old panel |
| Testing | Add the SDK to a staging copy of the app | none | Badge is right at 3 screen widths; test email received |
| Parallel | Release to production; pass `legacyStatus` so CLMS compares | none | "matches" for an agreed period (suggest 2–4 weeks) |
| Live | Add server-side checks, choose the policy, remove the old check | your chosen policy | Owner signs off |

`legacyStatus` is the old panel's answer: `CLMS.init({ ..., legacyStatus: () => oldPanelSaysExpired ? "expired" : "active" })`. The application page shows whether it agrees.

**Notifications:** reminders send from the moment an application is registered with notifications on. If the old panel also emails, untick "Email notifications" until you switch.

**Back out:** set the stage to Parallel (restrictions lift at the next validation, within an hour or on reload) or remove the script tag. Server-side rules lift at the next sync.

Retire an old panel only after written approval, and keep an export of its data.
