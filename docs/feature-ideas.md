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

1. **A night that works.** Find lights that are really on, with no wasted drive and no traffic jam.
2. **Fits your group.** Kids, toddlers, seniors, sensory needs and couples each have a good night.
3. **A map that stays fresh.** Owners and passers-by keep adding and confirming displays.
4. **Memories.** People remember the night and come back next year.

Inside each tier, ideas that help more nights and cost less to build come first. Sizes are rough:
S is a day or two, M is about a week, L is more.

## Tier 1: a night that works

### 1. Tonight in one tap

- **What:** A "Go now" card at the top of the app after dark. It reads, for example, "45-minute
  drive, 28 displays, back home by 8:15." One tap starts the route. You can change the minutes and
  the end point.
- **Who it helps:** Everyone, most of all families with a bedtime. Toddler guides plan on a 30 to
  40 minute outing that gets home in time for bed ([Light Park toddler guide][lightpark]).
- **Why:** People drive around aimlessly and backtrack ([GlowTrail post][glowtrail]). Hand-made
  lists run past three hours of driving ([Louisville list][louisville]).
- **Builds on:** The route planner, the ranking score, lit-tonight check-ins and the season rules.
- **New:** The route skips displays whose hours end before you arrive. Today the route ignores
  hours. "Around me" and "around home" can end back home. Today only "start to finish" sets an end
  point (`src/lib/route.ts:187`). The card picks sensible defaults so nothing needs setting.
- **Size:** M.
- **Privacy and safety:** Home stays private. The routing service still gets it only to about
  100 m, as today.
- **Design doc home:** Light tours and hot streets > Tour builder.

### 2. No wasted drives

