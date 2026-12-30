/**
 * What alarms are called, what counts as one doing something, and how that is
 * joined to the alarm it is about. safety-rules.ts builds its alarm rules from
 * these; evaluate-safety.ts applies them.
 */
import type { Clause } from "./negation";
import type { Across } from "./safety-rules";

export const CARBON_MONOXIDE = String.raw`carbon[ -]?mon\w{0,3}x\w{0,4}`;
export const DEVICE = "(?:alarm|detector|sensor|monitor|sounder)s?";
/** What else people call the carbon monoxide alarm: "the carbon thing", "the monoxide warning". */
const CO_DEVICE_WORD =
  "(?:alarm|detector|sensor|monitor|sounder|warning|meter|thing|box|unit|device|machine)s?";
// People often say CO2 or carbon dioxide for the carbon monoxide alarm.
const CO_DEVICE = `(?:${CARBON_MONOXIDE}|(?<!carbon[ -]?)monoxide|carbon[ -]?dioxide|carbon|co(?:[ -]?2)?)[ -]?${CO_DEVICE_WORD}`;
export const SMOKE_DEVICE = `(?:smoke|fire|heat)[ -]?${DEVICE}`;
/** "The detector in the hall": taken for a smoke detector unless it is named as another kind. */
export const BARE_DETECTOR = String.raw`(?<!\b(?:motion|leak|water|metal|gas|co|co ?2|carbon|monoxide|dioxide)[ -])detectors?`;
/** An alarm nobody named may be the smoke alarm. Named kinds are another report or have their own rule. */
export const UNNAMED_ALARM = String.raw`(?<!\b(?:car'?s?|van|vehicle|burglar|intruder|security|door|fridge|freezer|clock|smoke|fire|heat|gas|co|co ?2|carbon|monoxide|dioxide)[ -])alarms?(?![ -]?clock| (?:on|in|of) (?:(?:the|my|our) )?(?:car|van|door|fridge)\b)`;

const OTHER_THING =
  "washing machine|washer|(?:tumble )?dryer|dishwasher|tap|toilet|cistern|shower|bath|sink|fridge|freezer|oven|cooker|hob|microwave|kettle|boiler|heating|heater|radiator|fan|extractor|phone|doorbell|buzzer|intercom|tv|television|radio|computer|timer|pump|gutter|pipe|tank|dog|baby|neighbou?rs?";
/** "... and the washing machine keeps going": it says what else is doing it. Not "the detector by the boiler is going off". */
const NOT_OTHER = String.raw`(?<!(?:^|\b(?:and|while|but|also|because|that) )(?:(?:the|my|our|a) )?(?:[a-z]+ )?(?:${OTHER_THING}) (?:(?:is|are|keeps?|has|have|just|now|started|starts|still|also|been|was) ){0,3})`;
/** What "won't stop" says of plumbing. */
const PLUMBING = "running|dripping|flushing|filling|leaking";
const NOT_STOPPING_PLUMBING = String.raw`(?! (?:${PLUMBING})\b| (?:the|my|our) (?:${OTHER_THING}|water|leak)\b)`;
/** "Can't turn off the radiator" is about the radiator. */
const NOT_ANOTHER_OFF = String.raw`(?! (?:the|my|our|this|that) (?!(?:[a-z']+ ){0,3}(?:alarm|detector|sensor|noise|beeping|ringing|siren|sound|thing|racket|din)\b)[a-z]+)`;

/**
 * Words that say an alarm is active. The lookbehinds are not negation: an alarm
 * that "does not sound when tested" is broken, which is another report.
 */
