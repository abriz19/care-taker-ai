import { SafetyHazard, type ClarificationKey } from "@prisma/client";

import { hasNoSubject, joins, rewordFallenAlarm } from "./alarms";
import { isDenied, readClauses, type Clause, type Span } from "./negation";
import { QUESTIONS } from "./questions";
import {
  SAFETY_RULES,
  type Across,
  type SafetyRule,
  type Unexplained,
} from "./safety-rules";

export interface SafetyHit {
  rule: string;
  hazard: SafetyHazard;
}

/** Phrases that name a hazard word without reporting one. None may take a second hazard with it. */
const HARMLESS = [
  /\bfire(?=[ -]?(?:door|exit|extinguisher|wood|pit|safety|surround|guard|glass)s?\b)/g,
  /\bflood(?=[ -]?lights?\b)/g,
  // Only for water and radiators: a wall or heater that is burning hot is a fire.
  /(?<=(?<!\b(?:behind|above|below|under|near|beside|by|around|next to) (?:(?:the|my|our|a) )?)\b(?:water|tap|taps|shower|bath|radiators?)(?: in (?:the|my|our) \w+(?: room)?)? (?:(?:is|are|gets?|comes out|runs|goes|getting|coming out) )?(?:(?:really|very|always|still) )?)burning(?= hot\b)/g,
  /\b(?:no[ -]smoking|smoke[ -]free|cigarette smoke)\b/g,
  /\b(?:neighbou?rs?|flatmates?|room-?mates?) (?:(?:is|are|keeps?) )?smok(?:es?|ing)(?= (?:on|in|near|outside|cigarettes?|weed)\b)/g,
  // Only as the whole line, so that "the wallpaper came down with half the wall" still counts.
  /^(?:(?:the|my|our|some) )?(?:paint|paintwork|wallpaper|carpet|lino|linoleum|sealant|grout) (?:(?:is|has|had) )?(?:fell|falls|falling|fallen|coming|came|peeling|flaking)(?: (?:off|down|away|loose))?(?: (?:from |off |on |at )?(?:the|my|our) (?:walls?|ceiling|stairs?|floor))?(?: in (?:the|my|our) (?:kitchen|bathroom|bedroom|hall|hallway|living room|lounge))?$/g,
];

/** The words the rules turn on. Look at the dictionary for near misses before adding one. */
const KEY_WORDS =
  "sewage sewer flood flooding flooded ceiling ceilings kitchen bathroom toilet socket sockets switch electric electricity carbon monoxide alarm detector smoke smoking smell smells burning flames sparks sparking water leak leaks leaking dripping pouring gushing overflowing overflowed collapse collapsed collapsing balcony cracks cracked cracking hissing coming boiler cooker headache headaches dizzy outlet plaster stairs beeping buzzing fuse drain pipe everywhere".split(
    " ",
  );
/** Key words themselves, and words that are one letter away from one. */
const RIGHT = new Set([
  ...KEY_WORDS,
  ..."skewer food sell sells small waiter walter waster sparing sparkling dropping dipping stars stirs coiling leek pope soke wafter poring smocking swatch spars".split(
    " ",
  ),
]);

/** One letter missing or too many, two swapped, or a wrong vowel. The first letter is always right. */
function isSlipOf(meant: string, typed: string): boolean {
  if (Math.abs(meant.length - typed.length) > 1) return false;
  let from = 0;
  while (from < typed.length && typed[from] === meant[from]) from += 1;
  let same = 0;
  while (
    same < Math.min(typed.length, meant.length) - from &&
    typed.at(-1 - same) === meant.at(-1 - same)
  ) {
    same += 1;
  }
  const wrong = typed.slice(from, typed.length - same);
  const right = meant.slice(from, meant.length - same);

  if (from === 0) return false;
  // Not a longer ending: "smoker" is not a slip of "smoke".
  if (wrong.length + right.length === 1) return right !== "" || same > 0;
  return (
    /^[aeiou]{2}$/.test(wrong + right) ||
    (wrong.length === 2 && wrong === [...right].reverse().join(""))
  );
}

function correctKeyWord(typed: string): string {
  if (RIGHT.has(typed)) return typed;
  return KEY_WORDS.find((meant) => isSlipOf(meant, typed)) ?? typed;
}

