// Run the JS pipeline on a landmark CSV from src/pose.py and print JSON.
//   node app/tests/run_csv.mjs data/landmarks/ojas205.csv
import { readFileSync } from "node:fs";
import { analyze } from "../pipeline.js";

const [header, ...lines] = readFileSync(process.argv[2], "utf8").trim().split("\n");
const names = header.split(",");
const lm = Object.fromEntries(names.map((n) => [n, []]));
for (const line of lines) {
  line.split(",").forEach((v, i) => lm[names[i]].push(v === "" || v === "nan" ? NaN : Number(v)));
}

const r = analyze(lm);
const num = (x) => (Number.isFinite(x) ? x : null);
console.log(JSON.stringify({
  side: r.ka.side,
  view_deg: r.ka.viewDeg,
  reps: r.rows.map((row) => ({
    start: row.start, end: row.end, complete: row.complete,
    durations: row.durations ?? null, knee: num(row.knee), knee_check: num(row.kneeCheck),
  })),
}));
