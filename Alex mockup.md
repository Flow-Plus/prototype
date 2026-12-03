# Alex’s course planner mockup

This is the feature record for the Software Engineering course planner on `alex-mockup-1`. The mockup is a standalone page for trying an academic schedule for a student entering Waterloo in Fall 2023. See the [prototype README](prototype/webflow-style/README.md) to run it and the [degree rules](prototype/webflow-style/degree-requirements.json) for the modeled calendar data and source links.

## Schedule and course discovery

- Show one chronological column per term. Scroll horizontally or jump to a year. Derive the calendar years from the entry term, study sequence, and transcript.
- Use the suggested sequence for default term titles and course targets. Let students rename each term. **Edit degree plan** can change the modeled calendar, term titles, course targets, and planned course placements. Open **Compare degree plans** from the degree picker in settings or during initial setup.
- Let users search by course code or name and drag cards from the sidebar into terms. Move an editable course between terms or drop it outside a term to remove it.
- Give each term an editable class target and show remaining capacity as **Empty slots**. Seed study-term targets from the calendar curriculum. Co-op terms and the two trailing open terms start at zero and use a grey striped background. Existing co-op and PD records stay on the board outside the class count.
- Click the plus in an empty slot to add a note card with a title and optional details, such as an exchange placeholder. Notes use a slot in terms with a positive target. Zero-target terms also accept notes. Click a note to edit or remove it. Keep notes outside degree validation.
- Open **New calendar** to import a transcript locally or begin with the SE requirements. Confirm the suggested degree, current term, sequence, and targets. Use **Copy** to explore an independent calendar.
- Use **Export PDF** to download the active calendar as a chronological schedule with course statuses, term notes, and modeled degree progress.
- Organize the sidebar in this order: **Degree requirements**, **Missing prerequisites**, **Favorites**, and **Find courses**. Make each section collapsible and remember its state per calendar. Give an expanded **Favorites** section the unused height of the desktop sidebar.
- Show the general catalog under **Find courses**, including scheduled courses and recorded attempts. Search recorded transcript titles alongside catalog titles. Show passed courses in green and failed courses in red in search, favorites, degree pools, and prerequisite views.
- Put a star alongside the course code in the schedule, catalog, prerequisite views, and degree choices. Keep the star inside the course chip where there is one. Give favorites their own sidebar collection for inspection and scheduling. Use CS 448 as the sample favorite.

## Missing prerequisites and the course graph

- Show a warning when a required prerequisite is missing, in the same term, or in a later term. Name the prerequisite and its scheduled term. Automatic planning flags the conflict and **Go** rejects a requested course whose prerequisite cannot be placed earlier.
- Apply course requisite changes by effective term. ECE 409 requires ECE 358 before Fall 2025. From Fall 2025 onward, show the Waterloo change in course details.
- Group the sidebar’s missing prerequisites by the course that needs them. Display a named course as a direct requirement and alternatives as a choice such as **Choose 1 of 3**. Show outstanding choices and let users drag them into the schedule.
- Let students mark an unmet group fulfilled for one dependent course. Show the override in the graph, allow removing it, and have both solvers use the exception without awarding course credit.
- Keep the sidebar one prerequisite level deep for each scheduled course. If adding a course creates its own missing prerequisites, create a bucket for that course. Hide the entire sidebar section when there are zero buckets.
- Open a modal graph from an individual course. Use the iPad sketch as a reference for showing earlier foundations, direct prerequisite options, and the goal course. Make it clear which courses are already in the plan and which need scheduling or an earlier term. CS 488 is the reference example for a course with several branches. Representative prerequisite paths are enough for the mockup.
- Draw explicit slots for a selected course’s distinct requirements. Put **One of**, **Two of**, or the applicable requirement count at the slot where its options come together. Clicking a course reveals its own slots. Clicking a slot highlights the courses that can fill it. Hovering an option emphasizes that course and its set while dimming unrelated nodes and lines.
- Put a term picker under each course in the graph, including the goal course. Use it to schedule, move, or remove an editable course directly. Course outcome locks apply here too.
- On the academic schedule, highlight a hovered course and any of its direct prerequisites that are already on the board. Dim unrelated cards and signal when a prerequisite is scheduled too late.

## Automatic planning

