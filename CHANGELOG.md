# Changelog

All notable changes to Kinetic, grouped by the date the pull request was merged (newest first).
Each entry links to its pull request.

## 2026-12-30

### Added
- A MyWhoosh tab on the web Sync page to import ride files, named after their route; rides already in Kinetic are skipped ([#162](https://github.com/j-jurion/kinetic/pull/162))
- A switch on that tab to merge a ride recorded with both MyWhoosh and a Garmin watch into one activity, when importing a ride and when syncing Garmin ([#162](https://github.com/j-jurion/kinetic/pull/162))

## 2026-12-29

### Added
- Cycling races and PRs get campaign suggestions: weekly rides in hours with heart rates (or watts) to ride at, schemes and a suggested length ([#156](https://github.com/j-jurion/kinetic/pull/156))
- A ride ticks off a hard session when its heart rate shows it was one, without setting its intensity ([#156](https://github.com/j-jurion/kinetic/pull/156))
- Race goals for cycling propose 40, 100 and 160 km ([#156](https://github.com/j-jurion/kinetic/pull/156))
- Triathlon, duathlon and multisport race goals have a distance per leg, with the total worked out and presets that fill in every leg ([#157](https://github.com/j-jurion/kinetic/pull/157))
- Swims, rides and runs can be B and C goals in a triathlon or duathlon campaign ([#158](https://github.com/j-jurion/kinetic/pull/158))
- Triathlon and duathlon campaigns get suggestions: weeks of swims, rides, runs and bricks in hours, schemes and a suggested length, made from the legs of the race ([#159](https://github.com/j-jurion/kinetic/pull/159))
- Triathlon and duathlon weeks show the time done and planned per sport, with paces for each, on web and mobile ([#160](https://github.com/j-jurion/kinetic/pull/160))
- An "Export all data" button on the web Sync page: one zip with your original activity files, and your activities, race results, goals, campaigns and friends ([#161](https://github.com/j-jurion/kinetic/pull/161))

### Changed
- Campaigns can count a sport's weeks in hours instead of kilometres, ready for cycling; nothing changes for running and swimming ([#155](https://github.com/j-jurion/kinetic/pull/155))
- A multisport race goal finds its race by the bike and run distance, so a badly measured swim no longer gets in the way ([#157](https://github.com/j-jurion/kinetic/pull/157))
- Multisport race goals show their legs instead of an average pace ([#157](https://github.com/j-jurion/kinetic/pull/157))
- The taper before a multisport race follows how long its legs take ([#159](https://github.com/j-jurion/kinetic/pull/159))

## 2026-12-28

### Added
- Swims keep whether they were in a pool or open water, and the pool's length, from the watch's file; swims imported before are filled in, and the place can be corrected by hand ([#131](https://github.com/j-jurion/kinetic/pull/131))
- Swim races and PRs get campaign suggestions: weekly swims with paces per 100 m from the target or your threshold pace, schemes and a suggested length ([#132](https://github.com/j-jurion/kinetic/pull/132))
- Swim campaigns read as swims on web and mobile: swims and long swims in metres, how swims tick off sessions, and no finish projections or prediction methods where swimming has none ([#133](https://github.com/j-jurion/kinetic/pull/133))

### Changed
- Campaign suggestions read their running rules from a sport profile, so other sports can follow; nothing changes for running ([#129](https://github.com/j-jurion/kinetic/pull/129))
- A campaign's taper follows how long the main race takes, not its distance: over 2½ hours 3 weeks, over 75 minutes 2, shorter 1 ([#130](https://github.com/j-jurion/kinetic/pull/130))
- Swim campaigns fit swimmers who swim a little: weeks from 1800 m, sets sized to the week, and a steadier threshold pace ([#134](https://github.com/j-jurion/kinetic/pull/134))

### Fixed
- The lengths proposed for a new campaign now end on your A goal's date for every sport, instead of starting this week when the goal is not a run over a distance ([#153](https://github.com/j-jurion/kinetic/pull/153))

## 2026-12-27

### Added
- Cycling power records on the Best Efforts page: your best 1, 5 and 20 minutes, 1 hour and normalized power, in watts and W/kg, each with a ranking of all your rides ([#147](https://github.com/j-jurion/kinetic/pull/147))
- Click a best effort on an activity's page, on web or mobile, to open the list of all your attempts at that distance ([#150](https://github.com/j-jurion/kinetic/pull/150))

### Changed
- Importing activities takes nearly half the computing time, because each activity file is now read once instead of twice ([#152](https://github.com/j-jurion/kinetic/pull/152))

### Fixed
- Paces and times are rounded to the nearest second everywhere instead of cutting off the decimals, so a pace of 4:11.8 shows as 4:12 ([#151](https://github.com/j-jurion/kinetic/pull/151))
- Distances in kilometres that fall exactly halfway now round up: 1005 m shows as 1.01 km ([#151](https://github.com/j-jurion/kinetic/pull/151))

## 2026-12-26

### Added
- A pace calculator on web and mobile, under Plan: get your time, distance or pace from the other two for running, cycling and swimming, with times over other distances and splits ([#148](https://github.com/j-jurion/kinetic/pull/148))
- A calculation on the web is kept in the page's address, so you can bookmark or share it ([#148](https://github.com/j-jurion/kinetic/pull/148))
- For runs of 3 to 50 km, the pace calculator's times over other distances are what you could race there, slowing down as they get longer, with training paces to match ([#149](https://github.com/j-jurion/kinetic/pull/149))
- Fill in the pace calculator from an upcoming goal or a best effort, and set its result as a goal ([#149](https://github.com/j-jurion/kinetic/pull/149))

## 2026-12-24

### Added
- A "Virtual cycling" filter on the map, apart from cycling and off by default, so virtual rides no longer show up among the roads you really rode ([#144](https://github.com/j-jurion/kinetic/pull/144))
- Virtual and indoor rides have their own icon, colour and label; they still count as cycling in your totals, training load and best efforts ([#144](https://github.com/j-jurion/kinetic/pull/144))

### Changed
- The bars on a campaign's plan cards show every week and phase of the campaign, with the finished weeks as you ran them ([#145](https://github.com/j-jurion/kinetic/pull/145))
- The current week is outlined in the bars on a campaign's plan cards, instead of a grey line before it ([#146](https://github.com/j-jurion/kinetic/pull/146))

### Fixed
- The plan you follow is no longer shown twice on the campaign page ([#145](https://github.com/j-jurion/kinetic/pull/145))

## 2026-12-14

### Added
- "Analyse now" on the mobile Sync screen, under a new Analysis heading, always available; activities that could not be analysed stay listed and open their page ([#141](https://github.com/j-jurion/kinetic/pull/141))
- The activity calendar on the mobile dashboard, with goals and training campaigns; tap a day to see its activities and goals ([#142](https://github.com/j-jurion/kinetic/pull/142))
- A switch on the mobile calendar to show or hide the training campaigns, remembered on your phone ([#142](https://github.com/j-jurion/kinetic/pull/142))
- A period filter on the mobile map: all time, the last 30 days or 12 months, this year, last year or your own dates ([#143](https://github.com/j-jurion/kinetic/pull/143))
- A heatmap on the mobile map, with brighter roads where you went more often; tap a road for its activities ([#143](https://github.com/j-jurion/kinetic/pull/143))

### Changed
- The mobile dashboard's week numbers, next goal, this week's sessions and calendar sit under one "This week" heading ([#142](https://github.com/j-jurion/kinetic/pull/142))

### Removed
- Recent activities and latest records on the mobile dashboard ([#142](https://github.com/j-jurion/kinetic/pull/142))

## 2026-12-11

### Added
- An activity calendar on the dashboard: the current month with a sport-coloured icon for each activity on its day, the month's totals, and arrows to look back at earlier months ([#137](https://github.com/j-jurion/kinetic/pull/137))
- Goals and training campaigns in the dashboard calendar: goals flagged on their date in their priority's colour, campaigns as bars along the days they run ([#137](https://github.com/j-jurion/kinetic/pull/137))
- A switch on the dashboard calendar to show or hide the training campaigns, remembered in your browser ([#139](https://github.com/j-jurion/kinetic/pull/139))

### Changed
- Friends of a multisport event are added and removed on the main activity only, and go to all its legs; the legs show them without editing ([#135](https://github.com/j-jurion/kinetic/pull/135))
- The dashboard's week numbers, next goal, this week's sessions and calendar sit under one "This week" heading ([#138](https://github.com/j-jurion/kinetic/pull/138))
- Multisport bar charts and route maps show each leg in its sport's activity colour, and a second run or ride keeps the same colour as the first ([#140](https://github.com/j-jurion/kinetic/pull/140))

### Removed
- Gear: the Gear pages, the gear picker and card on activities, and gear import from Strava and Garmin; existing gear is deleted from the database ([#136](https://github.com/j-jurion/kinetic/pull/136))
- Recent activities and latest records on the web dashboard ([#138](https://github.com/j-jurion/kinetic/pull/138))

## 2026-12-10

### Added
- A race goal at a proposed distance suggests target times from your best effort there ([#127](https://github.com/j-jurion/kinetic/pull/127))
- Training schemes on the campaign page, each played out week by week and projected to race day ([#112](https://github.com/j-jurion/kinetic/pull/112))
- Race predictions switch between Personal Riegel, VDOT and Marathon volume (Tanda), with an optional Tanda effect and a 52-week prediction chart on Best Efforts ([#117](https://github.com/j-jurion/kinetic/pull/117))
- A new campaign suggests how long it should run ([#117](https://github.com/j-jurion/kinetic/pull/117)); the length cards show the chance of the target from Steady to Ambitious, and a "Your own" card picks the first day ([#120](https://github.com/j-jurion/kinetic/pull/120))
- New best effort goals: pick the best effort to beat and get suggested targets faster than it; running ones get a full campaign with schemes, weekly sessions and a prediction ([#120](https://github.com/j-jurion/kinetic/pull/120))
- A back arrow to the goals page on the goal and campaign pages ([#120](https://github.com/j-jurion/kinetic/pull/120))
- New best effort goals can beat your most elevation or longest activity, with suggested targets beyond your record ([#123](https://github.com/j-jurion/kinetic/pull/123))
- "Analyse now" on the Sync page, under a new Analysis heading, always available ([#126](https://github.com/j-jurion/kinetic/pull/126))
- `docs/prediction-models.md` on the prediction and scheme models ([#117](https://github.com/j-jurion/kinetic/pull/117))

### Changed
- The backend code in `app/`, the shared web and mobile code in `packages/shared/src/` and the tests are grouped into folders by area; the `python -m app.…` maintenance commands have new paths (see DEPLOYMENT.md) ([#124](https://github.com/j-jurion/kinetic/pull/124))
- The schemes are Steady, Committed and Ambitious, found by a search over build-ups within safety limits ([#117](https://github.com/j-jurion/kinetic/pull/117))
- Every campaign trains for exactly one A goal: it starts from that goal, and B and C goals are added on its page ([#117](https://github.com/j-jurion/kinetic/pull/117))
- On the timeline, B goals are silver and C goals bronze ([#117](https://github.com/j-jurion/kinetic/pull/117))
- The changelog has an entry for every pull request, and `CLAUDE.md` asks each new one to add its own ([#121](https://github.com/j-jurion/kinetic/pull/121))
- Personal record goals are now "New best effort" goals ([#120](https://github.com/j-jurion/kinetic/pull/120))
- Campaign weeks run Monday to Sunday: training proposals, phases and weekly totals follow calendar weeks, and suggested campaigns start on a Monday ([#128](https://github.com/j-jurion/kinetic/pull/128))
- Once a scheme is chosen, all three stay visible, the other two dimmed ([#120](https://github.com/j-jurion/kinetic/pull/120))
- "Link a goal" is now "Add an existing goal", and the line under the campaign heading is gone ([#120](https://github.com/j-jurion/kinetic/pull/120))
- "Stop following" sits on the chosen scheme's card instead of under the cards ([#122](https://github.com/j-jurion/kinetic/pull/122))
- On the timeline, hovering a campaign or its A goal highlights both ([#123](https://github.com/j-jurion/kinetic/pull/123))
- The race predictor shows the difference with your PR next to the predicted time, green when faster and red when slower ([#123](https://github.com/j-jurion/kinetic/pull/123))
- A chosen scheme's card shows only "Stop following" ([#125](https://github.com/j-jurion/kinetic/pull/125))
- A new best effort needs a deadline ([#125](https://github.com/j-jurion/kinetic/pull/125))
- The campaign page shows the goal's sport ([#125](https://github.com/j-jurion/kinetic/pull/125))
- The timeline colours campaigns and their A goals by sport ([#125](https://github.com/j-jurion/kinetic/pull/125))
- A B or C goal can only join a campaign of its own sport ([#125](https://github.com/j-jurion/kinetic/pull/125))
- On the timeline and on upcoming goal cards, B and C goals are plain grey ([#127](https://github.com/j-jurion/kinetic/pull/127))

### Removed
- The activity recordings in `uploads/` are no longer tracked in the repository ([#118](https://github.com/j-jurion/kinetic/pull/118))

## 2026-12-09

### Added
- The watch's VO2max and training effect, read from Garmin FIT files: tiles on the activity page and a VO2max trend on the Sports page ([#113](https://github.com/j-jurion/kinetic/pull/113))

## 2026-12-06

### Added
- This changelog ([#104](https://github.com/j-jurion/kinetic/pull/104))
- Search, sport and year filters on the races page ([#107](https://github.com/j-jurion/kinetic/pull/107))
- Upload .gpx and .tcx files and whole Strava or Apple Health export zips from the activities page and the mobile app ([#109](https://github.com/j-jurion/kinetic/pull/109))
- Gear: model, API with distance per item, and gear import from Strava and Garmin ([#101](https://github.com/j-jurion/kinetic/pull/101))
- Map page: period filter, heatmap, map styles and faster drawing ([#99](https://github.com/j-jurion/kinetic/pull/99))

### Changed
- Activity kinds are split into a kind and an intensity ([#100](https://github.com/j-jurion/kinetic/pull/100))
- Activity badges are spelled out as chips on the detail page ([#97](https://github.com/j-jurion/kinetic/pull/97))
- Map page keeps only the Streets, Topographic and Satellite styles; the Lines toggle is renamed to Routes ([#102](https://github.com/j-jurion/kinetic/pull/102))
- Runs are matched to suggested sessions more strictly ([#103](https://github.com/j-jurion/kinetic/pull/103))
- Only races have race results; the races page lists every race, with its GPS time when no result is entered ([#105](https://github.com/j-jurion/kinetic/pull/105))

### Fixed
- The timeline shows every goal when several fall on the same day ([#98](https://github.com/j-jurion/kinetic/pull/98))
- The same activity dropped twice in one upload is imported once ([#109](https://github.com/j-jurion/kinetic/pull/109))

## 2026-12-04

### Added
- Activity badges highlighting PRs and achievements ([#93](https://github.com/j-jurion/kinetic/pull/93))
- This week's suggested running sessions on the campaign page ([#90](https://github.com/j-jurion/kinetic/pull/90)) and on the dashboard ([#91](https://github.com/j-jurion/kinetic/pull/91))

### Changed
- Mobile app brought up to date with the web app ([#92](https://github.com/j-jurion/kinetic/pull/92))
- The podium badge only counts overall places ([#96](https://github.com/j-jurion/kinetic/pull/96))

### Removed
- The season best badge ([#94](https://github.com/j-jurion/kinetic/pull/94))

## 2026-12-03

### Added
- Goals and campaigns:
  - Backend (phase 1) ([#85](https://github.com/j-jurion/kinetic/pull/85))
  - Web pages (phase 2) ([#86](https://github.com/j-jurion/kinetic/pull/86))
  - Shown on the activity, races, dashboard and training pages ([#87](https://github.com/j-jurion/kinetic/pull/87))
  - Goals and campaign screens in the mobile app ([#88](https://github.com/j-jurion/kinetic/pull/88))
  - Campaign extras: phases, pace band, prediction, tune-ups, comparing, friends and calendar ([#89](https://github.com/j-jurion/kinetic/pull/89))
- Activity search ([#82](https://github.com/j-jurion/kinetic/pull/82))
- Multisport: swim/bike/run leg pace & speed trend and a heart rate per leg chart ([#83](https://github.com/j-jurion/kinetic/pull/83))

### Changed
- Multisport breakdown charts moved to the Sports page ([#82](https://github.com/j-jurion/kinetic/pull/82))
- Multisport: the per-leg breakdown is now the top "Event splits" chart, the duplicate splits chart is gone, and the activity page event breakdown no longer uses the teal race card ([#83](https://github.com/j-jurion/kinetic/pull/83))

### Removed
- The brick runs vs normal runs chart, table and calculation ([#83](https://github.com/j-jurion/kinetic/pull/83))

## 2026-12-02

### Added
- Sports page with multisport, running, cycling and swimming graphs ([#81](https://github.com/j-jurion/kinetic/pull/81))

### Changed
- Filters stay within reach while scrolling on the Graphs page ([#79](https://github.com/j-jurion/kinetic/pull/79)) and the other filtered pages ([#80](https://github.com/j-jurion/kinetic/pull/80))

## 2026-11-26

### Added
- Every chart point names and opens the activity behind it ([#71](https://github.com/j-jurion/kinetic/pull/71))

### Changed
- Routes are easier to find on the activities map ([#72](https://github.com/j-jurion/kinetic/pull/72))
- Map: clearer hidden-sport chips, and bubbles split one zoom level sooner ([#73](https://github.com/j-jurion/kinetic/pull/73))
- The map and charts stay in place on filter changes; one on/off chip style everywhere ([#74](https://github.com/j-jurion/kinetic/pull/74))
- Races count at their official distance and time in best efforts ([#77](https://github.com/j-jurion/kinetic/pull/77))

### Fixed
- Timer time is used when the elapsed time ran on for weeks ([#70](https://github.com/j-jurion/kinetic/pull/70))
- The app no longer goes blank after a new version is deployed ([#75](https://github.com/j-jurion/kinetic/pull/75))
- The app no longer goes black when leaving a page with a chart ([#76](https://github.com/j-jurion/kinetic/pull/76))

## 2026-11-25

### Added
- Cadence, running dynamics and weather imported from Apple Health ([#65](https://github.com/j-jurion/kinetic/pull/65))
- Dashboard link to Training, clickable chart points, and "trained together?" suggestions ([#68](https://github.com/j-jurion/kinetic/pull/68))
- Maintenance commands to recalculate multisport events and clean the uploads folder ([#63](https://github.com/j-jurion/kinetic/pull/63))

### Changed
- `recalc-durations` is fast enough to finish over `fly ssh` ([#69](https://github.com/j-jurion/kinetic/pull/69))

### Fixed
- Pace with pauses, decoupling on interval runs, and "Analyse now" failures ([#64](https://github.com/j-jurion/kinetic/pull/64))

## 2026-11-24

### Added
- Bulk import of Strava activity files ([#44](https://github.com/j-jurion/kinetic/pull/44))
- Optional From/Until dates for the Strava and Apple Health imports ([#60](https://github.com/j-jurion/kinetic/pull/60))
- Apple multisport workouts are imported as an event with its legs ([#59](https://github.com/j-jurion/kinetic/pull/59))
- Syncs and uploads run in the background, with a status in the header ([#43](https://github.com/j-jurion/kinetic/pull/43))
- Pagination, route shape caching and stream compression ([#54](https://github.com/j-jurion/kinetic/pull/54))
- Account deletion ([#47](https://github.com/j-jurion/kinetic/pull/47))
- Unit tests for the shared calculations and formatting ([#48](https://github.com/j-jurion/kinetic/pull/48))

### Changed
- Multisport best efforts are named after the parent activity ([#42](https://github.com/j-jurion/kinetic/pull/42))
- API routes refactored into modular route handlers ([#53](https://github.com/j-jurion/kinetic/pull/53))
- Loading states, calmer dialogs, and import results that stay on screen ([#56](https://github.com/j-jurion/kinetic/pull/56))
- Accessibility pass over the mobile app ([#58](https://github.com/j-jurion/kinetic/pull/58))

### Fixed
- Month ranges no longer roll over at the end of a month ([#50](https://github.com/j-jurion/kinetic/pull/50))
- Multisport events: single-leg imports, leg colours without FIT files, and elapsed time ([#51](https://github.com/j-jurion/kinetic/pull/51))
- Jumps in the distance data no longer produce impossible best efforts ([#57](https://github.com/j-jurion/kinetic/pull/57))
- Outage: `KINETIC_PREVIEW_ORIGINS` can no longer stop the API from starting ([#55](https://github.com/j-jurion/kinetic/pull/55))

### Security
- Personal FIT files are no longer tracked, logins are rate-limited, and deploys are gated on CI ([#46](https://github.com/j-jurion/kinetic/pull/46))
- Garmin tokens are encrypted and internal error details are hidden ([#47](https://github.com/j-jurion/kinetic/pull/47))

## 2026-11-23

### Added
- Expo mobile app that shares all non-UI code with the web app ([#35](https://github.com/j-jurion/kinetic/pull/35))
- Apple Watch sync via Health Auto Export and Apple Health export ([#37](https://github.com/j-jurion/kinetic/pull/37))
- Friend requests, friend pages, and friends on mobile ([#38](https://github.com/j-jurion/kinetic/pull/38))

### Changed
- Deployment changes ([#34](https://github.com/j-jurion/kinetic/pull/34))

### Fixed
- Garmin sync is robust to rate limits, partial imports and stale tokens ([#36](https://github.com/j-jurion/kinetic/pull/36))

## 2026-11-20

### Changed
- Next.js rewrite, continued ([#29](https://github.com/j-jurion/kinetic/pull/29))
- All pages get a consistent, modern look ([#31](https://github.com/j-jurion/kinetic/pull/31))

## 2026-11-19

### Added
- Accounts and authentication ([#23](https://github.com/j-jurion/kinetic/pull/23))
- Sync with account ([#27](https://github.com/j-jurion/kinetic/pull/27))

### Changed
- Next.js rewrite ([#28](https://github.com/j-jurion/kinetic/pull/28))

## 2026-11-14

### Added
- Race page ([#18](https://github.com/j-jurion/kinetic/pull/18))
- systemd service file ([#22](https://github.com/j-jurion/kinetic/pull/22))

## 2026-11-07

### Changed
- Alternative, modern-looking trophy case ([#19](https://github.com/j-jurion/kinetic/pull/19))

## 2026-10-05

### Added
- All-activities map page with an overlap-aware hover card ([#1](https://github.com/j-jurion/kinetic/pull/1))
