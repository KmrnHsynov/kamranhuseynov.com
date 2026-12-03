# İngiliscə Öyrən: welcome and level placement, then the next improvements

Status: approved 2026-12-03. Phase 1 is built (needs `2026-12-03-learner-level.sql` run in Supabase), phase 4 is built. Phases 2 and 3 are not started.

## Goal

A new learner is welcomed, says how much English they know, and starts the course at a matching section instead of always at Phonetics. After that: password recovery, a streak that follows the account, and draft autosave in the editor.

## How it works today

- Topics unlock one at a time, in course order. The "current" topic is the first one not completed.
- Completed topics are saved in `profiles.normal_progress` through the `append_progress` function.
- Topics without text or audio are hidden from learners.
- In `curriculum.json`, only Phonetics (4 of 4), Noun (10 of 10), Adjective (7 of 7) and Numeral (1 of 6) have content. Lessons saved from the admin page may add to this.

The last point limits placement: a learner cannot start at a section that has nothing in it yet.

## Phase 1: welcome and level (built 2026-12-03)

### Screen

Shown once, right after an account is created.

> **Xoş gəldiniz, {ad}!**
> İngiliscəni nə qədər bilirsiniz?

| Choice shown to the learner | Meaning | Starts at |
| --- | --- | --- |
| Yeni başlayıram | New to English | Phonetics (`fonetika`) |
| Oxuya bilirəm | Can read English words | Noun (`isim`) |
| İsimləri bilirəm | Comfortable with nouns | Adjective (`sifet`) |

One button, **Başla**, and under it: "Bunu sonra hesab menyusundan dəyişə bilərsiniz."

Add higher levels (for example, starting at the Verb) once those lessons are written.

### Decisions

| Topic | Proposal | Why |
| --- | --- | --- |
| How the level is found | The learner picks it. No test | Quick to build, and easy to change if wrong |
| Earlier topics | Open, but not marked as completed | The learner can go back, and progress stays honest |
| Changing the level | Any time, from the account menu | Nothing is lost, because nothing is marked completed |
| Existing accounts | Not asked if they have any progress | Their place in the course stays as it is |
| Closed the page before choosing | Asked again at next sign-in, while progress is empty | No account is left half set up |

### Data

SQL file `ingilisce/migrations/2026-12-03-learner-level.sql`:

- `profiles.level` and `profiles.start_section`, both text and empty by default.
- A function `set_level(level, start_section)` that changes only the signed-in learner's own row, in the same way progress is saved through `append_progress`.

Both are stored so that changing the table above later does not move learners who already chose.

### Code (`ingilisce.js`)

- `signUp` and `setProfile`: carry `level` and `start_section`.
- `route`: show the welcome screen when `level` is empty and there is no progress.
- `progress`: the current topic is the first uncompleted one at or after the start section. The order must come from the full course outline, because empty sections are removed from the learner's copy.
- `nodeStatus`: add `open` for uncompleted topics before the start section. Update the topic list, its screen-reader text and the check that blocks locked topics (`findOpenNode`).
- Account menu: add "Səviyyəni dəyiş".

### Cases to handle

- The start section and everything after it are unpublished: use the first uncompleted published topic.
- Everything from the start section onward is completed, but earlier topics are not: say so and point to the earlier ones.
- Saving the choice fails: show the error and let the learner retry or start from the beginning.

### Done when

- A new account sees the screen once, and each choice opens the right section.
- Earlier topics open, and the completed count stays at zero until a topic is finished.
- An existing account with progress sees no change.
- The choice is the same after signing in on another device.

## Phase 2: password recovery

Accounts have no real email address, so a reset link cannot be sent.

Proposal: the administrator sets a temporary password from the admin page, and the learner changes it with the existing "Şifrəni dəyiş" screen. This needs a Supabase Edge Function, because the key that can change another person's password must never be in the website's code. The function must check that the caller is the administrator.

To decide first: how a learner contacts you, and how you confirm the account is theirs.

## Phase 3: streak saved to the account

Today the streak is stored only in the browser.

- Add the streak count and last study date to `profiles`.
- A database function records a study day, using Baku time, so a wrong device clock cannot change it.
- The first time, copy the streak already in the browser, so nobody loses it.

## Phase 4: draft autosave in the admin editor (built 2026-12-01)

- A draft is kept in the browser for each topic while typing.
- On reopening, the editor offers to restore or discard it. It is removed after a successful save.
- Chosen audio and pictures not yet uploaded are not kept, and the restore message says so.

## Later

- Bring back questions the learner answered wrong.
- Pronunciation button using the browser's built-in speech.
- Admin view of how many learners finished each topic.
- Description and preview tags for shared links.
- Edit words, and paste many at once.
- Add to phone home screen.
- A short placement test, if self-chosen levels turn out to be wrong often.

## Order

Each phase is released on its own. New lessons can be written alongside any of them. Raise the `?v=` numbers with each release.
