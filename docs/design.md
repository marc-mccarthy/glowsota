# Lit & Found design

Created: 2026-12-10 · Last updated: 2026-12-19

How Lit & Found looks and behaves on every screen, so new screens match the old ones. The tokens live
in `src/lib/theme.ts`; the tables below mirror them and `src/lib/theme.test.ts` fails when the two
drift apart. The rules a screen must meet are under Standards below.

## Overview

**The idea: "the porch light on a dark street."** The map is a quiet, dark city at night, and the
only warm, bright things on it are the lights people came to see. Everything else (panels, text,
borders) stays cool, dim and out of the way. A family in a car at night should find the glowing
thing they want at a glance and tap it with a thumb.

- Night theme only: a deep navy base, never pure black, and no light mode.
- One warm accent, the glow gold, for lit displays and the one main action on a screen.
- Phone first: 390x844 is the main layout; desktop is the same screens with a side panel.
- Plain, short labels in sentence case; no jargon and no all-caps.

## Standards

1. Night theme first: dark map, warm light accents, text contrast at least 4.5:1 (3:1 for large
   text and icons), measured, not guessed.
2. Touch targets at least 44x44 points; one primary action per screen; thumb-reachable on phones.
3. Follow Apple's Human Interface Guidelines on iOS and Material 3 on Android where they differ;
   the web follows the phone layout below 768 px wide.
4. Every screen has loading, empty, error and signed-out states.
5. Plain, short labels; no jargon. Every image and icon button has an accessibility label.
6. Motion is short (under 250 ms) and respects reduced-motion settings.
7. When in doubt, pick what a family in a car at night would find easiest.

## Colors

Cool navy neutrals with one warm gold accent. Every text pair below is measured in
`src/lib/theme.test.ts` (4.5:1 for text, 3:1 for pins and icons). A pin's fill is dimmed when it is
not confirmed this season, so its full-opacity white ring is what meets 3:1 against the map's land,
park and water fills.

The palette lives in `src/lib/colors.ts`. The map's colors are baked into `public/map-style.json`
(`scripts/build-map-style.mjs`); rerun it after changing `bg` or a `map*` token.

| Token | Value | Use |
| --- | --- | --- |
| `bg` | `#0b1020` | Screen, side panel and sheet background; the map's road casing. |
| `card` | `#141b33` | Cards, inputs, chips and floating controls over the map. |
| `line` | `#27304f` | Borders and dividers. |
| `text` | `#eef2ff` | Main text and icons. |
| `dim` | `#9fb0d0` | Secondary text: distances, dates, hints, the sheet handle. |
| `glow` | `#ffd166` | The accent: primary buttons, chosen chips, clusters, the selected pin's ring. |
| `lit` | `#ffd166` | A pin that is lit tonight (the same gold, named for its meaning). |
| `dark` | `#5b6788` | A pin reported dark tonight. |
| `danger` | `#ff6b6b` | Errors, delete buttons, a "dark tonight" border. |
| `ok` | `#4ade80` | Success messages. |
| `onGlow` | `#1a1300` | Text and icons drawn on the glow gold. |
| `route` | `#8fb8ff` | The planned route line and its numbered stops, on the map and in the stop list; a Date night treat is a ring of it, so it never reads as a stop. |
| `unsure` | `#f4a261` | A pin with no lit or dark check-in yet. |
| `mapLand` | `#10172b` | The map's land fill. |
| `mapPark` | `#0d1a22` | The map's park, wood and grass fill. |
| `mapWater` | `#081428` | The map's water fill and water lines. |

**The one warm light rule.** Gold means "light" or "do this". Never use it for decoration,
headings, links or borders that are not chosen. A screen has at most one solid gold button: "Best
route here" on the map, Directions on an open display, Start on a planned route or tour (the maps
buttons beside it are outlines); "+ Add lights" stays an outline button.

**The cool route rule.** The route is the only bright blue, so it never competes with the
gold pins it passes.

The map's fills are the `map*` tokens above; its road lines and labels are set in
`src/components/Map.web.tsx`. The fills stay darker than `card`, and the road lines stay dim slate blues, so
the pins are always the brightest thing on the map.

## Typography

The platform's system font everywhere (San Francisco on Apple, Roboto on Android, the browser's
system UI font on the web); map labels use Noto Sans from the map style. No custom fonts: they
would cost load time for a family standing in the cold.

