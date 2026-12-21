# GMA Academic Policy Confirmation

**Status:** Approved by the Headteacher; formal approver name, signature and approval date remain to be recorded

**Purpose:** Identify the academic decisions that must be confirmed before GMA calculations, grading, rankings and publication are declared authoritative.

**Important:** The Headteacher has approved all eight policy areas, including the proposed recommendations below. Formal approver name, signature and approval date have not been invented and remain blank for recording.

## 1. Continuous Assessment weighting

**Decision required:** What percentage of each subject's final mark must come from Continuous Assessment (CA)?

**Current implementation:**
- The application default is **30% CA**.
- The Assessment Configuration page allows the administrator to change CA between 0% and 100%.
- It automatically sets Examination weight to `100 - CA weight`.
- The assessment configuration and calculation helper require the two weights to sum to exactly 100%.

**Conflicting assumptions:**
- The page and shared defaults present 30% CA, now matching the approved policy.
- The SQL migration resolves a term-specific or global saved configuration, so deployed values may differ from the browser default.

**Approved policy:** Retain **30% CA**.

**Administrator decision:**
- Approved CA weight: **30%**
- Decision date: __________
- Approver name/signature: ______________________________

## 2. Examination weighting

**Decision required:** What percentage of each subject's final mark must come from the examination?

**Current implementation:**
- The application default is **70% Examination**.
- The UI sets Examination weight to `100 - CA weight`.
- SQL and browser calculations require Examination weight plus CA weight to equal 100%.

**Conflicting assumptions:**
- The 70% default now matches the approved policy.
- The label and formula describe one combined term examination; individual subject structures or practical components are not separately configured.

**Approved policy:** Retain **70% Examination**.

**Administrator decision:**
- Approved Examination weight: **70%**
- Decision date: __________
- Approver name/signature: ______________________________

## 3. Maximum marks for CA and examinations

**Decision required:** What is the maximum raw mark for each CA component and the examination component?

**Current implementation:**
- The application default sets both maxima to **100**.
- The Assessment Configuration page saves both maxima as 100 and does not expose separate configurable maximums.
- The SQL migration supports separate `max_ca_mark` and `max_exam_mark` values and normalizes them to a 100-point final scale:

  `Final = (CA / CA maximum × 100 × CA weight) + (Exam / Exam maximum × 100 × Exam weight)`

**Conflicting assumptions:**
- GMA may use marks out of 100 or different raw maxima for CA and examination.
- The UI hard-codes 100 even though the database and calculation helper support configurable maxima.

**Approved policy:** Use **100** as the maximum for both CA and Examination. Maxima are **universal**, not subject-specific.

**Administrator decision:**
- Approved maximum CA mark: **100**
- Approved maximum Examination mark: **100**
- Are maxima subject-specific or universal? **Universal**
- Decision date: __________
- Approver name/signature: ______________________________

## 4. Treatment of missing marks

**Decision required:** How should a missing CA or Examination mark affect the final mark and report card?

**Current implementation:**
- The browser and SQL now treat either missing component as **Unassessed**/`NULL`.
- The mark grid labels a learner as incomplete when CA or Examination is missing.
- Submission is blocked if either component is missing or no mark record exists.
- Publication is also blocked by incomplete class submissions and missing/unauthorised class-subject batches.

**Conflicting assumptions:**
- No zero, estimated, excused or deferred assessment rule is approved beyond the separate exception-status concept.
- Earlier SQL/browser behavior that normalized a single available component must be replaced or constrained to this approved `NULL` policy.

**Approved policy:** Keep missing marks as `NULL`/Unassessed and block submission and publication. Do not convert missing work to zero or substitute an estimated mark. Any separate absence, deferral or exemption status must be explicitly approved and implemented separately.

**Administrator decision:**
- Missing marks must be: **excluded as Unassessed/NULL; not converted to zero or an estimated mark**
- Who may authorize an exception: __________________
- How an exception appears on the report card: __________________
- Decision date: __________
- Approver name/signature: ______________________________

## 5. Grading boundaries

**Decision required:** Which final percentage ranges map to each grade and descriptor?

**Current implementation:**
- The application default scale is:
  - A*: 85–100
  - A: 75–84
  - B: 65–74
  - C: 50–64
  - D: 40–49
  - U: 0–39
- The SQL and browser resolve grades from configurable school/term grading tiers.
- Final marks are rounded to one decimal, then the grade lookup rounds the value to an integer.
- SQL and browser use inclusive minimum/maximum tier ranges.
- If no tier covers the grade value, the browser returns `- / Ungraded` and SQL returns no matching grade.

**Conflicting assumptions:**
- The UI labels the scale ZIMSEC/regional-aligned; the approved GMA scale now has to be retained consistently in application and database configuration.
- The grading page does not validate missing coverage, overlapping ranges or gaps before saving.
- `gpaPoint`/ZIMSEC points are stored and edited, but no authoritative point rules were confirmed.
- The separate pass-mark setting defaults to 50 and is not a complete grade-policy definition.

**Approved policy:** Use the displayed six-tier scale as GMA's grading policy, with inclusive boundaries and integer lookup. The scale must cover every mark from 0–100 with no overlap or gap.

**Administrator decision:**
- Approved grade table: attach the signed GMA grading table or enter boundaries below.
- A*: **85–100**
- A: **75–84**
- B: **65–74**
- C: **50–64**
- D: **40–49**
- U: **0–39**
- Other grades/tiers: __________________
- Approved pass mark: **50%**
- Decision date: __________
- Approver name/signature: ______________________________

