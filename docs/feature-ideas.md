# Feature ideas

Created: 2026-12-10 · Last updated: 2026-12-10

Ideas for making a night out to see the lights go better for families, couples and anyone heading
home past a lit neighborhood. None of them is in the build yet. What already works is in
[README.md](../README.md); each idea below says which of those parts it builds on. Move an idea
into [full-build-design.md](full-build-design.md) when you decide to build it, and delete it here.

The ideas come from what people say online: Reddit threads, Facebook light-map groups, app store
reviews of other light apps, news stories about famous light streets, kids' scavenger-hunt guides,
and accessibility and sensory guides. Links are in [Sources](#sources).

## How they are ranked

The goal: get a group to the best night of lights, fastest and with the best results. Three
rankings were made separately and averaged:

- the first draft of this list;
- a blind ranking by a reviewer playing a parent of three young kids who also studies how
  families use apps in the car;
- a blind ranking by a reviewer playing a product strategist for map and local-discovery apps.

The two reviewers saw the ideas shuffled, with no order, and did not see each other's work. Each
idea shows its three ranks as draft / strategist / parent. Where they disagreed, the idea says
why. All three put "Tonight in one tap" first and "No wasted drives" second, and all three put the
charity link and live Santa runs near the bottom.

Sizes are rough: S is a day or two, M is about a week, L is more.

## The ranked list

### 1. Tonight in one tap

- **Ranks:** 1 / 1 / 1.
- **What:** A "Go now" card at the top of the app after dark. It reads, for example, "45-minute
  drive, 28 displays, back home by 8:15." One tap starts the route. You can change the minutes and
  the end point. The strongest displays come early in the route, because young kids fall asleep
  by the fifth stop. In bitter wind chill it suggests a drive-by route instead of a walk.
- **Who it helps:** Everyone, most of all families with a bedtime. Toddler guides plan on a 30 to
  40 minute outing that gets home in time for bed ([Light Park toddler guide][lightpark]).
- **Why:** People drive around aimlessly and backtrack ([GlowTrail post][glowtrail]). Hand-made
  lists run past three hours of driving ([Louisville list][louisville]). Cold and weather shape
  every outing ([Peacock Lane FAQ][peacock], [CareChoice][carechoice]).
- **Builds on:** The route planner, the ranking score, lit-tonight check-ins and the season rules.
- **New:** The route skips displays whose hours end before you arrive. Today the route ignores
  hours. "Around me" and "around home" can end back home. Today only "start to finish" sets an end
  point (`src/lib/route.ts:187`). The route puts the best stops first. A weather check through
  Open-Meteo (free, no key) behind a small interface, like the geocoder and router. The card picks
  sensible defaults so nothing needs setting.
- **Size:** M.
- **Privacy and safety:** Home stays private. The routing and weather services get only a rounded
  location, as the router does today.
- **Design doc home:** Light tours and hot streets > Tour builder.

### 2. No wasted drives

- **Ranks:** 2 / 2 / 2.
- **What:** Each display carries its season dates and nightly hours ("Nov 28 to Jan 3, 5 to
  10 pm"). Owners and visitors can mark "Done for the season". Lists and routes leave out displays
  that are probably off tonight. A "Still on after Christmas" filter. The last check-in shows
  first on the display panel ("Seen lit 25 min ago"). Before Thanksgiving, a season-start check
  asks owners and last year's visitors "Is it up again?", so the map does not open the season dim
  and empty.
- **Who it helps:** Everyone.
- **Why:** Stale listings are the top complaint. A light-map group admin warns about maps that
  list houses not decorated since 2023 ([NJ lights group][njgroup]). A driver went to four
  displays listed as running until December 31, and none was on ([AusChristmasLighting][aus]).
  People ask "has anyone verified these addresses?" ([Longmont thread][longmont]). Houses stay on
  other apps forever ([review of ChristmasPrism][ymmv]).
- **Builds on:** Lit and dark check-ins, the season rules (dimmed pins, dropping after 2 seasons),
  owner hours, the owner's on and off switch, follows and stars. Displays already have season
  dates (`starts_on`, `ends_on`, `0010_places.sql`), shown on the display panel, but only the guide
  import fills them and no list or route uses them.
- **New:** Owners and posters can set the season dates. A "Done for the season" report that follows the
  same two-person rule as "It's dark". A "probably off" check in the lists and route queries. The
  filter. The season-start question (an in-app prompt now, push in Part 4).
- **Size:** M.
- **Privacy and safety:** Show "Done for the season" as a fact about the lights, never as a fact
  about the people (see Risks).
- **Design doc home:** Data model; Product > Core user flows (Check in).

### 3. Drive mode

- **Ranks:** 4 / 3 / 4.
- **What:** A car screen for the route. It shows a big card for the next stop and the FM station in
  large type ("Tune to 106.7"), with a countdown to the next show. A passenger can tap Lit, Dark or
  Busy as you pass. The screen stays awake and very dark, so it doesn't glare at the driver or wake
  a sleeping child. Waze joins Google Maps and Apple Maps as a way to navigate.
- **Who it helps:** Every car. The passenger does the tapping, so the driver never touches the
  phone.
- **Why:** People want navigation built in rather than a list of addresses
  ([SparkleTour thread][sparkletour]). Reviews of other apps ask for Waze-style quick reports
  ([ChristmasPrism reviews][cpreviews]). The strategist sees the passenger taps as the cheapest way
  to keep data fresh while people are out.
- **Builds on:** The route planner, the maps buttons (already split into legs of 9 stops),
  check-ins and the display's FM station.
- **New:** A full-screen route view. The screen wake lock (web Wake Lock API now, the native module
  in Part 4). A Waze link. An "I'm a passenger" check before taps.
- **Size:** M.
- **Privacy and safety:** Check-ins keep the 150 m rule. Big targets, no typing (see Risks).
- **Design doc home:** Product > Core user flows; Client platform.

### 4. Who's coming

- **Ranks:** 8 / 6 / 3.
- **What:** Pick who's in the car: toddlers, seniors or a wheelchair user, someone sensitive to
  flashing lights and noise, or a date. The choice sets the route length, the end time and the
  filters. Adds new tags: steady lights (no flashing), quiet (no music), see it from the car, paved
  path, restrooms, cocoa or food, and Santa visits.
- **Who it helps:** Toddlers, seniors, autistic and light-sensitive visitors, couples.
- **Why:** Toddler guides say go early, keep it short and stay in the warm car
  ([Light Park toddler guide][lightpark]). Senior guides say drive-through displays, paved paths
  and 30 to 45 minutes outside at most ([CareChoice][carechoice]). A city publishes a sensory guide
  that marks displays with flashing lights or music ([City of Perth][perth]). Flashes faster than 3
  a second are the hardest to bear ([The Conversation][conversation],
  [National Autistic Society][nas]). The parent reviewer ranked it third: a 2-year-old, a
  sensory-sensitive child and a grandparent each need a different night. The first draft had it
  too low.
- **Builds on:** The filter chips and the route planner.
- **New:** The new tags, the "Who's coming" choice and its defaults.
- **Size:** M.
- **Privacy and safety:** The choice stays on the phone.
- **Design doc home:** Data model (tags); Light tours and hot streets > Tour builder.

### 5. Busy now, and the best time to go

- **Ranks:** 3 / 10 / 7.
- **What:** A one-tap "Busy" report next to Lit and Dark. Famous displays show "Usually busy
  Saturday 6 to 8 pm" and "Quiet weeknights before 6". The route planner prefers a famous street at
  a quiet time, or warns when you will arrive at its busiest.
- **Who it helps:** Families with young kids, seniors, anyone who hates sitting in a line of cars.
- **Why:** People report 2-hour waits with no way out ([Interlochen thread][interlochen]). One
  neighborhood gets 5,000 cars a night ([Fab 40s][fab40s]). A county asks visitors to come on
  weeknights ([Turtle Back Zoo][turtleback]). Locals' best advice is always "go on a weeknight,
  early" ([Dyker Heights thread][dyker]). Both reviewers ranked it lower than the first draft: it
  needs many reports before it is useful, and only at the few famous displays.
- **Builds on:** Check-ins and the trending counts, which already total activity per display.
- **New:** A "busy" check-in kind. A table of counts by weekday and hour per display, refreshed by
  `pg_cron`. A line on the display panel. A small weight in the route planner.
- **Size:** M.
- **Privacy and safety:** Counts only, as with trending. A busy report needs the same 150 m rule as
  a check-in, and no location is stored. Show busy times only for public places and owner-claimed
  homes (see Risks).
- **Design doc home:** Data model > Key queries; Light tours and hot streets.

### 6. Kids' light hunt

- **Ranks:** 6 / 11 / 5 (with "That's my house!", ranked 7 / 18 / 10 on its own, folded in).
- **What:** A bingo card in the app: an inflatable, a nativity scene, a show synced to music, all
  blue lights, a Grinch, a light tunnel, and so on. Each child gets a card. Modes: work together,
  race each other, race another car, or "That's my house!" (passengers take turns calling the
  next house theirs). Tap a square to mark it. At the end, everyone picks a favorite house. It
  works offline, and the driver never plays.
- **Who it helps:** Families with kids aged 3 to 12, grandparents with grandkids.
- **Why:** Families already print light hunts and bingo cards by the dozen
  ([Pebbls][pebbls], [Go Valley Kids][govalley], [Santa's Magical Kingdom][smk]). The together,
  race and two-car modes come from [CK Family Services][ckfamily]. Couples play it too
  ([Old Salt Farm][oldsalt]). A reviewer has played "That's my house" with her grandfather for
  decades; he is now 90 ([ChristmasPrism App Store page][cpstore]). The parent reviewer: bored kids
  in the back seat end more outings than bad lights do.
- **Builds on:** Display tags, which can suggest which squares a route is likely to fill, and
  stars.
- **New:** A list of hunt items with simple pictures for kids who can't read yet. Cards are made on
  the phone and kept there. The end-of-route favorite pick offers a star to the signed-in adult;
  passengers do not hand out stars on their own, as the strategist warned.
- **Size:** S to M.
- **Privacy and safety:** Nothing leaves the phone.
- **Design doc home:** Product > Core user flows (a new flow).

### 7. Show times for music displays

- **Ranks:** 9 / 7 / 6.
- **What:** For displays synced to music: the first show, the loop length, the last show and "Next
  show in 6 min". Interactive extras such as song voting and texting your name onto the display.
- **Who it helps:** Anyone heading to a big music show, especially with kids who can't wait long.
- **Why:** Big shows run fixed loops, such as 88 minutes of music on 106.7 FM from 5 to 11 pm
  ([Christmas at the Hormanns][hormanns]), or a 34-minute show looping from 5:30 to 10 pm
  ([Gray family][gray]). Some let visitors vote for the next song ([Hormanns][hormanns]).
- **Builds on:** The FM station field and owner hours.
- **New:** Show fields on a display (owner-set), the countdown, and an "interactive" tag.
- **Size:** S.
- **Privacy and safety:** None new.
- **Design doc home:** Data model.

### 8. Park and walk

- **Ranks:** 5 / 14 / 8.
- **What:** For dense, walkable areas (light neighborhoods and displays tagged walk-through), a
  suggested place to park, a walking loop of 20 to 40 minutes, and the area's pedestrian-only
  nights.
- **Who it helps:** Couples, families with older kids, anyone avoiding the car line.
- **Why:** For famous streets, the advice is to park outside the area and walk in, facing the exit
  ([Dyker Heights thread][dyker]). Locals say "park at the neighborhood pool and walk through"
  ([Austin thread][austin]). Some streets have walking-only nights
  ([Peacock Lane FAQ][peacock]). Both reviewers ranked it lower than the first draft: it helps
  fewer outings than driving, and each area needs a hand-made loop.
- **Builds on:** Light neighborhoods (`ST_ClusterDBSCAN` halos), the walk route mode and city pages.
- **New:** A parking point and walking nights for a light neighborhood, set by a moderator or a
  trusted user. A walking loop from the parking point through the neighborhood.
- **Size:** M.
- **Privacy and safety:** Parking points are public places only, never a driveway.
- **Design doc home:** Light tours and hot streets > Hot streets.

### 9. Events

- **Ranks:** 10 / 8 / 11.
- **What:** Parades of lights, tree lightings, light trails and opening nights, with dates, times
  and ticket links, shown under "Tonight". Live Santa runs (idea 19) can start here as events with
  a posted schedule.
- **Who it helps:** Families and couples planning a weekend.
- **Why:** A competitor lists parades and tree lightings beside displays
  ([ChristmasPrism site][cpsite]). Date guides suggest tree lightings and light trails
  ([Bumble][bumble]). Both reviewers note the data takes work to keep current each season.
- **Builds on:** City pages, search and moderation.
- **New:** An events table with dates and times, a moderated add form, and an events section in
  "Tonight" and on city pages.
- **Size:** M.
- **Privacy and safety:** Events are public places only and go through moderation.
- **Design doc home:** Data model; Social features, moderation and safety.

### 10 and 11. Keeping the map full and fresh: quick drop and the QR yard sign

These two split the reviewers most. The strategist ranked them 4th and 5th: they are how the map
fills with homes nobody has listed and how a lit display proves itself, and every other idea
depends on good data. The parent ranked them 14th and 17th: they do nothing for the night itself.
Both views are fair. Decide when the map's coverage, not the night's experience, is the weak spot.

#### 10. Quick drop while driving

- **Ranks:** 13 / 5 / 14.
- **What:** A passenger taps "Good lights here" and adds one photo. It goes to review like any new
  post. Several drops on one street can mark it as a likely hot street without naming a house.
- **Who it helps:** Everyone, because it fills the map faster.
- **Why:** Reviewers ask for Waze-style pins instead of long forms. Most people just need to know a
  general area with a lot of lights ([ChristmasPrism reviews][cpreviews]). Maps fill only as fast
  as people add to them ([review of ChristmasPrism][ymmv]).
- **Builds on:** Add a display, moderation, hot streets and drive mode.
- **New:** A one-photo pending post with no address field. A street-level count of drops.
- **Size:** M.
- **Privacy and safety:** Drops wait for review. Drive-by photos will catch faces and license
  plates, so expect a busy December queue. The street count shows a block, not a house, and the
  opt-out list still applies.
- **Design doc home:** Product > Core user flows (Add a display); Home-safety rules.

#### 11. QR yard sign

- **Ranks:** 12 / 4 / 17.
- **What:** An owner prints a sign with a QR code for their listing. Scanning it opens the display
  and checks in, which proves the lights are on. A scan can also count as a vote in a city's
  people's-choice contest (idea 17).
- **Who it helps:** Owners who want visitors, visitors who want fresh data, and cities running
  contests.
- **Why:** A lights trail run by an electricity company sends decorators a QR lawn sign; each
  visitor check-in is a vote and raises $1 for charity ([Synergy Xmas Lights Trail][synergy]).
- **Builds on:** Owner claims, check-ins and the contest tag.
- **New:** A printable sign page for owners, and a signed check-in link that counts only when the
  phone is within 150 m.
- **Size:** M.
- **Privacy and safety:** Only the listing's owner can print its sign, so a sign never names a home
  that did not choose to be listed. Fake stickers and photos of the code are risks (see Risks).
- **Design doc home:** Social features, moderation and safety.

### 12. "Your favorites are lit again"

- **Ranks:** 18 / 9 / 9.
- **What:** In late November, a reminder that displays you followed or starred last year are lit
  again.
- **Who it helps:** Returning visitors.
- **Why:** People go back to the same houses every year and miss them when they stop
  ([review of ChristmasPrism][ymmv]). Both reviewers called it the best reason to come back next
  season; the first draft had it too low.
- **Builds on:** Follows, stars, check-ins, the season-start check in idea 2, and push alerts
  (Part 4).
- **New:** A once-a-season alert, and an in-app banner on the web until push exists.
- **Size:** S once push exists.
- **Privacy and safety:** Off by default, like all push alerts.
- **Design doc home:** Notifications, realtime, analytics and ops.

### 13. Date-night route

- **Ranks:** 11 / 17 / 16.
- **What:** A walking loop through lights that ends at a cafe or dessert shop, plus a "photo spot"
  tag.
- **Who it helps:** Couples, friends.
- **Why:** Lights are a favorite low-pressure date, often with food and drink stands nearby
  ([Bumble][bumble]). Locals pair famous light streets with a nearby restaurant
  ([Dyker Heights thread][dyker]). Both reviewers rank it low: it needs cafe data and opening
  hours, and the photo-spot tag is the only cheap part.
- **Builds on:** Park and walk (idea 8), the walk route mode and the geocoder.
- **New:** A finish chosen from nearby cafes, found through the free Photon geocoder's
  OpenStreetMap places, and the tag.
- **Size:** M.
- **Privacy and safety:** None new.
- **Design doc home:** Light tours and hot streets > Tour builder; Addresses and geocoding.

### 14. Visitor rules from the owner

- **Ranks:** 16 / 16 / 13.
- **What:** An owner can add short rules: where to park, stay on the sidewalk, lights off at 10.
- **Who it helps:** Owners and their neighbors, and visitors who want to do the right thing.
- **Why:** Neighbors complain about blocked driveways, people in their front yards, and litter
  ([r/Advice][advice], [r/AskAnAustralian][askaus]). Famous streets publish their own rules
  ([Peacock Lane FAQ][peacock]). A competitor's listed homes asked to come off because of traffic
  ([Philadelphia Magazine][phillymag]).
- **Builds on:** The visiting etiquette shown on every display, and owner claims.
- **New:** Owner-written rules shown above the general etiquette, with parking and lights-off time
  as their own fields.
- **Size:** S.
- **Privacy and safety:** Makes the app a better neighbor, which keeps owners listed.
- **Design doc home:** Home-safety rules.

### 15. Trip recap

- **Ranks:** 17 / 13 / 15.
- **What:** At the end of a route: "34 displays, 12 miles, favorite: The Andersons' music show." It
  can be shared as an image.
- **Who it helps:** Families keeping a yearly tradition, and couples.
- **Why:** Driving to see lights is a cherished family tradition that people pass down
  ([r/Anticonsumption][anticonsumption], [ChristmasPrism App Store page][cpstore]).
- **Builds on:** The route, stars, check-ins and the hunt's favorite pick (idea 6).
- **New:** A recap card made on the phone, and image sharing.
- **Size:** M.
- **Privacy and safety:** Built on the phone from the route stops, so no location trail is ever
  stored. The image never shows the start or end point, which can be a home.
- **Design doc home:** Product; Privacy, legal and store compliance.

### 16. Owner stats

- **Ranks:** 14 / 15 / 20.
- **What:** On the owner's listing: "142 check-ins and 38 stars this week."
- **Who it helps:** Owners, which keeps their listings and hours current.
- **Why:** Decorators want to know how many people came. One counts visitors through a text-message
  screen on the house ([Gray family][gray]).
- **Builds on:** Owner claims, stars and check-ins.
- **New:** A weekly count on the owner panel.
- **Size:** S.
- **Privacy and safety:** Counts only, never who.
- **Design doc home:** Social features, moderation and safety.

### 17. People's-choice contest voting

- **Ranks:** 20 / 12 / 19.
- **What:** During a city's contest, each check-in or yard-sign scan counts as a vote, and city
  pages show the leaders.
- **Who it helps:** Cities, owners and families who like to vote.
- **Why:** Contest voting through check-ins already works for a big lights trail
  ([Synergy Xmas Lights Trail][synergy]). A competitor runs town contests ([ChristmasPrism][cpstore]).
  The parent reviewer would cut it: votes are easy to game, and the contests belong to the cities.
- **Builds on:** The contest tag, Best block, city pages and the QR yard sign (idea 11).
- **New:** Contest dates and a vote count per display.
- **Size:** M.
- **Privacy and safety:** One vote per person per contest, within 150 m. Votes need an email
  account, as a competitor found it had to require ([ChristmasPrism App Store page][cpstore]).
- **Design doc home:** Product > Core user flows (Contests).

### 18. Gives back

- **Ranks:** 15 / 20 / 21.
- **What:** An owner can add their charity's donation link.
- **Who it helps:** Visitors who want to give, and owners raising money.
- **Why:** Many big displays raise money: about $30,000 a year for one family
  ([BBC][bbc]), a food-bank drive at another ([Hormanns][hormanns]), and tap-to-give at a third
  ([Armagh I][armagh]). Both reviewers rank it last or nearly: it does nothing for the outing.
  The strategist would keep only the link field, with no filter; the parent warns about fake
  charity links.
- **Builds on:** Owner claims.
- **New:** A link field (a link out only; the app takes no payments).
- **Size:** S.
- **Privacy and safety:** Links go through the blocked-words and moderation checks.
- **Design doc home:** Data model; Social features, moderation and safety.

### 19. Live Santa and fire-truck runs

- **Ranks:** 21 / 21 / 18.
- **What:** Fire departments share their Santa run live on the map, with an alert when it nears
  you.
- **Who it helps:** Families with young kids.
- **Why:** A competitor added this in 2026 ([ChristmasPrism App Store page][cpstore]). Both
  reviewers would cut it for now: it needs a partner in each city, and showing live
  emergency-vehicle positions raises safety questions. List Santa runs as events (idea 9) instead.
- **Builds on:** Events, push alerts (Part 4).
- **New:** Live location sharing from a department's phone, and a map layer.
- **Size:** L. Only worth it with a fire department as a partner.
- **Privacy and safety:** Public vehicles only, and never a vehicle on an emergency call.
- **Design doc home:** Notifications, realtime, analytics and ops.

## Added after the ranking (not ranked yet)

The reviewers suggested these. Rank them against the list above before building.

- **Second-car sharing** (strategist): a live tour link so a second car can follow the same route,
  or so the family can vote on stops before leaving. Builds on saved, shareable tours.
- **Side of the street and where to pull over** (parent): which window to look out of, and where to
  stop safely without blocking driveways. Builds on the display's position along its street
  segment, which hot streets already snap to.

## Risks to design for

- **Driver distraction** (drive mode, quick drop, the kids' hunt): the app cannot tell the driver
  from a passenger. Ask "Are you a passenger?" before in-car taps, use big targets, never require
  typing, and show the driver only the next stop and the FM station. App store reviewers look for
  this.
- **Crowds sent to homes that never asked** (quick drop, busy times, hot streets): show busy times
  only for public places and owner-claimed homes, use busy data to spread crowds out, and cap how
  many planned routes go to one street at the same time. "Remove my home" already gives any
  homeowner a one-tap way out.
- **Signs that nobody is home** ("off tonight", "done for the season"): describe the lights, never
  the people. Today an owner's "Off tonight" shows publicly as "Reported dark tonight"
  (`src/lib/display.ts:17`); keep that wording for new states.
- **Home addresses in shared things** (recaps, shared routes): never show a start or end point.
  Saved tours already store only the stops.
- **QR yard signs**: someone could paste a fake code over a real sign, and a photo of a code posted
  online lets people check in from home. Open only the app's own domain, require the 150 m check,
  and ask owners to place signs at the sidewalk so people stay off lawns.
- **Contest cheating**: one vote per person per contest, within 150 m, from an email account.
- **Moderation load**: drive-by photos catch faces, license plates and house numbers. Keep review
  before publishing, and plan for a busy queue in December.

## Polish seen in reviews of other apps

- Don't zoom the map in on every pin tap; people then have to zoom back out
  ([ChristmasPrism reviews][cpreviews]).
- On native, add a north-up reset after the map is rotated ([ChristmasPrism App Store page][cpstore]).

## Sources

The reviewers' points come from their own judgment, not from sources. The ideas' evidence comes
from these pages.

[advice]: https://www.reddit.com/r/Advice/comments/18lemvy/neighbors_christmas_light_display_causing_nightly/
[anticonsumption]: https://www.reddit.com/r/Anticonsumption/comments/17f0vjg/looking_to_establish_christmas_traditions_that
[armagh]: https://armaghi.com/news/craigavon-news/a-serious-amount-of-bulbs-20000-reasons-to-visit-couples-christmas-lights-display-in-aid-of-b-positive-charity/318949
[askaus]: https://www.reddit.com/r/AskAnAustralian/comments/18l66r9/what_is_it_like_being_the_neighbour_of_someone/
[aus]: https://auschristmaslighting.com/threads/can-you-please-update-the-map-if-you-aint-running-when-you-say-you-would-be.16574
[austin]: https://www.reddit.com/r/Austin/comments/1yf67do
[bbc]: https://www.bbc.co.uk/worklife/article/20231218-how-much-it-costs-to-decorate-big-for-christmas-in-the-us
[bumble]: https://bumble.com/date/seasonal/christmas-lights
[carechoice]: https://carechoice.com/blog/holiday-light-displays-for-seniors-in-the-philadelphia-area-where-to-go-and-how-to-make-it-work/
[ckfamily]: https://ckfamilyservices.org/blog/twinking-adventures-christmas-light-family-challenge
[conversation]: https://theconversation.com/bright-flickering-and-flashing-lights-really-can-be-bad-for-you-heres-how-to-have-a-visually-comfortable-christmas-271502
[cpreviews]: https://justuseapp.com/en/app/1540103741/christmasprism/reviews
[cpsite]: https://www.christmasprism.com/
[cpstore]: https://apps.apple.com/us/app/christmasprism/id1540103741
[dyker]: https://www.reddit.com/r/Brooklyn/comments/1p5pf9r/driving_to_dyker_heights_christmas_lights
[fab40s]: https://www.abc10.com/article/news/local/sacramento/sacramentos-fab-40s-neighbors-try-a-new-approach-to-reduce-holiday-traffic-issues/103-a319347a-bad9-425c-bca7-df4141721d26
[glowtrail]: https://www.reddit.com/r/BurlingtonON/comments/1prm19j/i_got_tired_of_searching_for_the_best_christmas
[govalley]: https://govalleykids.com/backseat-christmas-light-scavenger-hunt-bingo
[gray]: https://www.kctv5.com/2025/12/11/15-year-tradition-features-24000-led-lights-synchronized-11-songs
[hormanns]: https://thehormanns.net/christmas/press
[interlochen]: https://www.reddit.com/r/arlington/comments/1yea3gv/is_interlochen_still_worth_visiting_for_christmas/
[lightpark]: http://www.thelightpark.com/blog/christmas-lights-with-toddlers
[longmont]: https://www.reddit.com/r/Longmont/comments/1plrwn0/christmas_lights/
[louisville]: https://www.facebook.com/groups/1950346058577806/posts/4316131005332621
[nas]: https://www.autism.org.uk/advice-and-guidance/going-out-leisure-and-travel/christmas
[njgroup]: https://www.facebook.com/groups/CHRISTMASLIGHTSOFNJ/posts/25619720117652049
[oldsalt]: https://oldsaltfarm.com/christmas-lights-scavenger-hunt-for-families
[peacock]: https://www.peacocklane.org/faq
[pebbls]: https://www.pebbls.com/kids-travel-activities/christmas-scavenger-hunt
[perth]: https://perth.wa.gov.au/lights-trail-accessibility
[phillymag]: https://www.phillymag.com/news/2020/12/17/christmasprism-christmas-lights-app
[smk]: https://santasmagicalkingdom.com/christmas-light-scavenger-hunt/
[sparkletour]: https://www.reddit.com/r/saskatchewan/comments/1y415oh/15_years_of_sparkletour_a_free_map_of_christmas
[synergy]: https://xmaslightstrail.com.au/
[turtleback]: https://newjersey.news12.com/2026/12/08/as-crowds-grow-essex-county-encourages-weekday-visits-to-popular-holiday-display/1XGtpzPEJAR0TzZZFh42GK
[ymmv]: http://yourmileagemayvary.com/2023/12/05/christmasprism-the-app-to-find-the-best-christmas-lights-in-any-town-youre-visiting

- Reddit: [Interlochen][interlochen], [Dyker Heights][dyker], [Austin][austin],
  [neighbor traffic][advice], [living next to a big display][askaus],
  [family traditions][anticonsumption], [GlowTrail][glowtrail], [Longmont][longmont],
  [SparkleTour][sparkletour].
- Facebook groups: [Christmas Lights of NJ][njgroup], [Louisville lights list][louisville].
- Forums: [AusChristmasLighting][aus].
- Other apps: [ChristmasPrism App Store page][cpstore], [ChristmasPrism site][cpsite],
  [ChristmasPrism reviews][cpreviews], [a review of ChristmasPrism][ymmv],
  [Philadelphia Magazine][phillymag], [Synergy Xmas Lights Trail][synergy].
- News: [Fab 40s, Sacramento][fab40s], [Turtle Back Zoo][turtleback], [BBC][bbc],
  [Gray family, KCTV5][gray], [Armagh I][armagh].
- Displays: [Peacock Lane FAQ][peacock], [Christmas at the Hormanns][hormanns].
- Kids and dates: [Pebbls][pebbls], [CK Family Services][ckfamily], [Go Valley Kids][govalley],
  [Santa's Magical Kingdom][smk], [Old Salt Farm][oldsalt], [Bumble][bumble].
- Access and sensory: [Light Park toddler guide][lightpark], [CareChoice seniors guide][carechoice],
  [City of Perth sensory guide][perth], [The Conversation][conversation],
  [National Autistic Society][nas].
