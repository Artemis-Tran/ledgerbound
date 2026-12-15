import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, test } from "vitest";
import { lintFile } from "../src/lint/index.ts";
import { lintProse, type LintOptions } from "../src/lint/lint.ts";
import type { ProjectConfig } from "../src/schemas.ts";
import { parseProse } from "../src/lint/text.ts";
import { edit, FIXTURE, fixtureCopy, IMPORTED_FIXTURE, importedCopy } from "./helpers.ts";

const lint = (text: string, opts: LintOptions = {}) => lintProse(text, 1, "ch.md", opts).findings;
const rules = (text: string, opts?: LintOptions) => lint(text, opts).map((f) => f.rule);
/** A neutral paragraph, so that one rule can be tested alone. */
const FILLER = "The crew boss counted the ropes on the wall twice and wrote the number on the slate by the door.";

describe("words.american", () => {
  const found = (text: string, config?: Partial<ProjectConfig["lint"]>) =>
    lintProse(text, 1, "x.md", { config: config as ProjectConfig["lint"] }).findings.filter((f) => f.rule === "words.american");

  test.each([
    ["He took the lift to the roof.", "error"],
    ["They stood in a queue at the well.", "error"],
    ["The sky went grey.", "error"],
    ["Her colour was bad, and his armour had split.", "error"],
    ["He levelled twice.", "error"],
    ["She realised it at the centre of the town.", "error"],
    ["He moved towards the door.", "warn"],
    ["He went back to his flat.", "warn"],
  ])("reports: %s", (text, severity) => {
    const f = found(text);
    expect(f.length).toBeGreaterThan(0);
    expect(f[0].severity).toBe(severity);
    expect(f[0].message).toContain("use ");
  });

  test.each([
    "He had to lift the crate.",
    "She gave him a lift home.",
    "He noticed the lift of her chin.",
    "The gray armor leveled him at the center.",
    "They waited in line for the elevator toward the roof.",
    "He laid the flat of his hand on it, and his flat voice stopped them.",
    "The smelt ran from the furnace.",
    "She will realize it.",
  ])("leaves American English alone: %s", (text) => {
    expect(found(text)).toEqual([]);
  });

  test("a project in another English turns it off, or removes one pattern", () => {
    expect(found("The grey queue.", { dialect: "any" })).toEqual([]);
    expect(found("The grey queue.", { banned_remove: ["grey"] }).map((f) => f.text.toLowerCase())).toEqual(["queue"]);
  });

  test("lb census --lint takes its places, and the brief tells the writer", () => {
    const dir = fixtureCopy();
    edit(dir, "books/01/chapters/01.md", "Ivo wanted the token", "Ivo stood in the queue. Ivo wanted the token");
    const lb = (...args: string[]) => spawnSync("node", [join(import.meta.dirname, "..", "src", "cli.ts"), ...args], { cwd: dir, encoding: "utf8" });
    expect(JSON.parse(lb("census", "--lint", "words.american", "--book", "1", "--json").stdout).total).toBe(1);
    lb("brief", "1.02");
    expect(readFileSync(join(dir, "runs/briefs/01-02.md"), "utf8")).toContain("American English");
    edit(dir, "project.yaml", "dialect: american", "dialect: any");
    lb("brief", "1.02");
    expect(readFileSync(join(dir, "runs/briefs/01-02.md"), "utf8")).not.toContain("American English");
  });
});

describe("the parser", () => {
  test("keeps a dialogue tag in the same sentence", () => {
    const { sentences } = parseProse('"Go," she said. He went down the ladder.');
    expect(sentences.map((s) => s.text)).toEqual(['"Go," she said.', "He went down the ladder."]);
    expect(sentences[0].dialogue).toBe(true);
  });

  test("skips status windows in code fences and gives real line numbers", () => {
    const { sentences } = parseProse("One line here.\n\n```\n[TITHE]\nLevel 2 → 3\n```\n\nTwo lines here.", 10);
    expect(sentences.map((s) => [s.text, s.line])).toEqual([
      ["One line here.", 10],
      ["Two lines here.", 17],
    ]);
  });
});

