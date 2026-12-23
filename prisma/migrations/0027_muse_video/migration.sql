-- Muse Video 2.0 makes every video from now on: move each group's saved Planner choice to it.
-- `since` makes the real cost per video start over, because the new model costs something else.
UPDATE "Settings" s
SET "planner" = jsonb_set(s."planner"::jsonb, '{allot}', (
  SELECT jsonb_object_agg(a.key, a.value || jsonb_build_object('model', 'muse', 'since', to_char(now() AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')))
  FROM jsonb_each(s."planner"::jsonb -> 'allot') a
))
WHERE jsonb_typeof(s."planner"::jsonb -> 'allot') = 'object' AND s."planner"::jsonb -> 'allot' <> '{}'::jsonb;