- **What:** Each display carries its season dates and nightly hours ("Nov 28 to Jan 3, 5 to
  10 pm"). Owners and visitors can mark "Done for the season". Lists and routes leave out displays
  that are probably off tonight. A "Still on after Christmas" filter. The last check-in shows
  first on the display panel ("Seen lit 25 min ago").
- **Who it helps:** Everyone.
- **Why:** Stale listings are the top complaint. A light-map group admin warns about maps that
  list houses not decorated since 2023 ([NJ lights group][njgroup]). A driver went to four
  displays listed as running until December 31, and none was on ([AusChristmasLighting][aus]).
  People ask "has anyone verified these addresses?" ([Longmont thread][longmont]). Houses stay on
  other apps forever ([review of ChristmasPrism][ymmv]).
- **Builds on:** Lit and dark check-ins, the season rules (dimmed pins, dropping after 2 seasons),
  owner hours and the owner's on and off switch.
- **New:** Season start and end dates on a display. A "Done for the season" report that follows the
  same two-person rule as "It's dark". A "probably off" check in the lists and route queries. The
  filter.
- **Size:** M.
- **Privacy and safety:** None new.
- **Design doc home:** Data model; Product > Core user flows (Check in).

### 3. Busy now, and the best time to go

- **What:** A one-tap "Busy" report next to Lit and Dark. Famous displays show "Usually busy
  Saturday 6 to 8 pm" and "Quiet weeknights before 6". The route planner prefers a famous street at
  a quiet time, or warns when you will arrive at its busiest.
- **Who it helps:** Families with young kids, seniors, anyone who hates sitting in a line of cars.
- **Why:** People report 2-hour waits with no way out ([Interlochen thread][interlochen]). One
  neighborhood gets 5,000 cars a night ([Fab 40s][fab40s]). A county asks visitors to come on
  weeknights ([Turtle Back Zoo][turtleback]). Locals' best advice is always "go on a weeknight,
  early" ([Dyker Heights thread][dyker]).
- **Builds on:** Check-ins and the trending counts, which already total activity per display.
- **New:** A "busy" check-in kind. A table of counts by weekday and hour per display, refreshed by
  `pg_cron`. A line on the display panel. A small weight in the route planner.
- **Size:** M.
- **Privacy and safety:** Counts only, as with trending. A busy report needs the same 150 m rule as
  a check-in, and no location is stored.
- **Design doc home:** Data model > Key queries; Light tours and hot streets.

### 4. Drive mode

- **What:** A car screen for the route. It shows a big card for the next stop and the FM station in
  large type ("Tune to 106.7"), with a countdown to the next show. A passenger can tap Lit, Dark or
  Busy as you pass. The screen stays awake. Waze joins Google Maps and Apple Maps as a way to
  navigate.
- **Who it helps:** Every car. The passenger does the tapping, so the driver never touches the
  phone.
- **Why:** People want navigation built in rather than a list of addresses
  ([SparkleTour thread][sparkletour]). Reviews of other apps ask for Waze-style quick reports
  ([ChristmasPrism reviews][cpreviews]).
- **Builds on:** The route planner, the maps buttons, check-ins and the display's FM station.
- **New:** A full-screen route view. The screen wake lock (web Wake Lock API now, the native module
  in Part 4). A Waze link.
- **Size:** M.
- **Privacy and safety:** Check-ins keep the 150 m rule. The screen shows a "passengers only"
  note.
- **Design doc home:** Product > Core user flows; Client platform.

### 5. Park and walk

- **What:** For dense, walkable areas (light neighborhoods and displays tagged walk-through), a
  suggested place to park, a walking loop of 20 to 40 minutes, and the area's pedestrian-only
  nights.
- **Who it helps:** Couples, families with older kids, anyone avoiding the car line.
- **Why:** For famous streets, the advice is to park outside the area and walk in, facing the exit
  ([Dyker Heights thread][dyker]). Locals say "park at the neighborhood pool and walk through"
  ([Austin thread][austin]). Some streets have walking-only nights
  ([Peacock Lane FAQ][peacock]).
- **Builds on:** Light neighborhoods (`ST_ClusterDBSCAN` halos), the walk route mode and city pages.
- **New:** A parking point and walking nights for a light neighborhood, set by a moderator or a
  trusted user. A walking loop from the parking point through the neighborhood.
- **Size:** M.
- **Privacy and safety:** Parking points are public places only, never a driveway.
- **Design doc home:** Light tours and hot streets > Hot streets.

## Tier 2: fits your group, fun for everyone

### 6. Kids' light hunt

- **What:** A bingo card in the app: an inflatable, a nativity scene, a show synced to music, all
  blue lights, a Grinch, a light tunnel, and so on. Each child gets a card. There are three modes:
  work together, race each other, or race another car. Tap a square to mark it. It works offline,
  and the driver never plays.
- **Who it helps:** Families with kids aged 3 to 12.
- **Why:** Families already print light hunts and bingo cards by the dozen
  ([Pebbls][pebbls], [Go Valley Kids][govalley], [Santa's Magical Kingdom][smk]). The together,
  race and two-car modes come from [CK Family Services][ckfamily]. Couples play it too
  ([Old Salt Farm][oldsalt]).
- **Builds on:** Display tags, which can suggest which squares a route is likely to fill.
- **New:** A list of hunt items with simple pictures for kids who can't read yet. Cards are made on
  the phone and kept there.
- **Size:** S to M.
- **Privacy and safety:** Nothing leaves the phone.
- **Design doc home:** Product > Core user flows (a new flow).

### 7. "That's my house!" and the family vote

- **What:** Passengers take turns calling the next house "theirs". At the end of the route,
  everyone picks a favorite, and those picks become stars.
- **Who it helps:** Families, grandparents with grandkids.
- **Why:** A reviewer has played this with her grandfather for decades. He is now 90 and they
  still play ([ChristmasPrism App Store page][cpstore]). Light hunts end with a vote for the best
  house ([Pebbls][pebbls], [Santa's Magical Kingdom][smk]).
- **Builds on:** Routes and stars.
- **New:** A turn counter on the drive mode card, and an end-of-route vote screen.
- **Size:** S.
- **Privacy and safety:** None new.
- **Design doc home:** Product > Core user flows.

### 8. Who's coming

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
  [National Autistic Society][nas]).
- **Builds on:** The filter chips and the route planner.
- **New:** The new tags, the "Who's coming" choice and its defaults.
- **Size:** M.
- **Privacy and safety:** The choice stays on the phone.
- **Design doc home:** Data model (tags); Light tours and hot streets > Tour builder.

### 9. Show times for music displays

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

### 10. Events

- **What:** Parades of lights, tree lightings, light trails and opening nights, with dates, times
  and ticket links, shown under "Tonight".
- **Who it helps:** Families and couples planning a weekend.
- **Why:** A competitor lists parades and tree lightings beside displays
  ([ChristmasPrism site][cpsite]). Date guides suggest tree lightings and light trails
  ([Bumble][bumble]).
- **Builds on:** City pages, search and moderation.
- **New:** An events table with dates and times, a moderated add form, and an events section in
  "Tonight" and on city pages.
- **Size:** M.
- **Privacy and safety:** Events are public places only and go through moderation.
- **Design doc home:** Data model; Social features, moderation and safety.

### 11. Date-night route

- **What:** A walking loop through lights that ends at a cafe or dessert shop, plus a "photo spot"
  tag.
- **Who it helps:** Couples, friends.
- **Why:** Lights are a favorite low-pressure date, often with food and drink stands nearby
  ([Bumble][bumble]). Locals
  pair famous light streets with a nearby restaurant ([Dyker Heights thread][dyker]).
- **Builds on:** Park and walk (idea 5), the walk route mode and the geocoder.
- **New:** A finish chosen from nearby cafes, found through the free Photon geocoder's
  OpenStreetMap places, and the tag.
- **Size:** M.
- **Privacy and safety:** None new.
- **Design doc home:** Light tours and hot streets > Tour builder; Addresses and geocoding.

## Tier 3: a map that stays full and fresh

### 12. QR yard sign

- **What:** An owner prints a sign with a QR code for their listing. Scanning it opens the display
  and checks in, which proves the lights are on. A scan can also count as a vote in a city's
  people's-choice contest.
- **Who it helps:** Owners who want visitors, visitors who want fresh data, and cities running
  contests.
- **Why:** A lights trail run by an electricity company sends decorators a QR lawn sign; each
  visitor check-in is a vote and raises $1 for charity ([Synergy Xmas Lights Trail][synergy]).
- **Builds on:** Owner claims, check-ins and the contest tag.
- **New:** A printable sign page for owners, and a signed check-in link that counts only when the
  phone is within 150 m.
- **Size:** M.
- **Privacy and safety:** Only the listing's owner can print its sign, so a sign never names a home
  that did not choose to be listed.
- **Design doc home:** Social features, moderation and safety.

### 13. Quick drop while driving

- **What:** A passenger taps "Good lights here" and adds one photo. It goes to review like any new
  post. Several drops on one street can mark it as a likely hot street without naming any house.
- **Who it helps:** Everyone, because it fills the map faster.
- **Why:** Reviewers ask for Waze-style pins instead of long forms. Most people just need to know a
  general area with a lot of lights ([ChristmasPrism reviews][cpreviews]). Maps fill only as fast
  as people add to them ([review of ChristmasPrism][ymmv]).
- **Builds on:** Add a display, moderation and hot streets.
- **New:** A one-photo pending post with no address field. A street-level count of drops.
- **Size:** M.
- **Privacy and safety:** Drops wait for review. The street count shows a block, not a house, and
  the opt-out list still applies.
- **Design doc home:** Product > Core user flows (Add a display); Home-safety rules.

### 14. Owner stats

- **What:** On the owner's listing: "142 check-ins and 38 stars this week."
- **Who it helps:** Owners, which keeps their listings and hours current.
- **Why:** Decorators want to know how many people came. One counts visitors through a text-message
  screen on the house ([Gray family][gray]).
- **Builds on:** Owner claims, stars and check-ins.
- **New:** A weekly count on the owner panel.
- **Size:** S.
- **Privacy and safety:** Counts only, never who.
- **Design doc home:** Social features, moderation and safety.

### 15. Gives back

- **What:** An owner can add their charity's donation link, and a "Gives back" filter finds those
  displays.
- **Who it helps:** Visitors who want to give, and owners raising money.
- **Why:** Many big displays raise money: about $30,000 a year for one family
  ([BBC][bbc]), a food-bank drive at another ([Hormanns][hormanns]), and tap-to-give at a third
  ([Armagh I][armagh]).
- **Builds on:** Owner claims and the filter chips.
- **New:** A link field (a link out only; the app takes no payments) and the filter.
- **Size:** S.
- **Privacy and safety:** Links go through the blocked-words and moderation checks.
- **Design doc home:** Data model; Social features, moderation and safety.

### 16. Visitor rules from the owner

- **What:** An owner can add short rules: where to park, stay on the sidewalk, lights off at 10.
- **Who it helps:** Owners and their neighbors, and visitors who want to do the right thing.
- **Why:** Neighbors complain about blocked driveways, people in their front yards, and litter
  ([r/Advice][advice], [r/AskAnAustralian][askaus]). Famous streets publish their own rules
  ([Peacock Lane FAQ][peacock]). A competitor's listed homes asked to come off because of traffic
  ([Philadelphia Magazine][phillymag]).
- **Builds on:** The visiting etiquette shown on every display, and owner claims.
- **New:** Owner-written rules shown above the general etiquette.
- **Size:** S.
- **Privacy and safety:** Makes the app a better neighbor, which keeps owners listed.
- **Design doc home:** Home-safety rules.

## Tier 4: memories and coming back

### 17. Trip recap

- **What:** At the end of a route: "34 displays, 12 miles, favorite: The Andersons' music show." It
  can be shared as an image.
- **Who it helps:** Families keeping a yearly tradition, and couples.
- **Why:** Driving to see lights is a cherished family tradition that people pass down
  ([r/Anticonsumption][anticonsumption], [ChristmasPrism App Store page][cpstore]).
- **Builds on:** The route, stars and check-ins.
- **New:** A recap card made on the phone, and image sharing.
- **Size:** M.
- **Privacy and safety:** Built on the phone from the route stops, so no location trail is ever
  stored.
- **Design doc home:** Product; Privacy, legal and store compliance.

### 18. "Your favorites are lit again"

- **What:** In late November, a reminder that displays you followed or starred last year are lit
  again.
- **Who it helps:** Returning visitors.
- **Why:** People go back to the same houses every year and miss them when they stop
  ([review of ChristmasPrism][ymmv]).
- **Builds on:** Follows, stars, check-ins and push alerts (Part 4).
- **New:** A once-a-season alert and an in-app banner on the web.
- **Size:** S once push exists.
- **Privacy and safety:** Off by default, like all push alerts.
- **Design doc home:** Notifications, realtime, analytics and ops.

### 19. Weather nudge

- **What:** When the wind chill is bitter, the "Tonight" card suggests a drive-by route instead of a
  walk.
- **Who it helps:** Minnesota families in December.
- **Why:** Cold and weather shape every lights outing ([Peacock Lane FAQ][peacock],
  [CareChoice][carechoice]).
- **Builds on:** The "Tonight" card (idea 1) and the drive-by tag.
- **New:** A call to Open-Meteo (free, no key) behind a small interface, like the geocoder and
  router.
- **Size:** S.
- **Privacy and safety:** Send a rounded location, as the router does.
- **Design doc home:** Light tours and hot streets > Tour builder; Costs.

### 20. People's-choice voting

- **What:** During a city's contest, each check-in or yard-sign scan counts as a vote, and city
  pages show the leaders.
- **Who it helps:** Cities, owners and families who like to vote.
- **Why:** Contest voting through check-ins already works for a big lights trail
  ([Synergy Xmas Lights Trail][synergy]). A competitor runs town contests ([ChristmasPrism][cpstore]).
- **Builds on:** The contest tag, Best block and city pages.
- **New:** Contest dates and a vote count per display.
- **Size:** M.
- **Privacy and safety:** One vote per person per display. Votes need an email account, as a
  competitor found it had to require ([ChristmasPrism App Store page][cpstore]).
- **Design doc home:** Product > Core user flows (Contests).

### 21. Live Santa and fire-truck runs

- **What:** Fire departments share their Santa run live on the map, with an alert when it nears
  you.
- **Who it helps:** Families with young kids.
- **Why:** A competitor added this in 2026 ([ChristmasPrism App Store page][cpstore]).
- **Builds on:** Push alerts (Part 4).
- **New:** Live location sharing from a department's phone, and a map layer.
- **Size:** L. Only worth it with a fire department as a partner.
- **Privacy and safety:** Public vehicles only.
- **Design doc home:** Notifications, realtime, analytics and ops.

## Polish seen in reviews of other apps

- Don't zoom the map in on every pin tap; people then have to zoom back out
  ([ChristmasPrism reviews][cpreviews]).
- On native, add a north-up reset after the map is rotated ([ChristmasPrism App Store page][cpstore]).

## Sources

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
