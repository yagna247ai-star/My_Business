# Profile Doctor and Profile to Web Page: Specification

| | |
|---|---|
| Version | 1.0, 2026-11-29 |
| Trigger | "Learners can give their resume and their public LinkedIn profile. We need to analyse both, and convert the LinkedIn profile into a highlighted web page. A separate module, 'Tools to Elevate the Skills'." Owner chose to build **Profile Doctor + Profile to Web Page** first. |
| Builds on | `docs/ELEVATE_TOOLS_PLAN.md` (read first), `docs/SKILL_ELEVATION_SPEC.md`, `docs/CHILD_SAFETY_POLICY.md`, `apps/web/lib/domain/uploadPolicy.ts`, `packages/ai-governance` |
| Decisions | (1) **No LinkedIn fetching.** The learner pastes their profile text (or the text of LinkedIn's own "Save to PDF"); a pasted link is only saved as a link. (2) **Rule-based, no AI** in version 1 (learner AI is off by default under the governance policy), so results are fast, free, explainable and testable. (3) **Nothing is stored.** The text is analysed in the request and discarded; no content is logged. (4) **Text in, PDF later:** version 1 takes pasted text and `.txt` files read in the browser; reading PDFs in the browser needs a PDF library (`pdfjs-dist`) and is a follow-up, because PDFs are refused on the server until a virus scanner exists. (5) **Output web pages are never hosted on our domain.** The learner previews it in a sandboxed frame and downloads a self-contained HTML file (ready for GitHub Pages). All learner text is escaped. (6) **Not for under-18 learners**, like Career opportunities. (7) The module is **Tools to Elevate Your Skills** at `/tools`, driven by a registry so more tools plug in. |
| Code | `apps/web/lib/tools/profileCore.ts` (new, pure: parse, analyse, compare, JSON Resume, render) · `apps/web/lib/tools/registry.ts` (new) · `apps/web/lib/domain/profileTools.ts` (new: evidence and checks) · `apps/web/app/api/v1/tools/profile-doctor/route.ts`, `…/profile-site/route.ts` (new) · `apps/web/app/(app)/tools/page.tsx`, `…/tools/profile-doctor/page.tsx`, `…/tools/profile-site/page.tsx` + `apps/web/components/tools/*` (new) · `apps/web/app/(app)/layout.tsx` (one menu entry) |
| Tests | `apps/web/test/profile-tools.test.ts` (pure, in `test:pure`) · `apps/web/test/profile-tools-api.test.ts` (DB) |

---

## 1. Problem
Learners, especially career switchers, have a resume that screens badly and a LinkedIn profile that is thin or missing, and no web page that shows their work. They cannot tell what to fix first. The platform knows what they have done but nothing connects that to the resume and profile.

## 2. Solution
One shared intake produces one profile shape (the open JSON Resume schema). Two tools use it:
- **Profile Doctor** reads a resume and optionally a LinkedIn profile and returns a checklist score, a fix list, a resume-vs-LinkedIn comparison, and **evidence gaps** (things the platform recorded that the resume does not mention).
- **Profile to Web Page** renders the same data as a highlighted one-page site in one of three themes.

## 3. Behaviour
1. **Intake**: up to 60,000 characters of text per document. Empty or very short text (under 80 characters) is refused with a clear message. A `.txt` file is read in the browser and placed in the box.
2. **Parsing** is forgiving: sections are found by common headings (Summary, About, Experience, Work Experience, Projects, Education, Skills, Top Skills, Certifications, Contact); contact details by pattern (email, phone, LinkedIn and GitHub links); bullets by markers; the name from the first line. LinkedIn's "Save to PDF" layout (Contact, Top Skills, Summary, Experience, Education) parses too.
3. **Profile Doctor checks** (a checklist whose weights add to 100; each finding says what was found, why it matters in one line, and the fix):
   Contact and links (15: email, phone, LinkedIn, GitHub) · Standard sections (15) · Sensible length (10) · Action verbs and no weak openers such as "responsible for" or "worked on" (15) · Numbers in results, at least 40% of bullets (15) · Skills listed, 8 to 30, no duplicates (10) · Target-role keyword coverage (10, only when a target role is chosen) · No sensitive extras such as Aadhaar-like numbers, date of birth, marital status or religion (10). Without a target role the 10 keyword points are spread over the rest so the score is still out of 100.
4. **Compare** (when both documents are given): titles and employers on one side only, and skills on one side only, each as a plain list with the advice to make them match.
5. **Evidence gaps** (always): completed levels, project titles and tools the platform recorded that do not appear in the resume text, with a ready line the learner can add.
6. **Target roles**: Data Analyst, AI Agent Developer, GenAI Developer, Machine Learning Engineer, each with a short list of expected skills; the learner may also paste extra keywords.
7. **Profile to Web Page**: themes **Clean** (plain, print-friendly), **Spotlight** (highlighted headline, skill chips and a stats strip), **Compact** (one-screen). The page contains name, headline, summary, skills, experience, projects, education, links. All learner text is HTML-escaped; links are only `https:` and `mailto:`; the page has no scripts and no external requests. It is returned as a self-contained HTML string and a JSON Resume object.
8. **Preview and download** in the app: a sandboxed frame (no scripts) and a Download button. The app never serves the generated page from its own address.
9. **Access**: signed in, `learn:self`, not under 18. Rate limited. Content is never written to the database or the logs.

## 4. Data and API
No new tables.
- `POST /api/v1/tools/profile-doctor` `{ resume?, linkedin?, targetRole?, extraKeywords? }` returns `{ score, findings, strengths, compare, evidenceGaps, stats }`.
- `POST /api/v1/tools/profile-site` `{ text, theme }` returns `{ html, jsonResume }`.

## 5. UI
Menu: one new entry **Tools to Elevate Your Skills** (`/tools`), a card grid from the registry: Elevate my profile (existing), Profile Doctor, Profile to Web Page, with later tools shown as "Coming soon". Profile Doctor: two text boxes, a target-role choice, a Check button, then the score and findings, most important first. Profile to Web Page: a text box prefilled from the doctor if the learner came from there, a theme choice, a preview frame and a Download button.

## 6. Acceptance criteria
- [x] AC-1: Given a typical resume text, when parsed, then name, contact details, sections, skills and bullets are found.
- [x] AC-2: Given LinkedIn's Save-to-PDF text layout, when parsed, then About, Experience, Education and Top Skills are found.
- [x] AC-3: Given a resume with weak openers, few numbers, no links and an Aadhaar-like number, when analysed, then each is a finding with what, why and fix, and the score is lower than for a clean resume.
- [x] AC-4: Given a clean resume, when analysed, then the score is high and findings are few; the weights add to 100 with and without a target role.
- [x] AC-5: Given a target role, when analysed, then missing role skills are listed.
- [x] AC-6: Given a resume and a LinkedIn profile that disagree, when compared, then differences in titles, employers and skills are listed.
- [x] AC-7: Given platform evidence, when analysed, then items missing from the resume are listed as gaps with a ready line.
- [x] AC-8: Given a parsed profile, when converted, then the JSON Resume object has basics, work, education, skills and projects.
- [x] AC-9: Given text containing HTML or script, when rendered in any theme, then the output has no executable markup, no external requests, only `https` and `mailto` links, and shows the learner's text escaped.
- [x] AC-10: Given each theme, when rendered, then it is a complete HTML document with the name and a print style.
- [x] AC-11: Given text under 80 or over 60,000 characters, when submitted, then it is refused with a clear message. (The under-18 refusal is covered by the database test `profile-tools-api.test.ts`, not yet run.)

## 7. Out of scope
- Fetching a LinkedIn link, or reading LinkedIn through any account or API.
- Reading PDF and Word files (follow-up: `pdfjs-dist` in the browser, `mammoth` for Word).
- AI rewriting (follow-up, gated by the governance policy).
- Hosting the generated page on our domain or a custom domain.
- Job Fit, Bullet Booster, Skill Gap Plan, Post Studio, Recruiter View and Interview Story Bank (see `docs/ELEVATE_TOOLS_PLAN.md`).

## 8. Open questions
1. Should the doctor's result be saveable to the Proof Page? Default: no in v1; the learner copies what they want.
2. Which languages should the parser expect? Default: English headings only; Telugu and Hindi headings later.