- Replan automatically by default using enabled rules, known prerequisites, course requests, pins, and term targets. In **Settings**, turn off **Automatic planning** to queue requests and place them with **Go**. Save this preference across calendars in the browser.
- Show **Schedule for Me** as its own drop zone inside **Academic schedule**, just above the term columns. Drag courses in from the sidebar or move a planned course there to let Auto choose its term. Drag a request back into a term to pin it there. Show unplaced requests in red with the reason. Place earlier prerequisites automatically, choosing shorter valid paths first.
- Use five course states: **Must take**, **Interested**, **Neutral**, **Prefer to avoid**, and **Ban**. Must-take courses appear in **Schedule for Me** and are required for a successful solve, bans exclude automatic placements, and interest and avoidance break ties between plans with the same number of courses.
- Lock completed transcript terms by default. Allow blank calendars to plan across their full timeline. A term lock freezes its visible placements and excludes its target from capacity advice.
- Treat manual placements and recorded course outcomes as pins. Show automatic suggestions with dashed borders and a grey pin. A colored pin shows a fixed placement.
- Clear planned courses and restore default targets across all terms, through a cutoff term, or after it. Preserve recorded courses, term notes, and placements outside the cleared selection.
- Show real progress during the search in a fixed toolbar area. Keep compatible suggested courses visible until the next solve finishes. Use seed controls to navigate alternatives. Show course additions and removals per term. Restore a solve from history and keep any subsequent branch. If a plan is incomplete, show unmet requirements, placement conflicts, and any verified target adjustments. Let the student apply the suggested targets and replan.
- Show a scheduling preference icon next to academic courses in the planner. Hover or activate the icon to choose a preference. Open **Course preferences** to review categories. Show ten choices without a personal opinion first, then courses with saved opinions. Order elective choices using the bundled UW Flow rating count and liked score.
- Use the degree checker to verify generated plans. The prototype uses a bounded heuristic search and the bundled prerequisite data. Course availability and prerequisites without a modeled course expression remain manual checks.

## Degree requirements and progress

