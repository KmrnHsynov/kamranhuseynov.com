---
name: İngiliscə Öyrən
description: A learner's dictionary for English grammar, studied in Azerbaijani.
colors:
  blue: "#12357a"
  blue-hover: "#0c2760"
  blue-tint: "#eef3fd"
  blue-tint-hover: "#dfe8fb"
  blue-line: "#c3cfe8"
  blue-mist: "#d5def2"
  focus-blue: "#4a78d8"
  selection-blue: "#cfdcfa"
  red: "#c0262c"
  red-ink: "#8f161b"
  red-line: "#e6b3b5"
  red-tint: "#fdeeee"
  green: "#17663a"
  green-tint: "#e8f4ec"
  ink: "#14161c"
  ink-2: "#4b546b"
  line: "#d9dee9"
  field-line: "#8791aa"
  mark-ring: "#9aa4bd"
  disabled-bg: "#e4e7ef"
  disabled-ink: "#626b80"
  page: "#ffffff"
typography:
  display:
    fontFamily: "Source Serif 4, Georgia, serif"
    fontSize: "2.75rem"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "-0.01em"
  headline:
    fontFamily: "Source Serif 4, Georgia, serif"
    fontSize: "2rem"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "-0.01em"
  title:
    fontFamily: "Source Serif 4, Georgia, serif"
    fontSize: "1.3125rem"
    fontWeight: 700
    lineHeight: 1.2
  entry:
    fontFamily: "Source Serif 4, Georgia, serif"
    fontSize: "1.1875rem"
    fontWeight: 600
    lineHeight: 1.35
  body:
    fontFamily: "Source Sans 3, system-ui, sans-serif"
    fontSize: "1.0625rem"
    fontWeight: 400
    lineHeight: 1.5
  reading:
    fontFamily: "Source Sans 3, system-ui, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 400
    lineHeight: 1.65
  label:
    fontFamily: "Source Sans 3, system-ui, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 600
rounded:
  bar: "3px"
  r: "6px"
  r-lg: "10px"
  circle: "50%"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "24px"
  2xl: "32px"
  3xl: "40px"
components:
  button-primary:
    backgroundColor: "{colors.blue}"
    textColor: "{colors.page}"
    rounded: "{rounded.r}"
    padding: "9px 20px"
    height: "44px"
  button-primary-hover:
    backgroundColor: "{colors.blue-hover}"
  button-primary-disabled:
    backgroundColor: "{colors.disabled-bg}"
    textColor: "{colors.disabled-ink}"
  button-secondary:
    backgroundColor: "{colors.page}"
    textColor: "{colors.blue}"
    rounded: "{rounded.r}"
    padding: "9px 20px"
  button-secondary-hover:
    backgroundColor: "{colors.blue-tint}"
  button-danger:
    backgroundColor: "{colors.page}"
    textColor: "{colors.red}"
    rounded: "{rounded.r}"
  button-quiet:
    textColor: "{colors.blue}"
    padding: "9px 10px"
  button-small:
    padding: "5px 12px"
    height: "36px"
  input:
    backgroundColor: "{colors.page}"
    textColor: "{colors.ink}"
    rounded: "{rounded.r}"
    padding: "9px 12px"
    height: "44px"
  option:
    backgroundColor: "{colors.page}"
    textColor: "{colors.ink}"
    rounded: "{rounded.r}"
    padding: "12px 16px"
    height: "56px"
  option-selected:
    backgroundColor: "{colors.blue-tint}"
  option-correct:
    backgroundColor: "{colors.green-tint}"
    textColor: "{colors.green}"
  option-wrong:
    backgroundColor: "{colors.red-tint}"
    textColor: "{colors.red-ink}"
  chip-selected:
    backgroundColor: "{colors.blue}"
    textColor: "{colors.page}"
    rounded: "{rounded.r}"
    padding: "8px 16px"
    height: "44px"
  thumb-tab:
    backgroundColor: "{colors.blue-tint}"
    textColor: "{colors.blue}"
    rounded: "{rounded.r-lg}"
    padding: "8px 16px 8px 24px"
    height: "52px"
  thumb-tab-current:
    backgroundColor: "{colors.blue}"
    textColor: "{colors.page}"
  entry-current:
    backgroundColor: "{colors.blue-tint}"
    rounded: "{rounded.r-lg}"
    padding: "20px 16px 20px 12px"
  entry-mark:
    backgroundColor: "{colors.page}"
    textColor: "{colors.ink-2}"
    rounded: "{rounded.circle}"
    size: "36px"
---

# Design System: İngiliscə Öyrən

## Overview

**Creative North Star: "The Learner's Dictionary"**