export const SOUNDING = [
  String.raw`(?<!\b(?:does not|doesn't|doesnt) )(?:go(?:es|ing)? off|gone off|went off)`,
  String.raw`(?<!\b(?:does not|doesn't|doesnt|will not|won't|wont) )(?:sound(?:s|ed|ing)?|ring(?:s|ing)?(?! (?:me|us)\b)|rang)`,
  String.raw`shriek\w*|trigger\w*|activat\w*|blar\w*|scream\w*|screech\w*|wail\w*`,
].join("|");
/** Plain words for an alarm that is active. A low battery "chirps every minute", so that stays out. */
export const WILD = [
  String.raw`(?:go(?:es|ing)?|gone|went) (?:mad|crazy|nuts|bonkers|berserk|mental|wild)`,
  String.raw`mak(?:es?|ing) (?:(?:a|an|this|such a|some) )?(?:(?!chirp|beep)\w+ )?(?:noise|racket|din)(?!.{0,15}\bevery\b)`,
  String.raw`(?:has|have)(?:n't|nt| not) stopped${NOT_STOPPING_PLUMBING}(?!.{0,15}\b(?:chirp\w*|every)\b)`,
  String.raw`still going(?! (?:to|strong)\b)|kick(?:s|ed|ing) off`,
].join("|");
const UNSTOPPABLE = [
  String.raw`(?:won't|wont|will not|would not|wouldn't|does not|doesn't|doesnt) (?:stop${NOT_STOPPING_PLUMBING}|shut up|(?:turn|switch) off${NOT_ANOTHER_OFF})`,
  String.raw`(?:cannot|can't|cant|could not|couldn't) (?:stop${NOT_STOPPING_PLUMBING}|(?:turn|switch) off${NOT_ANOTHER_OFF}|silence)`,
  String.raw`not stopping|keeps going(?! (?:out|to)\b)`,
].join("|");
/** Unlike a low battery, which beeps or chirps quietly now and then. */
const LOUD_BEEPING = String.raw`(?:beep(?:s|ing)? (?:(?:really|very|so) )?loud\w*|loud(?:ly)? beeping)(?!.{0,15}\bevery\b)`;
export const CLEAR_ACTIVITY = String.raw`${NOT_OTHER}(?:${SOUNDING}|${UNSTOPPABLE}|${WILD}|keeps beeping(?!.{0,15}\bevery\b))`;
export const UNNAMED_ACTIVITY = String.raw`${NOT_OTHER}(?:${SOUNDING}|${WILD}|${LOUD_BEEPING}|(?:${UNSTOPPABLE})(?!.{0,15}\b(?:chirp\w*|every)\b))`;
export const ALARM_ACTIVE = String.raw`${CLEAR_ACTIVITY}|${NOT_OTHER}(?:loud\w*|non[ -]?stop|constant\w*|continuous\w*)`;
/** A gas or carbon monoxide alarm that does anything at all counts. */
export const ANY_ACTIVITY = String.raw`${ALARM_ACTIVE}|${NOT_OTHER}(?:(?<!\b(?:does not|doesn't|doesnt|will not|won't|wont) )beep\w*|peep\w*|chirp\w*|alert\w*|flash\w*|blink\w*|alarm(?:ed|ing)|red light|(?:shows?|showing|says?|reads?|reading) \d+|ppm)`;

/** An alarm named by its label too: "the alarm by the boiler says CO". */
export const NAMED_CO = String.raw`${CO_DEVICE}|${DEVICE}(?: [\w']+){0,4}? (?:says|labelled|marked|reads|for) (?:co2?|${CARBON_MONOXIDE})`;
/** Upkeep or absence, as opposed to an alarm doing something. */
export const UPKEEP = String.raw`batter(?:y|ies)|fit(?:s|ted|ting)?|install\w*|replac\w*|test(?:s|ed|ing)?|expir\w*|missing|check(?:s|ed|ing)?|servic\w*|certificate|due(?! to\b)|broken|faulty|dusty|out of date|(?:(?:can|could|would) (?:someone|somebody|anyone|you) (?:please )?|please )look at|where(?: is|'s)|(?:we|i) need|there(?: is|'s| are) no|(?:not|isn't|isnt) on|(?:not|isn't|isnt|doesn't|doesnt|stopped) work(?:s|ing)?|(?:can|could|may) (?:we|i) (?:have|get) (?:(?:a|an|another) )?(?:new )?(?=${CO_DEVICE})`;
/** "Downstairs", "in the hall", "on the landing ceiling". The article keeps "on in the hall" out. */
const PLACE = String.raw`(?: (?:upstairs|downstairs|outside|overhead)| (?:in|on|by|near|at|above|below|beside|outside|inside|under|next to) (?:the|my|our|this|a|each|every) (?:[a-z']+ ){0,2}?(?:hall(?:way)?|corridor|landing|kitchen|bedroom|bathroom|lounge|(?:living )?room|office|stairs|stairwell|porch|basement|cellar|attic|ceiling|wall|door|window|bed|corner|boiler|cooker|oven|heater|fridge|fireplace|cupboard|flat|house|apartment|loft|garage))`;
/** The whole clause says only that there is one, or where it is, or asks whether there is. */
export const CO_STATEMENT = new RegExp(
  String.raw`^(?:(?:and|also|so) )*(?:(?:(?:is|are) there|(?:do|does|did) (?:we|i|you|(?:the|this|my|our) \w+) (?:have|need)) (?:(?:a|an|any) )?(?:${CO_DEVICE})(?:${PLACE})*|(?:there(?: is|'s| are)|(?:we|i) have(?: got)?|(?:we|i)'ve got) (?:(?:a|an|one|two|the) )?(?:${CO_DEVICE})(?:${PLACE})*|(?:(?:the|a|our|my) )?(?:${CO_DEVICE}) (?:is|are)(?:${PLACE})+)$`,
);

/** These mean something only with the alarm as their subject: "the heating came on" does not. */
export const CAME_ON = String.raw`(?:came|comes|coming) (?:back )?on|(?:has|have|'s)(?: (?:just|now|also|suddenly))* come (?:back )?on|restarted|gone again|started(?=(?: up)? (?:again|on its own|by itself)\b)|(?:won't|wont|will not) be quiet`;
/** "Still doing it" after "I changed the battery". */
export const STILL_AT_IT = "still doing it|doing (?:it|the same)";
/** Not "is on the landing ceiling", which says where it is. */
const IS_ON = String.raw`(?:is|'s|been)(?: (?:still|now|also|back))* on(?! (?:the|a|an|my|our|top|its)\b)`;
/** Bare "started": of "it" it may be the leak in the sentence before. */
const STARTED = String.raw`started(?! (?:to\b|[a-z]+ing\b))`;
/**
 * What may stand between the subject and those words; "not" lands here, where a
 * denial is read. Each word must match in one way only: two ways doubles the work
 * with every repeat, and a tenant's text could stall the server.
 */
