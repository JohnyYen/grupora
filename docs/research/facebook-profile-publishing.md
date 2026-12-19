# Publishing to a personal Facebook profile and groups: mechanisms, risk, and options for Grupora

Research note. Read-only investigation of Grupora's publisher layer; no application code was changed.
Compiled 2026-12-18. All web sources were accessed on that date.

Scope: how existing tools get posts out "as the person" on Facebook, what Meta allows today, what
Grupora could legitimately adopt for its self-hosted scheduling/publishing app, and the honest
account-ban risk of each route.

---

## TL;DR

1. **There is no official API for publishing as a personal profile or into Facebook groups.**
   Meta switched off profile publishing in 2018 (`publish_actions`) and removed the Groups API on
   2024-04-22. The Graph API can publish to **Pages** only.
2. **Every product that still "posts to groups/profile" does one of two things:** it sends the user a
   **reminder** to finish the post in the Facebook app (Publer, Buffer, SocialBee, RecurPost), or it
   runs **non-API browser automation inside the user's own logged-in session** (Chrome extensions
   such as Multigroup Poster, AutoGP, Group Posting, Grovo, PostDing).
3. **Browser-session automation conflicts with Meta's terms** (Meta Terms of Service §3.2.3 and the
   Automated Data Collection policy, which explicitly covers automating *actions* outside the Platform
   APIs). Enforcement is behavioral: automated-behavior warnings, temporary blocks, feature
   restrictions, and account disablement happen. No tool can guarantee otherwise.
4. **What Grupora can legitimately adopt:** a compliant handoff adapter (enhanced manual assist:
   post kit, deep links, reminders, confirmation/evidence) and, optionally, a **human-confirmed**
   companion extension if the owner explicitly accepts the risk. Unattended automation or server-side
   session reuse should not be shipped.

---

## 1. Official mechanisms available today

### 1.1 The Graph API

