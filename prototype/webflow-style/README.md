# UW Flow course planner prototype

Run from the repository root with Node.js 20 or newer. No installation is needed.

```sh
node prototype/webflow-style/server.mjs
```

Open [the local planner](http://127.0.0.1:5173). Set `PORT` to use a different port.
Each calendar saves automatically in this browser's local storage. Reloading the
same address restores the active calendar, solve history, searches, open panels,
scroll position, and unfinished setup or term notes. A transcript review draft
stores the extracted terms and course outcomes. The browser releases the PDF
after reading it.
On first launch, setup prompts for a Waterloo unofficial undergraduate PDF.
**New calendar** reopens setup. Confirm the faculty, program, major and first
enrolment term, and fill any missing fields. Setup derives the planning years
and suggests a supported edition for your program. It shows the entry edition
and the selected edition when they differ.
The degree picker includes Software Engineering, Computer Engineering, and Psychology.
**Set up without a transcript** lets you choose a plan and review suggested
courses and targets. Automatic planning fills the calendar using the suggested
sequence as a starting point.
Psychology plans also offer an editable example schedule. Open **Compare degree
plans** during setup or from **Edit degree plan** to see course choices,
faculty requirements, and averages side by side.

Psychology includes the [Honours BA](https://uwaterloo.ca/academic-calendar/undergraduate-studies/catalog/archive/2024-2025#/programs/SJdgJCRsh),
[Three-Year General BA](https://uwaterloo.ca/academic-calendar/undergraduate-studies/catalog/archive/2024-2025#/programs/rkVPxkCCjn),
[Four-Year General BA](https://uwaterloo.ca/academic-calendar/undergraduate-studies/catalog/archive/2024-2025#/programs/rkwlJCCj2),
and [Honours BSc](https://uwaterloo.ca/academic-calendar/undergraduate-studies/catalog/archive/2024-2025#/programs/Syeg1RAsn)
in the 2024–25 calendar and a separate 2026–27 Honours BA. BA plans inherit the
[Arts degree rules](https://uwaterloo.ca/academic-calendar/undergraduate-studies/catalog#/programs/SyLzAe5R3)
for their calendar edition. Examples assume regular study, the necessary high-school
background and eligibility for the selected courses. Scheduled courses count toward
projected completion. Averages, declaration, exemptions and co-op status need student review.

The bundled PSYCH [Schedule of Classes](https://classes.uwaterloo.ca/under.html)
snapshot covers Spring 2026 through Spring 2027 (preliminary). Course details
show the selected calendar's published prerequisite conditions, including
conditions that need an individual eligibility check.

Add degree plans that use existing rule types to `degree-plans.json`. Each entry under
`degrees` has a stable ID, `program`, `major`, `faculty`, calendar `year`, minimum
`years`, and a `requirements` object. Supply `sources` and `rules`. A required-course
rule has `id`, `title`, `source`, `type: "required"`, and a `codes` array. A unit
total uses `type: "academicUnits"` and `count`. For course choices, reference a
named list of course groups in `lists`. Optional `coreByLevel`, `termElectives`,
`streams`, and `sample` specify term placement. Setup, comparison, the course
list browser and the audit read the same entry. New minors use the `minors`
array with an ID, display name, excluded major and requirements. Use unique
rule, list and source keys when composing a minor with a degree.

Hover or activate the preference icon next to a course. Choose **Must take**
to add the course to **Schedule for Me**. Automatic planning replans with
requested courses and their known prerequisites. In **Settings**,
turn off **Automatic planning** to queue requests until you press **Go**.
Go adds the requested courses and their known prerequisites to the calendar.
The browser remembers your planning mode across calendars. Automatic
suggestions appear again when you turn automatic planning back on.
During a replan, compatible suggestions stay visible while the next plan runs.

The 2026–27 data comes from Waterloo's published [Software Engineering](https://uwaterloo.ca/academic-calendar/undergraduate-studies/catalog#/programs/H1zle10Cs3),
[Computer Engineering](https://uwaterloo.ca/academic-calendar/undergraduate-studies/catalog#/programs/BybwJ10Ri3)
and [Engineering complementary studies](https://uwaterloo.ca/academic-calendar/undergraduate-studies/catalog#/programs/B1ligZqRn)
records in Kuali catalog `67e557ed6ed2fe2bd3a38956`. The Engineering list
browser expands List C and D subject rules against the bundled 2026 course
index and applies the selected program's communication exclusions. SE and CE
use separate elective quotas. Compare degree plans shows the published sequence.

Open **Minors, specializations and options** in setup or on an existing calendar
to select a Psychology minor. Choose the
[department checklist](https://uwaterloo.ca/psychology/sites/default/files/uploads/documents/new_psych_minor_checklist.pdf)
or the [2026–27 declaration calendar](https://uwaterloo.ca/academic-calendar/undergraduate-studies/catalog#/programs/rJzve1RAin).
The checklist includes legacy core alternatives. The planner assigns each
distinct credit to one minor slot and allows eligible credits to also satisfy
major requirements. Confirm the 65% psychology average and residency separately.

Select **Artificial Intelligence (Engineering) · 2023–24** under **Engineering
option** in the same menu. The option adds six distinct
course slots to the audit and automatic planner. It checks the three list quotas,
minimum of five electives, and Mathematics and Engineering coverage. An eligible
course can fill a degree requirement and an option slot. Grades, declaration and
exceptions are reviewed separately. [Waterloo’s AI Engineering Option](https://academic-calendar-archive.uwaterloo.ca/undergraduate-studies/2023-2024/page/ENG-Artificial-Intelligence-Engineering-Option.html)

Each retained term stores its program header and each attempt's course, attempted
units, earned units and outcome. A failed academic standing excludes the entire
term. Co-op and PD courses pass with a CR grade. Other completed courses pass when attempted and earned units match. Rows with
pending results stay enrolled. Review term details before creating the calendar.
Setup skips zero-unit seminars. Automatic planning suggests missing required
courses around the imported placements. An imported CS 241E keeps its
enriched course code and fulfills the CS 241 core and prerequisite requirements.
The browser reads PDFs with locally bundled
[PDF.js 5.6.205](https://www.npmjs.com/package/pdfjs-dist/v/5.6.205).
Transcript calendars use the bundled course catalog and stay in browser storage.

**Export PDF** downloads the active calendar with its term titles, course
statuses, notes, and degree progress. The browser builds the PDF locally using
the bundled [pdfmake 0.3.15](https://www.npmjs.com/package/pdfmake/v/0.3.15).

**Copy** creates an independent named calendar with its solve history. Use the
calendar selector to switch between copies.
Use a scheduled course’s **⋯** menu to record its status. Passed and failed
courses stay in their recorded term. Choose **Planned** to unlock a course for editing.
Choose **Schedule again** from the course menu, course details, or the catalog
to add another attempt. Drag a failed course or the catalog’s plus button to a
term to add a new attempt. The original placement keeps its outcome. Automatic
planning looks for a later eligible term when a failed course is needed for an
enabled graduation requirement.

More than one non-failed placement for the same credit shows a duplicate
warning. Ordinary retakes share one degree credit. Repeatable exchange codes
such as **GENE 22A** can fill distinct eligible degree slots, and each placement
can have its own topic. [Waterloo’s exchange course descriptions](https://ucalendar.uwaterloo.ca/2324/COURSE/course-GENE.html)

To enable **Load Alex’s plan** for a private profile, set
`PLANNER_PROFILE_FILE` to the absolute path of its JSON file when starting the
server. The `.local/` directory is ignored by Git. The personal page uses its
own browser storage and local catalog. Next to **Load Alex’s plan**, leave
**Load through** set to **All terms** or choose the last study term to include.
For example, **3A** imports the schedule through 3A. Automatic planning suggests
remaining required courses for available terms.
Each cutoff saves separately.

The sample uses the Fall 2023 timeline with the program rules from
[Waterloo’s 2024–25 Software Engineering calendar](https://uwaterloo.ca/academic-calendar/undergraduate-studies/catalog/archive/2024-2025#/programs/H1zle10Cs3).
Scroll horizontally through the term columns or jump to a year. Each term has
an editable class target and a default title you can rename. Use **Edit degree
plan** to change the modeled program or calendar edition, edit term titles and
targets together, or move a course. Recorded courses keep their placements.
Clear **Hide terms with zero target** to see empty terms. Terms with academic
courses above target stay visible with a warning. Drop an editable
course on the sidebar or between columns to remove it. Use **Clear plan** to
remove planned courses across all terms, through a term, or after a term.
Clearing restores the selected terms' default targets and replans. Recorded
courses, notes, and placements outside the selection are retained.
Click a term title to edit it, or use the
plus in an empty slot to search for and add a course.
The schedule header opens a degree report with per-rule status and progress.
**Dashboard** shows the courses still needed, progress from passed courses,
how many requirements the plan is projected to meet, and calendar time elapsed
from entry through the last study term. Select a requirement to open its details.
Courses and electives count across terms. The planner checks prerequisites,
timetable evidence and course targets when placing courses. Check official
sequencing separately in the academic calendar.
Use a rule’s switch to remove it from the score and outstanding sidebar.
Expand a category in the sidebar to browse and drag outstanding course choices.
Counted courses and additional eligible choices appear in the full degree report.
Expand **Eligible courses** within a rule to browse its choices. Use a course
code to open its planner and the star to save it under **Favorites**.
Click any sidebar section heading to collapse or expand it. The browser
remembers these choices for each calendar. On desktop, **Favorites** uses
the available sidebar height, with its own scroll area for longer lists.
[The JSON rules](degree-requirements.json) contain calendar links and the
academic course and elective requirements. The checker uses archived course
IDs to count a cross-listed course once and requires both courses in a listed
science lecture/lab pair. Distinct electives fill overlapping category slots
without counting a course twice. Notes, co-op, and PD records stay on the schedule
outside degree validation. Grades and approved exceptions appear as separate checks.
CS 488 is a sample elective with a missing prerequisite. Try dropping CS 370 into an
earlier term to satisfy it, or drop CS 371 to see its own missing courses appear.
Click a course to open its graph. Every course in the graph has a term picker
for adding, moving, or unscheduling it directly. The board and prerequisite
buckets update as you edit. Branch labels show how many options a group needs.
PSYCH 330 includes both levels of its [published prerequisite chain](https://ucalendar.uwaterloo.ca/2324/COURSE/course-PSYCH.html#PSYCH330), including the cross-listed alternatives. Try FR 255 for a two-of-three example from the
[2023–24 French course catalog](https://ucalendar.uwaterloo.ca/2324/COURSE/course-FR.html).

## Public data

The planner uses the December 2, 2026 UW Flow public export in sample, personal,
and transcript calendars. It includes 10,673 course records with standard
course codes, 88 former codes, descriptions where available, and prerequisite,
corequisite, and antirequisite text and relationships. Course search accepts
former codes and degree checks share credit across renames. The selected
Waterloo calendar supplies degree requirements, course units, and cross-listings.

The planner can schedule and check course-only prerequisite expressions it
recognizes. It uses the applicable Psychology calendar and curated paths where
available. Course details retain the original requisite text for reviewing
grades, enrollment restrictions, corequisites, and antirequisites. Reference
links in the prerequisite graph can also show courses mentioned in complex text.

Choose **Mark fulfilled** on an unmet group in **Missing prerequisites** or
the prerequisite graph to record an exception for that course. Both planning
modes treat that group as fulfilled. It appears as **Overridden** in the graph,
where **Remove override** reinstates the check. Overrides are saved with the
calendar and do not award course credit.

Run this from the repository root to regenerate the browser snapshots with
Python 3.9+ and `pg_restore`. Use the export's date for `--as-of`.

```sh
python3 prototype/webflow-style/ingest-uwflow.py /path/to/uwflow-public-2026-12-02.dump --as-of 2026-12-02
```

The converter reads selected COPY tables and writes `uwflow-courses.json` and
`uwflow-ratings.json`. Git tracks these two browser assets. The raw dump, individual
review rows and comments, and professor records stay outside the assets.
Any static HTTP server can serve the planner with these files, including its
prerequisite graphs and solver.

**Automatic planning** fills the remaining slots when the calendar changes. A
**Must take** preference adds the course to **Schedule for Me**. Dragging a
course into that area sets the same preference. Published solves satisfy all
enabled rules, requests, modeled prerequisites and term limits. If the solver
cannot find a fit, it shows the unresolved constraints and tries other targets
separately. Suggested target changes require a complete solve with those limits.

Each term header has a solver lock. Transcript calendars protect completed
terms. A calendar created without recorded grades can plan from its first
study term, including historical terms. Locking a term holds its displayed
courses and target across solves. Unlocking releases its automatic suggestions.

Use the seed controls to explore alternatives. Each history entry restores the
manual placements, preferences, limits and result of that solve. Solving from
an earlier entry adds a branch. Each moved course appears once in orange with
an arrow from its previous term to its new term.

Course details show the UW Flow liked, useful, and easy scores where available.
The export provides liked scores for 3,740 courses. Among otherwise suitable
courses, the solver and elective lists prefer more ratings, then a higher liked
score.

### Course offerings

The public dump has no term, section, enrollment, or attendance data. The
[OfCourse snapshot](ofcourse-offerings.json) contains all 395 courses across 20
subjects and all 13 terms from Waterloo’s December 3, 2026 public feed. It spans
Fall 2026 through Fall 2030. [Waterloo OfCourse](https://odyssey.uwaterloo.ca/ofcourse/app/)

Both planning modes treat online, on-campus, and combined projections equally.
They avoid terms OfCourse marks as unavailable. Pending or missing cells leave
availability unknown. Course details label projections as tentative and link to
the source.

Turn on **Offering warnings** in **Settings** to flag tentative or unknown
availability in amber and unavailable terms in red. Warnings are off by default
and the browser remembers your choice. Course details show the offering evidence
and preview availability when you select a new term.

Published timetable snapshots take precedence. Course details show historical
offerings for 35 courses from Fall 2001 through the published Winter 2027
timetable. The planner also checks the undergraduate Psychology
timetable. The historical seasonal pattern is a fallback for those 35 courses
after their timetable coverage and outside OfCourse’s term data. Manual
placements outside supported terms show a warning. Recorded enrollments and
results keep their terms. [Timetable archive](https://uwloo.ca/cs488/) ·
[UW Flow section listings](https://uwflow.com/course/cs488)

Refresh the bundled OfCourse JSON from the repository root with Python 3. Use
`--input` to process a saved response from the public `app/data` URL and
`--as-of` to record its retrieval date.

```sh
python3 prototype/webflow-style/ingest-ofcourse.py
```

Run the planner tests from the repository root:

```sh
node --test prototype/webflow-style/*.test.mjs
```
