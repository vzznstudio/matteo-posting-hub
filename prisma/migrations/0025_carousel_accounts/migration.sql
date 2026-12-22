-- The carousel reference accounts Mohitaksh approved on 22 December 2026. Edited in Research from here on:
-- a group with this name that already exists is left as it is.
INSERT INTO "ReferenceGroup" ("id", "name", "handles", "position")
SELECT 'refs-carousels', 'carousels', ARRAY['b.i.g.noah', 'imparailcorpo', 'romeo.coach', 'fittechbody', 'health_.education', 'healthleads', 'vdrophealth', 'fitmindseton', 'cobra_discipline_', 'calisthenicsdopamine', 'caloriedetails', 'caloriehustlers', 'eatfitmealplan', 'eatinghealthyfeed', 'yearlikeaghost', 'create.wealth.now', 'be__champion', 'kingsmindset.daily', 'menuntold'], COALESCE(MAX("position"), 0) + 1 FROM "ReferenceGroup"
ON CONFLICT ("name") DO NOTHING;
