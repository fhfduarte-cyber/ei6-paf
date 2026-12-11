-- Depreciation model v6 (workbook Depreciation_model_proposal_v6.xlsx: sheets PFR, PRD-N, PDF-N).
-- Changes from v5: Blocks R_A 0.68 -> 0.80, and a new "Decay between plateaus" switch (ramp = 1): between the two plateaus the
-- retention R falls linearly from R_A to R_B instead of stepping (0 keeps the v5 steps). Safe to run more than once.
-- The app also ships these values as built-in defaults, so deploy order (code vs. this migration) does not matter.
-- Later updates: use "Update data" on the PAF page.
insert into public.datasets(key,data) values ('devaluation', $ei6${"source":"Depreciation_model_proposal_v6.xlsx","version":6,"blocks":{"p0":[[0,2.95],[26,3.2],[40,3.55],[48,3.75]],"vnom":28800,"ra":0.8,"rb":0.5,"rmin":0.15,"va":0.6,"vb":0.04,"floor":0,"bulk":0.3,"ramp":1,"remT":2,"remV":1,"scrT":1,"scrV":0},"rods":{"p0":[[0,3.4],[4.5,3.06],[14.5,2.9]],"lnom":72,"ra":0.7,"rb":0.52,"rmin":0.2,"xa":0.9,"xb":0.5,"floor":0,"ageDays":730,"raAged":0.7,"ramp":1,"remL":12,"remV":1.25,"scrL":4,"scrV":0,"w":0.75},"rounds":{"p0":[[0,3],[28,3.25],[51,3.65],[58,4.45],[65,6]],"lnom":23,"ra":0.615,"rb":0.46,"rmin":0.23,"xa":0.9,"xb":0.5,"floor":0,"ageDays":730,"raAged":0.46,"ramp":1,"remL":4,"remV":1,"scrL":1,"scrV":0,"w":0.75}}$ei6$::jsonb)
  on conflict (key) do update set data = excluded.data;