- Use Waterloo’s archived 2024–25 Software Engineering calendar to model required courses, elective counts, and the suggested sequence. ECE 106 is an optional natural science choice. The report covers academic requirements and links to the calendar. [Waterloo’s 2024–25 calendar](https://uwaterloo.ca/academic-calendar/undergraduate-studies/catalog/archive/2024-2025#/programs/H1zle10Cs3)
- Use the sticky **Academic schedule** header to show the fraction and percentage of modeled rules met and whether the plan passes. While the solver runs, show that the requirements check is in progress. Keep prerequisite warnings visible in the header when present.
- Open a report from that summary. Each rule shows **Met** or **Incomplete**, plus a horizontal progress bar where a rule has multiple slots.
- Open **Dashboard** to see courses left, passed-course progress, completed and projected requirements, and time elapsed through the end of the last study term. Select a requirement to open its detailed rule.
- Offer the archived 2023–24 **Artificial Intelligence (Engineering) Option** under **Minors, specializations and options** during setup and on an existing calendar. Audit six distinct courses, list quotas, elective status and the faculty mix alongside degree requirements. Keep grades, declarations and exceptions in the manual checks.
- Count courses and elective credits wherever they are placed. Prefer the published sequence for initial suggestions. Enforce course targets, prerequisite checks and known offerings during scheduling. Link to the calendar for official sequencing.
- In the sidebar, show incomplete degree categories, their remaining progress, and uncounted course choices. Include communication, technical and science electives, and complementary studies alongside the core curriculum. Let users browse, star, and schedule outstanding choices. Remove each category once it is met and hide the whole section once all rules are met. Keep counted courses and surplus choices in the full report.
- Open **Course details** by default in the report. Show assigned courses in green under **Counted**, extra scheduled choices under **Additional eligible**, and outstanding fixed courses under **Missing**. Keep the full eligible pool available to browse and star. Show surplus choices even when the rule is already met.
- Give each rule a switch in the full report. A rule set to **Off** stays visible there for re-enabling and drops out of the validation percentage and outstanding sidebar. Save switches with the plan.
- Reserve distinct courses for distinct elective category slots. Count cross-listed equivalents as one choice and a listed lecture–lab pair as one science choice when both are in the plan.

### Calendar rules tracked

| Rule | What the planner checks |
| --- | --- |
| Required courses, 1A through 4B course sets | Check the required courses across the calendar. |
| User interfaces or human-computer interaction | Choose CS 349, CS 449, or MSE 343. |
| Undergraduate communication | Schedule one approved course. |
| Advanced technical elective, CS list | Choose one course from the CS list. |
| Advanced technical elective, ECE list | Choose one course from the ECE list. |
| Additional advanced technical elective | Choose a separate course from the CS, ECE, or extended list. |
| Natural science, mechanics | Choose ECE 105, PHYS 115, or PHYS 121. |
| Additional natural science electives | Choose three distinct options from the science lists in addition to mechanics. A listed lecture and lab together count as one choice. |
| Technology and society, List A | Choose one course from List A. |
| Humanities and social sciences, List C | Choose a separate course from List C. |
| Sustainability | Choose one listed course. It can also count toward another elective rule. |
| Total academic electives | Schedule 12 distinct electives. Ten fill category requirements and two are additional eligible 0.50-unit courses. |
| Total academic units | Plan 21.50 units, excluding PD and co-op. |

Keep the communication grade minimum of 60%, academic standing, and approved exceptions available for manual confirmation. Course offerings and complex enrolment conditions also require manual review.

## Drill-through between courses and rules

- In course details and the scheduled course’s **⋯** menu, show the rules it counts toward, rules for which it is an additional eligible choice, and rules that list it as an option. Link each title to the matching rule in the report.
- In course details, use **Leads to** to browse scheduled and unscheduled courses that list this course as a direct prerequisite. Label required courses, alternatives, and calendar references separately. Open any result in course details. Keep links to scheduled dependents in the course card’s **⋯** menu.
- In degree requirements, click a scheduled course code to scroll to its term, highlight its card, and focus the course so its details are ready to open. MATH 117 from the core rule is the reference example. An unscheduled course code opens scheduling controls.

## Personal plan and course outcomes

- Provide a **Load Alex’s plan** button in the sample planner. It opens a personal version seeded from the supplied course-plan workbook, including study and co-op placements, the actual term sequence, and noted favorites. Preserve conflicting elective ideas as favorites where the workbook does not give a clear placement.
- Add a **Load through** selector next to **Load Alex’s plan**. Default to **All terms** and offer each study term as an inclusive cutoff. Choosing **3A** keeps the schedule through 3A, including earlier co-op placements. Keep favorites and save edits separately for each cutoff.
- Include every fixed course and seminar in Alex’s plan using Alex’s existing term sequence. Add missing seminars and the required PD courses as planned and preserve recorded outcomes. Put PD 19 and PD 20 in the first two work terms, followed by PD 10 and PD 11 in subsequent work terms. [Waterloo Engineering’s PD guidance](https://uwaterloo.ca/engineering/undergraduate-students/co-op-experience/professional-development)
- Treat green workbook cells as passed and other scheduled entries as planned unless an outcome is known. Show **Planned**, **Enrolled**, **Passed**, and **Failed** in the course card’s **⋯** menu so the plan can distinguish actual enrollment from proposed courses.
- Pin passed and failed courses to their recorded term. A user can explicitly change a result to **Planned** to make it editable. Failed courses cannot satisfy prerequisites or degree rules.
- Add **Schedule again** and let students drag a failed course or the catalog’s plus button to create a new attempt. Keep attempt outcomes independent. Warn when more than one non-failed attempt is scheduled, and let distinct GENE exchange topics fill separate eligible degree slots.
- Have automatic planning place a needed retake in a valid term after the failed attempt. Use another eligible course where it fills the graduation requirement.
- Keep personal edits and favorites in their own browser storage. Restore the imported schedule from the local profile when requested. Store the workbook-derived profile locally outside Git.

## Prototype data and scope

- Use the bundled UW Flow public dump for course discovery, aliases, descriptions, requisites, and aggregate ratings in every planner mode. Read units and degree rules from the selected Waterloo calendar. Check timetable snapshots first, then use Waterloo OfCourse’s tentative term projections. Count online and on-campus offerings equally and flag unknown availability.
- Show available ratings, offering history, and projections in course details reached through the regular catalog.
- Make schedule offering warnings opt-in under **Settings**. Use amber for tentative or unknown offerings and red for unavailable terms. Show offering evidence and term previews in course details.
- Check supported course-only prerequisite expressions in graphs, warnings, and automatic scheduling. Keep published requisite text and curated course paths available when students need to review individual conditions.
- The original goal was a simple, mostly static prototype for trying the interaction. Mock data and placeholders are acceptable for exploratory features. Scheduling, prerequisite warnings, the graph’s term pickers, degree validation, and course drill-through are all interactive in this version.

## Keeping this record current

Add new requests and clarifications under the feature they affect, with an example or acceptance detail if one was given. When a later request changes the design, update the current behavior and record the earlier decision where it helps explain the change. Keep personal course histories and grades in the local profile.

Commit and push verified prototype updates to `origin/alex-mockup-1` as the work progresses. Keep the local personal profile outside Git.
