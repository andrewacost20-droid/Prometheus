# Releasing Prometheus

Two safety rules keep a bad update from reaching friends mid-workout:
**test on your own phone first**, and **know the rollback command**.

---

## Branches

| Branch | Who's on it | Purpose |
|---|---|---|
| `staging` | you only | Every change lands here first |
| `preview` | you + friends | Only tested changes get promoted here |

---

## 1. Test locally (fastest loop)

```powershell
cd C:\Users\Andrew\Documents\Project\VirgoApp
npx expo start --tunnel --clear
```

Scan with your phone. Run a real workout: log sets, edit a set, swap an
exercise, finish, check history. This catches most problems.

## 2. Push to staging (your phone, over the air)

```powershell
npx eas-cli update --branch staging --message "what changed"
```

Open the staging link on your phone. Confirm the app **starts**, an existing
workout **still opens**, and history **still shows your past sessions**.
Those three checks catch the failures that matter most.

## 3. Promote to friends

Only after step 2 looks right:

```powershell
npx eas-cli update --branch preview --message "what changed"
```

---

## Rollback (if something's broken)

List recent updates on the shared branch:

```powershell
npx eas-cli update:list --branch preview
```

Find the last known-good update's **group ID**, then republish it:

```powershell
npx eas-cli update:republish --group <GROUP_ID>
```

Friends get the working version on their next app open. Then fix the bug at
your own pace and go through steps 1-3 again.

---

## Before every release, quick check

```powershell
npx tsc --noEmit
```

Zero errors, or don't ship it.

If the change touched coach logic, also run the simulator:

```powershell
cd tools\sim
bash setup.sh
npx tsx brain_test.ts
npx tsx sim.ts
```

`brain_test.ts` must print `0 failed`; `sim.ts` must print an empty `fails` object.

---

## What updates do and don't touch

- **Never touched:** users' workout history, PRs, profile. That data lives in
  a database on their phone, separate from the code.
- **Automatic and safe:** database migrations. They add columns; existing rows
  keep everything.
- **Needs a fresh install:** exercise-library reclassifications. History is
  fine, but the library won't refresh on an existing install.
- **Reaches everyone instantly:** bugs. Hence steps 1-3.
