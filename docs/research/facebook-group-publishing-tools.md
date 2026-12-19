# Facebook group publishing tools: ecosystem survey

Research note. Read-only investigation; no application code, tests or configuration were changed.
Deliverable requested for planning; the only file written is this document.
Compiled 2026-12-18. Web sources, Chrome Web Store listings and GitHub metadata were accessed on
that date unless a source carries its own checked/updated date.

Scope: which existing products (SaaS, extensions, open source, automation platforms, WordPress
plugins, desktop tools) can still publish into Facebook groups, and by what mechanism.
The personal-profile side of the problem is covered by the companion note
[facebook-profile-publishing.md](facebook-profile-publishing.md); this note does not repeat its
OAuth/profile analysis and focuses on the group-tool ecosystem.

---

## TL;DR

1. **Third-party API publishing into groups is dead.** Meta deprecated the Groups API
   (`publish_to_groups`, `groups_access_member_info`) with Graph API v19.0 on 2024-01-23 and
   removed it from every version on **2024-04-22**. After that date no app can post into a group
   through Meta's public API, and group admins can no longer install apps in a group.
2. **Large schedulers fall into two buckets:** reminder-only tools that notify the user and let
   them finish the post in the Facebook app (Publer, Buffer, SocialBee, Vista Social, Postcron),
   and tools that simply dropped groups (Zoho Social, SocialBu, NapoleonCat, Metricool, Later).
   Hootsuite's public FAQ still mentions groups, but its current help lists Pages only.
3. **Meta's own scheduler inside a group still works** for admins and moderators (recurring posts
   for admins via Admin Assist). Meta Business Suite is partly supported at best; which groups
   appear there is undocumented and disputed. Creator Studio is gone.
