# Design brief for Prometheus — paste this into Claude Design

---

I need a visual design system for an existing iOS strength-training app called
**Prometheus**. The app is fully built and working — I am NOT looking for new
features or new screens. I need the existing screens redesigned to look
premium, and I need the output in a form a developer can implement directly in
React Native.

## The product

Prometheus is an AI strength coach. It is not a workout logger with a chatbot
bolted on. Every session is computed from what the user actually lifted: it
picks the weights, the reps, when to add load, when to deload, when to ease
back after a layoff. The user rates each exercise 1-5 and can leave notes
("shoulder felt tight"), and the coach reacts to that next session.

The coach has a persona named Prometheus — the fire-bringer. Warm, direct,
knowledgeable. Not a robot, not a hype-man. The identity should feel like
**earned heat**: forged, tempered, disciplined. Fire as craft, not fire as
explosion. Avoid gym-bro aesthetics (no chrome, no aggressive slashes, no
"BEAST MODE" energy) and avoid generic wellness-app softness (no pastel
gradients, no rounded-blob illustration people).

## Users and context of use

- Adults training 2-6 days a week, beginners through advanced lifters
- **The workout screen is used standing in a gym, one-handed, between sets,
  often with sweaty hands, sometimes in bad lighting**
- Sessions last 30-75 minutes; the phone is picked up and put down 20+ times
- The home and progress screens are read at rest, at home, before or after

This context is the single most important design constraint. Tap targets on
the workout screen must be large and thumb-reachable. Numbers must be legible
at arm's length and at a glance. Nothing critical in the top corners.

## What I want

**Both light and dark mode.** Design light mode first as the primary — I do
not want a dark-only app. Dark mode is a proper adaptation, not an inversion.
Both must feel like the same product.

Show me **2-3 distinct visual directions**, not one. For each direction, give
it a name and a one-sentence rationale, then show the screens below.

## Screens to design (these are the real screens, with real content)

### 1. Home
- App name/wordmark, an icon to open coach settings, an icon to open progress
- **Today card** (the hero of the screen): session name ("Upper A"),
  "5 exercises · ~45 min", a teaser list of the first exercises, and the
  coach's daily brief in the coach's voice — e.g. *"Barbell Bench Press: +5 lbs
  — you topped the rep range last time. Session 3 of 4 this week."* — and one
  large primary button: **Start workout**
- Three small stat tiles: "3/4 days this week", "6 wk streak", "185 bench e1RM"
- A one-week calendar strip (S M T W T F S) with trained days marked, tappable
- Below that, when a day is selected: that session's detail (exercise names,
  set chips like "135 × 8", difficulty badges, notes)

### 2. Active workout (most important screen)
- Header: close button, "EXERCISE 2 / 5", exercise-list button
- A thin session progress bar
- A stats strip: TIME 12:04 · VOLUME 6,240 lbs · REPS 48
- **Exercise card**: exercise name, muscle-group chip ("CHEST"), an info button
  and a swap button, then two coach lines: *"Last time: 135 lbs × 8, 8, 7 · Hard"*
  and *"Coach: +5 lbs — you topped the rep range last time"*, plus a plate-math
  line: *"Plates (45 lb bar): 25 + 2.5 per side"*
- **Set rows** — the core interaction. Each row: set number, weight input,
  "×", reps input, and a DID IT button. The active row is visually elevated and
  has −/+ steppers flanking both the weight and reps. Completed rows show a
  checkmark (tappable to re-edit). Warm-up rows are marked "W" and dimmer.
- A dashed "+ Add Set" button below the rows
- A floating circular coach button (fire icon) bottom-right that opens chat
- A rest timer bar that appears after each set: a progress track, big countdown
  ("REST 1:45"), a "+30s" button and a "Skip" button

### 3. Bottom sheets (design one, show the pattern)
- Exercise info: name, "BEGINNER · CHEST", a demo photo, a "Watch form video"
  button, numbered step-by-step instructions
- Coach chat: message bubbles (user vs coach), a text input with a send button
- End-of-exercise rating: "HOW HARD WAS THAT?" with five options
  (1 Easy · 2 Light · 3 Solid · 4 Hard · 5 Max), an optional note field, and a
  "Next Exercise" button
- All sheets have a drag handle and can be swiped down

### 4. Progress
- 8-week volume chart (weekly bars with dates and values)
- Strength trends: a list of lifts with current estimated 1RM and a green/red
  change chip vs 4 weeks ago
- An "Export history as CSV" button

### 5. Onboarding (11 steps — show 2 representative ones)
- A question step: big headline ("What's your main goal right now?"), a small
  progress dot row, and 4 large selectable option cards each with a label and a
  sublabel
- The equipment grid: sections (Free Weights / Machines / Other) with ~27
  checkable equipment tiles

## Moments worth designing well

- **PR celebration**: a banner that appears mid-workout when a set beats the
  user's best — "New best! 192 lb e1RM on Barbell Bench Press"
- **Weekly recap**: a card shown after the final workout of the week, with the
  coach's written summary of the week and the numbers behind it

## Hard constraints

1. **One accent color** used consistently for everything interactive and
   celebratory. Semantic exceptions only: one caution color (injury/pain
   warnings), one danger color (destructive actions). Muscle groups may have
   their own small color set for data encoding.
2. **Exactly three corner radii** — one for controls, one for cards, one for
   sheets. Name the values.
3. Numbers (weights, reps, timers) need a tabular/monospaced treatment so they
   don't jitter as they change.
4. WCAG AA contrast minimum in both modes — this is read in bad gym lighting.
5. No pure black and no pure white as large surfaces.
6. No emoji anywhere. Icons only.
7. Don't invent features that aren't listed above.

## Output I need

For each direction:

1. **Screen mockups** for home, active workout, a bottom sheet, and progress —
   in both light and dark mode
2. **A color token table**: exact hex values for background, surface levels,
   borders, primary/secondary/muted text, the accent (plus its tinted
   background and border variants), caution, danger — for light AND dark
3. **A type scale**: font family recommendation, plus size/weight/line-height
   for display, title, body, label, and numeric styles
4. **Spacing and radius values** as numbers
5. **Component specs** for the pieces that matter: the set row (default,
   active, completed, warm-up states), the primary button, the stat tile, the
   coach-note line, the rest timer bar

Give me the tokens as a plain list of name → value pairs so they can be dropped
straight into code.
