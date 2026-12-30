import type { SafetyHazard } from "@prisma/client";

import {
  ALARM_ACTIVE,
  ANY_ACTIVITY,
  BARE_DETECTOR,
  CAME_ON,
  CARBON_MONOXIDE,
  CLEAR_ACTIVITY,
  CO_STATEMENT,
  DEVICE,
  NAMED_CO,
  saidOfDevice,
  saidOfIt,
  SMOKE_DEVICE,
  SOUNDING,
  STILL_AT_IT,
  UNNAMED_ACTIVITY,
  UNNAMED_ALARM,
  UPKEEP,
  WILD,
} from "./alarms";

/**
 * One entry per rule. To add one, give it an id, a hazard and `patterns` that say
 * what the hazard looks like in normalised lower-case text; negation is not a
 * pattern's job (see negation.ts). Use `words` for a phrase, `near` for two terms
 * in one clause, `across` for two terms that may be reported separately, and add
 * phrases that fire and stay quiet to safety-examples.spec.ts.
 */
export interface SafetyRule {
  id: string;
  hazard: SafetyHazard;
  /** Found within one clause. A line break does not end it. */
  patterns: RegExp[];
  across?: Across[];
  unexplained?: Unexplained;
}

/**
 * A thing whose mere mention is a warning: it counts unless its clause says
 * something `routine` about it, denies every `activity` it names, or is a plain
 * `statement` that it exists.
 */
export interface Unexplained {
  thing: RegExp;
  routine: RegExp;
  activity: RegExp;
  statement: RegExp;
}

/** Two terms in different clauses, or too far apart for a pattern. */
export interface Across {
  /** What makes the sign a hazard: the device, the smell, the heater. */
  context: RegExp;
  /** Denying this silences the rule. */
  sign: RegExp;
  /**
   * "alarm" joins an alarm to what it does: in one clause, or in another clause
   * later in the text (or nearby) that names no subject of its own, as in
   * "Still beeping". "alarm-apart" leaves a single clause to the
   * patterns, which can tell that "no alarm is going off".
   *
   * "nearby" is a danger told in two parts, as in "The gas pipe. I think it has a
   * hole": the sign is in the same clause or at most two later. It has to point
   * back (IT, "bits of it"), or two harmless reports would join up.
   */
  within:
    "neighbours" | "nearby" | "sentence" | "text" | "alarm" | "alarm-apart";
  /** For "I can't smell gas. The drain smells.", where denying the context counts too. */
  contextCanBeDenied?: boolean;
}

/** A subject that takes up what was said before. */
const IT = "it|its|it's|they|they're|that|this|which";
/** A word in between that is not a denial, which negation.ts has to see. */
const FILLER = String.raw`(?:(?!(?:no|not|never|nothing|nobody|without|cannot|[a-z]*n't)\b)[\w']+ )`;
const CANNOT = "(?:can't|cant|cannot|can not|couldn't|unable to)";
const WONT = "(?:won't|wont|will not|would not|does not|doesn't|doesnt)";
const DET =
  "(?:(?:the|my|our|your|their|his|her|a|an|one of the|all the|all|some|two) )?";
/** "In the hall", "next to the stairs". */
const PLACE = String.raw`(?: (?:in|on|to|of|at|from|above|over|outside|under|by|behind|between|around|next to) ${DET}(?:[\w']+ )?[\w']+)`;
/** Not what hangs on it, stands by it or is made for it: "on the wall". */
const AS_SUBJECT = String.raw`(?<!\b(?:on|at|to|for|by|against|from|off|(?<!\bone )of|behind|near|under|around|in|into|over|above|below|beside) ${DET}(?:\w+ )?)`;
/** What may stand between a part of the building and what it does; any other noun would be the subject instead. */
const SMALL_WORDS = [
  "is|are|was|were|has|have|had|been|be|will|could|might|just|now|really|very|quite|so|also|all",
  "always|only|start(?:s|ed)?|began|to|a (?:bit|little)|slightly|suddenly|nearly|almost|still",
  "keeps?|gets?|getting|got|feels?|looks?|seems?|completely|badly|half|partly|going|about|it|it's",
  "\\w+ and",
].join("|");

/** Any of the alternatives as whole words. */
function words(source: string, notFollowedBy?: string): RegExp {
  const ahead = notFollowedBy ? `(?!${notFollowedBy})` : "";
  return new RegExp(String.raw`\b(?:${source})\b${ahead}`, "dg");
}

/** `first`, then `second` at most `reach` characters later. Lazy and bounded, so long input stays fast. */
function ordered(first: string, second: string, reach: number): RegExp {
  return new RegExp(
    String.raw`\b(?:${first})\b(?<gap>.{0,${reach}}?)\b(?:${second})\b`,
    "dg",
  );
}

/** `part` as the subject, with or without its place: "the stairs to the cellar", then `what` is said of it. */
function saidOf(part: string, what: string): RegExp {
  return new RegExp(
    String.raw`${AS_SUBJECT}\b(?:${part})(?<gap>${PLACE}{0,2} (?:(?:${SMALL_WORDS}) )*?)(?:${what})\b`,
    "dg",
  );
}

/** The part a clause is about, for "it" in the next one: "the railing on the stairs", "I leaned on the railing", "a crack in the wall". */
function named(part: string): RegExp {
  return words(
    String.raw`(?:${AS_SUBJECT}(?:${part})(?=${PLACE}?(?:$| (?:is|are|was|were|got|looks?|feels?|has a (?:\w+ )?(?:crack|gap|bulge|hole))\b))|(?:leaned|leant|stood|stepped|pulled|held) (?:on|onto|against|at) ${DET}(?:\w+ )?(?:${part})|(?:cracks?|bulge|gap|hole) (?:in|on|over|between) ${DET}(?:\w+ )?(?:${part}))`,
  );
}

/** Two terms in either order. */
function near(a: string, b: string, reach: number): RegExp[] {
  return [ordered(a, b, reach), ordered(b, a, reach)];
}

const SMELL = String.raw`smel\w*|smeel\w*|odou?rs?|stink\w*|stank|stunk|stench|reek\w*|whiff|scent|fumes|pong(?:s|ing)?`;
const GAS = String.raw`gass?|gassy|gasy|gaz|propane|butane|methane|lpg|(?:rotten|bad|off|like)[ -]?eggs?|eggy|sulph?ur\w*|mercaptan`;
const GAS_FUEL = "gass?|gaz|propane|butane|lpg";
/** What "like gas" goes on to say when it is not about a smell or a leak. */
const GAS_THING =
  "stove|cooker|oven|hob|range|heater|heating|boiler|furnace|fire|meter|bill|appliance|supply|pipe|central|connection|water|check|safety|certificate|inspection|service|engineer|man|company|supplier|board|fitter";

/** The alarm as context and what is said of it, for words that need it as their subject. */
function ownActivity(device: string, activity: string): Across[] {
  return [saidOfIt(device, activity), saidOfDevice(device)].map((sign) => ({
    context: words(device),
    sign,
    within: "alarm",
  }));
}

function alarm(
  device: string,
  activity: string,
  within: Across["within"],
): Across {
  return { context: words(device), sign: words(activity), within };
}

const WET = String.raw`puddles?|rained (?:on|in)|leak\w*|leek\w*|drip\w*|flood\w*|wet|soaked|damp|pouring|gushing|spraying|(?:coming|comes|came) (?:in )?through`;
/** Water that is somewhere it should not be, not "no hot water" or "water heater". */
const WATER = String.raw`(?<!\bno (?:hot|cold|running) )water(?![ -]?(?:heater|pressure|bill|supply|meter|pump|boiler|tank))`;
/** Whose ceiling: "their", "the neighbour's", "downstairs'". */
const OWNER = String.raw`(?:[\w']+'? ){0,3}?`;
/** A loose TV or phone cable carries no mains current. */
const CABLE = String.raw`(?<!\b(?:tv|television|internet|ethernet|broadband|phone|antenna|aerial) )[ck]ab(?:le|el)s?`;
function electricsWith(electric: string): string {
  return String.raw`outlets?|sockets?|${electric}|fuses?|fuse ?box|breakers?|wir(?:e|es|ing)|light[ -]?(?:fixtures?|fittings?|switch(?:es)?|bulbs?)|ceiling lights?|lamps?|power (?:strip|point)s?|plugs?(?![ -]?hole)|consumer unit|extension (?:cord|lead|cable)s?|meter (?:cupboard|box)|plugged in`;
}
const ELECTRICS = electricsWith(String.raw`electric(?!ian)\w*`);
/** "Electric water heater" next to "water" is an appliance, not water on electrics. */
const ELECTRICS_BESIDE_WATER = electricsWith(
  String.raw`electric(?!ian)\w*(?! (?:water|shower|boiler))`,
);