| Style | Size | Weight | Use |
| --- | --- | --- | --- |
| `s.h1` | 24 | 700 | Page titles: the display's name, city and tour pages. |
| `s.h2` | 17 | 600 | Section titles inside a panel. |
| `s.text` | 15, line height 21 | 400 | Body text and descriptions. |
| `s.dim` | 13 | 400 | Secondary details in `dim`. |
| `s.btnText` | 15 | 700 | Primary button labels in `onGlow`. |
| `s.btnGhostText` | 14 | 600 | Outline button labels. |
| Chip label | 14 | 500, 700 when chosen | Filter and choice chips. |
| Search input | 16 | 400 | 16 so iPhone Safari does not zoom in on focus. |
| Claim code | 28 | 700, spaced | The one large number a homeowner copies. |

## Layout

- **Phone (under 768 px wide):** the map fills the screen. Search and the filter chips float at
  the top; a bottom sheet holds the lists and the open display. The sheet snaps to peek (148 px),
  half (half the screen) and full (the screen less 120 px, so search stays visible). Below full a
  drag anywhere on it (or a mouse wheel scrolling down) moves the sheet; at full its content
  scrolls and the handle drags it down. "Best route here" sits 12 px above the sheet, never higher
  than the half stop.
- **Desktop (768 px and wider):** a 400 px side panel on the left with search, chips and lists;
  the map fills the rest, with "Best route here" centered at its top.
- **Pages** (profile, city, tour, add, sign-in) use `s.pad`: 16 px padding, 12 px gaps, at most
  720 px wide and centered.
- **Spacing steps:** 4, 6, 8, 12 and 16 px; 8 between items in a row, 12 between blocks, 16 at
  the edges of a panel. Larger steps (20, 24) only separate whole sections.

## Elevation & Depth

Flat by default: depth comes from the `bg` to `card` step and a `line` border. Only controls that
float over the map get a shadow, so they read against busy streets.

| Token | Value | Use |
| --- | --- | --- |
| `low` | `0 2px 8px rgba(0, 0, 0, 0.45)` | Floating chips, the "Best route here" button and the map buttons. |
| `high` | `0 4px 16px rgba(0, 0, 0, 0.45)` | The floating search box. |

Lit pins glow with a soft blurred gold halo; hot streets glow as wide, blurred gold lines under the
pins. The glow is the app's only light effect.

## Shapes

- 10 px corners on buttons and inputs, 12 px on cards and the side panel's search box (24 px
  when it floats over the map), 8 px on photos and thumbnails, 16 px on the top of the phone sheet.
- Fully round (999) for chips, the "Best route here" button and photo-viewer labels.
- Pins and clusters are circles: 8 px radius pins with a 1.5 px white ring, clusters that grow
  at 10 and 50 displays (gold with a dark count when a display in them is lit tonight, `dark` with a
  `text` count, 5.0:1, when none is), a 14 px gold ring on the chosen pin and a 13 px white ring on hover.
  Each pin has an invisible 44 px tap circle; where circles overlap, the pin nearest the finger opens.

## Components

All shared components live in `src/components/`.

### Buttons (`Button.tsx`)

- **Primary:** glow gold with `onGlow` text, at least 44 px tall. One per screen.
- **Ghost:** clear with a `line` border and `text` label; for every other action. As an on/off
  button (the star, save) it turns gold-tinted with a gold label when on.
- **Danger:** `danger` red, only for actions that cannot be undone, such as deleting an account.
- **Busy:** a spinner, or a spinner with a short label such as "Deleting…"; the button is disabled.
- **Disabled:** half opacity.

### Chips (`Chip.tsx`, `FilterBar.tsx`, `ChipRow.tsx`)

Round, `line` border, 44 px tall. Chosen: solid gold with bold `onGlow` text. Over the map they
float on `card` with the `low` shadow. A row of chips scrolls sideways; on a screen 768 px or wider,
round 44 px `card` arrow buttons scroll it at an end with more chips past it. The arrows are for the
mouse: Tab skips them, and a chip that takes focus scrolls clear of them. Filters already on
when the map opens (a shared link) come first in the row, and the order then stays put.

### Links (`s.link`)

`text` color with an underline, inside `dim` lines such as "More lights in Minneapolis". The back
link ("‹ Back to the map") is plain `text`. A title that links from a list (saved displays, tours,
followed neighbors) is bold `text` with no underline.

