# Phase 2 — Push / FCM (deferred)

Inbox campaign fan-out (`NotificationCampaign` → `UserNotification`) ships first.
Push delivery is **out of this PR** and follows once web Agent/Bidder inboxes are live.

## Planned follow-up

1. **`DeviceToken` model** — store FCM registration tokens per user (bidder-app / future agent app), with platform and lastSeen.
2. **Send hook** — after inbox insert in `NotificationService.create`, enqueue/send FCM to matching device tokens for the audience (respect mute / PushNotifications settings).
3. **SA settings wiring** — connect existing Super Admin `PushNotifications` forms (Bidder App / Agent Dashboard settings: FCM server key, enable toggles) to persisted config; do not hard-code keys in the repo.
4. **bidder-app** — register token on login, consume the same `/notifications` inbox contract already used by web panels.

## Not in Phase 1

- No DeviceToken collection or routes
- No FCM client / admin SDK calls on campaign send
- No changes to PushNotifications settings UI beyond existing placeholders
- Agent home “expiry/subscription” bell remains a separate system-notice path