const OUTLETS = [
  "outlets?|(?:wall|power) (?:plates?|points?)|point in the wall|(?:bulb|lamp) holders?",
  "light fittings?|adapt[eo]rs?|switchboard|fuse board",
  "electric(?:ity)? (?:box|cabinet|cupboard|meter)|junction box|meter cupboard|sockets?|breakers?",
  "breaker (?:box|panel)|fu[sz]es?|fuse ?box|plugs?(?![ -]?hole)|(?:light[ -]?)?switch(?:es)?",
  "power (?:strip|point|board)s?|extension (?:cord|lead)s?|consumer unit|electrical panel|meter box",
  "wir(?:e|es|ing)|cables?",
].join("|");
const NOISY = String.raw`hiss\w*|spit(?:s|ting)|fizz\w*|buzz\w*|crackl\w*|sizzl\w*`;
const OVERHEATING = [
  String.raw`${NOISY}|hum(?:s|ming)?|boiling(?! water)|glow\w*|flashed|discolou?r\w*`,
  String.raw`hot(?![ -]?(?:water|tap|tub|weather))|warm(?![ -]?water)|heat(?:s|ing)? up|overheat\w*|melt\w*`,
  String.raw`burn(?:s|t|ed|ing)?|smok\w*(?![ -]?(?:alarm|detector|sensor))|pop(?:s|ped|ping)?|scorch\w*`,
  "black(?:ened|ening)|(?:gone|going|turned|turning|went) (?:black|brown)|(?:black|brown) marks?",
].join("|");

const STRUCTURE = String.raw`ceilings?|walls?|roof|floor(?:ing)?|floor ?boards?|rafters?|balcon(?:y|ies)|stairs?|staircase|stairway|steps?|deck|railings?|beams?|joists?|lintel|pillars?|columns?|support posts?|chimney|porch|brickwork|masonry|foundations?`;
const GIVING_WAY = [
  String.raw`collaps\w*|cav(?:e|es|ed|ing) in`,
  "(?:fell|falls?|fallen|falling)(?: (?:in|down|off|through|apart|away))?|giv(?:e|es|en|ing) way",
  String.raw`gave way|giv(?:es|en|ing) in|gave in|toppl\w*|slipp(?:ed|ing) (?:off|down|out)|rust\w* through`,
  "(?:about|going|wants?) to (?:fall|drop|go over)|sunk",
  "(?:has|have|is|are) sunken(?! (?:bath|spot|light))|sank|break(?:s|ing) (?:away|off)",
  String.raw`(?:broke|broken) away|(?:hang(?:s|ing)|dangling) (?:off|loose|by)|sagg?\w*|buckl\w*`,
  "(?:coming|come|comes|came) (?:(?:crashing|tumbling|right|straight) )?(?:loose|down|away|apart|off)",
  "(?:pull(?:s|ed|ing)|mov(?:ed|ing)) (?:away|loose)|(?:has|have) pulled (?:out|off)",
  String.raw`leaning(?! against)|crumbl\w*|bulg\w*|bowing|unstable|sinking|detach\w*`,
  "cracking (?:is |are )?(?:getting|growing)|(?:blew|blown|torn|ripped) off|dropping|drooping",
  String.raw`(?<!\b(?:temperature|temp|pressure|i|we|he|she|they) (?:(?:has|have|had|is|just) )?)dropped(?! (?:a|an|my|our|something|some)\b(?! (?:few|couple|bit|little|fraction)\b))`,
].join("|");

const PERSON =
  "(?:i|he|she|we|they|everyone|everybody|husband|wife|partner|son|daughter|mum|mom|mother|dad|father|grandma|grandad|baby|child|kids|children|flatmate|tenant|neighbou?r)";
const SYMPTOM = [
  "heads? (?:(?:is|are|really|always|all|starts?|started) )*(?:hurts?|hurting|to hurt|aches?|aching|pounds|pounding|sore)",
  String.raw`sore heads?|woozy|groggy|${PERSON} ${FILLER}{0,3}?${WONT} wake up`,
  String.raw`(?<!\b(?:real|total|complete) )head ?aches?|dizz\w*|naus\w*|drows\w*|light[ -]?headed\w*|fainted`,
  String.raw`fainting|feel(?:s|ing)? faint|pass(?:ed|ing) out|vomit\w*|throwing up|threw up|${PERSON} throws? up`,
  "mak(?:es?|ing) (?:me|us|him|her|them) (?:sick(?! of| and tired)|ill|dizzy)",
  String.raw`(?:feel\w*|felt|getting|got) (?:(?!not\b)\w+ ){0,2}?(?:sick(?! of| and tired)|ill|sleepy|confused|unwell)`,
  String.raw`feel\w* ${FILLER}{0,2}?floppy|${PERSON} (?:is|are|was|were) (?:(?:very|all|so) )?sleepy`,
  String.raw`unconscious|unresponsive|${PERSON} (?:(?:has|have|had|just|suddenly) )*collapsed`,
].join("|");
const FUEL_BURNER =
  "heaters?|heating|boiler|geyser|furnace|stove|cooker|oven|hob|generator|exhaust|chimney|fireplace|wood burner|gas";
const HOUSEHOLD = String.raw`everyone|everybody|we all|all (?:\w+ )?of us|both of us|me and my \w+|both kids|whole (?:family|household)|the (?:kids|children)`;

/** What a small leak does before it is a flood. */
const WORSE = [
  "(?:turned|grown|developed|changed) into",
  "(?:is|has become|became) (?:now )?(?:a )?(?:(?:big|proper|huge) (?:one|leak)|stream|jet|flood)",
  "(?:much|a lot|lot) worse|given way|gave way|opened up|let go|burst|shot off",
  "so much(?! (?:noise|time))|(?:getting|gets|got) (?:bigger|stronger|faster)|more and more",
].join("|");
const TOUCHED = String.raw`touch\w*|taps?|shower|sink|switch\w*|appliance|washing machine|washer|dishwasher|fridge|stove|cooker|oven|metal|radiator|lamp|kettle|toaster|sockets?|plugs?`;
const BIT_ME =
  "(?:bit|bites|buzzed|stung|stings|kicked|hit) (?:me|us|him|her)|it (?:bites|stings)";
const HOT_SURFACE = String.raw`(?:very|really|extremely|burning|boiling|too|so|red|brown and) hot(?! (?:in|during|water|and cold|here))|(?:hot|warm) to (?:the )?touch`;
const FLAMMABLE =
  "pan|oil|fat|grease|curtains?|blinds?|sofa|bedding|duvet|towels?|rug|candles?|toaster|microwave";
const CAUGHT =
  "caught(?! (?:in|between|up|by|on(?! (?:(?:the|a) )?(?:gas )?(?:hob|cooker|stove|candle|ring|flame|heater)))\\b)|(?:went|gone|goes) up(?= in\\b|$)|flared up|set (?:light|alight)";
const BROKEN = String.raw`broke|broken|breaking|snap(?:s|ped)?|split|crack(?:s|ed)?|smashed|shattered|burst\w*|gone|missing|bent|rott\w*|rusted|hole`;

const RUNS = String.raw`(?:com(?:e|es|ing|ming)|came|go(?:es|ing)?|run(?:s|ning)?|ran|pour(?:s|ed|ing)?|gush\w*|stream(?:s|ed|ing)|rush\w*|cascad\w*|spray\w*|squirt\w*|shoot(?:s|ing)|flow(?:s|ed|ing)?|spill\w*|spread\w*|seep\w*|ooz\w*|drip\w*|leak\w*|pump(?:s|ing)|ris(?:es|ing)|bubbl\w*|well(?:s|ing))`;
const INDOORS = String.raw`(?:walls?|ceilings?|roof|lights?|lamp|floor\w*|carpets?|stairs?|staircase|stairwell|doors?|hall\w*|corridor|landing|\w*room|kitchen|flat|apartment|house|building|basement|cellar|garage|cupboards?|lift)(?! (?:windows?|taps?|sink|drain|radiator)\b)`;
/** "Down the stairs", "all over my bedroom floor", "out from under the cupboards". */
const INTO_ROOMS = String.raw`(?:(?:out|in|up|right|straight|back|all) )*(?:down|into|over|across|through|under|behind|between|out of|from|onto)(?: (?:under|behind|above|below|between))? ${DET}(?:[\w']+ )?(?!walls?\b)${INDOORS}`;
/** Named before "of water", or as what a room has turned into. */
const LOTS = String.raw`(?:lots?|loads|tons|masses|litres?|liters?|gallons?|buckets?|pools?|(?:large|huge|massive|big) (?:amounts?|quantit(?:y|ies))) of|so much|too much|(?<!\b(?:how|not|isn't|n't) )(?:much|many)`;
const BODY_OF_WATER = String.raw`(?:waterfall|niagara(?: falls)?|river|lake|pond|swimming pool|pool|stream|fountain|sea|swamp|jet|rain|aquarium)`;