describe("the voice samples of the fixture", () => {
  test.each(["dialogue", "action", "quiet"])("%s is clean, also against the other two", (kind) => {
    expect(lintFile(join(FIXTURE, "voice", `${kind}.md`)).findings).toEqual([]);
  });

  test.each(["dialogue", "action", "quiet"])("%s of the imported example is clean", (kind) => {
    expect(lintFile(join(IMPORTED_FIXTURE, "voice", `${kind}.md`)).findings).toEqual([]);
  });

  test("a sample from an imported book is the author's prose: its findings are warnings", () => {
    const staccato = "blew out the lamp.\n\nIt was cold. It was dark. It was late.";
    const planned = fixtureCopy();
    edit(planned, "voice/quiet.md", "blew out the lamp.", staccato);
    expect(lintFile(join(planned, "voice/quiet.md")).findings).toContainEqual(expect.objectContaining({ rule: "rhythm.staccato", severity: "error" }));

    const imported = importedCopy();
    edit(imported, "voice/quiet.md", "blew out the lamp.", staccato);
    const f = lintFile(join(imported, "voice/quiet.md")).findings.find((x) => x.rule === "rhythm.staccato");
    expect(f).toMatchObject({ severity: "warn", message: expect.stringContaining("the author's prose from 1.03") });
  });
});

describe("§4 banned phrases", () => {
  test.each([
    ["The mine was a testament to greed.", "testament-to"],
    ["His jaw tightened.", "jaw-tightened"],
    ["She let out a breath and sat.", "let-out-a-breath"],
    ["The air grew thick with dust.", "air-grew-thick"],
    ["He couldn't help but look.", "couldnt-help-but"],
    ["A shiver ran down his spine as the rope went slack.", "shivers-down-spine"],
    ["The warden smirked at the slate.", "smirk"],
  ])("%s", (text, id) => {
    expect(lint(text)).toContainEqual(expect.objectContaining({ rule: "words.banned", message: expect.stringContaining(id) }));
  });

  test("the project can remove a phrase and add one", () => {
    const text = "She danced across the yard to the well bucket in the morning light.";
    expect(rules(text)).toContain("words.banned");
    expect(rules(text, { config: { banned_add: [], banned_remove: ["dance-metaphor"], body_tells_add: {}, max_em_dash_per_1000: 3, dialect: "american" as const } })).not.toContain("words.banned");
    expect(rules("The reeve said wherefore twice.", { config: { banned_add: ["wherefore"], banned_remove: [], body_tells_add: {}, max_em_dash_per_1000: 3, dialect: "american" as const } })).toContain("words.banned");
  });
});

describe("§4 names", () => {
  test.each([
    ["Elara held the rope.", "elara"],
    ["The warden was Kaelen now.", "kael"],
    ["\"Voss,\" Sabine said.", "voss"],
    ["Hartley's cart was late.", "hartley"],
  ])("%s", (text, id) => {
    expect(lint(text)).toContainEqual(expect.objectContaining({ rule: "names.ai-default", severity: "error", message: expect.stringContaining(id) }));
  });

  test("a name only with its capital letter and as a whole word", () => {
    expect(rules("The debt would vex him. Marcuson and Elaras came up the hill.")).not.toContain("names.ai-default");
  });

  test("the project cannot remove a name", () => {
    const config = { banned_add: [], banned_remove: ["elara", "names.ai-default"], body_tells_add: {}, max_em_dash_per_1000: 3, dialect: "american" as const };
    expect(rules("Elara held the rope.", { config })).toContain("names.ai-default");
  });
});

describe("§4 body tells", () => {
  test("the third nod in a chapter is an error", () => {
    const text = ["He nodded at the crew boss.", FILLER, "She nodded at the ledger.", FILLER, "They nodded at the well."].join("\n\n");
    const f = lint(text).filter((x) => x.rule === "words.body-tells");
    expect(f).toHaveLength(1);
    expect(f[0]).toMatchObject({ line: 9, severity: "error" });
  });
});