The course reads as a trusted learner's dictionary. Each section opens with a headword and its English term, each topic is a numbered entry on one path, and a thumb index on the page edge moves between sections. The page is white, the binding is deep blue, and the type does most of the work: a serif for what is being learned, a sans for operating the app.

The system is calm and plain. Thin rules separate things, corners are slightly softened, surfaces are flat, and color carries state. It explicitly refuses the candy-circle language-app map. The learner app and the admin page share one set of tokens and controls.

**Key Characteristics:**
- White page, deep blue head band and index, pale blue for selection and the current item.
- Source Serif 4 headwords over a Source Sans 3 interface.
- A numbered path joined by a thin line; exactly one entry is raised.
- A thumb index of section tabs, vertical on the page edge, horizontal on phones.
- Flat surfaces, thin rules, 6px and 10px corners.
- Verdicts in green or red, always with words or an icon beside the color.

## Colors

One deep blue on white, with red and green reserved for meaning.

### Primary
- **Binding Blue** (blue): top bar, auth panel, current thumb tab, primary buttons, links, done entry marks and the joined line behind them, progress fill, lives hearts, lesson subheadings and list markers.
- **Pressed Blue** (blue-hover): hover on filled blue controls.
- **Page Tint** (blue-tint, blue-tint-hover): resting thumb tabs, the current entry, hover and selected states, the audio player, notices, the admin topic pane.
- **Blue Rule** (blue-line): borders of secondary buttons, boxes and notices; the unplayed audio track.
- **Blue Mist** (blue-mist): secondary text on a blue ground.
- **Focus Blue** (focus-blue): the 3px focus outline; white replaces it on blue bars. Text selection uses selection-blue.

### Secondary
- **Dictionary Red** (red): the number and ring of the current entry, and the English term beside a section headword. It also marks wrong answers, errors and destructive buttons, with red-ink for text on red-tint and red-line for soft borders.

### Tertiary
- **Verdict Green** (green, on green-tint): correct answers, the correct verdict bar, saved status and the published state in admin.

### Neutral
- **Ink** (ink): text, the 2px rule under a headword, the toast ground.
- **Second Ink** (ink-2): meta text, hints, locked entry titles.
- **Hairline** (line): 1px dividers, the empty progress track, the unwalked path.
- **Field Rule** (field-line): borders of inputs, answer options and chips.
- **Mark Ring** (mark-ring): the ring of an entry not yet reached.
- **Page** (page): the ground of every working surface.

### Named Rules
**The Red Pencil Rule.** Red points at something: where you are, the English term, or what went wrong or will be lost. It is never decoration and never a primary action.

**The Blue Lives Rule.** Hearts are Binding Blue. A full life is filled and a spent one is outlined; lives are not an error and do not use red.

**The Tint Means Here Rule.** Pale blue says selected, current or hovered. Do not use it as a general card fill.

## Typography

**Display Font:** Source Serif 4 (with Georgia, serif), weights 600 to 700
**Body Font:** Source Sans 3 (with system-ui, sans-serif), weights 400 to 700

**Character:** A reference-book serif for headwords against an even, legible sans. Both are self-hosted with subsets that cover Azerbaijani and the phonetic characters in lesson transcriptions.

### Hierarchy
- **Display** (700, 2.75rem, 1.2): section headword, auth headline, the word in the word game. 2.125rem for the headword on phones.
- **Headline** (700, 2rem, 1.2): page headings. Lesson titles run at 2.25rem, 1.75rem on phones and in the admin editor.
- **Title** (700, 1.3125rem, 1.2): block headings, the streak line, the verdict word.
- **Entry** (600, 1.1875rem, 1.35): topic titles on the path; the current one is 700 at 1.4375rem.
- **Body** (400, 1.0625rem, 1.5): interface text and fields.
- **Reading** (400, 1.125rem, 1.65): lesson text, capped at 68ch; 1.0625rem on phones.
- **Label** (600, 0.9375rem): field labels, small buttons, progress counts.

### Named Rules
**The Headword Rule.** Serif names things (brand, headings, entries, the question prompt, the verdict). Sans operates things (buttons, fields, navigation, answers, lesson prose).

**The Aligned Figures Rule.** Counts, timers and entry numbers use tabular figures.

## Layout

The course is three columns: a 248px thumb index flush with the left edge, a main column up to 720px, and a 280px side column for streak, lives, progress and practice. Index and side column stay in view while the entries scroll. Reading and answering screens drop to a single centered column (68ch for lessons, 640px for questions and results) with a sticky action bar at the bottom.

