import { readFileSync } from "node:fs";
import { z } from "zod";

const review = z.object({
  game: z.string(),
  areaId: z.string(),
  reviewedAt: z.iso.datetime(),
  rows: z.array(
    z.object({
      source: z.enum(["candidate", "check", "playtest"]),
      rule: z.string(),
      subject: z.string(),
      verdict: z.enum(["pending", "clear", "issue", "intentional", "false-positive"]),
      evidence: z.string().trim(),
    }),
  ),
});

const paths = process.argv.slice(2);
if (!paths.length) throw new Error("Pass one or more exported .review.json files");
const rules = new Map<
  string,
  {
    drafts: Set<string>;
    pending: number;
    clear: number;
    issue: number;
    intentional: number;
    "false-positive": number;
  }
>();
const seen = new Set<string>();
for (const path of paths) {
  const data = review.parse(JSON.parse(readFileSync(path, "utf8")));
  const draft = data.game + "/" + data.areaId;
  const id = draft + "/" + data.reviewedAt;
  if (seen.has(id)) continue;
  seen.add(id);
  for (const row of data.rows) {
    const key = row.source + " · " + row.rule;
    const counts = rules.get(key) ?? {
      drafts: new Set<string>(),
      pending: 0,
      clear: 0,
      issue: 0,
      intentional: 0,
      "false-positive": 0,
    };
    const verdict = row.evidence ? row.verdict : "pending";
    counts[verdict]++;
    counts.drafts.add(draft);
    rules.set(key, counts);
    if (verdict !== "pending" && verdict !== "clear")
      console.log(
        draft + " · " + key + " · " + row.subject + " · " + verdict + " · " + row.evidence,
      );
  }
}
console.table(
  Array.from(rules, ([rule, { drafts, ...counts }]) => ({ rule, drafts: drafts.size, ...counts })),
);