function normalise(text: string): string {
  return (
    text
      // Before NFKC, which would turn an acute accent into a space.
      .replace(/[\u2018\u2019\u201B\u2032\u00B4`]/g, "'")
      .normalize("NFKC")
      .toLowerCase()
      .replace(/\u00AD|\u200B|\u200C|\u200D|\uFEFF/g, "")
      .replace(/[^\S\n]+/g, " ")
      // "C.O. alarm", before the periods end a clause.
      .replace(
        /\bc\.? ?o\.?(?=[ -]?(?:alarm|detector|sensor|monitor|sounder))/g,
        "co",
      )
      // "but" ends a clause, which would cut "can't smell anything but gas" apart.
      .replace(/\b(anything|nothing) but\b/g, "$1 except")
      .replace(/\bfire[ -]?escape\b/g, "stairway")
      .replace(/\bfire[ -]place/g, "fireplace")
      .replace(/\b(?:no[ -]?one|none of (?:us|them))\b/g, "nobody")
      // "Nobody smells it but me" is a report.
      .replace(
        /\b(nobody\b[^.,!?;\n]{0,60}?) but (?=(?:me|us)\b)/g,
        "$1 except ",
      )
      // "Gas. Kitchen. Now": a cry, not the subject of a sentence.
      .replace(
        /(?<=(?:^|[\n.!]) ?)gas(?=[.!]\s?(?:\w+[.!]\s?)?(?:now|help|hurry|emergency)\s?(?:[.!\n]|$))/g,
        "gas leak",
      )
      .replace(/\bfier\b|\bfyre\b/g, "fire")
      .replace(
        /(?<=\b(?:coming|comes|came|come|running|dripping|leaking|pouring) (?:in )?)threw\b/g,
        "through",
      )
      .replace(/\bbrust\b/g, "burst")
      .replace(
        /\b(goes|going|gone|went) of\b(?= (?:again|and|at|in|all|last|this|\w+ times)\b|[.,!\n]|$)/g,
        "$1 off",
      )
  );
}

function blankHarmless(line: string): string {
  return HARMLESS.reduce(
    (result, phrase) => result.replace(phrase, "_"),
    rewordFallenAlarm(line),
  );
}

/** The terms of a match: all of it, or what stands on either side of its gap. */
function spansOf(match: RegExpExecArray): Span[] {
  const end = match.index + match[0].length;
  const gap = match.indices?.groups?.gap;
  return gap
    ? [
        [match.index, gap[0]],
        [gap[1], end],
      ]
    : [[match.index, end]];
}

/** Looks at every start position, so a denied match cannot hide a later one that overlaps it. */
function reports(clause: Clause, pattern: RegExp): boolean {
  pattern.lastIndex = 0;
  for (
    let match = pattern.exec(clause.text);
    match;
    match = pattern.exec(clause.text)
  ) {
    if (!isDenied(clause, spansOf(match))) return true;
    pattern.lastIndex = match.index + 1;
  }
  return false;
}

function mentions(clause: Clause, pattern: RegExp): boolean {
  pattern.lastIndex = 0;
  return pattern.test(clause.text);
}

function reportsAcross(clauses: Clause[], across: Across): boolean {
  const { context, sign, contextCanBeDenied } = across;
  const where = (found: (clause: Clause) => boolean): number[] =>
    clauses.flatMap((clause, index) => (found(clause) ? [index] : []));

  const signs = where((clause) => reports(clause, sign));
  if (signs.length === 0) return false;
  const contexts = where((clause) =>
    contextCanBeDenied ? reports(clause, context) : mentions(clause, context),
  );

  return signs.some((signAt) =>
    contexts.some((contextAt) => joins(clauses, across, signAt, contextAt)),
  );
}

/**
 * "The CO alarm is going mad": nothing says it is upkeep, so it counts. A bare
 * statement that there is one does not, unless what follows goes on about it
 * ("It is doing something odd").
 */
function unexplainedIn(
  clauses: Clause[],
  { thing, routine, activity, statement }: Unexplained,
): boolean {
  return clauses.some((clause, index) => {
    const next = clauses[index + 1];
    const stated =
      statement.test(clause.text) &&
      (!next || mentions(next, routine) || !hasNoSubject(next, activity));
    return (
      !stated &&
      reports(clause, thing) &&
      !mentions(clause, routine) &&
      (!mentions(clause, activity) || reports(clause, activity))
    );
  });
}

function fires(
  { patterns, across = [], unexplained }: SafetyRule,
  clauses: Clause[],
): boolean {
  return (
    patterns.some((pattern) =>
      clauses.some((clause) => reports(clause, pattern)),
    ) ||
    across.some((pair) => reportsAcross(clauses, pair)) ||
    (unexplained !== undefined && unexplainedIn(clauses, unexplained))
  );
}

export function evaluateSafety(text: string): SafetyHit[] {
  const typed = normalise(text);
  // As typed too: a correction may add a danger, never take one away.
  const readings = [
    ...new Set([typed, typed.replace(/[a-z]{4,}/g, correctKeyWord)]),
  ].map((reading) => readClauses(reading, blankHarmless));

  return SAFETY_RULES.filter((rule) =>
    readings.some((clauses) => fires(rule, clauses)),
  ).map(({ id, hazard }) => ({ rule: id, hazard }));
}

/** Ticked hazard boxes are rule hits of their own; they need no text. */
export function reportedHits(hazards: SafetyHazard[]): SafetyHit[] {
  return [...new Set(hazards)].map((hazard) => ({
    rule: `REPORTED_${hazard}`,
    hazard,
  }));
}

export function evaluateAnswer(
  key: ClarificationKey,
  answer: string,
): SafetyHit[] {
  const { kind, hazard } = QUESTIONS[key];
  if (kind === "TEXT") return evaluateSafety(answer);

  const confirmed = answer === "YES" || answer === "NOT_SURE";
  return hazard && confirmed ? [{ rule: `ANSWER_${key}`, hazard }] : [];
}

/** The hazards behind stored rule ids, including ticked boxes and answers. */
export function hazardsOfRules(ruleIds: string[]): SafetyHazard[] {
  const known = new Map<string, SafetyHazard>([
    ...SAFETY_RULES.map(({ id, hazard }) => [id, hazard] as const),
    ...Object.entries(QUESTIONS).flatMap(([key, { hazard }]) =>
      hazard ? [[`ANSWER_${key}`, hazard] as const] : [],
    ),
    ...reportedHits(Object.values(SafetyHazard)).map(
      ({ rule, hazard }) => [rule, hazard] as const,
    ),
  ]);
  return ruleIds.flatMap((id) => known.get(id) ?? []);
}