const DRAIN = String.raw`toilets?|loos?|lavator(?:y|ies)|drains?|sewers?|manhole|gull(?:y|ey)|plug ?hole|shower(?! curtain)|bath(?:tub)?(?! taps?)|sink|basin`;
/** Not from a tap or a radiator: that is rust. */
const FOUL_WATER = [
  String.raw`(?<!\b(?:taps?|radiators?)\b.{0,40})(?:dirty|brown|black|smelly|stinky|stinking|foul|filthy|disgusting|grey|toilet|waste|poop?|shit) ?(?:(?:dirty|brown|black|smelly|stinky|stinking|grey) )?(?:water(?! ?(?:pipe|hose))|liquid|stuff|sludge|gunk|muck|mess|puddle|lumps|slime|soup)(?!.{0,50}\b(?:taps?|radiators?|boiler|hose)\b)`,
  "something (?:brown|black|disgusting|smelly)|sludge|filth",
].join("|");

const TOILET = "toilet|loo|lavatory|wc|bowl";
const BRIM = [
  String.raw`(?:full|filled|up|risen|rises|level|nearly|almost) (?:right )?(?:up )?to (?:the )?(?:very )?(?:top|brim|rim|edge|seat)\b`,
  "brimming|(?:filled|full) right up|so full",
  String.raw`(?:nearly|almost|just|about to|going to) (?:overflow\w*|spill\w*|run\w* over)`,
  String.raw`level ${FILLER}{0,2}?(?:ris\w*|climb\w*|goes up)|right (?:at|to) the (?:top|brim|rim|edge)|(?:top|brim|rim|edge) and (?:still )?rising`,
  "will (?:overflow|spill)",
].join("|");

/** What people stand on or hold on to. */
const FOOTING = String.raw`(?:balcon(?:y|ies)|railings?|(?:hand|guard|stair|balcony) ?rails?|bann?isters?|balustrade|stairs?|staircase|stairway|steps?|treads?|landing|floor ?boards?|beams?|joists?|pillars?|columns?|support posts?|scaffold\w*)`;
/** What can come down on somebody. */
const OVERHEAD = String.raw`(?:gutter\w*|(?:drain|down) ?pipe|fascia|shutters?|awning|canopy|satellite dish|aerial|shop sign|facade(?: panel)?|cladding|render(?:ing)?|plaster(?:work|board)?|slates?|(?:roof(?:ing)?|ceiling) (?:tiles?|boards?)|bricks?|stones?|concrete|masonry|scaffold\w*|windows?(?: frame)?|panes?|(?:sheet of )?glass(?: panels?)?|skylight|wall (?:cabinet|cupboard|unit)s?)`;
/** Heavy, and no danger until it leaves its place. */
const FITTED =
  "boiler|radiator|water heater|geyser|(?:front|entrance|garage) door|tree|branch(?:es)?";
const COMING_OFF = [
  String.raw`f[ae]ll\w*|slid(?:e|es|ing)?|slipped|drop(?:ped|ping)?`,
  "(?:com(?:e|es|ing)|came|broke(?:n)?|breaking|ripped|torn|blew|blown) (?:(?:right|crashing|tumbling|straight|nearly) )?(?:down|off|away|loose|out of)",
  String.raw`hang(?:s|ing)?|dangl\w*|swing(?:s|ing)|lean(?:s|ing)`,
  "(?:held|holding) (?:only )?(?:on )?(?:by|on)|smashed|shattered|sticking out|landed",
].join("|");
const MOVING = String.raw`(?:mov(?:es|ed|ing)|(?:move|shak(?:e|es|ing)) when|shaky|shift(?:s|ed|ing)|sway\w*|tilt\w*|slid(?:es|ing)|wobbl\w*|swing(?:s|ing)|swung|bend(?:s|ing)|tip(?:s|ping)|push(?:es|ed|ing) (?:out|in)\w*|gives? (?:when|under)|(?:a )?dips?|drops? when|lopsided|not straight)`;