const BETWEEN = String.raw`(?<gap>(?: ?(?:'s|\b(?:is|has|have|had|was|just|suddenly|then|now|randomly|also|keeps?|still|again|not|never|all of a sudden))\b)* ?)`;

/**
 * The words said of the device itself ("the alarm came on"), of "it", or at the
 * very start of a clause that names no subject ("Started again").
 */
export function saidOfIt(device: string, activity: string): RegExp {
  return new RegExp(
    String.raw`(?:\b(?:${device})(?:${PLACE})*|\b(?:it|(?:new|other) one)\b|^(?:(?:and|also|then|now|so) )*)${BETWEEN}(?:${activity})\b`,
    "dg",
  );
}

/** "Is on" and bare "started" count only right after the device or its place. */
export function saidOfDevice(device: string): RegExp {
  return new RegExp(
    String.raw`\b(?:${device})(?:${PLACE})*${BETWEEN}(?:${IS_ON}|${STARTED})\b`,
    "dg",
  );
}

/**
 * "The smoke alarm is hanging off the ceiling" is upkeep, not a collapsing
 * ceiling. Only as the whole line, and the alarm's name stays, so that what it
 * does in the next sentence still counts.
 */
const FALLEN_ALARM =
  /^((?:(?:the|my|our|a) )?(?:(?:hall|hallway|kitchen|landing|bedroom) )?(?:(?:smoke|fire|heat|co|co2|carbon (?:mon|di)oxide)[ -]?)?(?:alarm|detector|sensor)) (?:(?:is|has) )?(?:hanging|coming|come|came|fallen|fell) (?:off|loose|down|away)(?: (?:of |from )?the (?:ceiling|wall))?(?: in the (?:hall|hallway|kitchen|landing|bedroom))?(?: and needs? (?:putting|screwing|sticking|fixing|reattaching)(?: (?:back|up|back up|back on))?)?$/;

/** "To fit" is named upkeep, so a fallen CO alarm stays a job for the caretaker. */
export function rewordFallenAlarm(line: string): string {
  return line.replace(FALLEN_ALARM, "$1 to fit");
}

/** A clause that goes straight to what is happening: "it won't stop", "still beeping". */
const NO_SUBJECT =
  /^(?:it\b|its\b|it's\b|this\b(?! (?:morning|afternoon|evening|week|month))|been\b|keeps?\b|kept\b|still\b|they(?:'re|'ve)?\b|which\b|that's\b|have been\b|is\b|has\b|was\b|starts?\b|started\b|the (?:(?:damn|bloody|stupid) )?(?:thing|beeping|ringing|noise|sound|siren|racket|din)\b|the (?:red )?light on it\b|the red light\b|(?:the )?(?:new |other )?one\b|(?:[a-z]+ ){0,3}?(?:can|could|keeps?) hear(?:ing)? (?:it|that)\b|(?:i|we) hear(?:ing)? it\b|(?:i|we) (?:can't|cant|cannot|can not|couldn't|could not)\b)/;
/** Words that may come before the subject, or before the activity when there is none. */
const LEAD_IN =
  /^(?:(?:and|also|now|then|just|so|oh|help|please|yes|well|again|constantly|continuously|repeatedly|randomly|suddenly|really|very|loudly|non[ -]?stop|loud and|today|tonight|yesterday|last night|at night|since \w+|this (?:morning|afternoon|evening|week)|all (?:day|night|morning|evening)) )*/;

export function hasNoSubject({ text }: Clause, sign: RegExp): boolean {
  const lead = LEAD_IN.exec(text)?.[0].length ?? 0;
  if (NO_SUBJECT.test(text.slice(lead))) return true;
  // Or it starts with the activity itself: "Beeping."
  sign.lastIndex = lead;
  return sign.exec(text)?.index === lead;
}

/** Whether the sign in one clause belongs to the context in another. */
export function joins(
  clauses: Clause[],
  { sign, within }: Across,
  signAt: number,
  contextAt: number,
): boolean {
  const signClause = clauses[signAt];
  if (!signClause) return false;

  const sameSentence = signClause.sentence === clauses[contextAt]?.sentence;
  const beside = Math.abs(signAt - contextAt) === 1;

  switch (within) {
    case "text":
      return true;
    case "nearby":
      return signAt >= contextAt && signAt - contextAt <= 2;
    // "neighbours" and "sentence" leave a single clause to the patterns.
    case "neighbours":
      return beside;
    case "sentence":
      return signAt !== contextAt && sameSentence;
    case "alarm":
    case "alarm-apart":
      if (signAt === contextAt) return within === "alarm";
      // Another subject's activity never counts, even within one sentence. The
      // clause just before counts too: "It is beeping. It's the gas alarm."
      return (
        (sameSentence || signAt > contextAt || beside) &&
        hasNoSubject(signClause, sign)
      );
  }
}