## 6. Subject ranking and competition ranking rules

**Decision required:** How should learners be ranked within a subject, and how should equal marks be handled?

**Current implementation:**
- The browser sorts subject marks in descending order and uses a position derived from the first matching mark.
- Phase 1.5 implementation uses **competition ranking**:
  - Equal highest scores share rank 1.
  - The next lower score receives rank 3.
  - Missing marks receive no rank.
- The SQL publication query uses PostgreSQL `rank()`, which has the same competition-ranking concept for class totals.
- The publication snapshot does not currently populate documented subject-rank/class-average fields; subject data is stored mainly as subject name, marks, grade and teacher remark.

**Conflicting assumptions:**
- The local/browser subject ranking and SQL publication behavior are not yet verified against the same live test data.
- Competition ranking is now approved GMA policy and must be implemented consistently.
- Dense ranking (`1, 1, 2`) was not chosen, but it remains an alternative policy.

**Approved policy:** Use competition ranking (`1, 1, 3`) for subject and class positions, rank only published/completed marks, label tied positions `(tied)` on reports, and assign no position to missing/unassessed records.

**Administrator decision:**
- Ranking method: **Competition ranking**
- Equal subject scores: **Share position**
- Should tied subjects be labelled `(tied)` on reports? **Yes**
- Missing marks: **No position**
- Decision date: __________
- Approver name/signature: ______________________________

## 7. Overall class-ranking calculation

**Decision required:** What score defines each learner's overall class position?

**Current implementation:**
- The local report-card implementation:
  - Adds the learner's available final subject marks.
  - Uses the sum of subject marks as the class-ranking score.
  - Does not automatically require the same subject count for every learner.
  - Uses competition ties and no position when the learner has no ranked subject results.
- The SQL publication ranking calculates `rank()` by the sum of `final_mark` values for expected subjects.
- It returns an average subject percentage and class position in the publication snapshot, but the snapshot implementation is not equivalent to the browser's subject-count calculation in every edge case.

**Conflicting assumptions:**
- GMA now ranks by mean final percentage, while current local and SQL implementation still uses or presents total-mark calculation in several areas.
- Learners with different subject counts or missing subjects could receive different effective totals.
- The browser includes a learner only from the class and uses total marks, while SQL uses expected subject coverage in publication.

**Approved policy:** Rank by **mean final percentage across the learner's complete published subject set**. Exclude a learner from ranked reporting until the approved subject-completeness rule is satisfied.

**Rejected alternative:** Ranking by sum of subject marks is not approved for GMA class positions.

**Administrator decision:**
- Ranking basis: **Mean final percentage**
- Subject completeness required for ranking: **All approved subjects in the learner's complete published subject set**
- How optional/exempt subjects are handled: __________________
- Decision date: __________
- Approver name/signature: ______________________________

## 8. Handling of incomplete assessments

**Decision required:** When may draft or incomplete results proceed, and when must publication stop?

**Current implementation:**
- Teachers may save incomplete drafts.
- Submission is blocked for missing CA, missing Examination, missing final mark or missing expected learners.
- The SQL submission RPC requires every expected enrolled learner to have both CA and Examination marks.
- Headteacher approval is separate from submission and is blocked until the submission is complete.
- Administrator term publication requires every active class-subject submission to be approved or published and requires no pending correction.
- Missing/incomplete results are not returned as parent-visible published results.

**Conflicting assumptions:**
- A formal “absent”, “deferred”, or “exempt” status is only an approved policy concept; its status values, roles and evidence rules have not yet been implemented or formally specified.
- It is not confirmed whether a returned submission may remain partially incomplete while corrections are prepared.
- The local browser and SQL expected-learners rules differ if enrolment and compulsory-subject metadata are not complete.

**Approved policy:** Preserve the strict block: incomplete assessments cannot be submitted, approved or published. A separate approved exception status may be used for documented absence, deferment or exemption; it must not silently represent an exception as zero or as a completed mark.

**Administrator decision:**
- May incomplete drafts exist? **Yes**
- May incomplete submissions remain in review? **No**
- May term publication proceed if one approved exception exists? **No, unless an exception is formally represented through a separate approved status**
- Authorized roles that may record exceptions: __________________
- Required evidence/reason for exceptions: __________________
- Decision date: __________
- Approver name/signature: ______________________________

## Approval summary

| Policy area | Approved value/policy | Approver initials | Date |
|---|---|---|---|
| CA weighting | 30% CA | | |
| Examination weighting | 70% Examination | | |
| CA/Examination maxima | 100/100, universal maxima | | |
| Missing marks | NULL/Unassessed; submission and publication blocked | | |
| Grading boundaries | A*: 85–100; A: 75–84; B: 65–74; C: 50–64; D: 40–49; U: 0–39; pass 50% | | |
| Subject ranking | Competition ranking 1, 1, 3; tied labels; published marks only | | |
| Class ranking | Mean final percentage across complete published subject set | | |
| Incomplete assessments | Drafts allowed; submission, approval and publication blocked | | |

**Administrator/Headteacher confirmation:**

Name: ______________________________

Signature: __________________________

Date: ______________________________

**All eight policies are administratively approved. Name, signature and approval date remain to be formally recorded below.**