Spacing steps are small multiples of 4px, with 10px, 14px, 18px and 28px used inside controls and blocks. Touch targets are at least 44px; answer options are 56px and entries 72px.

- **At 1100px and below:** the index narrows to 220px, the side column moves above the entries, and its practice block is hidden.
- **At 760px and below:** one column. The top bar takes a second row for navigation. The thumb index becomes a horizontally scrolling tab strip on a 3px blue rule, then streak and lives, then entries. The Start button drops under the current title. The auth panels stack.
- **Admin:** a 340px topic pane beside the editor, or a list beside a 420px form column. At 900px and below, list and editor are shown one at a time and forms move above lists. At 560px save-bar buttons share the width.

## Elevation & Depth

The system is flat. Depth comes from the blue band against the white page, pale blue fills, 1px hairlines and 2px ink rules. The "raised" current entry is raised by tint, size and a button, not by shadow. Sticky bars separate with a top border.

### Shadow Vocabulary
- **Float** (`box-shadow: 0 8px 24px rgba(20, 22, 28, 0.14)`): only for things floating over the page (account menu, toast) and the lone admin sign-in box.

Inset shadows of 1px or 2px thicken the border of a selected or graded option; they are state strokes, not depth.

### Named Rules
**The Flat Page Rule.** Content on the page casts no shadow. Hover changes fill or border, never lift.

## Shapes

Small radii: 6px (r) for buttons, fields, options, chips and notices; 10px (r-lg) for entries, boxes, menus, the audio player and thumb tabs. Thumb tabs are rounded only on the side facing away from the edge they are cut from: right on desktop, top for the current tab on phones. Circles are kept for entry marks, the account initial, the play button and the slider thumb. Rules are 1px hairlines, 2px ink under a headword, and 3px blue for the active navigation underline.

Icons are inline stroked SVG (24px grid, 2px stroke, round caps) in the current text color.

## Components

### Buttons
- **Shape:** gently softened (6px), 44px minimum height, bold label.
- **Primary:** solid Binding Blue with white text, darkening on hover.
- **Secondary:** white with blue text and a Blue Rule border; tint on hover.
- **Danger:** white with red text and a soft red border. **Quiet:** blue text only, tint on hover.
- **States:** 160ms color transition; disabled is a grey fill with grey text; focus is the 3px outline.

### Chips
Bordered 44px choices for practice setup. Hover tints; selected fills solid blue.

### Cards / Containers
There is no general card. Lists are rows between hairlines. Admin forms sit in a bordered box (Blue Rule, 10px, 18px padding, no shadow).

### Inputs / Fields
White, Field Rule border, 6px, 44px high, label above in semibold with help text below. Focus adds the 3px outline with no offset and turns the border blue. Errors appear as a red-tint message block.

### Navigation
Blue top bar, 64px (60px in admin). Links are Blue Mist, white on hover, and the current one carries a 3px white underline. Segmented tabs on white use the same underline in blue. Back links are blue text with an arrow.

### Thumb Index
Section tabs with name and done count. Resting tabs are pale blue and 20px short of the column; the current one is solid blue and pulled out to full width (220ms, cubic-bezier(0.22, 1, 0.36, 1)).

### Entry Path
A 36px circular mark and a serif title per topic, joined by a 2px line that turns blue behind finished entries.
- **Done:** solid blue mark with a check.
- **Current:** red ring and number, pale blue row, larger title, meta line and the one primary button.
- **Locked:** grey ring, second-ink title, lock icon, not clickable.

### Answer Options and Verdict
Full-width bordered rows. Selected tints blue with a doubled blue border. After grading, the right answer turns green with a check, a wrong pick turns red with a cross, and the action bar takes the same tint with the verdict in serif and the continue button.

### Audio Player
A pale blue bar with a round blue play button, a 6px seek track and tabular time.

## Do's and Don'ts

### Do:
- **Do** keep the page white and let the blue band, tint and rules organize it.
- **Do** give each view one obvious primary button.
- **Do** keep the Red Pencil Rule: current entry, English term, wrong, destructive.
- **Do** pair every verdict color with a word or an icon.
- **Do** set lesson text at the reading style within 68ch.
- **Do** keep targets at 44px or more and keep the 3px focus outline, white on blue grounds.
- **Do** honor reduced motion by removing animation and transitions.

### Don't:
- **Don't** build a candy-circle language-app map; the path is a numbered list of entries.
- **Don't** use red for lives, rewards or primary actions.
- **Don't** add shadows to content that sits on the page.
- **Don't** use radii above 10px apart from true circles.
- **Don't** set buttons, fields or lesson prose in the serif.
- **Don't** introduce a third typeface.