describe("§3 rhythm", () => {
  test("three short sentences with the same opening is an error", () => {
    expect(lint("It was cold. It was dark. It was late.")).toContainEqual(expect.objectContaining({ rule: "rhythm.staccato", severity: "error" }));
  });

  test("three short sentences with different openings is a warning (maybe an action beat)", () => {
    expect(lint("Stone cracked. Ivo rolled left. The roof came down.")).toContainEqual(expect.objectContaining({ rule: "rhythm.staccato", severity: "warn" }));
  });

  test("two short sentences are fine", () => {
    expect(rules(`The token was warm. Slates always were. ${FILLER}`)).not.toContain("rhythm.staccato");
  });

  test("short dialogue lines do not count as a staccato run", () => {
    expect(rules('"No." "Why?" "Rope." "Fine."')).not.toContain("rhythm.staccato");
  });

  test("four narration sentences under 10 words in a row is a warning", () => {
    const choppy = "Ivo found the rope by the gate. It was wet. He tied it to the post. Then he went down into the dark.";
    expect(lint(choppy)).toContainEqual(expect.objectContaining({ rule: "rhythm.short-run", severity: "warn", line: 1 }));
    expect(rules(`Ivo found the rope by the gate. It was wet. ${FILLER} Then he went down into the dark.`)).not.toContain("rhythm.short-run");
  });

  test("short dialogue lines do not count as a short run", () => {
    expect(rules('"Go on." "Where?" "Down the shaft." "With what rope?"')).not.toContain("rhythm.short-run");
  });

  test("three sentences that start with the same word", () => {
    const text = "He climbed down the ladder to the second gallery. He counted the rungs as he went past them. He stopped at the flooded seam and listened.";
    expect(lint(text)).toContainEqual(expect.objectContaining({ rule: "rhythm.openings", line: 1 }));
  });

  test("anadiplosis", () => {
    expect(rules("The shaft went down into the dark. Dark water waited at the bottom of it.")).toContain("rhythm.anadiplosis");
  });

  test("em dashes above 3 per 1,000 words", () => {
    const text = `${FILLER} A rope — a long one — and a hook — rusted — lay there.`;
    expect(lint(text)).toContainEqual(expect.objectContaining({ rule: "rhythm.em-dash", severity: "error" }));
    expect(rules(`${FILLER} A rope — a long one.`)).not.toContain("rhythm.em-dash");
  });

  test("a clause chain is a warning, and a list of items is not", () => {
    const chain = "Then they were gone, and the sand was gray and pocked, and the sea came in over it.";
    expect(lint(chain)).toContainEqual(expect.objectContaining({ rule: "rhythm.clause-chains", severity: "warn" }));
    expect(rules("The sand was gray, pocked, and cold, and he left.")).not.toContain("rhythm.clause-chains");
    expect(rules('"He ran, and she ran, and the dog ran," Ivo said.')).not.toContain("rhythm.clause-chains");
  });

  test("five commas in one sentence is a warning", () => {
    expect(rules("He took the rope, the hook, the slate, the lamp, the knife, and the bread from the shelf.")).toContain("rhythm.commas");
    expect(rules("He took the rope, the hook, the slate, and the lamp from the shelf.")).not.toContain("rhythm.commas");
  });

  test("each contrast frame is a warning", () => {
    const text = "It wasn't the rope. It was the hook. He came not for the pay, but for the rank.";
    expect(lint(text).filter((f) => f.rule === "rhythm.contrast")).toHaveLength(2);
    expect(rules('"That\'s not an answer. That\'s a price list."')).toContain("rhythm.contrast");
    expect(rules('"That\'s not a line, that\'s me losing."')).toContain("rhythm.contrast");
    expect(rules('"I asked for a job. You gave me a price list."')).not.toContain("rhythm.contrast");
  });

  test("a third one-line paragraph is a warning, and a third in a row is an error", () => {
    const apart = ["He waited.", FILLER, "The bell rang.", FILLER, "Nobody came."].join("\n\n");
    expect(lint(apart).filter((f) => f.rule === "rhythm.one-line-paragraphs").map((f) => f.severity)).toEqual(["warn"]);
    const together = [FILLER, "He waited.", "The bell rang.", "Nobody came."].join("\n\n");
    expect(lint(together).filter((f) => f.rule === "rhythm.one-line-paragraphs").map((f) => [f.line, f.severity])).toEqual([[7, "error"]]);
  });

  test("a combat line is not a one-line paragraph", () => {
    const text = [FILLER, "[Hook · −34 · Health 101/135]", "[Effect: Numb leg]", "[Rat defeated · Level 1 → 3]", "He waited."].join("\n\n");
    expect(rules(text)).not.toContain("rhythm.one-line-paragraphs");
  });
});

