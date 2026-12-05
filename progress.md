# GNH Command: PROGRESS

> Update this file every time you finish something. Tick the box, move the "NEXT UP" marker, and add a one-line note.
> Rule: only ONE item is "NEXT UP" at a time.

**Last updated:** 2026-12-03

---

## 👉 NEXT UP

**Session + refresh token service** (`userSessions`, `refreshTokens`)
File: `services/session.service.ts`

- [ ] `createSessionService`: enforce `maxConcurrentSessions`, revoke old live session on same device
- [ ] `issueRefreshTokenService`: new token family, store sha256 hash
- [ ] `rotateRefreshTokenService`: mark old token used, issue new one in same family
- [ ] Reuse detection: replayed token revokes whole family (`TOKEN_REUSE`)
- [ ] `revokeSessionService` (logout)
- [ ] `revokeAllSessionsService` (sign out everywhere)
- [ ] `listSessionsService`
- [ ] `setDefaultDeviceService`
- [ ] Quick test: login, refresh, replay old token, confirm family is revoked

---

## ✅ Done

- [x] Drizzle schema v2 (all tables, enums, relations, types)
- [x] Auth service (`auth.service.ts`)
  - [x] Register user (owner lock, identities, settings row)
  - [x] Lookups (by email, id, Clerk id, local identity)
  - [x] Link Clerk identity
  - [x] Login lockout (`recordFailedLoginService`)
  - [x] Password reset tokens (HMAC)
  - [x] Email verification codes + attempt limits
  - [x] `updateLastLoginService`
  - [x] `purgeExpiredAuthTokensService`

---

## 🔐 Step 1: Finish auth

- [ ] **Session + refresh token service** ← NEXT UP
- [ ] Login controller wiring (password check → session → access + refresh JWT)
- [ ] Auth middleware (verify access token, `requireOwner`)
- [ ] Login challenge service (`loginChallenges`, `devicePushTokens`)
- [ ] User settings service (`userSettings`, vault PIN set/verify + lockout)

## 🔔 Step 2: Notifications (cross-cutting)

- [ ] `createNotification` with `dedupeKey`
- [ ] Senders: Telegram, email, Expo push
- [ ] Retry + status updates (`pending → sent / failed`)

## 📱 Step 3: Daily-use core

- [ ] Shared sync helper (pull since timestamp, upsert with client id, soft delete)
- [ ] `offlineSyncQueue` service (idempotent via `clientMutationId`)
- [ ] `dailyTasks` (CRUD, Rule of Three, rollover)
- [ ] `focusSessions` (start/end, update task `actualMinutes`)
- [ ] `energyCheckIns`
- [ ] `healthLogs` (+ burnout warning logic)
- [ ] `brainDumps` (capture + convert)
- [ ] `contextBookmarks`
- [ ] `fieldNotes`

## 💰 Step 4: Money (in this order)

- [ ] `clients`
- [ ] `invoices`
- [ ] `mpesaStkRequests` + `paymentEvents` (STK push, callback match, idempotency)
- [ ] `moneyTransactions` + `savingsBuckets` (update bucket in same transaction)
- [ ] `subscriptions` + renewal alert job

> Reminder: money maths with `decimal.js` or SQL, never JS floats.

## 🗂️ Step 5: Projects

- [ ] `projects`
- [ ] `projectBoardItems`
- [ ] `ventureNotes`
- [ ] `codeSnippets`

## 🖥️ Step 6: Monitoring + security

- [ ] `monitorTargets`
- [ ] Checker job → `monitorChecks`
- [ ] Open/close `monitorIncidents`
- [ ] Retention job for old `monitorChecks`
- [ ] `securityEvents`
- [ ] `securityChecklistItems`

## 📚 Step 7: Everything else

- [ ] `studyTopics` / `studyItems`
- [ ] `periodicReviews` (build late, it aggregates other modules)
- [ ] `milestones`
- [ ] `playbookRules`
- [ ] `gearItems`
- [ ] `mediaAssets` (Cloudinary, signed URLs)
- [ ] `vaultItems` (AES-256-GCM + PIN check)

---

## 📝 Notes / decisions log

| Date | Note |
|------|------|
| 2026-12-03 | Schema v2 finalised. Auth service done. Starting sessions. |

---

## How to use this file

1. Look at **NEXT UP**. That is the only thing you work on.
2. When every box under it is ticked, move it to **Done**.
3. Copy the next unchecked item from the steps below into **NEXT UP**.
4. Add a line to the notes log if you made a decision you might forget.
5. Don't skip ahead. Later steps depend on earlier ones.