# Prediction and training models

How Kinetic predicts race times, projects them to race day, and suggests training schemes,
and why it works this way. All of it lives in `packages/shared/src` and runs in the web and
mobile apps; nothing is stored on the server except the campaign's chosen scheme.

| Part | File |
|---|---|
| The three prediction methods | `predictionMethods.ts` |
| The user's choice of method and Tanda's effect | `predictionChoice.ts` |
| Fitness (CTL) and how speed follows it | `training.ts`, `fitnessGain.ts` |
| Projection to race day, its range and chance | `fitnessProjection.ts` |
| Training schemes (search, safety limits) | `campaignSchemes.ts` |
| This week's suggested training | `suggestedWeek.ts` |

---

## 1. Predicting a race time today

Every prediction in the app (Best Efforts, the campaign, goals, the dashboard) uses one of
three methods. The user picks one; the choice is shared everywhere and remembered on the
device (`kinetic.predictionMethod` in localStorage; in memory on mobile). A method that lacks
the data it needs is shown but locked, with the reason.

### 1.1 Personal Riegel (default)

**What it is.** Riegel's formula `T₂ = T₁ · (D₂ / D₁)^k` scales a time over one distance to
another. Riegel's own `k` is 1.06. Here `k` is fitted to the runner's own best efforts: the
least-squares slope of log(time) against log(distance) over the fastest effort per distance
of the last 52 weeks.

- Needs at least two distances at least 1.5× apart; otherwise it falls back to 1.06.
- The fitted `k` is clamped to 1.02–1.15, so one odd effort can't run away with it.
- **Volume penalty:** a race longer than the effort asks more endurance. If weekly running
  (last 12 weeks) is below 1.5× the race distance, `k` rises, up to +0.10 (1.16) at no running.
- **Fitness correction:** each effort is corrected for how fitness (CTL) moved since its day,
  so a race from 9 months ago still counts (see section 2).

| Pros | Cons |
|---|---|
| Uses how *this* runner slows down with distance: a speed type and an endurance type get different marathons from the same 10 km. | Needs efforts at several distances; a runner who only ran 5–10 km gets a shaky slope or the default. |
| Simple and well known; easy to explain. | Extrapolating far (5 km → marathon) amplifies any error in `k`. |
| Falls back gracefully to classic Riegel. | Best efforts from easy runs understate ability and bend the slope. |

### 1.2 VDOT (Daniels & Gilbert)

**What it is.** From a performance, compute an effective VO₂max: the oxygen cost of the speed
(`−4.6 + 0.182258·v + 0.000104·v²`, v in m/min) divided by the fraction of VO₂max that can be
held that long (`0.8 + 0.1894·e^(−0.0128·t) + 0.2990·e^(−0.1933·t)`, t in min). The race time is
the time over the race distance with the same VDOT (found by bisection). The best of the
fitness-corrected efforts wins.