4. **Every browser extension that still posts to joined groups is user-session automation**:
   it drives the signed-in browser (DOM composer or Facebook's internal web requests). None has
   official API access. Vendors market "ban-safe"/"anti-ban" pacing, spintax and image variation;
   none can guarantee an account will not be restricted, and store reviews report Facebook
   warnings and blocks.
5. **Open-source group posters are almost all abandoned** Selenium/Playwright/Puppeteer scripts
   (the most-starred ones last pushed in 2014-2021). They automate a logged-in session; a few
   recent repos are active but tiny.
6. **Automation platforms lost group actions:** Zapier's and Make's Facebook Groups apps stopped on
   2024-04-22. What remains is browser automation (Airtop templates), cookie-based community nodes
   that openly warn they violate Facebook's terms, and Apify actors that ask for cookies. Apify's
   own Facebook Groups Scraper (read-only) still works for public groups.
7. **No credible CAPTCHA bypass exists in the tooling reviewed, and none should be integrated.**
   Where tools handle checkpoints at all, the human solves them. Some tools do use stealth plugins,
   spintax and image mutation to look less automated; that is evasion-adjacent and carries the same
   account risk.

---

## 1. Mechanism classes used in this report

The classes match the companion profile note so the two documents read together.

| Class | Mechanism | Who uses it | Meta's position |
|---|---|---|---|
| **A** | Official API (Graph API) | Page publishing only | Supported for Pages; no group publishing since 2024-04-22 |
| **B** | Reminder / handoff: tool schedules, notifies, human finishes in the Facebook app | Publer, Buffer, SocialBee, Vista Social, Postcron | Not an API integration; user posts manually |
| **C** | User-session browser automation (extension or desktop app in the user's logged-in browser, DOM or internal web requests) | Chrome/Edge extensions, desktop posters, most OSS scripts | Conflicts with Meta's automated-access terms; enforcement is behavioral |
| **D** | Server-side session automation (cookies/session held by a service) | Apify actors, cookie-based WordPress/n8n nodes, hosted-browser products | Same conflict, plus credential custody |
| **E** | Scraping / read-only | Apify Facebook Groups Scraper, Forage, RapidAPI data APIs | Not publishing; public groups only |
| **N** | Meta-native surface (inside Facebook's own UI) | Group composer scheduler, Admin Assist, Business Suite, Page share, group email | Allowed by definition; features vary by role |
| **X** | Dead for groups | Creator Studio, Hootsuite groups, Zoho Social, SocialBu, Zapier, Make, Blog2Social, ... | No group publishing route left |

---

## 2. What changed in April 2024

| Date | Event | Source |
|---|---|---|
| 2018-04-04 | Groups API requires app review plus approval from each group admin | Meta data-access update (summarised in [Multigroup Poster's timeline](https://multiplegroupposter.com/blog/facebook-groups-api-discontinued/)) |
| 2024-01-23 | Graph API v19.0 deprecates the Groups API and its permissions; group admins can no longer install apps | [Meta Graph API v19.0 changelog](https://developers.facebook.com/docs/graph-api/changelog/version19.0) |
| 2024-02-05 | TechCrunch reports the removal and the impact on developers and customers | [TechCrunch](https://techcrunch.com/2024/02/05/meta-cuts-off-third-party-access-to-facebook-groups-leaving-developers-and-customers-in-disarray/) |
| 2024-04-22 | Removal applies to all API versions; every group-publishing app stops | v19.0 changelog; vendor notices below |
| 2024-05-22 | Zapier's Facebook Groups app becomes fully unavailable (view-only until then) | Zapier notice (summarised by [Multigroup Poster](https://multiplegroupposter.com/blog/facebook-groups-integration/)) |

Meta's stated reason was spam and community protection (as reported by
[SocialRails](https://socialrails.com/blog/how-to-post-to-multiple-facebook-groups), updated 2026-08-03).
The practical consequence: a group post can now only be created by a human in Facebook's UI, by
Meta's own scheduler, or by software driving a human's browser session.

---

## 3. SaaS schedulers and social-media managers

Checked against each vendor's own help/FAQ where available. "Posts to groups today" means a
person can get scheduled content into a group; it does **not** mean the tool publishes it.

| Tool | Posts to groups today? | Mechanism | Key facts |
|---|---|---|---|
| **Publer** | Yes, as a reminder only | B | Connect the group by URL; at the scheduled time the Publer mobile app pushes a notification, the user opens Facebook and finishes the post. No insights or post syncing for groups. Help page updated 2026-11-06: [How to connect Facebook Groups](https://publer.com/help/en/article/how-to-connect-facebook-groups-1lrfn2h/). Free plan allows up to 10 Facebook posts a day per its FAQ. |
| **Buffer** | Yes, as notification publishing | B | Same reminder flow, requires Buffer mobile app. Help: [Connecting and publishing to your Facebook Group with Buffer](https://support.buffer.com/en-us/articles/connecting-and-publishing-to-your-facebook-group-with-buffer-VevqG0mHZG). Announced 2024-05-01: [Buffer blog](https://buffer.com/resources/scheduling-facebook-group-posts-with-buffer/). |
| **SocialBee** | Yes, through "Universal Posting" | B | Group is added as a Universal Profile; mobile push notification at post time; caption copied to clipboard. Help: [How to schedule posts on Facebook Groups](https://help.socialbee.com/hc/en-us/articles/29979185766935-How-to-schedule-posts-on-Facebook-Groups). |
| **Vista Social** | Yes, reminder notifications (mobile or email) | B | Connect by group URL; direct publishing is not available for groups. Help: [Connecting your Facebook Group](https://support.vistasocial.com/hc/en-us/articles/29625007580827-Connecting-your-Facebook-Group-to-Vista-Social), [Auto-publishing vs notification reminders](https://support.vistasocial.com/hc/en-us/articles/14736118034715-Auto-Publishing-vs-Notification-Reminders). |
| **Postcron** | Yes, as a reminder only | B | Works for admins **and plain members**; the Postcron app (Android/iOS, updated 2025-08-27) delivers the notification. FAQ last updated ~6 months before access: [Can I post to Facebook Groups with Postcron?](https://tickets.postcron.com/kb/faq.php?id=117). |
| **Hootsuite** | Not verified; treat as no | X / unclear | Its public FAQ claims profile/Page/group posting ([Hootsuite integrations](https://www.hootsuite.com/platform/integrations)), but current help only describes Pages, and the Groups API permission is gone. A 2026 source-by-source check could not confirm group publishing: [Group Posting analysis](https://groupposting.com/group-posting/can-hootsuite-post-to-facebook-groups/). |
| **Metricool** | No | X | "Publish posts directly into Facebook Groups" is listed as a Meta limitation; only sharing a link to a group is supported. [Metricool API limitations](https://help.metricool.com/api-limitations-per-social-network-n7zlr). |
| **SocialBu** | No (auto-posting to groups stopped) | X | "Meta has discontinued the Facebook Groups API from April 22, 2024. SocialBu will no longer auto-post to Facebook Groups." [SocialBu help](https://help.socialbu.com/articles/5644214-adding-and-managing-facebook-pages-through-socialbu); AppSumo Q&A repeats it. |
| **NapoleonCat** | No | X | "At the moment, Facebook group management isn't available" (2026-04-08): [NapoleonCat help](https://brain.napoleoncat.com/en/articles/8185411-does-napoleoncat-support-facebook-groups). |
| **Zoho Social** | No, removed 2024-04-22 | X | Groups removed from every plan; scheduled group posts were moved to Drafts: [Zoho notice, 2024-03-30](https://help.zoho.com/portal/en/community/topic/discontinuing-facebook-groups-due-to-api-deprecation). |
| **Later** | No | X | Pages only; help says groups are unsupported ([Later help](https://help.later.com/en/articles/14682817), via the companion note). |
| **Simplified, Sprinklr, Cloud Campaign, Make** | No, dropped in April 2024 | X | Vendor notices collected in [facebook-profile-publishing.md](facebook-profile-publishing.md) §2 and in [Multigroup Poster's integration roundup](https://multiplegroupposter.com/blog/facebook-groups-integration/). |

**Pattern:** after April 2024 the only compliant SaaS behaviour is a reminder workflow (class B).
Reminder tools can connect groups where the user is a plain member, precisely because there is no
API permission involved; the user's own Facebook app does the publishing.

---

## 4. Meta-native options

| Surface | Status for groups | Details | Source |
|---|---|---|---|
| **Scheduler in the group composer** | Works for admins and moderators | Start typing, click the calendar icon, pick date/time, Schedule. Not available in mobile browsers. | [Facebook Help 124331564818285](https://www.facebook.com/help/124331564818285) |
| **Recurring posts via Admin Assist** | Admins only | Daily/weekly/monthly custom posts; the next copy appears in Scheduled Posts 24h before publishing; the admin who set it up is the author. | Facebook Help 124331564818285 |
| **Meta Business Suite** | Partial / contested | Meta's Business Help lists a Facebook Group among "Post to" destinations and the Planner has a "Facebook groups" filter ([Business Help 942827662903020](https://business.facebook.com/business/help/942827662903020), [Planner help 1678733516458988](https://www.facebook.com/business/help/1678733516458988)). Which groups appear is undocumented. Third-party guides say only groups linked to a Page you manage; SocialBee and MGSA describe that, while Buffer says Business Suite does not support groups. It is not a route for ordinary members. | Companion note §1.2; [Buffer guide](https://buffer.com/resources/how-to-schedule-facebook-posts/); [MGSA summary](https://mgsapro.com/blog/meta-business-suite-post-to-groups) |
| **Creator Studio** | Dead | The classic dashboard was retired in 2023 and folded into Business Suite. In June 2026 Meta reused the name for an AI companion app that does not schedule posts. | [The Verge, 2026-06-25](https://www.theverge.com/tech/956668/meta-facebook-creator-studio-ai-app-relaunch) |
| **Page post, then Share to a group** | Works, with limits | Post to a Page through the Graph API (what Grupora's `official_graph` adapter does), then a human shares it into groups from Facebook. Groups can refuse Posts from Pages; sharing is manual on desktop. | [Group Posting guide](https://groupposting.com/group-posting/can-hootsuite-post-to-facebook-groups/) |
| **Email to a group address** | Legacy; unverified in 2026 | Groups can have an address like `name@groups.facebook.com`; email sent there (from the member's Facebook email) appears as a group post. Used by old IFTTT applets. Some 2026 guides say groups often still retain the address, but no current Facebook documentation was found confirming it. | [IFTTT applet](https://ifttt.com/applets/kQSgwDAv-posting-to-a-facebook-group-every-hour); [2016 write-up](https://peroty.pika.page/posts/using-facebook-group-emails-to-post-updates) |

**Bottom line:** Meta's only documented group scheduling is inside the group, for people with an
admin or moderator role. Business Suite is worth testing with a specific group but must not be
promised in the product.

---

## 5. Browser extensions (Chrome / Edge)

All entries are class C: they run in the user's own logged-in browser. None is Meta-authorized.
"Users" and "ratings" are Chrome Web Store figures as reported by the listed source; they are
approximate and change daily. Firefox is effectively unserved: the main vendors explicitly support
only Chrome/Edge (Multigroup Poster's docs say Firefox and Safari are not supported).

| Extension | Users / rating | Price | Mechanism and notes | Last activity |
|---|---|---|---|---|
| **Multigroup Poster** (formerly FB Group Bulk Poster) | 5K users, 131 ratings, 4.9 | Free 6 runs; $9.99/mo or $69.99/yr | Bulk post/share to 50+ joined groups; Fast mode sends Facebook's internal web requests, Safe mode fills the visible composer; spintax, image spintax, delayed first comments, buy/sell listings, MCP connector. Vendor claims "account-safe", not guaranteed. [Store](https://chromewebstore.google.com/detail/multigroup-poster-%E2%80%93-faceb/bffigfjkllaipccbpnmckgfhmdmlgdda) · [docs](https://multiplegroupposter.com/llms.txt) | Store update 2026-12-17 |
| **Group Posting (Group Posting Pro)** | 4K users, ~144 ratings, 4.1 | Free Lite; paid Plus/Pro | Direct API (internal GraphQL) or Classic DOM posting; schedules, campaigns, AI writing, Lead Radar. Review summary flags "Facebook warnings or account blocks" among recurring negatives alongside praise for time savings. [Store](https://chromewebstore.google.com/detail/group-posting-ai-group-au/ihkdflhmhcaldfmliekcmbbfhfeeemie) · [review digest](https://chrome-stats.com/d/ihkdflhmhcaldfmliekcmbbfhfeeemie/reviews) | Store update 2026-12-14 |
| **PilotPoster** | ~620 users, 6 ratings, 4.5 | $47/mo or $390/yr; agency $199-500/mo | Extension plus web dashboard; posts to joined groups and profile; scheduling, recurrence, spintax/AI rewrite, first comment, "Safety Autopilot". Markets itself as "ban-safe!". [Pricing](https://www.pilotposter.com/pricing/) · [FAQ](https://docs.pilotposter.com/faq/) | Store update 2026-11-15 |
| **MaherPost** | Not stated | Not checked | Posts to joined groups, schedules, spintax, random delays, live log. [Store](https://chromewebstore.google.com/detail/maherpost-facebook-group/nlbgbpopjgdbdpbbmedafmlbfejopgid) | Undated in search result |
| **Grovo Group Poster** | Not stated | Free 3 sessions; $14.99/mo or $149/yr | Per-group rules, spintax, first comments, CSV import, re-send to remaining groups. [Store](https://chromewebstore.google.com/detail/post-to-multiple-facebook/kdnccpgggioblhlmckidkolgfkblbenf) | Undated |
| **Postly** | Not stated | Free tier; paid subscription | Posts to joined groups, schedules once/daily/weekly/monthly, spintax, AI writer, profile or Page identity. [Store](https://chromewebstore.google.com/detail/postly-auto-poster-schedu/kphceeoapdpbnlaopglbihakgmeclhhe) | Undated |
| **MGSA (Multiple Group Share Assistant)** | Not stated | Free (watermark) | Shares an existing post to many groups with randomized delays; scheduling in beta for groups you own/admin; never asks for the FB password. [Store](https://chromewebstore.google.com/detail/share-post-to-multiple-fa/mjdcihdmcknblacgdccgaeihdodfmffe) | Undated |
| **SimplePoster** | 431 users, 9 ratings | Paid tool, price not checked | Windows Chrome only; human-typing simulation, jitter, daily caps, risk meter. [Site](https://simpleposter.app/) | Store update 2026-11-15 |
| **NinjaPoster** | 553 users, 25 ratings | Not checked | Group auto-poster. | Store update 2026-03-04 |
| **SafePoster** | 112 users, 0 ratings | Not checked | Group auto-poster. | Store update 2026-04-08 |
| **Post Booster** | 186 users, 4 ratings | Not checked | Group auto-poster; registered trader. | Store update 2026-09-17 |
| **Groups Auto Poster & Automation Assistant** (goizan.tools) | 858 users, 3.8, 40 ratings | Not checked | Multi-group posting/scheduling. Independent review digest notes account blocks/restrictions among negative themes. [ExtWise](https://extwise.com/extension/facebook-groups-auto-poster-post-scheduler-automation-assistant/) | Analyzed May 2026 |
| **Group Poster** (studioyona8) | Not stated | Not checked | Four paces from Safe (2-5 min, 25/day) to Turbo (8-20 s, 100/day, cap can be disabled); auto-stop on warnings. [Site](https://facebook-group-poster.studioyona8.com/) | Undated |
| **GroupBlitz** | Not stated | First 20 posts free; from $19/mo (or $12.42/mo yearly) | Chrome extension; posts one group at a time; stops on Facebook warning. [Site](https://groupblitz.com/) | Undated |
| **AutoGP** | Not stated | Free extension (10 posts); AutoGP Cloud $79/mo (Cloud listed as paused) | Chrome extension posting from the user's browser; Cloud runs a browser in the cloud, i.e. class D. [Site](https://autogp.ai/) | Undated |

**What reviews actually say.** The high-level rating averages hide a consistent minority complaint:
Facebook warnings, posting blocks and occasional account restrictions after heavy use
(Group Posting, Groups Auto Poster). Vendors themselves publish restriction-recovery guides
(e.g. [PilotPoster account safety](https://docs.pilotposter.com/guides/account-safety/)). No listing
claims CAPTCHA bypass; the "anti-ban" features are pacing, text variation and image variation.
Image spintax (random crop/mirror/noise/metadata changes so each group sees a "technically unique"
image) is explicitly designed to defeat duplicate detection and is the clearest evasion feature seen.

---

## 6. Open-source projects (GitHub)

GitHub metadata from the GitHub REST API on 2026-12-18 (`pushed_at`, stars). All posting projects
are class C (browser automation of a user session); none uses an official group API.

| Repository | Stars | Last push | Stack | Notes |
|---|---|---|---|---|
| [adar2/Facebook-Posts-Automation](https://github.com/adar2/Facebook-Posts-Automation) | 137 | 2021-09-15 | Python, Selenium | Group posting/scraping toolkit; repository **archived** |
| [kern/hackbot](https://github.com/kern/hackbot) | 106 | 2016-01-07 | JavaScript | Adds features to Facebook Groups through automation; dormant |
| [ethanXWL/Python-Selenium-Facebook-group-auto-poster](https://github.com/ethanXWL/Python-Selenium-Facebook-group-auto-poster) | 60 | 2019-07-29 | Python, Selenium | Post image+text to groups the user belongs to; no license |
| [iamyorchdev/selenium-fb-group-poster](https://github.com/iamyorchdev/selenium-fb-group-poster) | 39 | 2021-06-01 | Python, Selenium | MIT; image+text poster |
| [Mahdi-hasan-shuvo/facebook-automation-python](https://github.com/Mahdi-hasan-shuvo/facebook-automation-python) | 38 | 2026-11-26 | Python, requests, BeautifulSoup | Only actively maintained one found; group management/scraping toolkit rather than a polished poster; GPL-3.0 |
| [roy-sukrit/Facebook-Group-Post-Automation-Selenium-Python](https://github.com/roy-sukrit/Facebook-Group-Post-Automation-Selenium-Python) | 17 | 2021-04-29 | Python, Selenium | Bulk posting to public/joined groups |
| [jwmoss/forage](https://github.com/jwmoss/forage) | 14 | 2026-11-27 | Python, Playwright | Read-only scraper of private groups, not a poster (class E) |
| [masnun/super-poster](https://github.com/masnun/super-poster) | 13 | 2014-01-16 | JavaScript | Ancient |
| [HighVoltages/Facebook-group-automation-python---Web-Automation](https://github.com/HighVoltages/Facebook-group-automation-python---Web-Automation) | 13 | 2020-01-08 | Python, Selenium | Dormant |
| [ariknih/autopost-facebook-group](https://github.com/ariknih/autopost-facebook-group) | 6 | created 2026-02-28 | Python, Playwright | Session JSON injection, multi-account, claims anti-ban/auto-recovery |
| [AliAnwar10/facebook-post-automation](https://github.com/AliAnwar10/facebook-post-automation) | 5 | created 2025-08-06 | Python, Playwright, Tkinter | GUI, SQLite storage of credentials |
| [Roti18/autopost-facebook](https://github.com/Roti18/autopost-facebook) | 2 | created 2026-06-24 | Node.js, Playwright, SQLite | Persistent session, spintax, delays |
| [Z786ZA/facebook-posting-bot](https://github.com/Z786ZA/facebook-posting-bot) | 1 | created 2025-10-09 | Playwright | Markets proxy rotation and "anti-detect" logic |

**Maintenance reality:** the most-starred projects are years stale; no mature, maintained,
general-purpose open-source group poster exists. Several scripts expect the user to log in manually
and solve any checkpoint themselves; some advertise stealth plugins or proxy rotation. The recent
ones are single-author experiments with a handful of stars, not dependencies to build on.

---

## 7. Automation platforms and connectors

| Platform | Group posting today? | Mechanism | Details |
|---|---|---|---|
| **Zapier** | No | X | Facebook Groups app unavailable from 2024-04-22, view-only until 2024-05-22, no direct replacement. Zapier's integrations page returned 404 when checked in October 2026 (reported by [Multigroup Poster's roundup](https://multiplegroupposter.com/blog/facebook-groups-integration/)). |
| **Make** | No | X | Facebook Groups app discontinued; no new scenarios after 2024-04-16, existing ones stopped 2024-04-22. [Make community announcement](https://community.make.com/t/facebook-groups-will-be-discontinued-due-to-api-deprecation/32657) |
| **n8n (core)** | No | A | The built-in Facebook Graph API node targets Pages; no group publishing endpoint exists. |
| **n8n community nodes** | Claimed by some, not credibly | C/D | [n8n-nodes-facebook-pro](https://communitynodes.com/gao150/) uses **cookie-based authentication** and its own README says it "violates Facebook's Terms of Service... Accounts may be suspended or banned." [n8n-nodes-aiagenthub](https://www.npmjs.com/package/n8n-nodes-aiagenthub) advertises "Facebook Groups" publishing, but its error hint mentions `publish_to_groups` and group-admin access, a permission that no longer exists. |
| **n8n workflow templates** | Yes, but by browser automation | C | Templates post to groups through **Airtop** browser automation with a logged-in profile: [workflow 8165](https://n8n.io/workflows/8165-automate-facebook-group-posting-with-telegram-messages-and-google-sheets/), [workflow 6049](https://n8n.io/workflows/6049-automate-post-to-multiple-facebook-groups-with-airtop-google-sheets-and-telegram/). |
| **IFTTT** | No native service; legacy email applets | N (email) | The Facebook Groups service was removed (its old address now opens Facebook Pages, per the October 2026 check in the roundup above). Old applets still shown on IFTTT post to `group@groups.facebook.com` through Gmail: [example 1](https://ifttt.com/applets/kQSgwDAv-posting-to-a-facebook-group-every-hour), [example 2](https://ifttt.com/applets/cQLvB3a5-auto-post-from-youtube-to-facebook-group). Whether group email posting still works in 2026 is unverified. |
| **Apify: Facebook Group Auto Poster** ([bhansalisoft](https://apify.com/bhansalisoft/facebook-group-auto-poster)) | Technically yes, with cookies | D | 240 total users, 1 monthly, 1.21/5 rating; from $10/1,000 results. Input is a list of group URLs, messages, delay and **Facebook cookies** exported from Chrome. |
| **Apify: Facebook Group Bulk Poster** ([clothefobia](https://apify.com/clothefobia/facebook-group-bulk-poster)) | Technically yes, with cookies | D | 42 total users, 0 monthly, no ratings; from $7/1,000 results. Same cookie-based approach. |
| **Apify: facebook-poster** ([viralanalyzer](https://apify.com/viralanalyzer/facebook-poster)) | Dead by decision | X/D | Marked "[DEPRECATED - DO NOT USE]" on 2026-05-13 because posts "carry significant risk of Meta auto-banning user accounts"; it required FB email/password or a session cookie. |
| **Apify: Facebook Groups Scraper** ([apify/facebook-groups-scraper](https://apify.com/apify/facebook-groups-scraper)) | Not a poster | E | Maintained by Apify, 4.9 (79 ratings), from $2.60/1,000 posts; public groups only, no login. |
| **RapidAPI** | No credible group poster found | E | Listed Facebook APIs are read-only data/scraper APIs (e.g. [Facebook Data API](https://rapidapi.com/apiwren-apiwren-default/api/facebook-data-api-posts-comments-groups-marketplace) covers public groups) or multi-network publishers that support Facebook Pages, not groups ([Hookpost](https://rapidapi.com/hookstep-hookstep-default/api/hookpost-social-media-mcp-api), [Late](https://rapidapi.com/miki-5MJ5zZ04-/api/late1)). |

**n8n nuance:** cookie-based community nodes are the closest thing to an "official-looking"
integration, and they are exactly the pattern with the worst combination: full account access
stored by a workflow, explicit terms violation, and no guarantee that a post landed. The Airtop
templates are honest browser automation but require a desktop browser session kept available.

---

## 8. WordPress plugins, desktop tools and widgets

| Tool | Posts to groups today? | Mechanism | Details |
|---|---|---|---|
| **FS Poster** (WordPress) | Yes, through the **cookie method** | D (user's own server holds cookies) | Its docs are explicit: the app method is Pages only; groups and timelines require cookies. "The cookie method is private and works 70% of the time. If you spam, Facebook might block you." Groups-as-Page via cookies was added/fixed in 2026 changelog entries. Pricing starts at $45/yr for one site, with a $65 lifetime option listed. [Docs](https://www.fs-poster.com/documentation/how-to-schedule-and-auto-publish-to-facebook-from-wordpress) · [pricing](https://www.fs-poster.com/pricing) · [changelog, v8.5.1 2026-12-04](https://www.fs-poster.com/documentation/updates-changelogs) |
| **Blog2Social** (WordPress) | No | X | Group sharing ended 2024-04-22; the promised "Instant Sharing" workaround failed per its own support reply. [FAQ updated 2024-04-22](https://www.blog2social.com/en/faq/content/2/82/en/how-do-i-connect-blog2social-with-facebook-groups.html) |
| **Jetpack Social** (WordPress) | No | X | Facebook Groups not supported (reported in the roundup above). |
| **Uncanny Automator** (WordPress) | No | X | Its Facebook Groups integration is labeled deprecated. [Page](https://automatorplugin.com/connect/ifttt/facebook-groups/) |
| **GroupDesk** (Windows desktop) | Yes | C | Manages unlimited profiles, group lists, post library and calendar; requires Chrome and a computer kept awake. $149 one-time (planned $199). [Site](https://groupdeskpro.com/) |
| **GroupBlast** (Mac/Windows desktop) | Yes | C | Posting queue from the desktop app. $79/mo after a 4-day trial. [Site](https://group-blast.world/facebook-group-posting/) |
| **Postyfy** (macOS/Windows desktop) | Yes | C | Group lists, spintax/AI rewriting, scheduling, group finder, before/after screenshots. $39/mo Lite, $59/mo Pro (paid in USDT). [Site](https://postyfy.org/facebook-group-poster) |
| **GroupAutoPoster** (web dashboard) | Claimed | C (assumed) | Bulk scheduling, recurring campaigns, RSS, AI rewrite; mechanism is not clearly documented. [Site](https://groupautoposter.com/) |
| **Farsem** (hosted browser) | Yes | D | Posts from a hosted browser with daily recurrence; positioned as the only option that keeps running without the computer on. [Guide](https://farsem.net/guides/meilleurs-outils-publier-groupes-facebook-en) |
| **Widgets** | None credible | - | No maintained WordPress widget or embed posts into groups. Facebook's official embeds cover Pages, not groups. |

---

## 9. ToS and ban risk, briefly

This is not a full legal analysis (the companion note covers the terms in more depth); it is what
the evidence in this survey supports.

- **Classes N, B and A-for-Pages** are the low-risk routes. They use Facebook's own UI or the
  documented Page API, and a human performs the group action. Group rules and admin approval
  still apply.
- **Class C** (extensions, desktop apps, OSS scripts) conflicts with Meta's terms on automated
  access. Enforcement is not about the tool's name but about behaviour: Meta's Spam policy covers
  posting "either manually or automatically, at very high frequencies" and repetitive content at
  lower frequencies ([Meta Spam policy, summarised by NoobClaw](https://noobclaw.com/blog/facebook-auto-poster-extension-risks-2026/)).
  Reported outcomes range from "you're going too fast" blocks and admin removals to temporary
  group-posting restrictions and account checkpoints. The Chrome Web Store review digests for
  Group Posting and Groups Auto Poster show these complaints recurring.
- **Class D** adds credential custody: cookies or a session on someone else's server. Apify's
  viralanalyzer actor was withdrawn for exactly this ban risk. FS Poster's own "works 70% of the
  time" is an unusually candid vendor statement.
- **No tool can guarantee safety**, and any vendor claiming "ban-safe" is making a marketing claim.
  The safest use of a class C tool is low volume, relevant content, varied text and stopping at the
  first warning; even that is not risk-free.
- **Never integrate or recommend** CAPTCHA solving services, stealth plugins intended to evade
  detection, or proxy rotation to hide automated activity. Where open-source scripts include
  stealth or proxy features, they are described here as evidence of what exists, not as advice.

---

## 10. What this means for Grupora's publisher adapters

Grupora's publisher contract (`backend/app/infrastructure/publishers/base.py`) already models the
honest outcomes: `PUBLISHED`, `FAILED`, `UNKNOWN` and `REQUIRES_ACTION`. The registry ships
`official_graph` (Pages only) and `manual_assist` (always the fallback). That shape is a good fit
for everything that still works; the question is which adapter to add next.

Ranking is for Grupora as a self-hosted scheduler for groups. Scores are High/Medium/Low; the rank
is a product recommendation, not a claim that every user is in the same situation.

| Rank | Mechanism / adapter idea | ToS compliance | User effort | Build effort | Assessment |
|---|---|---|---|---|---|
| **1** | **Enhanced manual assist / reminder** (extend `manual_assist`): post kit with text, media files, per-group checklist, deep link to the group, optional email/push reminder, confirmation and evidence capture | **High** (user publishes) | **High** per post (Medium with good tooling) | **Low** | The only mechanism that works for every group and identity, and it already exists. Turning a generic REQUIRES_ACTION into a per-group guided handoff is cheap and honest. It can also cover admins: the post kit can tell an admin to use the group's own scheduler. |
| **2** | **Native scheduling assist** for groups the user administrates: prefill instructions, deep link, and a reminder aligned with the group's composer scheduler (admins/mods; recurring posts admins only) | **High** (Meta-native) | **Medium** (one group at a time) | **Low** | Strong when the user manages groups; cannot serve ordinary members. No API is involved, so it is a UI/notification feature rather than a true adapter. |
| **3** | **Page post + share-to-group assist**: `official_graph` publishes to the Page, then the user shares the post into groups (with a deep link and checklist) | **High** for the Page post; share is native | **Medium** | **Low-Medium** | Reuses the existing adapter. Only works where the group accepts Posts from Pages, and Meta's share flow is desktop-friendly. Good complement to #1 for Page owners. |
| **4** | **Email-to-group adapter** (SMTP to the group address): only if email posting still exists and the owner supplies an address + mail credentials | **Medium-High** (native feature if it exists) | **Low-Medium** | **Medium** | Potentially the lowest-effort automated route, but its 2026 status is unverified and it cannot guarantee formatting, media or approval. Needs a feasibility spike before any design. |
| **5** | **Companion browser extension** (human-confirmed, class C): the owner installs an extension that opens each group with the prepared post and waits for a human to submit | **Low** (automated access; account risk) | **Medium** (install, keep browser open, confirm each post) | **High** | Already the space every commercial tool occupies. If ever built, it must be opt-in, clearly warn about account risk, never store the FB password, and stop on warnings. Not a default feature. |
| **6** | **Server-side session/cookie automation** (class D): store cookies or drive a hosted browser | **Lowest** | **Low** | **High** | Reject. It conflicts with the terms, creates credential-custody liability for a self-hosted app, has the highest ban risk, and breaks whenever Facebook changes its web internals. The `UNKNOWN` outcome would be common. |

**Recommendation:** keep `manual_assist` as the guaranteed path, invest next in a richer handoff
(#1) rather than in automation, and treat #2-#4 as scoped additions with their own feasibility
checks. Do not ship #5 by default and do not build #6. This matches the registry's existing
principle: adapters can be added without touching the engine, but no unofficial group automation is
shipped.

---

## Appendix: primary links used repeatedly

- Meta Graph API v19.0 changelog: <https://developers.facebook.com/docs/graph-api/changelog/version19.0>
- Facebook Help: scheduling in a group you manage: <https://www.facebook.com/help/124331564818285>
- Chrome Web Store listings: see the extension table in §5
- GitHub metadata: GitHub REST API, queried 2026-12-18
- Companion research note: [facebook-profile-publishing.md](facebook-profile-publishing.md)
