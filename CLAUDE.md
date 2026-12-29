# App launch standard — Creative Mind IT Solutions

Every new feature and every new app must meet these 20 points. Skip a point only
when it does not apply to this app, and say so in the pull request.

**Fast**
1. Cache data that is read often (short time limit; clear it after a change). Add Redis only when several servers share the load.
2. Search boxes wait about 250 ms after typing before they search.
3. Images load lazily and are sized for the screen.
4. Lists load in pages. Never fetch or draw everything at once.

**Polished**
5. Loading placeholders instead of a blank screen or a lone spinner.
6. Taps show their result at once and go back if saving fails.
7. Works on every phone width (360 px and up) and on desktop.
8. Empty lists say what to do next. An error never looks like an empty list.

**Secure**
9. Passwords are hashed by the auth provider. Never store them ourselves.
10. Secret keys live on the server or in the device's secure storage. Never in web code or the repo.
11. Roles are enforced on the server (database rules), not only hidden in the screen. Logged in does not mean staff.
12. Database queries use parameters. All user text is escaped before it is shown.
13. Public forms, logins and codes have rate limits.

**Handles more users**
14. Keep servers stateless so the host (Vercel / Supabase) can balance the load.
15. Slow work (video, bulk messages, imports) runs in a background queue.
16. Circuit breaker: when a service keeps failing, stop calling it for a while and show a clear message.
17. Payments, orders, bookings and posts carry a unique id, so a retry never does the work twice.

**Reliable**
18. Automatic backups, with a restore that has been tested.
19. Every network call has a timeout. Only calls that are safe to repeat are retried.
20. A bad update can be rolled back: automatically where the platform allows it, otherwise in one step.

Before release: run the tests, try it with no internet, and try it on a slow connection.

## How this app does it
- `lib/http.js`: timeouts, read-only retries, rate limit, id and link checks, login state. Use `fetchT`, never bare `fetch`, in `api/`.
- `lib/instagram.js`: 1-minute cache and at most 8 calls at a time.
- `supabase/functions/ip-api`: the queue for scheduled posts. A job is claimed before it runs, so a post can't go out twice.
- Backups: `scheduled_posts` relies on the Supabase plan's own backups; analytics stay in the browser (JSON export).
- Load balancing and rollback come from Vercel (Deployments → Instant Rollback).
- Not done: circuit breaker, loading placeholders, moving Instagram tokens out of browser storage.
- Run `npm test` before every pull request.