| Pros | Cons |
|---|---|
| Physiologically grounded; the standard in coaching (Daniels' Running Formula). | Assumes a "typical" runner's fatigue curve: tends to be optimistic for the marathon for runners with low mileage. |
| Works from a single effort. | Ignores training volume unless Tanda's effect is on. |
| Same tables runners know from elsewhere. | |

### 1.3 Marathon volume (Tanda)

**What it is.** Tanda (2011) fitted marathon pace on training alone:
`pace (s/km) = 17.1 + 140·e^(−0.0053·K) + 0.55·P`, with `K` the average weekly km and `P` the
average training pace of the 8 weeks before. No race needed.

- Only for the marathon (40–44.5 km).
- Needs ≥ 20 km a week and running in at least 6 of the 8 weeks (what the model was fitted on).

| Pros | Cons |
|---|---|
| Needs no race; reacts directly to training. | Marathon only. |
| Captures what Riegel and VDOT miss: volume is what makes a marathon. | Fitted on a specific group (fairly trained runners); weak outside it. |
| Shows clearly what more running would do. | Average training pace mixes easy and hard runs, so a change in mix moves it. |

### 1.4 Tanda's effect (option, off by default)

A checkbox that applies Tanda's volume effect on top of Personal Riegel and VDOT too: each
effort is scaled by `tandaPace(weekly now) / tandaPace(weekly in the 8 weeks before the effort)`
at the same training pace.

- Raised to the power `min(1, distance / 42.195 km)`: a 10 km gets about a quarter of the effect.
- Clamped to ±10%.
- Skipped when the 8 weeks before an effort reach back before the first activity (unknown volume).
- In campaign projections, "now" is the planned last 8 weeks before the race.

Comes *on top of* the Personal Riegel volume penalty (an earlier version replaced it, which
shrank the differences between schemes).

### 1.5 Where predictions are shown

- **Best Efforts → Race predictor:** method picker, Tanda's effect, a distance toggle; one card
  for the selected distance, and a 52-week chart of how the prediction moved, with the PR as
  a dashed line.
- **Campaign:** the prediction chart, the scheme cards and the suggested week.
- **Goals and dashboard:** the same choice.

---

## 2. Fitness and how speed follows it

**Fitness (CTL)** is the 42-day exponentially weighted average of daily training load.

**Speed from fitness:** `factor = exp(−gain · (benefit(CTL_to) − benefit(CTL_from)))`, where
`benefit(ctl) = 80 · (1 − e^(−ctl/80))` (diminishing returns). The factor stays within ±8%.

**Gain per runner.** The default gain is 0.003 (about 5% faster going from CTL 30 to 60). It is
learned from the runner's own history:

1. Every week, the median heart-rate-adjusted pace of the runs of the 8 weeks before
   (`pace × share of heart-rate reserve`, grade-adjusted; runs ≥ 3 km, 50–110% of the reserve,
   at least 3 runs) is set next to the average CTL on those days.
2. The slope of log(pace) on fitness benefit is the personal gain; it's blended with the
   default by how certain it is (standard error vs. a population spread of 0.0015).

Why heart-rate-adjusted pace and not best efforts: most best efforts come from easy runs, so
whether a few weeks held a hard run says more about them than fitness does. Heart rate says how
hard *every* run was.

---

## 3. Projecting to race day

The prediction today is carried to race day with the fitness the plan would bring (the
planned weekly distance turned into load), using the method chosen.

### 3.1 The range (±) and the chance

**Backtest.** The history is replayed: from every week, project 12 weeks ahead with the fitness
that actually followed, and compare with what happened. The root-mean-square miss (log of
time) is the spread at 12 weeks; it scales with √(weeks / 12) for other horizons; minimum 1%,
default 4% with fewer than 10 samples.

- **Range:** an 80% interval, `time · e^(±1.28 · spread)`.
- **Chance of the target:** normal CDF of `log(target / projected) / spread`.
- **Verdict:** on track ≥ 75%, unlikely < 35%, stretch in between.

On the scheme cards the range is shown small, as "±13 min", next to the projected time, with
the full range on hover. The chance of the target is what compares the schemes.

---

## 4. Training schemes

A campaign offers three schemes, each played out week by week to race day and projected.

| Scheme (key) | Colour | Runs a week | Hard sessions build / peak |
|---|---|---|---|
| Steady (`just_enough`) | green | base | 1 / 1 |
| Committed (`balanced`) | orange | +1 | 1 / 2 |
| Ambitious (`with_margin`) | red | +2 | 2 / 2 |

The keys are stored on campaigns, so they keep their original names.

### 4.1 Weeks of a scheme

Base and build weeks ramp up by the weekly rise to the peak; every 4th week is 20% lighter;
peak weeks hold; the taper steps down to 85%, 70% and 50% of the volume before it.

### 4.2 Search: schemes as points on a cost/speed trade-off

With a projection available, many build-ups are played out:

- Peaks from the current level to the top in 2.5 km steps, each at a weekly rise of 5%, 7%
  and 10%. Duplicates (same weeks) are dropped.
- Those past the safety limits (4.3) are dropped.
- Each is weighed on **cost** (total km to race day) against **projected finish**.

| Scheme | Pick |
|---|---|
| Ambitious | The fastest build-up within the limits. |
| Committed | The cheapest that gets 75% of Ambitious's gain over the lightest. Past it, more km pay off little. |
| Steady | With a target: the cheapest with ≥ 50% chance of it; else the cheapest with 40% of the gain. |

- If the gain is under 30 s, the projection barely moves with training: the three spread over cost.
- Without a projection (no efforts), or in the quick mode used to choose the campaign length,
  the old distance-based presets are used.
- Runs a week and hard sessions don't change the projection (it only sees distance), so they
  follow the scheme rather than being searched.

### 4.3 Safety limits

| Limit | Value | Meaning |
|---|---|---|
| Load ratio (acute:chronic) | ≤ 1.5 | No week over 1.5× the average of the 4 weeks before it. |
| Weekly rise | ≤ 10% | Classic 10% rule. |
| Peak vs. history | ≤ 1.5× the most ever run in a week | No jump into new ground. |
| Caution | > 1.3 | The card warns of injury risk. |

**Building plans that can't jump.** Planned weeks are capped at 1.3× the 4 weeks before them
(history plus planned weeks). A single big week in the history (e.g. a race) counts at most
1.5× the median week (`cappedHistory`), so it doesn't inflate the start.

### 4.4 This week's suggestion

`suggestedWeek.ts` takes the scheme's runs a week, rise, peak and hard sessions, but works out
the week's distance from what was *actually* run (4-week average plus the rise), so it adapts
when training differs from the plan. It does **not** yet apply the 1.3× cap (see open points).

---

## 5. Models considered but not used

| Model | What it is | Why not |
|---|---|---|
| Classic Riegel (fixed 1.06) | `T₂ = T₁·(D₂/D₁)^1.06` | Kept only as the fallback inside Personal Riegel. On its own it's too optimistic for the marathon for low-volume runners and ignores the runner. |
| Cameron | Non-linear curve fitted on elite times | Fitted on elites; no gain over VDOT for recreational runners. |
| Purdy points | Performance tables scoring times against world records | Comparing performances, not predicting; nothing to tune per runner. |
| Vickers & Vertosick (2016) | Regression of marathon time on a shorter race plus weekly mileage | Close to Personal Riegel + volume penalty; needs a recent race at a set distance. |
| Banister impulse-response (fitness–fatigue) | Performance = fitness − fatigue, each a decaying sum of load, with fitted gains | Needs frequent maximal tests to fit; the CTL-gain model (section 2) is a simpler, stabler version of its fitness half. |
| VO₂max from heart rate (e.g. watch estimates) | VO₂max estimated from pace vs. heart rate | Opaque, device-specific; the heart-rate-adjusted pace already uses the same signal. |
| Machine learning on many runners | Fit predictions on a population | No population data; can't explain itself. |
| Intensity-and-volume model | Projection that sees intensity distribution and volume, not just load | Planned (point 2); today the projection only sees distance, which is why scheme gaps are small without Tanda's effect. |

---

## 6. Decisions and why

| Decision | Why |
|---|---|
| Three methods (Personal Riegel, VDOT, Tanda), user-selectable, replacing the old single predictor everywhere. | No single model is best for everyone; showing the choice makes the uncertainty visible. One shared choice keeps the app consistent. |
| Lock a method when its data is missing, with the reason. | Better than a silent fallback the user doesn't notice. |
| Personal Riegel falls back to 1.06. | A runner without varied efforts still gets a prediction. |
| Tanda's effect as an opt-in checkbox, off by default. | Undecided whether it overstates the volume effect; the user can compare. Additive to the volume penalty, and scaled by distance, because volume matters less for short races. |
| Skip Tanda's effect when prior volume is unknown. | Otherwise a steady runner looked 11 min faster purely from missing history. |
| Heart-rate-adjusted pace to learn the gain, not best efforts. | Uses every run and corrects for effort. |
| Search the schemes instead of fixed presets. | Presets gave three plans that projected within seconds of each other; the search picks real trade-off points (cost vs. time). |
| Committed at 75% of the gain, Steady by chance of the target. | Committed is the "knee" where extra km stop paying; Steady is the least that probably gets you there. |
| Safety limits as hard filters, plus a 1.3× cap when building. | After a race and recovery, every plan failed the 1.5 limit; capping the build makes plans that ease back in instead of none. |
| Race weeks count at most 1.5× the median in the history. | A marathon week made the next weeks' baseline far too high. |
| Bars of all schemes on one scale, with total km. | So the cards show the difference in cost. |
| Weekly suggestions recompute from actual running. | Adapt when the runner did less or more than planned, instead of chasing the plan. |
| Range shown as a small "±13 min", not a headline. | The same width on all cards doesn't help choose; the chance of the target does. |
| Backtest noise correction **not** applied. | Measured noise per point (3–3.5%) is about the whole miss (3.9%), and the miss doesn't grow from 8 to 24 weeks ahead. Correcting would shrink the range to the 1% floor (3:27–3:34 for a marathon 4 months away): falsely precise. A middle option is a floor of ±2.5% at 12 weeks, based on published marathon predictors — not decided. |

---

## 7. Open points

- **Backtest floor:** apply the noise correction with a ±2.5% floor at 12 weeks, or keep the
  current range.
- **Suggested week:** apply the 1.3× load-ratio cap there too, so a race week doesn't inflate
  the next suggestion.
- **Campaign length quick mode** still uses the distance-based Committed; searching every
  length would be slow.
- **Intensity-and-volume projection** (point 2), so schemes with more hard sessions project faster.
