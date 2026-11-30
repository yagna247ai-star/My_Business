# Sign-up redesign with course selection, and no learner left without a course

| | |
|---|---|
| Status | Built 2026-11-30 (not yet deployed). Pure rules tested (13 tests); the page checked in a browser with the course list mocked (no courses, 3 courses, failed load, phone width). Database tests (`test/course-start-api.test.ts`) written, not run: no test database here. |
| Trigger | "Why does a new person who created an account using AIHUB not see any course details? Please redesign the create account page with course selection as well. Redesign the whole page." |
| Builds on | `docs/REGISTRATION_HOME_SPEC.md` (AIHUB home), `docs/INSTITUTION_SHARING_SPEC.md` (sharing a course), `lib/domain/journeyAccess.ts`, `lib/domain/account.ts` |

## 1. Why a new AIHUB learner sees no course (found 2026-11-30)
Checked against production: `GET /api/v1/register/journeys?inviteCode=AIHUB` returns the institution **AI Acclerator Hub** and **0 courses**.
1. A course belongs to one institution. AIHUB has **no published course**, so the sign-up form's course list is empty.
2. The form hides the whole course section when the list is empty, so the person is never told.
3. Registration still creates the account, with no enrolment. Every learner page then says "This page isn't available to you: You are not enrolled in a journey in this institution." with no way forward.

So there are two faults. The data fault (no published course in AIHUB) is fixed by a Super Admin: Settings, Journey access, publish a course in AIHUB, or **Share to all institutions** (`docs/INSTITUTION_SHARING_SPEC.md` AC-8). The code fault is that the product hides the problem and strands the learner. This spec fixes the code fault so that it cannot happen silently again.

## 2. Solution
1. **A redesigned, wider sign-up page** in two steps on one screen. Step 1, "Your course": institution code, then course cards. Step 2, "About you": name, email, password, year of birth, terms. On a phone the steps stack. A summary beside the form shows the chosen course in full.
2. **Course details before sign-up.** Each card shows the title, what it is, how many levels, and "Recommended". The chosen course opens a panel with every level title in order and what happens next ("Level 1 opens as soon as you sign up"). Industry domains keep their domain list and track picker.
3. **No silent gap.** The course area always shows one of four states: loading, could not load (with Try again), no course open yet (plain words, account can still be made), or the list. A learner is never asked to guess.
4. **A course is chosen on purpose.** When courses exist, the form will not submit without one; a Critical track still needs its rules ticked.
5. **No stranded learner.** A learner with no enrolment who opens any learner page sees "Choose your course": the same cards, and Start. This also rescues accounts created before this change. If nothing is open yet, the page says so and tells them who to ask.
6. **Starting your own first course is allowed once.** Self-start works only while the learner has no active or finished enrolment. Switching course later stays an admin action (`docs/INSTITUTIONS_SPEC.md`).

## 3. Rules
- Course lists on the public sign-up route carry only public fields (title, description, level count, level titles, domain tag). No progress, no learners.
- Self-start never changes someone who already has a course; it never starts an unpublished course; a Critical track needs the same rules tick as at sign-up.
- Starting is audited (`journey.self_started`).
- Under-18 rules are unchanged.

## 4. Code and tests
- `lib/domain/courseCatalogCore.ts` (pure): `buildCatalog`, `initialSlug`, `courseState`, `courseError`.
- `lib/domain/journeyAccess.ts`: `registrationJourneys` adds `outline`; `openCoursesFor`, `startOwnCourse`.
- `lib/domain/journey.ts`: `getEnrollment` throws the `NOT_ENROLLED` code (same message).
- `lib/server/page.tsx`: `guarded` shows the course chooser for `NOT_ENROLLED`.
- `app/api/v1/me/courses/route.ts`: `GET` open courses, `POST` start.
- `components/auth/CoursePicker.tsx`, `components/learn/NoCourse.tsx`, `components/learn/StartCourse.tsx`, `app/(auth)/register/page.tsx`, `components/auth/AuthCard.tsx` (wide).
- Tests: `test/course-catalog.test.ts` (pure), `test/course-start-api.test.ts` (database, run where `TEST_DATABASE_URL` is set).

## 5. Acceptance criteria
- [x] AC-1: `buildCatalog` puts plain courses in `general` (default first) and industry courses under one entry per domain, with the Hard/only course as `main`, `tracked` when a domain has a track, sorted by name.
- [x] AC-2: `initialSlug` keeps the learner's pick if it is still listed, else the default, else the first, else empty.
- [x] AC-3: `courseState` is `loading` before the list arrives, `error` when it failed, `empty` for an empty list, `ready` otherwise; it is never "hidden".
- [x] AC-4: `courseError` is empty when no course is open (the account may still be made), asks for a course when some are open and none is chosen, asks for a track in a tracked domain with none chosen, and asks for the rules tick on a Critical track.
- [x] AC-5: `registrationJourneys` returns each course's level titles in order as `outline`.
- [x] AC-6: `getEnrollment` throws status 403 with code `NOT_ENROLLED` and the same message, and `guarded` renders the course chooser for that code only.
- [x] AC-7 (database, written not run): `startOwnCourse` enrols a learner who has no enrolment on a published course with Level 1 available, and audits it; refuses a learner who already has a course, an unpublished course, and a Critical course without the tick.
- [x] AC-8: The welcome notification sent at sign-up without a course says to choose a course, not "Start with Level 1".

## 6. Out of scope
Changing which courses an institution publishes (a Super Admin does that), switching course later, payments, a course search box (add when there are more than about ten).
