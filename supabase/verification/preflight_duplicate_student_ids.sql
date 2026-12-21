-- Read-only preflight for the normalized global learner Student ID index.
-- Returns rows that must be resolved by an authorized data owner before applying
-- the candidate migration. Do not merge or delete learners automatically.
SELECT
  upper(btrim(student_id)) AS normalized_student_id,
  count(*) AS learner_count,
  array_agg(DISTINCT school_id ORDER BY school_id) AS school_ids
FROM public.learners
GROUP BY upper(btrim(student_id))
HAVING count(*) > 1
ORDER BY normalized_student_id;