export const SAFETY_RULES: SafetyRule[] = [
  {
    id: "GAS_SMELL",
    hazard: "GAS_LEAK",
    patterns: [
      ...near(SMELL, GAS, 80),
      ordered(
        `(?:nasty|strong|sharp|terrible|horrible|awful|bad|funny|odd|strange|weird|rotten|chemical) (?:\\w+ )?(?:${SMELL})`,
        `(?:by|near|at|behind|around|under|from) ${DET}(?:hob|cooker|stove|boiler|meter)`,
        30,
      ),
      words(
        String.raw`(?<!\b(?:would|i'd|we'd) )like (?:natural )?(?:gas|propane)`,
        ` (?:${GAS_THING})`,
      ),
      words(
        String.raw`(?:there(?: is|'s)|probably|maybe|possibly|perhaps|i think(?: it'?s| it is)?|might be|could be) (?:(?:the|a) )?gas(?! leak)|gas everywhere`,
        ` (?:${GAS_THING})`,
      ),
    ],
    across: [
      {
        context: words(SMELL),
        // Not "the gas stove": that names a thing, not gas in the air.
        sign: words(GAS, `[ -]?(?:${GAS_THING})`),
        within: "neighbours",
        contextCanBeDenied: true,
      },
      // "The pilot light went out. It smells in here."
      {
        context: words(
          String.raw`pilot(?: lights?)?|burners?|knobs?|ring|no flame|(?<!no )(?:whistl|hiss)\w*|gas (?:pipe|line|hose|main|valve|tap|bottle|cylinder)s?|meter|(?:cooker|hob|stove) (?:pipe|hose)`,
        ),
        sign: words(
          String.raw`(?:${IT}|there|and|place|room|kitchen|house|flat) ${FILLER}{0,3}?(?:${SMELL})|^(?:${SMELL})|smell (?:it|something)|from the smell`,
        ),
        within: "nearby",
      },
    ],
  },
  {
    id: "GAS_ESCAPE",
    hazard: "GAS_LEAK",
    patterns: [
      ...near(
        String.raw`leak\w*|leek\w*|hiss\w*|escap\w*|ruptur\w*|seep\w*`,
        GAS_FUEL,
        20,
      ),
      ...near(
        "gas (?:pipe|line|hose|main|valve|tap|bottle|cylinder)s?|(?:pipe|hose)s? (?:of|to|from|into|behind|by|at|on|for) (?:the|my|our) (?:gas )?(?:meter|cooker|hob|stove|oven|boiler|fire|heater|supply|appliance)|(?:cooker|hob|stove) (?:pipe|hose)",
        [
          String.raw`hole|leak\w*|(?:come|came|fell|fallen|pulled) (?:off|out)|loose|stuck|open`,
          String.raw`${WONT} (?:close|shut|turn)|broken|broke|damaged|burst\w*|crack(?:ed|s)?|split|cut|punctured`,
          "pierced|snapped|severed|nicked|hit|struck|knocked|drilled|hissing|disconnected",
        ].join("|"),
        30,
      ),
      ordered(
        "burners?|rings?|knobs?|hob|cooker|stove|oven|gas",
        "without (?:(?:a|any) )?(?:flame|being lit|lighting)|unlit|stuck open",
        60,
      ),
      ordered("stove|hob|cooker|propane", String.raw`leak\w*`, 25),
      words(
        "gas (?:keeps?|(?:is )?still) coming|(?:lets?|letting) (?:the )?gas out|(?:hear|hearing|notic\\w*|sense|breath\\w*) (?:the )?gas",
        ` (?:(?:back )?on|${GAS_THING})`,
      ),
      words(
        "gas (?:(?:is|was|keeps?|has been|still|just) )*(?:flowing|escaping|hissing|(?:coming|pouring|blowing|rushing|spilling|seeping|spewing) (?:out|from|into|through))",
      ),
      words("gas in the air|(?:definitely|certainly) gas", ` (?:${GAS_THING})`),
      words(
        String.raw`left (?:the )?gas (?:(?:stove|cooker|hob|oven) )?on|gas (?:(?:stove|cooker|hob|oven) )?(?:(?:was|is|has been) )?left on|(?:${CANNOT}|won't|forgot to) (?:turn|shut|switch) (?:off (?:the )?gas|(?:the )?gas off)`,
      ),
    ],
    across: [
      alarm(`gas[ -]?${DEVICE}`, ANY_ACTIVITY, "alarm"),
      ...ownActivity(`gas[ -]?${DEVICE}`, `${CAME_ON}|${STILL_AT_IT}`),
      {
        context: words("gas|cooker|hob|stove|oven|meter"),
        sign: words(
          String.raw`(?:${IT}|something|hear a|heard a) ${FILLER}{0,3}?(?:hiss\w*|whistl\w*|leak\w*|blowing|has a (?:hole|crack)|cracked)`,
        ),
        within: "nearby",
      },
    ],
  },
  {
    id: "CO_PRESENT",
    hazard: "CARBON_MONOXIDE",
    patterns: [
      words(`${CARBON_MONOXIDE}|(?<!carbon[ -]?)monoxide`, `[ -]?${DEVICE}`),
      // How a flame looks that burns badly, and what it leaves.
      ...near(
        "flames?|pilot(?: light)?|burners?",
        String.raw`yellow\w*|orange`,
        40,
      ),
      ...near(
        String.raw`soot\w*|black (?:stuff|dust|powder|stains?)`,
        "boiler|flames?|flue|heater|gas[ -](?:fire|cooker)",
        50,
      ),
      ...near(
        "flue",
        String.raw`${BROKEN}|block\w*|disconnected|loose|leak\w*|detached|f[ae]ll\w*|(?:com(?:e|ing)|came) (?:off|away|apart)`,
        30,
      ),
      ...near(
        "exhaust(?! (?:fan|hood|vent))",
        `boiler|furnace|heater|generator|${SMELL}`,
        30,
      ),
      words(String.raw`co (?:leak\w*|poison\w*)`),
      words("exhaust fumes|flue gas(?:es)?"),
      ...near(
        "boiler|furnace|heater|generator|engine|flue|chimney|exhaust",
        "fumes",
        40,
      ),
    ],
    across: [
      {
        context: words("flames?|pilot(?: light)?|burners?"),
        sign: words(`(?:${IT}|now) ${FILLER}{0,3}?(?:yellow|orange)`),
        within: "nearby",
      },
      {
        context: words("boiler|furnace|heater|generator|engine"),
        sign: words("(?:the|its) fumes"),
        within: "nearby",
      },
    ],
  },
  {
    id: "CO_ALARM",
    hazard: "CARBON_MONOXIDE",
    patterns: [],
    unexplained: {
      thing: words(NAMED_CO),
      routine: words(UPKEEP),
      activity: words(ANY_ACTIVITY),
      statement: CO_STATEMENT,
    },
    across: [
      alarm(NAMED_CO, ANY_ACTIVITY, "alarm"),
      ...ownActivity(NAMED_CO, `${CAME_ON}|${STILL_AT_IT}`),
    ],
  },
  {
    id: "CO_SYMPTOMS",
    hazard: "CARBON_MONOXIDE",
    patterns: [],
    across: [
      {
        context: words(
          `${FUEL_BURNER}|${HOUSEHOLD}|${NAMED_CO}|${CARBON_MONOXIDE}`,
        ),
        sign: words(SYMPTOM),
        within: "text",
      },
      {
        context: words("head ?aches?"),
        sign: words(String.raw`dizz\w*|naus\w*|vomit\w*`),
        within: "text",
      },
      // While something burns, less is enough: "we are tired when the boiler runs".
      {
        context: words(
          String.raw`(?:${FUEL_BURNER}|fire) (?:(?:is|was|goes|comes|came|has been|were) (?:on|running|lit|burning)|runs|running|kicks in|on (?:all|over)\w*)|(?:yellow|orange) flame|flame (?:is|has turned|turned) (?:yellow|orange)`,
        ),
        sign: words(
          String.raw`sick(?! (?:of|and tired|leave))|sleepy|unwell|(?:feel\w*|felt|get|getting) ${FILLER}{0,2}?tired(?! of)`,
        ),
        within: "text",
      },
      // Better in the open air: it is the flat.
      {
        context: words(SYMPTOM),
        sign: words(
          [
            "(?:when|once|if|as soon as|after|until) (?:i|we|they|he|she) (?:go|goes|went|are|am|is|get|gets|leave|leaves|open|opened) (?:outside|out|away|the (?:house|flat|windows?))",
            "fresh air|(?:away|gone|better|fine) (?:at work|outside)",
            "(?:at work|outside) .{0,20}?(?:away|gone|better|fine)",
          ].join("|"),
        ),
        within: "nearby",
      },
    ],
  },
  {
    id: "FIRE_OR_SMOKE",
    hazard: "FIRE",
    patterns: [
      words(
        [
          String.raw`(?<!\bgas[ -]|\bon )fires?(?! up\b)|on fire|flames?|ablaze|blaze|smok(?:e|es|ed|ing|y|ey)`,
          String.raw`smou?lder\w*|burning|(?:is|are|started to|starts? to) burn|embers|singed`,
          String.raw`burn(?:t|ed|s)? (?:marks?|through|into|(?:a|the) (?:\w+ )?(?:hole|mark|patch))|scorch\w*|charred`,
          String.raw`alight|(?<!\b(?:pipes?|bulb|main) (?:(?:has|have) )?)(?:exploded|explodes|explosion)`,
        ].join("|"),
        `[ -]?${DEVICE}`,
      ),
      ...near(
        "walls?|ceiling|wallpaper|floor|batter(?:y|ies)",
        HOT_SURFACE,
        40,
      ),
      // "The pan caught", not "the curtain caught in the window".
      words(
        `(?:${FLAMMABLE}) (?:(?:has|have|just|nearly|almost) )*(?:${CAUGHT})`,
      ),
      // A gas fire is an appliance, until something says it has got away.
      ...near(
        "gas[ -]fires?",
        String.raw`help|emergency|spreading|out of control|caught|catch(?:es|ing)|evacuat\w*|fire brigade|bang(?:s|ed|ing)?|pop(?:s|ped|ping)?|soot\w*|blacken(?:ed|ing)`,
        30,
      ),
    ],
    across: [
      {
        context: words(`${FLAMMABLE}|dryer|charger|batter(?:y|ies)|e-?bike`),
        sign: words(
          `(?:${IT}) ${FILLER}{0,2}?(?:${CAUGHT}|glow\\w*|melt\\w*|red hot)`,
        ),
        within: "nearby",
      },
      // "Help, gas fire!": a cry, as opposed to "can you help, ...".
      {
        context: words("gas[ -]fires?"),
        sign: /^help$/dg,
        within: "neighbours",
      },
      {
        context: words("gas[ -]fires?"),
        sign: words(
          "hurry|quick(?:ly)?(?! (?:question|one|query|note))|urgent(?:ly)?|(?:call(?:ed|ing)?|ring(?:ing)?|rang|dial\\w*) (?:the )?(?:999|112|911)",
        ),
        within: "text",
      },
    ],
  },
  {
    id: "BURNT_SMELL",
    hazard: "FIRE",
    patterns: near(
      SMELL,
      String.raw`burn(?:t|ed|ing)?|smok\w*|melt\w*|scorch\w*|(?:out|the|lit|struck) match(?:es)?`,
      30,
    ),
    across: [
      {
        context: words(SMELL),
        sign: words(String.raw`burnt|burning|melt\w*|scorch\w*`),
        within: "neighbours",
        contextCanBeDenied: true,
      },
    ],
  },
  {
    id: "SMOKE_ALARM_ACTIVE",
    hazard: "FIRE",
    patterns: [
      ...near(`${SMOKE_DEVICE}|${BARE_DETECTOR}`, ALARM_ACTIVE, 30),
      ...near(UNNAMED_ALARM, UNNAMED_ACTIVITY, 60),
    ],
    across: [
      // Far apart, only clear activity counts: a low battery beeps and chirps.
      alarm(`${SMOKE_DEVICE}|${BARE_DETECTOR}`, CLEAR_ACTIVITY, "alarm"),
      // "The alarm in the hall. It's going off."
      {
        context: words(UNNAMED_ALARM),
        sign: words(String.raw`${SOUNDING}|${WILD}|it ${WONT} stop`),
        within: "alarm-apart",
      },
      ...ownActivity(
        `${SMOKE_DEVICE}|${BARE_DETECTOR}|${UNNAMED_ALARM}`,
        CAME_ON,
      ),
    ],
  },
  {
    id: "SPARKS",
    hazard: "ELECTRICAL",
    patterns: [words("spark(?:s|ed|ing|y)?|arcing|arced", "[ -]?plugs?")],
  },
  {
    id: "ELECTRIC_SHOCK",
    hazard: "ELECTRICAL",
    patterns: [
      words(
        [
          String.raw`electric(?:al)? shocks?|electrocut\w*`,
          String.raw`(?:got|get|gets|getting|had|have|has|felt|feel|feels|gave me|gives me|gives you) (?:(?:a|an) )?(?:\w+ )?shock(?:ed|s)?`,
          "shock(?:s|ed|ing) (?:me|us|him|her|them|you)|zap(?:s|ped|ping)?",
          String.raw`(?:tap|sink|shower|appliance|radiator|metal)(?: (?:in|on|of) (?:the|my|our) \w+)? (?:(?:is|are) )?(?:live|electric(?! (?:shower|heater|cooker)\b)|electrified)`,
          String.raw`(?:give|gives|gave|get|gets|getting|got) ${FILLER}{0,4}?shocks?`,
          String.raw`(?:feel|feels|felt) ${FILLER}{0,2}?(?:current|electricity)|got electricity (?:through|in|up)`,
          "got a belt (?:off|from)",
        ].join("|"),
      ),
      ...near("numb", String.raw`touch\w*`, 40),
      ...near(
        String.raw`shock(?:s|ed|ing)?|tingl\w*|jolt\w*|prickl\w*|tickl\w*|${BIT_ME}`,
        TOUCHED,
        40,
      ),
    ],
    across: [
      {
        context: words(`${TOUCHED}|${OUTLETS}`),
        sign: words(String.raw`tingl\w*|jolt\w*|${BIT_ME}`),
        within: "nearby",
      },
    ],
  },
  {
    id: "EXPOSED_WIRES",
    hazard: "ELECTRICAL",
    patterns: [
      ...near(
        "exposed|bare|naked|live|frayed|loose|chewed|damaged|broken|dangling|hang(?:s|ing)?|showing|protruding|(?:sticking|coming|poking) out",
        String.raw`wir(?:e|es|ing)|${CABLE}|electrics`,
        20,
      ),
      ...near(
        String.raw`naked|uncovered|open|ripped|torn|(?<!\bpower )cut(?! off)|severed|snapped|split|melted|(?:come|came|fallen|fell|pulled|ripped) (?:down|out|loose|off)|lying (?:in|on) the (?:path|street|pavement|ground|grass|garden)`,
        String.raw`wir(?:e|es|ing)|${CABLE}|power lines?`,
        60,
      ),
      ...near(
        "sockets?|outlets?|switch|fuse ?box|junction box|consumer unit",
        "(?:covers?|lid|front) (?:(?:is|has|was) )?(?:gone|off|missing(?! an?\\b)|broken|(?:fallen|come|came|fell|broken) off)|(?:without|no) (?:a )?(?:cover|lid|front)|(?:out of|off|from) the wall",
        25,
      ),
    ],
  },
  {
    id: "OUTLET_OVERHEATING",
    hazard: "ELECTRICAL",
    patterns: near(OUTLETS, `${OVERHEATING}|${SMELL}`, 30),
    across: [
      // "The socket looks odd. It smells of plastic."
      {
        context: words(`${OUTLETS}|lights?|lamps?`),
        sign: words(
          String.raw`(?:${IT}) ${FILLER}{0,3}?(?:${NOISY}|(?:so|too|very|really|burning) hot|goes hot|boiling|smok\w*|melt\w*|burn(?:s|t|ed|ing)|spark\w*|(?:${SMELL}) ${FILLER}{0,2}?(?:plastic|rubber|fish\w*))`,
        ),
        within: "nearby",
      },
    ],
  },
  {
    id: "ELECTRICAL_BANG",
    hazard: "ELECTRICAL",
    patterns: near(
      "flash(?:ed|es)?|bang(?:ed)?",
      "meter (?:cupboard|box)|fuse ?box|consumer unit|fuses?|breakers?|sockets?|electric(?:s|al)?",
      40,
    ),
  },
  {
    id: "WATER_NEAR_ELECTRICS",
    hazard: "ELECTRICAL",
    patterns: [
      ...near(WET, `${ELECTRICS}|lights?`, 60),
      ...near(WATER, ELECTRICS_BESIDE_WATER, 60),
      ...near(
        `rain(?:water)? (?:is )?(?:${RUNS}|gets|getting|blowing)`,
        ELECTRICS,
        60,
      ),
      // A bare "light" only counts when the water is in or coming out of it.
      ordered(
        "water",
        String.raw`(?:through|in|inside|into|out of|along|down|over|onto|from) (?:(?:the|a|my|our) )?(?:\w+ )?(?:lights?|lamps?)`,
        30,
      ),
      ordered(
        `lights?|${ELECTRICS}`,
        "(?:water|rain) in (?:it|them)|(?:full of|filled with) (?:water|rain)",
        20,
      ),
    ],
    across: [
      // "The bath overflowed. It is dripping onto the sockets."
      {
        context: words(`${WET}|${WATER}|overflow\\w*|rain\\w*`),
        sign: words(
          String.raw`(?:${IT}|water|right|straight|down|${RUNS})\b.{0,30}?\b(?:over|onto|on to|on|into|in|near|next to|beside|behind|above|towards?|to|through|along|around|reach\w*) ${DET}(?:\w+ ){0,2}?(?:${ELECTRICS_BESIDE_WATER})`,
        ),
        within: "nearby",
      },
      {
        context: words(`${OUTLETS}|lights?|lamps?`),
        sign: words("(?:water|rain) (?:\\w+ )?in(?:to|side)? (?:it|them)"),
        within: "nearby",
      },
      // "Water drips from the ceiling. The light flickers since."
      {
        context: words(
          String.raw`(?:${WET}|water|rain\w*)\b.{0,40}?\b(?:ceiling|roof|walls?|upstairs|above)|(?:ceiling|roof|walls?)\b.{0,20}?\b(?:${WET})|when(?:ever)? it rains|flood\w*`,
        ),
        sign: words(
          String.raw`(?:lights?|lamps?|electric(?!ian)\w*|power|fuses?|breakers?)\b.{0,20}?\b(?:flicker\w*|trip(?:s|ped|ping)?|(?:went|gone|goes|going|keeps?) (?:off|out)|buzz\w*|crackl\w*)`,
        ),
        within: "nearby",
      },
    ],
  },
  {
    id: "MAJOR_FLOODING",
    hazard: "FLOODING",
    patterns: [
      words(
        String.raw`flood(?:s|ed|ing)?|inundat\w*|submerged|swamped|torrent|deluge|water (?:(?:is|keeps|level is) )?(?:everywhere|all over|rising)|(?:bulging|sagging) with water|(?:swimming|awash) (?:in|with) water`,
      ),
      words(
        "under ?water",
        "[ -]?(?:heater|tank|pipe|meter|boiler|cylinder|pressure|supply|line|softener|pump|dispenser|filter|valve)",
      ),
      words(
        String.raw`(?:inch(?:es)?|cms?|centimet(?:re|er)s?|met(?:re|er)s?|feet|foot|ft) (?:of )?(?:(?:standing|dirty|rain) )?water|\d ?(?:"|'') ?(?:of )?water|\d+ ?(?:inch(?:es)?|cm|feet|foot|ft) deep`,
      ),
      words(
        String.raw`(?:ankle|knee|waist)[ -](?:deep|high)|(?:water|it)(?:'s| is)? (?:up to|at|above) (?:(?:my|our|the) )?(?:ankles?|knees?|waist)`,
      ),
      words(
        String.raw`(?:basement|cellar|room|kitchen|bathroom|bedroom|flat|apartment|house|home|hall(?:way)?|garage|floor) (?:(?:is|are|was|has|have) )?(?:(?:been|completely|all|now) )?(?:full of|fill(?:s|ed|ing)(?: up)? with|covered (?:in|with)) water`,
      ),
      ...near(
        "water heater|tank|cistern|cylinder|boiler|radiator|washing machine|washer|dishwasher",
        "(?:emptied|drained) (?:(?:itself|all) )?(?:over|onto|into)|(?:emptied|drained) all",
        40,
      ),
      // By its amount, or by what the room has turned into.
      ordered(
        `(?:${LOTS}) water`,
        `${RUNS}|(?:in|on|from|out of|behind|under|across|over) ${DET}(?:\\w+ )?${INDOORS}`,
        15,
      ),
      words(
        [
          String.raw`(?:(?:like|into|become)(?: the)?(?: (?:a|an|one))?|(?<=\w )(?<!\bthere )(?:is|are)(?: now)? (?:a|an|one)) (?:(?:big|proper|small) )?${BODY_OF_WATER}`,
          String.raw`${BODY_OF_WATER} (?:${RUNS} )?(?:in|inside|down|through|over) ${DET}(?:\w+ )?${INDOORS}`,
          String.raw`rain(?:s|ing|ed)? (?:in|into|inside|through) ${DET}(?:\w+ )?${INDOORS}|need a boat`,
        ].join("|"),
      ),
      // By what it does to things and people.
      words(
        [
          String.raw`squelch\w*|squish\w*|sopping|soaked (?:carpets?|floors?)|drenched|sodden|awash`,
          String.raw`(?:swim|wade|wading|paddl\w*|standing|stepped) (?:in|through)(?:to)? (?:the )?water`,
          String.raw`swim in ${DET}${INDOORS}`,
          String.raw`(?:carpets?|ceiling|walls?|plaster|floor|bed|mattress|sofa|socks|slippers|everything|flat|house|hall\w*|kitchen|\w*room) (?:(?:is|was|are|were|got|completely|totally|all|already|now) )*(?:soaked|swimming|soaking)(?! in (?:a|one)\b)`,
          String.raw`everything (?:\w+ )?(?:is|was|got) (?:\w+ )?(?:wet|soaking)`,
          "(?:in|into) a (?:steady|constant|proper) stream",
          String.raw`(?:whole|entire|all the|all my) (?:\w+ ){1,2}(?:is |are )?wet`,
        ].join("|"),
      ),
      ordered(
        String.raw`shoes|slippers|socks|feet|toys|furniture|floor|carpet|everything`,
        String.raw`float\w*|swimming|splash`,
        30,
      ),
      ...near(
        String.raw`buckets?|bowls?|towels?|pots?|mop\w*|bail\w*|empt(?:ied|ying)`,
        String.raw`faster than|not enough|no use|does not help|(?:are|is|all) full|full again|used (?:up )?all|keeps? coming|does not (?:slow|stop)`,
        60,
      ),
      // By how high it stands, or where it has got to.
      ordered(
        WATER,
        [
          String.raw`\d+ ?(?:cm|mm|inch(?:es)?|feet|ft)`,
          String.raw`(?:up to|reached) (?:the|my|our) (?:\w+ ){0,2}?(?:steps?|stairs?|skirting\w*|doors?|sockets?|windows?|fridge|seat|bed)`,
          String.raw`(?:getting|gets) (?:higher|deeper)|spreading|keeps coming|f[ae]ll\w* (?:down|from)`,
          String.raw`(?:is|keeps?|started) (?:coming|getting|running|pouring) in\b`,
        ].join("|"),
        30,
      ),
      words(
        [
          String.raw`(?:basement|cellar|room|kitchen|flat|hall\w*|garage) (?:(?:is|keeps?) )?filling(?: up)?`,
          String.raw`(?:there(?:'s| is| was)|(?:i|we) have) water (?:in|under|all over) ${DET}(?:\w+ )?${INDOORS}`,
          String.raw`^(?:(?:help|please|plz|now|hi|hello|water) )*water in ${DET}(?:\w+ )?${INDOORS}`,
        ].join("|"),
      ),
      ordered(
        `${WATER}|leak\\w*|drip\\w*`,
        String.raw`(?:${RUNS} (?:\w+ )?)?(?:from|through) ${DET}(?:\w+ )?(?:above|upstairs|ceilings?|roof|neighbou?r\w*|next door)`,
        40,
      ),
      ...near(
        "ceiling|roof",
        String.raw`leaking|dripping|(?:bag|bubble|full) of water`,
        20,
      ),
      // By how it goes on.
      words(
        [
          String.raw`(?:water|leak\w*) (?:just )?(?:${WONT}|is not|isn't) stop(?:ping)?(?! dripping)`,
          String.raw`leak\w* (?:is )?(?:(?:really|very|so) )?(?:everywhere|all over|badly|heavily|fast|big|huge|bad|strong|like (?:mad|crazy))`,
          String.raw`${CANNOT} (?:turn|shut|switch) (?:off (?:the )?(?:water|mains|stop ?cock)|(?:the )?(?:water|mains|stop ?cock) off)`,
        ].join("|"),
      ),
      ordered("leak\\w*|drip\\w*", WORSE, 60),
      words(
        String.raw`(?:huge|massive|major|heavy|serious|big|bad|strong) (?:water )?leak|${CANNOT} stop (?:the )?(?:water|leak)`,
      ),
      ...near(
        "toilet|loo|bath(?:tub|room)?|sink|tub|basin|washing machine|washer|dishwasher|tank|cistern|shower",
        String.raw`overflow\w*|(?:run(?:s|ning)?|ran|spill\w*|flow\w*) over`,
        20,
      ),
      ...near("water", String.raw`float(?:s|ed|ing)`, 40),
      ...near(
        "toilet|bath(?:tub)?|sink|washing machine|washer|dishwasher|tank|cistern|boiler",
        String.raw`${WONT} stop filling|(?:spill|pour|gush|leak)(?:s|ed|ing)? (?:water )?all over`,
        60,
      ),
    ],
    across: [
      // "It was only a drip. Now it has opened up."
      {
        context: words("leak\\w*|drip\\w*|puddle"),
        sign: words(`(?:${IT}|now|and) ${FILLER}{0,4}?(?:${WORSE})`),
        within: "nearby",
      },
    ],
  },
  {
    id: "BURST_PIPE",
    hazard: "FLOODING",
    patterns: [
      ...near(
        String.raw`burst\w*|exploded|ruptured`,
        "pipes?|water mains?|mains?|water heater|boiler|cylinder|hose|tank|radiator|toilet|tap",
        40,
      ),
      // "The boiler is bust" only means it is broken.
      ...near("bust(?:s|ed|ing)?", "pipes?|water mains?|mains?|hose|tank", 20),
      ...near(
        String.raw`split\w*`,
        "water heater|water tank|tank|cistern|cylinder",
        20,
      ),
      // Not boilers or tanks: "the boiler is broken" is an everyday report.
      ...near(
        "split|cracked|broke|broken|snapped",
        "pipes?|water main|hose",
        20,
      ),
    ],
    across: [
      // "The tank gave out and everything below is soaked."
      {
        context: words(
          String.raw`(?:pipes?|tank|cistern|cylinder|valve|hose|tap|toilet|radiator|boiler|geyser)\b.{0,40}?\b(?:gave (?:out|way)|given (?:out|way)|let go|blew|cracked|broke|broken|split|(?:sprang|sprung) a leak|(?:came|come|popped|shot|fell) (?:off|apart|away))`,
        ),
        sign: words(
          String.raw`(?<!\bno )water (?:is |was )?(?:everywhere|all over|going|pour\w*|gush\w*|spray\w*|shoot\w*)|flood\w*|soaked|awash|${RUNS} (?:all over|everywhere|${INTO_ROOMS})|(?:${IT}) (?:is )?(?:spraying|squirting|gushing|pouring)`,
        ),
        within: "nearby",
      },
      {
        context: words("pipes?|tank|cylinder|hose|valve"),
        sign: words(
          `(?:${IT}) ${FILLER}{0,2}?(?:burst|split|(?:spray|squirt|spurt|gush|pour)\\w*)`,
        ),
        within: "nearby",
      },
    ],
  },
  {
    id: "WATER_GUSHING",
    hazard: "FLOODING",
    patterns: [
      ...near(
        "water",
        [
          String.raw`pour(?:s|ed|ing)|gush(?:es|ed|ing)|spray(?:s|ed|ing)|spurt\w*|spew\w*|rushing|streaming|shooting`,
          "squirting|cascading",
          String.raw`(?:coming|comes|came|running) (?:(?:in|up) )?(?:through|down) (?:from )?${OWNER}(?:ceiling|walls?|roof|light\w*|floor)`,
          "(?:coming|comes|came|pouring) (?:(?:in|up|out|through) )?(?:from )?(?:everywhere|all over|all sides)",
        ].join("|"),
        30,
      ),
      words(
        "(?:(?:pour|gush|spray|spurt|squirt|cascad)(?:s|es|ing)|bucketing) (?:(?:out|in|down) )?(?:through|from|out of|out|everywhere|down the stairs|down (?:my|our) walls?)",
      ),
      ordered(`(?<!\\bhear(?:ing)? )${WATER}`, `${RUNS} ${INTO_ROOMS}`, 30),
      ordered(
        "water",
        String.raw`(?:leaking|dripping) (?:badly |heavily )through|flow(?:s|ed|ing) (?:in )?(?:into|down|through|across|from) ${OWNER}(?:ceiling|walls?|floor|flat|apartment|kitchen|hall(?:way)?|(?:\w+ )?room)`,
        30,
      ),
      ordered(
        "water",
        "(?:coming|comes|running|pouring) (?:in|down|out|up) (?:(?:really|very|so) )?(?:fast|quickly|everywhere)",
        30,
      ),
      ...near(
        "ceiling|roof|walls?",
        "(?:leak(?:s|ing)?|dripping) .{0,20}?(?:badly|heavily)",
        30,
      ),
      // Not "pouring rain", which is weather.
      ordered(
        "rain(?:water)?",
        String.raw`(?:coming|comes|came|leaking) (?:in )?through ${OWNER}(?:ceiling|roof|walls?|light\w*)`,
        30,
      ),
    ],
    across: [
      {
        // "Water, loads of it, coming through the ceiling."
        context: words(WATER),
        sign: words(
          String.raw`(?:coming|comes|came|pouring|running|dripping|gushing|leaking) (?:(?:in|down|right) )?(?:through|down) (?:from )?${OWNER}(?:ceiling|roof|walls?|light\w*)`,
        ),
        within: "sentence",
        contextCanBeDenied: true,
      },
      // "The bath ran over. It is coming down the stairs."
      {
        context: words(
          `${WATER}|leak\\w*|overflow\\w*|burst|toilet|bath|tank|cistern|(?:every|all) (?:\\w+ )?towels?`,
        ),
        sign: words(
          `(?:${IT}|and) ${FILLER}{0,2}?${RUNS} (?:everywhere|${INTO_ROOMS})|^(?:from|out of|through|down) ${DET}(?:\\w+ )?${INDOORS}`,
        ),
        within: "nearby",
      },
    ],
  },
  {
    id: "SEWAGE",
    hazard: "SEWAGE",
    patterns: [
      words(
        String.raw`sew(?:er)?age|raw sewer|raw waste|sewer (?:water|smell|odou?r|gas)|smell\w* (?:of|like) (?:(?:a|the) )?sewers?|black water (?:(?:is|keeps) )?coming (?:up|back)`,
      ),
      ...near(
        "sewers?|soil (?:pipe|stack)|septic(?: tank| system)?",
        String.raw`drip\w*|(?:com(?:e|es|ing)|came) (?:up|out|back|apart)|overflow\w*|back(?:s|ed|ing)? up|crack\w*|broken|broke|burst\w*|split|leak\w*|damaged|blocked|collapsed|full`,
        30,
      ),
      ...near(
        String.raw`drains?|manhole|gull(?:y|ey)|inspection (?:chamber|cover)`,
        // Rain over a drain is weather, not sewage.
        String.raw`(?:overflow|spill)\w*\b(?! with rain ?(?:water)?$)`,
        40,
      ),
      // "The toilet is backed up" alone is a blockage; up into something else is not.
      ...near(
        "toilet|loo|drains?|waste",
        "back(?:s|ed|ing)? up (?:(?:all|right) )?(?:into|through|over|onto)",
        30,
      ),
      // One drain or toilet backing up is a blockage; several drains, or a stink, is not.
      words(
        "(?:drains|toilets) (?:(?:are|have|keep|all) )?back(?:s|ed|ing)? up",
      ),
      ordered(
        "drains?",
        String.raw`back(?:s|ed|ing)? up.{0,40}?(?:smell\w*|stink\w*|reek\w*)`,
        20,
      ),
      ...near(
        "toilet|loo|drains?",
        String.raw`waste (?:all )?(?:on|over) the (?:\w+ )?floor|(?:people|else|neighbou?r|next door)(?:'s|s'|s)? waste`,
        60,
      ),
      ...near(
        String.raw`(?:waste|outflow|soil)(?: water)? pipe (?:from|of|behind|on|to) (?:the|my|our) (?:toilet|loo)|(?:toilet|loo|waste) (?:waste )?pipe`,
        String.raw`leak\w*|burst\w*|broken|broke|cracked|split|(?:came|come|fell) (?:apart|off|loose)`,
        30,
      ),
      ...near(
        String.raw`flush\w*`,
        String.raw`(?:com(?:e|es|ing)|came) (?:back )?up (?:in|into|through)|bubbl\w* up|back(?:s|ed|ing) up`,
        60,
      ),
      ...near(
        // Not "the waste water pipe": a drip from a sink's pipe is a plumbing job.
        String.raw`(?:waste|foul|soil|toilet) ?water(?![ -]?(?:pipe|hose)\b.{0,25}\bdrip)|water from the toilet`,
        String.raw`drip\w*|leak\w*|pour\w*|overflow\w*|back(?:s|ed|ing) up|(?:com(?:e|es|ing)|came) (?:back )?(?:up|out|through|in|down)`,
        40,
      ),
      words(
        String.raw`human waste|excrement|faeces|feces|smell\w* (?:of|like) (?:poo\w*|shit)`,
      ),
      ordered(
        "drains?|manhole|plug ?hole",
        `(?<!\\b(?:with|of|by) (?:\\w+ )?)(?:${FOUL_WATER})`,
        30,
      ),
      // Foul water that is on the move, or where it has no business.
      ...near(
        FOUL_WATER,
        String.raw`${RUNS}|spew\w*|everywhere|all over|full of|fill\w*|(?:from|out of|up|through|in|into|on|onto|over|by|under) ${DET}(?:\w+ )?(?:${DRAIN}|${INDOORS}|garden|yard|courtyard)`,
        30,
      ),
      ordered(
        "flush\\w*|toilets?|loo|waste",
        String.raw`(?:com(?:e|es|ing)|came|end(?:s|ed|ing)?|lands?) (?:(?:back|right|straight|all) )*(?:up|out)? ?(?:in|on|of|into|through|out of) ${DET}(?:(?:ours|mine)\b|(?:\w+ )?(?:${DRAIN}|yard|garden))`,
        60,
      ),
      ordered(
        String.raw`(?<!\b(?:food|garden|household) )(?:waste(?! ?(?:pipe|bin|disposal|paper|basket|collection))|muck)`,
        `${RUNS} (?:(?:back|right|all) )?(?:up|out|over|through|into|towards?|down|across)`,
        40,
      ),
      ordered(
        "toilet|loo|lavatory|drains?|manhole|sink",
        String.raw`spit\w*|regurgitat\w*|erupt\w*|(?:push|throw|bring)\w* (?:\w+ )?(?:back|up)|bubbl\w*|spill\w* (?:over|out|on)`,
        30,
      ),
      ...near(
        String.raw`(?:toilet|loo) (?:paper|roll)(?! holder)|(?<!\b(?:bird|dog|cat|pigeon|fox|mouse|rat)(?:'?s)? )(?:poo|poop|shit|turds?)|crap(?= is)`,
        "garden|yard|path|street|cellar|basement|manhole|drains?|pipe|sink|floating|swimming|everywhere|all (?:over|r?ound)|(?:coming|comes|came) (?:up|out|back)",
        40,
      ),
      // Full to the brim: the next flush is on the floor.
      ordered(TOILET, BRIM, 60),
      ...near(
        "toilet water|water from the toilet",
        String.raw`fill(?:s|ed|ing)(?: up)? (?:the|my|our) (?:shower|bath|sink|tub|basin)`,
        40,
      ),
      ordered(
        "shower|bath|sink|tub|basin",
        String.raw`fill(?:s|ed|ing)(?: up)? with (?:toilet|waste|foul) ?water`,
        20,
      ),
      ...near(
        "poo|poop|shit",
        String.raw`coming (?:up|back)|backing up|overflow\w*|everywhere|floor|bath\w*|shower`,
        30,
      ),
      ...near(
        "(?:dirty|brown|black) ?water",
        // Not "out of the tap": that is rust.
        String.raw`(?:com(?:e|es|ing)|came|bubbl(?:es?|ed|ing)) (?:back )?(?:up|through|out of (?:(?:the|my|our) )?(?:drain|toilet|floor|bath|sink|shower))|coming back|back(?:s|ed|ing) up|overflow\w*`,
        40,
      ),
    ],
    across: [
      // "The toilet has backed up. It is all over the floor."
      {
        context: words(`${TOILET}|drains?|manhole|plunger`),
        sign: words(
          String.raw`(?:${IT}|water(?! bill)|everything|stuff|mess|waste|lid) ${FILLER}{0,4}?(?:all over|everywhere|(?:on|over|onto|into|out to|to) the (?:\w+ )?(?:floor|hall\w*|carpet|corridor|path)|back up|(?:run|runs|running|come|comes|coming) (?:up|over|down)|${BRIM})`,
        ),
        within: "nearby",
      },
      {
        context: words(TOILET),
        sign: words(String.raw`urine|stench|(?:it|and) (?:stinks|reeks)`),
        within: "nearby",
      },
      // "The pipe drips. It is from the toilet above."
      {
        context: words(`${RUNS}|water`),
        sign: words(
          `(?:from|of|under) ${DET}(?:\\w+ )?(?:toilet|loo) (?:above|upstairs)|(?:from|under) the upstairs toilet`,
        ),
        within: "nearby",
      },
    ],
  },
  {
    id: "COLLAPSE",
    hazard: "STRUCTURAL",
    patterns: [
      ...near(STRUCTURE, GIVING_WAY, 40),
      saidOf(`${STRUCTURE}|${FOOTING}`, MOVING),
      saidOf(
        FOOTING,
        `(?:${BROKEN}|loose|unsteady|crumbl\\w*|(?:came|come|coming|fell|fallen|broke) (?:off|away|out)|(?:only )?(?:held|holding) (?:on )?(?:by|on))`,
      ),
      saidOf(OVERHEAD, COMING_OFF),
      saidOf(
        FITTED,
        "hang(?:s|ing)|(?:com(?:e|ing)|came|f[ae]ll(?:en|ing)?|dropp(?:ed|ing)) (?:off|away|down|on (?:me|us|my)|out of)|fell over",
      ),
      saidOf(
        "gutter\\w*|facade(?: panel)?|cladding|slates?|roof(?:ing)? tiles?|sheet of glass|skylight|shop sign|scaffold\\w*",
        "loose",
      ),
      words(
        "(?:chunks?|lumps?) (?:(?:is|are|has|have) )?(?:missing|(?:came|come|coming|fell|fallen|dropped|broke|broken) (?:out|off|down|from|away))",
      ),
      words(
        "(?:window glass|panes?|skylight) (?:is |has |was )?(?:broke|broken|smashed)|broken (?:glass|panes?)",
      ),
      words(
        `(?:part|half|section|chunks?|lumps?|bits?|pieces?) of ${DET}(?:\\w+ )?(?:${STRUCTURE}|${OVERHEAD}) ${FILLER}{0,3}?(?:${COMING_OFF}|lying|gone|missing|missed)`,
      ),
      ordered(
        "ceilings?(?! (?:light|lamp|fan))|roof",
        String.raw`hang(?:s|ing)?\b|belly|bulge|bump|dipping|swollen|(?:very|so) low|lower|creak\w*|is open|half gone|gone$|lifted|cracking (?:noises?|sounds?)`,
        30,
      ),
      // A crack that is new, long, growing, or in something that carries.
      ...near(
        "(?<!\\b(?:small|tiny|hairline|fine|old) )(?:cracks?|cracked|gap|broken line)",
        String.raw`new|grow\w*|widen\w*|spread\w*|overnight|suddenly|(?:gets|getting|becoming|more|become) (?:bigger|wider|larger|longer|worse|big)|see (?:right )?(?:outside|through)|daylight|all the way|(?:fingers?|cm|inch(?:es)?|thumb|hand) wide`,
        60,
      ),
      ...near(`floor|${FOOTING}`, String.raw`(?<!\b(?:small|tiny) )hole`, 30),
      words(
        String.raw`(?:walls?|ceiling|chimney|beam) (?:(?:has|have|is|are) )?cracked|daylight|(?:ceiling|roof|wall|stairs|balcony) (?:is )?down$|rubble|(?:house|building) will (?:fall|collapse)`,
      ),
      ...near(
        STRUCTURE,
        String.raw`(?:big|large|huge|massive|deep|wide|serious) (?:crack\w*|gaps?|holes?)`,
        30,
      ),
      ...near("foundations?", String.raw`crack\w*`, 40),
      ...near("beams?|joists?|rafters?|lintel", String.raw`snap\w*|split`, 30),
      ...near(
        String.raw`crack\w*`,
        "(?:put|fit|get|stick|slide) (?:(?:a|an|your|my) )?(?:whole )?(?:hand|fingers?|fist|arm)",
        60,
      ),
      ...near(
        "floor(?:boards?|ing| boards?)?|stairs?|deck(?:ing)?|balcony",
        "(?:feels?|is|are|gone|going) (?:(?:very|really) )?(?:soft(?![ -]?close)|spongy|bouncy)",
        30,
      ),
      // Cracking now, as opposed to an old crack or paint that is cracking.
      // Written out so that "not" falls in the gap: "the walls are not cracking".
      /\b(?<!\b(?:paint|plaster) on the )(?:walls?|ceiling|roof|floor|foundations?|brickwork)(?<gap>(?: (?:is|are|has|have|keeps?|been|all|now|not|started|starts|to)){0,3} )cracking(?! paint)\b/dg,
      words("(?:will|going to|about to|might|could|may) give way"),
      words(
        "(?:stairs?|staircase|stairway|steps) (?:(?:has|have|had|are|is) )?(?:broken|broke)",
      ),
      words(
        "(?:ceiling|roof|wall)(?: (?:is|has|are|lying|ended up))? (?:now )?(?:on|all over) the (?:floor|ground|bed)",
      ),
      words(
        "(?:ceiling|roof) (?:(?:has|is|just|has just) )?(?:come|came|coming) (?:in|through)",
      ),
      words("(?:foot|feet|leg|arm|hand) (?:went|gone) through"),
      ordered(
        "cracks?",
        "(?:getting|growing|becoming) (?:bigger|wider|larger|longer|worse)",
        40,
      ),
      ...near(
        "balcon(?:y|ies)|railings?|banisters?|handrail|guard ?rail",
        String.raw`loose|wobbl\w*|unsteady`,
        20,
      ),
    ],
    across: [
      // "There is a crack in the ceiling. Bits of it fell on the bed."
      {
        context: words(
          `(?:${AS_SUBJECT}(?:${STRUCTURE}|${OVERHEAD})|bricks?|tiles?|crack\\w*)`,
        ),
        sign: words(
          `(?:bits?|pieces?|parts?|chunks?|lumps?|half|one)(?: of (?:it|them))? ${FILLER}{0,2}?(?:${COMING_OFF})`,
        ),
        within: "nearby",
      },
      // "The balcony rail. I leant on it and it came away."
      {
        context: named(`${STRUCTURE}|${FOOTING}|${OVERHEAD}`),
        sign: words(
          `(?:${IT}|and one|the whole thing) ${FILLER}{0,4}?(?:${GIVING_WAY}|${COMING_OFF}|snapped|broke|cracked|went$)`,
        ),
        within: "nearby",
      },
      {
        context: named(`${STRUCTURE}|${FOOTING}`),
        sign: words(
          `(?:${IT}) ${FILLER}{0,4}?(?:${MOVING}|(?:is|gets?|getting|got|hangs|looks) (?:\\w+ )?(?:lower|bigger|wider|longer|bent))`,
        ),
        within: "nearby",
      },
    ],
  },
];