describe("§1 endings and §2 openings", () => {
  test("a reflective last line", () => {
    expect(rules(`${FILLER}\n\nHe knew that nothing would ever be the same.`)).toContain("endings.banned");
  });

  test("a question as the last line", () => {
    expect(rules(`${FILLER}\n\nWhat was the well hiding from him?`)).toContain("endings.question");
  });

  test("a question in dialogue as the last line is allowed", () => {
    expect(rules(`${FILLER}\n\n"Where's the ledger?"`)).not.toContain("endings.question");
  });

  test("a waking-up opening", () => {
    expect(rules(`Ivo woke to the sound of the bell. ${FILLER}`)).toContain("openings.banned");
  });
});

describe("§5 dialogue and §6 hedges", () => {
  test("therapy language only in dialogue", () => {
    expect(rules('"I hear you," she said.')).toContain("dialogue.therapy");
    expect(rules("The rules set boundaries on the claim.")).not.toContain("dialogue.therapy");
  });

  test("tag adverbs and fancy tag verbs", () => {
    expect(rules('"Go," she said softly.')).toContain("dialogue.tags");
    expect(rules('"Go," she hissed.')).toContain("dialogue.tags");
  });

  test("hedges", () => {
    expect(rules("The rope somehow held.")).toContain("emotion.hedges");
  });
});

describe("§5 the shape of the dialogue", () => {
  const turns = (lines: string[]) => lines.map((l) => `"${l}"`).join("\n\n");
  const quips = ["Late again.", "The rope was slow.", "Ropes are not slow.", "This one is.", "Then buy another."];

  test("five short turns in a row are a quip chain; four are not", () => {
    const f = lint(`${FILLER}\n\n${turns(quips)}`);
    expect(f).toContainEqual(expect.objectContaining({ rule: "dialogue.quip-chain", severity: "error", line: 3 }));
    expect(rules(`${FILLER}\n\n${turns(quips.slice(0, 4))}`)).not.toContain("dialogue.quip-chain");
  });

  test("a turn with a beat still counts, but a narration paragraph or a long turn ends the run", () => {
    const beat = quips.map((q, i) => (i === 2 ? `"${q}" She did not look up from the page.` : `"${q}"`)).join("\n\n");
    expect(rules(beat)).toContain("dialogue.quip-chain");
    const split = [...quips.slice(0, 3).map((q) => `"${q}"`), FILLER, ...quips.slice(3).map((q) => `"${q}"`)].join("\n\n");
    expect(rules(split)).not.toContain("dialogue.quip-chain");
    const long = turns([...quips.slice(0, 2), "Ropes are not slow, and you know it, because you were the one who spliced it last week.", ...quips.slice(2)]);
    expect(rules(long)).not.toContain("dialogue.quip-chain");
  });

  test("a short turn with a reaction of 15 words or more in its paragraph ends the run", () => {
    const reaction = "He heard too late who he had said it to, and his breath went high and small in his chest.";
    const paused = quips.map((q, i) => (i === 2 ? `"${q}" ${reaction}` : `"${q}"`)).join("\n\n");
    expect(rules(paused)).not.toContain("dialogue.quip-chain");
    const after = quips.map((q, i) => (i === 4 ? `"${q}" ${reaction}` : `"${q}"`)).join("\n\n");
    expect(rules(after)).toContain("dialogue.quip-chain");
  });

  test("three echo toppers in a file are a warning; two are not", () => {
    const pair = (a: string, b: string) => `"${a}"\n\n"${b}"\n\n${FILLER}`;
    const three = [pair("Brave of you.", "Brave? Stupid."), pair("You owe the well.", "The well owes me."), pair("Count it twice.", "Count it yourself.")];
    expect(lint(three.join("\n\n"))).toContainEqual(expect.objectContaining({ rule: "dialogue.toppers", severity: "warn" }));
    expect(rules(three.slice(0, 2).join("\n\n"))).not.toContain("dialogue.toppers");
  });

  test("a file of mostly short turns gets the turn-length warning", () => {
    const short = Array.from({ length: 20 }, (_, i) => `"Level ${i}, then."\n\n${FILLER}`).join("\n\n");
    expect(lint(short)).toContainEqual(expect.objectContaining({ rule: "dialogue.turn-length", severity: "warn" }));
    const long = Array.from({ length: 20 }, () => `"If the rate drops at copper I am clear of the tithe in four seasons, three with the gallery."\n\n${FILLER}`).join("\n\n");
    expect(rules(long)).not.toContain("dialogue.turn-length");
  });
});