### Page header (`src/app/_layout.tsx`)

Every page but the map has a `bg` header with the page title and a `line` divider under it. A page
opened from a shared link has no back history, so its header shows "‹ Map" instead of a back arrow.

### Map buttons (`Map.web.tsx`, `Map.tsx`)

Zoom (one group of two), location, heat map and Map key stack top right as four 44 px groups on `card`
with a `line` border, 10 px corners and the `low` shadow, lightening a little on hover. MapLibre's
dark icons are inverted to light, except in the system's high-contrast mode, while location is
blocked, and in its own blue and red location states. The heat map button turns gold while it is
on, as a chosen chip does. Map key opens a 220 px `card` panel to its left that shows each pin, group
and glowing-street mark with its meaning; Escape closes it and returns focus. A button reached by keyboard shows a 2 px `text` focus ring drawn inside it, since
the rounded group clips anything outside.

In the apps (`Map.tsx`) there is no zoom group, as fingers pinch: heat map, Map key and location
stack in one 44 px group on `card` at thumb height on the right, 12 px above the sheet, and Map key
opens its panel above them. The map credits sit bottom left, above the sheet.

### Display panel (`DisplayView.tsx`)

In order: a "waiting for review" or "sample listing" note when one applies, the title and address,
the city and poster links on one line, the lit and owner chips, Directions, then star, save and
share in one row. Then the owner's controls (owners only), the photos, the "Are you there now?"
check-in (visitors only), "Add photos", Add to tour and Follow. Season, hours and the other details,
the guide credit, tags, visiting manners, the description, comments, claiming and reporting follow
below. An action's message shows right under the button that was tapped, as `noteSpot` in
`src/lib/display.ts` places it (`ActionNote.tsx`): Post's under the Post row, a reply's under the reply
box, a delete or block message in that comment's card, On or Off tonight under those buttons, and Save
hours under Save hours. Success is a card in a `role="status"` region that stays on the page so screen
readers announce the new text, also when a report or Remove hides the listing; an error is `s.error`
with `role="alert"`. When a delete or block removes the comment, its message moves under Post outside the status
region, so it is not read a second time.

### Cards (`s.card`)

`card` background, 12 px corners, `line` border, 12 px padding and 8 px gaps.

### Tonight card (`TonightCard.tsx`)

A card under the title row, after 4 p.m.: "Tonight" with a quiet underlined "Not tonight" on the right,
an optional cold-night line in `dim`, the one-line summary in `text`, then **Go** (solid, the card's one
primary action) and **Change** (outline) side by side. While the card shows, "Best route here" turns outline
(`card` fill), so Go is the screen's one gold button. Loading, error with Try again, and the empty
line with "Look 10 miles out" take the summary's place. Not tonight leaves one `dim` row, "Hidden until
tomorrow." with an underlined Undo on the right that takes focus, until the page is left. Owners and posters pick the nightly times with
chips (`LightsTimes.tsx`), never by typing.

### Drive mode (`DriveMode.tsx`)

