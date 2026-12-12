CURSOR_BRIDGE_ACK

Issue number: 8

Original working branch: cursor/ops-2-0-a37a
Original commit SHA: 0e05e79a3631383bc7d41fd27c3036cf28c24c4e

Status: AWAITING_CHATGPT_REVIEW

## HTTP 403 permission blocker

The Cursor GitHub integration can read issue #8 and cannot create issue comments. `gh issue comment` returned GraphQL `Resource not accessible by integration` (`addComment`). `POST /repos/mafzalkalwardev/indus-ops/issues/8/comments` returned HTTP 403 with the same message. The active `gh` login is the Cursor app token. No other GitHub token is available in this environment. This file is the substitute channel.

## Frontend navigation technical plan

Receipt of issue #8 is acknowledged. The pilot stops after the plan. No application code, deploy, merge, secret access, or extra paid job is started from this communication test.

The hub is the only login. `indus-ops/src/page.ts` renders Overview, Missions, Inbox, Instruct, and Sign out. Each bot card links to `/bots/<id>/`. `indus-ops/src/index.ts` requires a hub session for `/bots/:name`, then proxies the bot HTML and injects the SSO header and `window.__INDUS_CSRF__` for a signed-in owner. A missing session gets "Sign in at the hub first." Mutating bot requests still need the CSRF header.

Seventeen agents use `renderBotPage` in `indus-bot-core/src/ui.ts`. That header is the mark, name, description, and status pill, with no link back to the hub. Commander and Scheduler do not use that shared page: `indus-commander-bot/src/page.ts` and the `page` function in `indus-scheduler-bot/src/index.ts`. Public routes (`/public/support`, `/public/analytics`, `/api/hooks/contact`) stay free of the owner navigation.

The plan is one visible Return to OPS link, `href="/"`, in the header of every owner-facing agent page. Through the hub proxy that GET returns the owner to the board on the same session. It does not send a CSRF token and does not change the cookie. The shared header covers Monitor, SEO, MailForge, Inquiries, Leads, Reports, Marketing, Security, Backup, DevOps, Content, Translator, CRM, Invoice, Support, Competitor, and Analytics. Commander and Scheduler get the same link in their own headers. Hub auth, the proxy, existing routes, and the public widget HTML stay as they are. The link stays relative so it uses the public hub origin rather than `127.0.0.1:41731`.

Tests would extend `indus-bot-core/test/core.test.ts` so `renderBotPage` contains `Return to OPS` and `href="/"`, and still contains the approval notice. The Commander and Scheduler page output would get the same assertion. `indus-ops/test/page.test.ts` stays the check that the hub tabs are unchanged. The live site would not be called. After review, a local sign-in check would open one shared bot, Commander, and Scheduler, follow the link, and confirm the hub session is still present, and the public support widget would be checked for the absence of that link.

No blocker for the plan itself. Implementation waits on review.