describe("§8 repetition", () => {
  const corpus = [{ file: "books/01/chapters/01.md", body: "The water was black like a closed eye under the lamp.", firstLine: 1 }];

  test("the same simile in another chapter is an error", () => {
    const f = lint("The pit looked like a closed eye in the dark.", { corpus });
    expect(f).toContainEqual(expect.objectContaining({ rule: "repetition.simile", severity: "error", seeAlso: [{ file: "books/01/chapters/01.md", line: 1 }] }));
  });

  test("a distinctive phrase used twice in one chapter is reported at its second use", () => {
    const text = "Sabine ran the capped pen down the names.\n\nLater she ran the capped pen down the names again.";
    const f = lint(text).filter((x) => x.rule === "repetition.phrase");
    expect(f).toHaveLength(1);
    expect(f[0].line).toBe(3);
  });
});

describe("waivers and line ranges", () => {
  test("a rule in the chapter plan's exceptions is waived", () => {
    const f = lint("It was cold. It was dark. It was late.", { waive: ["rhythm.staccato"] }).find((x) => x.rule === "rhythm.staccato");
    expect(f?.waived).toBe(true);
  });

  test("--lines keeps only findings in the range", () => {
    const text = `His jaw tightened.\n\n${FILLER}\n\nHer eyes widened.`;
    expect(lint(text, { lines: [5, 5] }).map((f) => f.line)).toEqual([5]);
  });
});

describe("--before: a revision adds no finding", () => {
  test("a rule with more findings than before the revision is an error", () => {
    const dir = fixtureCopy();
    const chapter = join(dir, "books", "01", "chapters", "01.md");
    const before = join(dir, "before.md");
    writeFileSync(before, readFileSync(chapter, "utf8"));
    expect(lintFile(chapter, { before }).findings).toEqual([]);
    edit(dir, "books/01/chapters/01.md", "when the weight went out of the rope.", "when the weight went out of the rope. It was not the rope, but the hook. It was not fear, but the cold.");
    const f = lintFile(chapter, { before }).findings.filter((x) => x.severity === "error");
    expect(f).toContainEqual(expect.objectContaining({ rule: "rhythm.contrast", message: expect.stringContaining("0 before, 2 now") }));
  });
});

describe("windows: off", () => {
  test("each status window is an error", () => {
    const dir = fixtureCopy();
    edit(dir, "project.yaml", "mode: normal", "mode: normal\nwindows: off");
    const findings = lintFile(join(dir, "voice", "action.md")).findings;
    expect(findings.map((f) => f.rule)).toEqual(["windows.off"]);
    expect(findings[0].severity).toBe("error");
  });
});

describe("length.target", () => {
  const chapter = (dir: string) => join(dir, "books", "01", "chapters", "01.md");
  const length = (dir: string, lines?: [number, number]) => lintFile(chapter(dir), { lines }).findings.filter((f) => f.rule === "length.target");

  test("a chapter near the plan's `words` has no finding", () => {
    expect(length(fixtureCopy())).toEqual([]);
  });

  test("without `words`, the target is chapter_words, and a far chapter is a warning", () => {
    const dir = fixtureCopy();
    edit(dir, "books/01/plan/01.md", "words: 450\n", "");
    const f = length(dir);
    expect(f).toHaveLength(1);
    expect(f[0].severity).toBe("warn");
    expect(f[0].message).toContain("the target is 2500");
  });

  test("a plan exception waives it, and a line range skips it", () => {
    const dir = fixtureCopy();
    edit(dir, "books/01/plan/01.md", "words: 450", "words: 5000\nexceptions: [{ rule: length.target, reason: a test }]");
    expect(length(dir)[0]?.waived).toBe(true);
    expect(length(dir, [1, 1000])).toEqual([]);
  });
});

describe("the voice samples in a chapter's corpus", () => {
  test("a phrase copied from a voice sample is a finding", () => {
    const dir = fixtureCopy();
    edit(dir, "books/01/chapters/01.md", "when the weight went out of the rope.", "when the rope went slack in his hands.");
    const f = lintFile(join(dir, "books", "01", "chapters", "01.md")).findings.filter((x) => x.rule === "repetition.phrase");
    expect(f).toHaveLength(1);
    expect(f[0].message).toContain("copied from a voice sample");
    expect(f[0].seeAlso).toContainEqual(expect.objectContaining({ file: "voice/dialogue.md" }));
  });
});