The screen used in a moving car, so it is darker and bigger than the rest. A black screen with no
header (inside the phone's safe area), a 560 px column on desktop. At the top "Stop 2 of 12" in
`dim` and an End button; then one card with "Next stop", the name in 28 px bold, the city and lit
line, "About 4 min away" and the FM station in 30 px dim gold. Below it Navigate (outline, opening
a list of maps apps) and Next stop (the one solid button), then "Is … lit?" with Lit and Dark. Every
button is at least 56 px tall with 18 px bold labels, and nothing needs typing. Light hunt, an outline
button, sits last. It uses its own
`night` palette (in `colors.ts`, checked for contrast in `theme.test.ts`):

| Drive token | Value | Use |
| --- | --- | --- |
| `night.bg` | `#000000` | The screen. |
| `night.card` | `#080b14` | The card and outline buttons. |
| `night.line` | `#1c2338` | Borders. |
| `night.text` | `#cfd6e6` | Text: dimmer than `text`, so it does not glare. |
| `night.dim` | `#8b96b0` | Secondary text. |
| `night.glow` | `#c99a3a` | The solid button and the FM line: a dimmer gold. |
| `night.onGlow` | `#000000` | Labels on `night.glow`. |
| `night.danger` | `#d65a5a` | Error lines: a dimmer red (5.1:1 on the card). |

### Light hunt (`LightHunt.tsx`)

The kids' game, in the same black screen, column and `night` palette as drive mode, with the shared
`NightButton` (56 px, 18 px bold). Setup: player names (the only typing in the car), the four modes as
outlined radio rows with a one-line rule each (the chosen one has a `night.glow` border), and the card
size (hidden once the other car's code, which carries it, is typed). Play: player buttons, then the card as square tiles: a picture 30% of the tile's width (34 px on a
phone's 3 × 3, 26 px on its 4 × 4, about 51 px on a wide card, smaller on a phone under 340 px so it fits) over a 12 to 13 px name (down to 10 px on a narrow phone, so its longest word stays whole); That's my house adds an outlined Undo under the claim button; a marked tile gets a 2 px `night.glow` border, a dim gold fill and a gold check in its top right corner. A line shows a gold
outlined banner that grows from 85% in 200 ms (still with reduced motion). The end: each player's
favorite as rounded chips, then the grown-up's Star button, the one solid button.

### Display rows (`DisplayRow.tsx`)

A 56 px photo (or a lit or dark dot), the title, then distance, lit state and "★ count" in `dim`
(gold when lit). Clear at rest, at least 64 px tall with 8 px padding and 12 px gaps; on hover or
focus it takes the card's background and border, and its pin rings on the map.

### Inputs (`s.input`, `SearchBox.tsx`)

`card` background, `line` border, 10 px corners, 15 px text. The search box is rounder (see Shapes) with 16 px text. Search shows a spinner
while it waits and its suggestions in a list under the box. A form field (the add form's `Field`) has
its name above it in bold `text`, since a placeholder vanishes once someone types. A map inside a
scrolling form moves with two fingers, so one finger scrolls the page.

### Sheet (`Sheet.tsx`)

The phone panel. Its handle is a 40x5 bar inside a 88x44 tap area; tapping it steps through the
snap points, dragging moves it, and a fast flick moves one stop. While a display or a route is open
it drops the map screen's title row, as Google Maps does, but keeps a line for a load error, loading
or a heat map note; Back brings the row back. Its peek is 148 px, or 300 px while it holds the Tonight
card. Below full its content goes back to the top, as it cannot scroll there.

### Photo viewer (`PhotoViewer.tsx`)

Full screen on black, with round 48 px close and arrow buttons on translucent `bg`. A sideways swipe of at least
50 px moves to the next or previous photo (`swipeStep`).

## States

Every screen and list has all four, in this form:

- **Loading:** a gold `ActivityIndicator` with a short dim line such as "Loading the tour…".
- **Empty:** one plain sentence saying what is missing and what to do, such as "No lights are
  listed for this city yet. Know a display here? Add it to the map."
- **Error:** `s.error` text in `danger` with `role="alert"`: "Could not load …" plus what to try,
  and a "Try again" button where trying again can help (the map's displays, a tour).
- **Signed out:** a sentence and a button to sign in that returns to the same page, such as "Sign
  in to save this tour".

## Motion

Short and calm: the sheet moves in 200 ms and the map flies in 250 ms. Both drop to 0 when the
device asks for reduced motion.

## Do's and Don'ts

### Do

- **Do** take colors, text styles and shadows from `src/lib/theme.ts`; add a token there (and a
  row here) before using a new color twice.
- **Do** give every tap target at least 44x44 and every icon button an accessibility label.
- **Do** start a control's accessibility label with its visible words (WCAG 2.5.3), so voice control can say
  them: a chip reading "3 miles" is "Within 3 miles", never "Within 3 mi" or a different phrase.
- **Do** move focus to whatever replaces the control just pressed (`moveFocus` in `src/lib/focus.ts`), and put
  messages that appear later inside a live region already on the screen. iPhone VoiceOver ignores live regions,
  so a ready route, the Tonight card's state and a light hunt cheer also go through `useAnnounce`
  (`src/lib/announce.ts`).
- **Do** keep the browser's focus ring; where a rounded card clips it, draw it inside (`outlineOffset`).
- **Do** show a busy button as `aria-busy` that ignores presses (`Button`, `NightButton`); never disable it while
  it works, since a disabled web button drops focus.
- **Do** keep pins the brightest, warmest thing on the map.

### Don't

- **Don't** use gold for anything that is not a light or the main action.
- **Don't** add a light theme, pure black screens or pure white text blocks.
- **Don't** animate for longer than 250 ms, or at all when reduced motion is on.
