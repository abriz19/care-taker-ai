/**
 * The only place that silences a match. A match is silent only when its line is
 * recognised as a plain denial ("there is no smell of gas in the hall"). Any
 * word this file does not know means the match counts: not understanding a
 * sentence raises the alarm. Add a word here only if it cannot turn a denial
 * into a report.
 */

interface Word {
  text: string;
  start: number;
}

interface Line {
  start: number;
  end: number;
  words: Word[];
  takenBack: boolean;
}

export interface Clause {
  /** Line breaks read as spaces, so a report split over two lines still matches. */
  text: string;
  sentence: number;
  /** A denial never reaches across a line break. */
  lines: Line[];
}

/** Start and end of one matched term in the text of a clause. */
export type Span = [start: number, end: number];

const SENTENCE_END = /[.!?;]/;
const CLAUSE_END = /[,:]|\bbut\b|\bhowever\b/;
/** "_" marks a blanked phrase and counts as an unknown word. */
const WORD = /[\p{L}\p{N}'_]+/gu;

const NEGATOR =
  /^(?:no|not|never|without|neither|nobody|nothing|cannot|cant|wont|isnt|arent|dont|doesnt|didnt|wasnt|werent|havent|hasnt|hadnt|[a-z]*n't)$/;

const vocabulary = (words: string) => new Set(words.split(" "));

/** A negator that can stand between subject and verb: "the pipe did not burst". */
const VERBAL_NEGATOR =
  /^(?:not|never|cannot|cant|wont|isnt|arent|dont|doesnt|didnt|wasnt|werent|havent|hasnt|hadnt|[a-z]*n't)$/;

/** All that may stand between the negator and what it denies. */
export const SCOPE_WORDS = vocabulary(
  [
    "is are am was were be been being has have had do does did can could will would",
    "see sees seen saw seeing smell smells smelled smelling smelt notice noticed noticing feel feels felt feeling hear heard",
    "sign signs of a an any or nor actual visible anymore either",
  ].join(" "),
);

/** In that place only as part of a list, as in "no smoke or sparks". Elsewhere "no light sparks in the socket" is a report. */
export const LISTED_NOUNS = vocabulary(
  "gas smoke fire flame flames spark sparks leak leaks flooding sewage crack cracks cracking headache headaches dizziness nausea ill sick dizzy unwell",
);

/** What the rest of the line may consist of, besides the words above and the negators. */
export const LINE_WORDS = vocabulary(
  [
    "i i'm i've we we've we're you he she they it it's there there's here me us them my our your his her their",
    "the and in on at from to near around by inside outside behind under",
    "leaking sparking flood floods flooded water burning collapse collapsed shock shocks exposed electric problem problems issue issues",
    "co co2 carbon monoxide dioxide alarm alarms detector detectors sensor sensors monitor monitors",
    "wire wires wiring cable cables socket sockets outlet outlets plug plugs switch switches light lights pipe pipes ceiling ceilings wall walls floor roof",
    "kitchen bathroom bedroom room rooms hall hallway lounge living flat apartment house home building basement cellar attic loft garage garden yard stairs stairwell landing balcony railing railings toilet shower bath sink cupboard cooker oven hob boiler",
  ].join(" "),
);

/** "Oh no", "help no" and "no no" are cries, and so is "no" before a new sentence: "no I smell gas". */
const CRY_BEFORE_NO = vocabulary("oh help god omg please no");
const CRY_AFTER_NO = vocabulary(
  "no oh help i we you he she they it there the a an my our this that",
);

/** "Is there not", "can't you": a question to someone, not a denial. */
const ASKING = vocabulary(
  "is are am was were do does did can could will would has have had isn't isnt aren't arent don't dont doesn't doesnt didn't didnt can't cant wasn't wasnt weren't werent haven't havent hasn't hasnt won't wont couldn't couldnt wouldn't wouldnt",
);
const ASKED = vocabulary(
  "there it we you they he she i that this these those the my our your his her their anyone anybody someone",
);
const OPENERS = vocabulary(
  "and so or but why how surely oh hey please also now",
);

/** The next line says it after all: "there is one now", "only in the hall", "it's coming from the kitchen". */
const TAKES_BACK = new RegExp(
  [
    String.raw`\b(?:now|tonight|one|though|although|except|unless|until|there(?: is| are|'s)(?! no\b| not\b))\b`,
    // Not "only a blocked sink", which names what it is instead.
    String.raw`\bonly\b(?! (?:a|an) (?!little\b|bit\b|slight\b|faint\b|small\b|tiny\b|whiff\b))`,
    String.raw`\bit(?:'s|s| is| was| comes| came)? (?:coming|in|on|at|from|by|near|under|behind|upstairs|downstairs|outside|inside|around|everywhere|all over)\b`,
    // "An" before these words is a mistyped "and", not the article.
    String.raw`\b(?:can|could|does|do|did|is|are|am|was|were|has|have)(?=$| and\b| an (?:no|nobody|now|there|my|the|we)\b)`,
  ].join("|"),
);

export function readClauses(
  text: string,
  blank: (line: string) => string,
): Clause[] {
  const parts = text.split(SENTENCE_END).flatMap((sentence, number) =>
    sentence.split(CLAUSE_END).map((part) => ({
      sentence: number,
      lines: part
        .split("\n")
        .map((line) => blank(line.trim()))
        .filter(Boolean),
    })),
  );
  const allLines = parts.flatMap(({ lines }) => lines);
  let read = 0;

  return parts
    .filter(({ lines }) => lines.length > 0)
    .map(({ sentence, lines }) => {
      let start = 0;
      return {
        sentence,
        text: lines.join(" "),
        lines: lines.map((line) => {
          read += 1;
          const from = start;
          start += line.length + 1;
          return {
            start: from,
            end: from + line.length,
            words: [...line.matchAll(WORD)].map((word) => ({
              text: word[0],
              start: from + word.index,
            })),
            takenBack: TAKES_BACK.test(allLines[read] ?? ""),
          };
        }),
      };
    });
}

function isQuestion(words: Word[], index: number): boolean {
  // "Nobody at home is there not a smell of gas", run together.
  if (
    /^(?:there|it|we)$/.test(words[index - 1]?.text ?? "") &&
    ASKING.has(words[index - 2]?.text ?? "")
  ) {
    return true;
  }
  // Back to the start of the line or to an "and". A question starts close by.
  let start = index;
  while (start > 0 && words[start - 1]?.text !== "and") {
    if (index - start > 10) return false;
    start -= 1;
  }
  while (OPENERS.has(words[start]?.text ?? "")) start += 1;
  if (!ASKING.has(words[start]?.text ?? "")) return false;
  // The negator is either that first word ("can't you") or follows a short subject
  // ("can it not"). Further on it belongs to a statement: "had it checked and no".
  return (
    ASKED.has(words[start + 1]?.text ?? "") &&
    (index === start || (index > start + 1 && index <= start + 5))
  );
}

function negates(words: Word[], index: number): boolean {
  const word = words[index]?.text ?? "";
  if (!NEGATOR.test(word) || isQuestion(words, index)) return false;
  if (word !== "no") return true;

  return (
    !CRY_BEFORE_NO.has(words[index - 1]?.text ?? "") &&
    !CRY_AFTER_NO.has(words[index + 1]?.text ?? "")
  );
}

/** "No more smoke" denies it. "Never seen more smoke" reports it. */
function isNoMore(word: string, previous: string | undefined): boolean {
  return word === "more" && (previous === "no" || previous === "any");
}

function isLineWord(words: Word[], index: number): boolean {
  const word = words[index]?.text ?? "";
  const previous = words[index - 1]?.text;

  return (
    SCOPE_WORDS.has(word) ||
    LISTED_NOUNS.has(word) ||
    LINE_WORDS.has(word) ||
    NEGATOR.test(word) ||
    isNoMore(word, previous) ||
    (word === "all" && previous === "at") ||
    (word === "anything" && previous === "or")
  );
}

function isScopeWord(words: Word[], index: number): boolean {
  const word = words[index]?.text ?? "";
  if (SCOPE_WORDS.has(word) || NEGATOR.test(word)) return true;
  if (isNoMore(word, words[index - 1]?.text)) return true;
  // "No water and sparks": "and" ends the denial unless another negator follows.
  if (word === "and") return negates(words, index + 1);

  const next = words[index + 1]?.text;
  return (
    LISTED_NOUNS.has(word) &&
    (next === "or" ||
      next === "nor" ||
      (next === "and" && negates(words, index + 2)))
  );
}

export function isDenied(clause: Clause, spans: Span[]): boolean {
  const first = spans[0];
  const last = spans.at(-1);
  if (!first || !last) return false;

  const line = clause.lines.find(
    ({ start, end }) => first[0] >= start && last[1] <= end,
  );
  if (!line || line.takenBack) return false;

  // "No smell of gas since the man came": what follows "since" only dates the denial.
  const since = line.words.findIndex(
    ({ text, start }) => text === "since" && start >= last[1],
  );
  const words = since < 0 ? line.words : line.words.slice(0, since);
  const matched = ({ start }: Word) =>
    spans.some(([from, to]) => start >= from && start < to);

  // Before the match, or between its terms. "Gas and no smell" denies only the smell.
  const negator = words.findLastIndex(
    (word, index) =>
      !matched(word) &&
      negates(words, index) &&
      (word.start < first[0] ||
        (word.start < last[0] && VERBAL_NEGATOR.test(word.text))),
  );
  if (negator < 0) return false;

  return words.every((word, index) => {
    if (matched(word)) return true;
    const denies = index > negator && word.start < last[0];
    return denies ? isScopeWord(words, index) : isLineWord(words, index);
  });
}