| Capability | Status | Date | Source |
|---|---|---|---|
| Publish to a user's own timeline (`publish_actions`) | Deprecated; removed | Announced 2018-04-24, off for most apps 2018-08-01, partner extensions ended 2020-02-01 | [Graph API changelog 2018-04-24](https://developers.facebook.com/docs/graph-api/changelog/non-versioned-changes/apr-24-2018), [Meta blog 2018-07-31](https://developers.facebook.com/blog/post/2018/07/31/platform-update-publish-permission) |
| Groups API (`publish_to_groups`, `groups_access_member_info`) | Deprecated in v19.0, removed from all versions | 2024-01-23 announced; 2024-04-22 removed | [v19.0 changelog](https://developers.facebook.com/docs/graph-api/changelog/version19.0), [Meta v19 blog](https://developers.facebook.com/blog/post/2024/01/23/introducing-facebook-graph-and-marketing-api-v19) |
| Publish to a Page (`POST /{page-id}/feed`, photos) | Supported | Ongoing | Grupora's `official_graph.py`; [Pages API](https://developers.facebook.com/docs/pages-api) |

Meta's own developer documentation now states that writing to `/{user-id}/feed` is not available
("You can't perform this operation on this endpoint"); independent write-ups confirm no
profile-publishing permission has returned in any later Graph version. See also
[geekblog.net summary, updated 2026](https://geekblog.net/blog/how-to-post-content-on-a-users-facebook-timeline/).

**Consequence:** any product claiming to publish automatically as the person is not using the Graph
API. There is no partner program, beta, or exemption for it.

### 1.2 Meta's own surfaces (not APIs, no third-party integration surface)

- **Meta Business Suite** (web/desktop): schedules Page and Instagram content. Meta's own help page
  for creating posts lists **Facebook Group as a possible destination** under *Post to* ("such as your
  Facebook Page, Instagram profile, or Facebook Group"): [Meta Business Help 942827662903020](https://business.facebook.com/business/help/942827662903020).
  The Planner can also filter by Facebook Groups: [Meta Business Help 1678733516458988](https://www.facebook.com/business/help/1678733516458988).
  **Caveat:** Meta does not document *which* groups appear there. Third-party guides say it works
  for groups linked to a Page you manage ([SocialBee](https://socialbee.com/blog/how-to-schedule-posts-on-facebook-groups),
  [MGSA](https://mgsapro.com/blog/meta-business-suite-post-to-groups)); Buffer states Business Suite
  does not support Groups ([Buffer guide](https://buffer.com/resources/how-to-schedule-facebook-posts)).
  Standalone groups may not be listed. Treat it as "test with your groups", not a guaranteed path.
  Personal profiles are **not** listed as a Business Suite destination.
- **Scheduling inside a group you manage:** admins and moderators can schedule a post from the
  group's own composer (calendar icon appears once typing starts); admins can create recurring posts
  with Admin Assist: [Facebook Help 124331564818285](https://www.facebook.com/help/124331564818285).
  This is Meta's only documented scheduling for groups.
- **Professional mode on a personal profile:** Meta's help (as summarized by
  [Buffer](https://buffer.com/resources/how-to-schedule-facebook-posts) and
  [RecurPost](https://recurpost.com/schedule-facebook-posts/how-to-schedule-facebook-posts))
  describes native scheduling in the Facebook app for a Page **or a profile in professional mode**.
  Third-party tools still cannot connect to professional-mode profiles (Later and Metricool say so
  explicitly, below).
- **Page scheduling limits:** 20 minutes to 29 days ahead in Business Suite: [Meta Business Help 1252240869631062](https://www.facebook.com/business/help/1252240869631062).
  Through the API: 10 minutes to 30 days.

### 1.3 Official prefill dialogs (what is left for profiles)

- **Share dialog** (`facebook.com/sharer/sharer.php?u=...`, or the JS SDK): officially lets a person
  share a URL "including in groups and private messages on Messenger"
  ([Sharing docs](https://developers.facebook.com/docs/sharing/web), [Share Dialog reference](https://developers.facebook.com/documentation/sharing/reference/share-dialog)).
  It shares a **link**, not arbitrary text/media. The `quote` parameter was deprecated in 2022
  ([Stack Overflow thread with Meta bug response](https://stackoverflow.com/questions/72894215/did-facebook-changed-something-to-sharer-sharer-php)).
  Since roughly March 2024 the desktop web dialog often redirects to `share_channel` and no longer
  offers groups, while mobile still does ([developer forum thread](https://developers.facebook.com/community/threads/759219079479226)).
- **Feed dialog** (`facebook.com/dialog/feed?...`): published to the person's **timeline** with a
  comment; it does not target groups ([Feed Dialog docs](https://developers.facebook.com/documentation/sharing/reference/feed-dialog)).

**What does not exist:** a Business Suite API, a professional-mode publishing API, a group-publishing
partner program, or any official automation of profile/group posting. "Meta Business Suite
integrations" in practice means tools integrate through the Graph API, which has no such endpoints.

---

## 2. How third-party tools actually do it

Mechanism classes used below:

- **A. Official API** (Graph API, Pages only)
- **B. Reminder/handoff**: the tool schedules, then pushes a notification; the human finishes the post in Facebook's app
- **C. User-session browser automation**: a browser extension drives facebook.com in the user's own logged-in browser (DOM composer fill or Facebook's internal web GraphQL requests)
- **D. Server-side session automation**: a cloud service posts using the user's exported cookies/session (worst case)
- **E. Scraping**: reading data only; not a publishing mechanism

| Tool | Facebook profile/groups behavior | Class | Source |
|---|---|---|---|
| **Publer** | Profiles and groups connect via OAuth but publish via **push-notification reminders** in the Publer mobile app; the user opens Facebook and posts. Pages publish through the API. | B (+A for Pages) | [Profiles help](https://publer.com/help/en/article/how-to-post-to-facebook-personal-profiles-via-push-notifications-1vxgit9), [Groups help](https://publer.com/help/en/article/p5xp8j) |
| **Buffer** | Pages through API. Groups: "notification publishing" (phone reminder, user posts). Personal profiles cannot be connected at all ("API restrictions"). | A + B | [Supported channels](https://support.buffer.com/article/567-supported-channels), [Buffer guide](https://buffer.com/resources/how-to-schedule-facebook-posts) |
| **Hootsuite** | Pages only. Help: "To protect user privacy, Facebook does not allow you to publish to personal profiles from Hootsuite." No group publishing. | A | [Hootsuite help](https://help.hootsuite.com/s/article/create-fb) |
| **Later** | Pages only. "Facebook doesn't support scheduling to personal profiles, including profiles in professional mode, or Facebook Groups at this time." | A | [Later help](https://help.later.com/en/articles/14682817), [Later platforms list](https://help.later.com/en/articles/14681217) |
| **Metricool** | Pages only. "Connecting personal profiles or creator profiles is not supported." | A | [Metricool help](https://help.metricool.com/how-to-connect-facebook-to-metricool-5ark1) |
| **SocialBee / RecurPost** | Reminder-based "Universal Posting" for groups; the human publishes. | B | [SocialBee guide](https://socialbee.com/blog/how-to-schedule-posts-on-facebook-groups), [RecurPost guide](https://recurpost.com/schedule-facebook-posts/how-to-schedule-facebook-posts) |
| **Simplified, Zoho Social, Make, Sprinklr, Cloud Campaign** | Dropped group publishing in April 2024 when the API was removed. | (former A) | [Simplified](https://help.simplified.com/en/articles/9125613-changes-to-publishing-and-managing-facebook-groups-in-april-22), [Zoho](https://help.zoho.com/portal/en/community/topic/discontinuing-facebook-groups-due-to-api-deprecation), [Make](https://community.make.com/t/facebook-groups-will-be-discontinued-due-to-api-deprecation/32657), [Sprinklr](https://www.sprinklr.com/help/articles/getting-started-facebook/meta-deprecates-facebook-groups-api/66229eb25f9dd9599d632712), [Cloud Campaign](https://cloudcampaignsupport.zendesk.com/hc/en-us/articles/23767680219795-How-to-Publish-to-Your-Facebook-Group) |
| **Chrome extensions**: Multigroup Poster, AutoGP, Group Posting, Grovo, PostDing, etc. | Write once, then the extension posts to many joined groups one by one from the user's own signed-in browser, with delays/spintax; often unattended. Some use Facebook's internal web requests ("Direct API" in their words, *not* the public API). | C | [Multigroup Poster](https://chromewebstore.google.com/detail/multigroup-poster-%E2%80%93-faceb/bffigfjkllaipccbpnmckgfhmdmlgdda), [Group Posting](https://chromewebstore.google.com/detail/group-posting-ai-group-au/ihkdflhmhcaldfmliekcmbbfhfeeemie), [AutoGP](https://autogp.ai/post-to-multiple-facebook-groups), [Grovo](https://grovo.io/), [PostDing](https://postding.com/) |
| **Cloud variants** (e.g. "AutoGP Cloud") | Posts with the user's computer off, i.e. a server holds the session. | D | [AutoGP](https://autogp.ai/post-to-multiple-facebook-groups) |
| **Meta Business Suite** | Meta's own UI: Page, Instagram, sometimes linked groups; personal profile only in the Facebook app (professional mode). | Meta-native | Section 1.2 |

**Observation:** no tool, at any price point, publishes automatically as a personal profile. The paid
"automation" is either a reminder workflow or a browser extension that Meta has not authorized.

---

## 3. Terms of service and account risk

### 3.1 What the policies say

- **Meta Terms of Service** (effective 2025-01-01), §3.2.3: *"You may not access or collect data from
  our Products using automated means (without our prior permission) or attempt to access data you do
  not have permission to access, regardless of whether such automated access or collection is
  undertaken while logged-in to a Facebook account."* ([Meta Terms](https://www.facebook.com/legal/terms))
- **Automated Data Collection policy** (Meta for Developers): *"Platform APIs are the only allowable
  means to access data programmatically, unless you have our prior written permission."* It then
  states that *"the use of scripts, HTTP libraries, javascript or other executable code to automate
  actions or perform requests of Facebook data outside of the Platform APIs is not allowed"* and that
  requests must go to `graph.facebook.com`, not the facebook.com web endpoints.
  ([Automated Data Collection](https://developers.facebook.com/documentation/development/terms-and-policies/automated-data-collection))
- **Spam Community Standard:** prohibits posting/sharing "either manually or automatically, at very
  high frequencies", and may restrict accounts at lower frequency when content is repetitive or
  signals of inauthenticity are present. (Quoted via [AutoGP's guide](https://bestfacebookautoposter.com/guides/what-is-an-auto-poster)
  and [PostPartner](https://www.postpartner.io/blog/facebook-group-posting-limits); the live Meta page
  could not be fetched from this environment, so the exact wording was not re-verified.)
- **Account Integrity standard:** Meta may request additional info for accounts "creating or using an
  account or other entity through automated means, such as scripting (unless the scripting activity
  occurs through authorized routes ...)". ([Transparency Center](https://transparency.meta.com/policies/community-standards/account-integrity))

### 3.2 Enforcement reality

- Meta's strike system: 2–6 strikes can restrict specific features **such as posting in groups**;
  7+ strikes restrict content creation for days; repeated violations can disable the account
  ([Transparency Center: Restricting accounts](https://transparency.meta.com/enforcement/taking-action/restricting-accounts)).
- Extensions report that Facebook shows **automated-behavior warnings** and blocks; one vendor
  pauses automation for 48 hours after such a warning ([Group Posting help](https://groupposting.com/help/facebook-automated-behavior-warning/)).
  Chrome Web Store reviews cited by a vendor include users whose accounts were warned or banned
  ([Group Posting reviews page](https://groupposting.com/reviews/)).
- Meta does not need to detect the tool to act: identical copy across many groups, links, high volume,
  new accounts, and reports from group admins all produce restrictions.

### 3.3 Risk by mechanism class

| Class | ToS standing | Real-world risk | Notes |
|---|---|---|---|
| A. Official API (Pages) | Allowed | Low | Standard app review and Page token hygiene apply |
| B. Reminder/handoff | Allowed (human acts in Meta's UI) | Low | The only compliant route for profiles/groups |
| C. User-session extension, **human confirms each post** | Not authorized; automates actions outside the Platform APIs | Medium | The person is present and volume is human; still ToS-relevant automation |
| C. User-session extension, **unattended**: | Same violation, more exposure | High | Runs at machine speed, ignores warnings, easy to look like spam |
| D. Server-side session/cookie reuse | Same violation plus credential/session handling | Very high | Cookie export, headless browsers, multi-account use |
| E. Scraping | Separate violation | n/a for publishing | Not needed by Grupora |

**Explicitly against the rules (do not build or recommend):** storing or exporting the owner's
password or session cookies, solving or bypassing CAPTCHAs/checkpoints, buying or rotating accounts,
"stealth"/anti-detection tooling, and unattended mass posting. Even the "gentle" extension path is
not Terms-compliant; it is a tolerated gray area at best.

**Honest risk statement:** the personal Facebook account is the asset at stake (groups, Marketplace,
Messenger, Pages admin access). Meta can restrict it on behavioral signals alone. Many people use
extensions without consequences; some do not. Any automation feature Grupora ships must say this
plainly to the owner before enabling it.

---

## 4. Architecture options for Grupora

Grupora's contract (`backend/app/infrastructure/publishers/base.py`) is small and already fits
semi-automated flows: `PublisherAdapter.supports/validate/publish` returning
`PublishOutcome.{PUBLISHED, FAILED, UNKNOWN, REQUIRES_ACTION}`. `ManualAssistAdapter` already returns
`REQUIRES_ACTION`; the registry is ordered and open for new adapters
(`backend/app/infrastructure/publishers/registry.py`).

### Option 1: Enhanced handoff adapter (compliant)

Extend `manual_assist` (or add `business_suite_handoff`) to return `REQUIRES_ACTION` with a richer
payload: a "post kit" page (copy-to-clipboard text, media download, per-group destination link),
scheduled reminders (email, or an `.ics` calendar event), a completion checklist, and an optional
screenshot upload as evidence before marking the target `PUBLISHED`. Optionally deep-link into
`business.facebook.com` for page-linked group scheduling.

- Contract fit: exact; no engine changes, just an adapter and a confirmation endpoint.
- ToS: compliant (the human publishes in Meta's UI).
- User effort: medium (a few clicks per post).
- Build effort: low (backend details payload + frontend view + reminders).

### Option 2: Companion browser extension, human-confirmed

A small extension (the owner's own machine, their own session) pairs with the local Grupora instance
via a one-time token, pulls the approved post, opens the group composer, fills text/media, and
**leaves the final "Post" click to the human**; it then reports the observed result back
(`PUBLISHED`/`UNKNOWN`) so Grupora's state matches reality.

- Contract fit: good. `publish()` returns `REQUIRES_ACTION` with a task token; the extension callback
  transitions the target. Media delivery and pairing are new backend surface.
- ToS: **not compliant** (DOM automation in the user's session). Lower exposure than unattended
  posting only because volume and pacing stay human.
- User effort: low (one confirmation click per post, no copy/paste).
- Build effort: high (extension, pairing/auth, callback endpoints, media transfer, breakage when
  Facebook changes its DOM).

### Option 3: Unattended extension automation

Same as Option 2 but the extension clicks Post itself and iterates over a queue of groups.

- Contract fit: trivial (`PUBLISHED` reported by the extension).
- ToS: violates; behavioral risk high.
- User effort: minimal.
- Build effort: high, plus ongoing maintenance.
- **Not recommended.**

### Option 4: Server-side session automation

Grupora stores the owner's cookies and drives a headless browser from the backend.

- Contract fit: publish() would do it all.
- ToS: violates; very high risk; also a serious security burden (a self-hosted app holding live session cookies).
- **Rejected.**

### Option 5: Keep the official Page route

`OfficialGraphAdapter` stays as is for Pages (including a Page sharing into groups by hand). It is
the only fully official automatic path, but it does not satisfy "as my personal profile".

### Option 6: Share-dialog button

Add a "Share on Facebook" link for URL-based posts. Official, trivial, but it cannot carry the
approved text/media and group targeting on desktop is unreliable (Section 1.3). Low value.

### Ranking

Scored for Grupora's goal (automatic-ish posting as the owner), 1 = best per criterion.

| Option | (a) ToS compliance | (b) User effort | (c) Build effort | Overall |
|---|---|---|---|---|
| 1. Enhanced handoff | **High** | Medium | **Low** | **Best compliant** |
| 2. Human-confirmed extension | Low (gray) | **Low** | High | Best UX if risk accepted |
| 3. Unattended extension | Very low | **Minimal** | High | Not recommended |
| 4. Server-side session | None | Minimal | Medium–high | Rejected |
| 5. Page-only | **High** | High (different identity) | None | Status quo |
| 6. Share-dialog button | **High** | High | Very low | Marginal add-on |

---

## 5. Recommendation

**Primary path:** Option 1, the enhanced handoff adapter. Keep the Page adapter for Pages, and give
group/profile targets a first-class "prepare → remind → confirm" workflow: post kit with copy and
media, deep links to the group or Business Suite, scheduled reminder, and a confirmation with
evidence. For groups the owner administers, document and prompt Meta's native in-group scheduler
(admin/mod only) as the "automatic" path Meta actually supports. This is compliant, cheap to build,
and honest.

**Fallbacks, in order:**

1. **Human-confirmed companion extension (Option 2)** only if the owner explicitly wants one-click
   prefill and accepts in writing that it is not Terms-compliant and their personal account carries
   the risk. Ship it with conservative pacing, a stop-on-warning behavior, no cookie/password
   handling, and no "stealth" features.
2. **Meta Business Suite handoff** for groups linked to a Page (verify per group; Meta does not
   document which groups qualify).
3. **Page-based publishing** where the content can live as a Page post (fully official) and be
   shared into groups by the owner.

**Do not ship:** unattended posting, cloud/session-cookie automation, or anything marketed as
"ban-safe". No tool can promise that, and Meta's terms treat the logged-in browser session as no
exception.

---

## Sources

Official Meta:
- Graph API v19.0 changelog (Groups API removal, 2024-04-22): https://developers.facebook.com/docs/graph-api/changelog/version19.0
- Meta blog introducing v19.0 (2024-01-23): https://developers.facebook.com/blog/post/2024/01/23/introducing-facebook-graph-and-marketing-api-v19
- Graph API changelog 2018-04-24 (`publish_actions` removed): https://developers.facebook.com/docs/graph-api/changelog/non-versioned-changes/apr-24-2018
- Meta blog on `publish_actions` deprecation timeline (2018-07-31, updated 2019): https://developers.facebook.com/blog/post/2018/07/31/platform-update-publish-permission
- Meta Terms of Service (§3.2.3), effective 2025-01-01: https://www.facebook.com/legal/terms
- Automated Data Collection policy: https://developers.facebook.com/documentation/development/terms-and-policies/automated-data-collection
- Restricting accounts / strikes: https://transparency.meta.com/enforcement/taking-action/restricting-accounts
- Account Integrity standard: https://transparency.meta.com/policies/community-standards/account-integrity
- Scheduling group posts (admins/moderators): https://www.facebook.com/help/124331564818285
- Business Suite create post (Group as destination): https://business.facebook.com/business/help/942827662903020
- Business Suite Planner (group filter): https://www.facebook.com/business/help/1678733516458988
- Page scheduling limits (20 min–29 days): https://www.facebook.com/business/help/1252240869631062
- Sharing overview / Share dialog / Feed dialog: https://developers.facebook.com/docs/sharing/web , https://developers.facebook.com/documentation/sharing/reference/share-dialog , https://developers.facebook.com/documentation/sharing/reference/feed-dialog

Vendor and secondary (accessed 2026-12-18):
- Publer: profiles via push notifications https://publer.com/help/en/article/how-to-post-to-facebook-personal-profiles-via-push-notifications-1vxgit9 ; groups https://publer.com/help/en/article/p5xp8j
- Buffer: supported channels https://support.buffer.com/article/567-supported-channels ; Facebook scheduling guide https://buffer.com/resources/how-to-schedule-facebook-posts
- Hootsuite: https://help.hootsuite.com/s/article/create-fb
- Later: https://help.later.com/en/articles/14682817 ; https://help.later.com/en/articles/14681217
- Metricool: https://help.metricool.com/how-to-connect-facebook-to-metricool-5ark1
- SocialBee: https://socialbee.com/blog/how-to-schedule-posts-on-facebook-groups
- RecurPost: https://recurpost.com/schedule-facebook-posts/how-to-schedule-facebook-posts
- Simplified, Zoho, Make, Sprinklr, Cloud Campaign: help-center notices of the April 2024 group API shutdown (URLs in Section 2 table)
- Extension tools: Multigroup Poster, Group Posting, AutoGP, Grovo, PostDing Chrome Web Store listings and sites (URLs in Section 2 table)
- Meta Business Suite / group conflict commentary: https://bestfacebookgroupscheduler.com/guides/business-suite-vs-extension/ , https://mgsapro.com/blog/meta-business-suite-post-to-groups
- Share dialog desktop regression thread: https://developers.facebook.com/community/threads/759219079479226
- TechCrunch on the 2024 group API cutoff: https://techcrunch.com/2024/02/05/meta-cuts-off-third-party-access-to-facebook-groups-leaving-developers-and-customers-in-disarray

Source-quality note: Meta's help and changelog pages are authoritative; vendor help pages are
authoritative for what that vendor does; the "which groups appear in Business Suite" question is
contested and should be tested against the owner's actual groups before anything is built on it.
