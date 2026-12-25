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
 * phrases that fire and stay quiet to evaluate-safety.spec.ts.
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
   */
  within: "neighbours" | "sentence" | "text" | "alarm" | "alarm-apart";
  /** For "I can't smell gas. The drain smells.", where denying the context counts too. */
  contextCanBeDenied?: boolean;
}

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

/** Two terms in either order. */
function near(a: string, b: string, reach: number): RegExp[] {
  return [ordered(a, b, reach), ordered(b, a, reach)];
}

const SMELL = String.raw`smel\w*|smeel\w*|odou?rs?|stink\w*|stank|stunk|stench|reek\w*|whiff|scent|fumes`;
const GAS = String.raw`gass?|gassy|gasy|gaz|propane|butane|methane|lpg|rotten[ -]?eggs?|sulph?ur\w*|mercaptan`;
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

const WET = String.raw`leak\w*|leek\w*|drip\w*|flood\w*|wet|soaked|damp|pouring|gushing|spraying|(?:coming|comes|came) (?:in )?through`;
/** Water that is somewhere it should not be, not "no hot water" or "water heater". */
const WATER = String.raw`(?<!\bno (?:hot|cold|running) )water(?![ -]?(?:heater|pressure|bill|supply|meter|pump|boiler|tank))`;
/** Whose ceiling: "their", "the neighbour's", "downstairs'". */
const OWNER = String.raw`(?:[\w']+'? ){0,3}?`;
function electricsWith(electric: string): string {
  return String.raw`outlets?|sockets?|${electric}|fuses?|fuse ?box|breakers?|wir(?:e|es|ing)|light[ -]?(?:fixtures?|fittings?|switch(?:es)?|bulbs?)|ceiling lights?|lamps?|power (?:strip|point)s?|plugs?(?![ -]?hole)|consumer unit|extension (?:cord|lead|cable)s?`;
}
const ELECTRICS = electricsWith(String.raw`electric(?!ian)\w*`);
/** "Electric water heater" next to "water" is an appliance, not water on electrics. */
const ELECTRICS_BESIDE_WATER = electricsWith(
  String.raw`electric(?!ian)\w*(?! (?:water|shower|boiler))`,
);

const OUTLETS = String.raw`outlets?|sockets?|breakers?|breaker (?:box|panel)|fuses?|fuse ?box|plugs?(?![ -]?hole)|(?:light[ -]?)?switch(?:es)?|power (?:strip|point|board)s?|extension (?:cord|lead)s?|consumer unit|electrical panel|meter box|wir(?:e|es|ing)|cables?`;
const OVERHEATING = String.raw`hot(?![ -]?(?:water|tap|tub|weather))|warm(?![ -]?water)|heat(?:s|ing)? up|overheat\w*|melt\w*|buzz\w*|burn(?:s|t|ed|ing)?|smok\w*(?![ -]?(?:alarm|detector|sensor))|crackl\w*|sizzl\w*|pop(?:s|ped|ping)?|scorch\w*|black(?:ened|ening)|(?:gone|going|turned|turning|went) (?:black|brown)|(?:black|brown) marks?`;

const STRUCTURE = String.raw`ceilings?|walls?|roof|floor(?:ing)?|floor ?boards?|rafters?|balcon(?:y|ies)|stairs?|staircase|stairway|steps|deck|beams?|joists?|lintel|chimney|porch|brickwork|masonry|foundations?`;
const GIVING_WAY = String.raw`collaps\w*|cav(?:e|es|ed|ing) in|(?:fell|falls?|fallen|falling)(?: (?:in|down|off|through|apart|away))?|giv(?:e|es|en|ing) way|gave way|sunk|(?:has|have|is|are) sunken(?! (?:bath|spot|light))|sank|break(?:s|ing) (?:away|off)|(?:broke|broken) away|hang(?:s|ing) (?:off|loose|by)|sagg?\w*|buckl\w*|(?:coming|come|comes|came) (?:(?:crashing|tumbling|right|straight) )?(?:loose|down|away|apart|off)|(?:pull(?:s|ed|ing)|mov(?:ed|ing)) (?:away|loose)|leaning(?! against)|crumbl\w*|bulg\w*|bowing|unstable|sinking|detach\w*|cracking (?:is |are )?(?:getting|growing)|(?:blew|blown|torn|ripped) off|dropping|drooping|(?<!\b(?:temperature|temp|pressure|i|we|he|she|they) (?:(?:has|have|had|is|just) )?)dropped(?! (?:a|an|my|our|something|some)\b(?! (?:few|couple|bit|little|fraction)\b))`;

const SYMPTOM = String.raw`(?<!\b(?:real|total|complete) )head ?aches?|dizz\w*|naus\w*|drows\w*|light[ -]?headed\w*|fainted|fainting|feel(?:s|ing)? faint|pass(?:ed|ing) out|vomit\w*|throwing up|threw up|mak(?:es?|ing) (?:me|us|him|her|them) (?:sick(?! of| and tired)|ill|dizzy)|(?:feel\w*|felt|getting|got) (?:very |really )?(?:sick(?! of| and tired)|ill|sleepy|confused|unwell)|unconscious|unresponsive|(?:i|he|she|we|they|husband|wife|partner|son|daughter|mum|mom|mother|dad|father|baby|child|flatmate|tenant|neighbou?r) (?:(?:has|have|had|just|suddenly) )*collapsed`;
const FUEL_BURNER =
  "heaters?|heating|boiler|furnace|stove|cooker|oven|hob|generator|fireplace|gas";
const HOUSEHOLD = String.raw`everyone|everybody|we all|all of us|whole (?:family|household)|the (?:kids|children)`;

export const SAFETY_RULES: SafetyRule[] = [
  {
    id: "GAS_SMELL",
    hazard: "GAS_LEAK",
    patterns: [
      ...near(SMELL, GAS, 80),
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
        "gas (?:pipe|line|hose|main|valve)s?|(?:pipe|hose)s? (?:to|from|into|behind|by|at|on|for) (?:the|my|our) gas (?:meter|cooker|hob|oven|boiler|fire|heater|supply|appliance)",
        String.raw`broken|broke|damaged|burst\w*|cracked|split|cut|punctured|pierced|snapped|severed|nicked|hit|struck|knocked|drilled|hissing|disconnected`,
        30,
      ),
      words(
        "gas (?:(?:is|was|keeps?|has been|still|just) )*(?:flowing|escaping|hissing|(?:coming|pouring|blowing|rushing|spilling|seeping|spewing) (?:out|from|into|through))",
      ),
      words("gas in the air|(?:definitely|certainly) gas", ` (?:${GAS_THING})`),
      words(
        String.raw`left (?:the )?gas (?:(?:stove|cooker|hob|oven) )?on|gas (?:(?:stove|cooker|hob|oven) )?(?:(?:was|is|has been) )?left on|(?:can't|cant|cannot|can not|unable to|won't) (?:turn|shut|switch) (?:off (?:the )?gas|(?:the )?gas off)`,
      ),
    ],
    across: [
      alarm(`gas[ -]?${DEVICE}`, ANY_ACTIVITY, "alarm"),
      ...ownActivity(`gas[ -]?${DEVICE}`, `${CAME_ON}|${STILL_AT_IT}`),
    ],
  },
  {
    id: "CO_PRESENT",
    hazard: "CARBON_MONOXIDE",
    patterns: [
      words(CARBON_MONOXIDE, `[ -]?${DEVICE}`),
      words(String.raw`co (?:leak\w*|poison\w*)`),
      words("exhaust fumes|flue gas(?:es)?"),
      ...near(
        "boiler|furnace|heater|generator|engine|flue|chimney|exhaust",
        "fumes",
        40,
      ),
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
        context: words(`${FUEL_BURNER}|${HOUSEHOLD}`),
        sign: words(SYMPTOM),
        within: "text",
      },
      {
        context: words("head ?aches?"),
        sign: words(String.raw`dizz\w*|naus\w*|vomit\w*`),
        within: "text",
      },
    ],
  },
  {
    id: "FIRE_OR_SMOKE",
    hazard: "FIRE",
    patterns: [
      words(
        String.raw`(?<!\bgas[ -])fires?(?! up\b)|flames?|ablaze|blaze|smok(?:e|es|ed|ing|y|ey)|smou?lder\w*|burning|burnt? marks?|scorch\w*|charred|alight|(?<!\b(?:pipes?|bulb|main) (?:(?:has|have) )?)(?:exploded|explodes|explosion)`,
        `[ -]?${DEVICE}`,
      ),
      // A gas fire is an appliance, until something says it has got away.
      ...near(
        "gas[ -]fires?",
        String.raw`help|emergency|spreading|out of control|caught|catch(?:es|ing)|evacuat\w*|fire brigade|bang(?:s|ed|ing)?|pop(?:s|ped|ping)?|soot\w*|blacken(?:ed|ing)`,
        30,
      ),
    ],
    across: [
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
      String.raw`burn(?:t|ed|ing)?|smok\w*|melt\w*|scorch\w*`,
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
        sign: words(
          String.raw`${SOUNDING}|${WILD}|it (?:will not|won't|wont) stop`,
        ),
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
        String.raw`electric(?:al)? shocks?|electrocut\w*|(?:got|get|gets|getting|had|have|has|felt|feel|feels|gave me|gives me|gives you) (?:(?:a|an) )?(?:\w+ )?shock(?:ed|s)?|shock(?:s|ed|ing) (?:me|us|him|her|them|you)|zap(?:s|ped|ping)?|(?:tap|sink|shower|appliance|radiator|metal) (?:(?:is|are) )?live`,
      ),
      ...near(
        String.raw`shock(?:s|ed|ing)?|tingl\w*`,
        String.raw`touch\w*|taps?|shower|sink|switch\w*|appliance|washing machine|washer|dishwasher|fridge|stove|cooker|oven|metal|radiator`,
        40,
      ),
    ],
  },
  {
    id: "EXPOSED_WIRES",
    hazard: "ELECTRICAL",
    patterns: near(
      "exposed|bare|naked|live|frayed|loose|chewed|damaged|broken|dangling|hanging|showing|protruding|(?:sticking|coming|poking) out",
      // A loose TV or phone cable carries no mains current.
      String.raw`wir(?:e|es|ing)|(?<!\b(?:tv|television|internet|ethernet|broadband|phone|antenna|aerial) )cables?|electrics`,
      20,
    ),
  },
  {
    id: "OUTLET_OVERHEATING",
    hazard: "ELECTRICAL",
    patterns: near(OUTLETS, OVERHEATING, 30),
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
        "rain(?:water)? (?:is )?(?:coming|comes|came|getting|dripping|pouring|leaking|blowing)",
        ELECTRICS,
        60,
      ),
      // A bare "light" only counts when the water is in or coming out of it.
      ordered(
        "water",
        String.raw`(?:through|in|inside|into|out of) (?:(?:the|a|my|our) )?(?:\w+ )?lights?`,
        30,
      ),
      ordered(
        "lights?",
        "water in (?:it|them)|(?:full of|filled with) water",
        20,
      ),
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
        String.raw`(?:ankle|knee|waist)[ -]deep|(?:water|it)(?:'s| is)? (?:up to|at|above) (?:(?:my|our|the) )?(?:ankles?|knees?|waist)`,
      ),
      words(
        String.raw`(?:basement|cellar|room|kitchen|bathroom|bedroom|flat|apartment|house|home|hall(?:way)?|garage|floor) (?:(?:is|are|was|has|have) )?(?:(?:been|completely|all|now) )?(?:full of|fill(?:s|ed|ing)(?: up)? with|covered (?:in|with)) water`,
      ),
      ...near(
        "water heater|tank|cylinder|boiler|radiator",
        "(?:emptied|drained) (?:(?:itself|all) )?(?:over|onto)|(?:emptied|drained) all",
        40,
      ),
      words(
        String.raw`(?:huge|massive|major|heavy|serious|big) (?:water )?leak|(?:can't|cant|cannot|can not|unable to) stop (?:the )?(?:water|leak)`,
      ),
      ...near(
        "toilet|bath(?:tub|room)?|sink|tub|basin|washing machine|washer|dishwasher|tank|cistern|shower",
        String.raw`overflow\w*`,
        20,
      ),
      ...near("water", String.raw`float(?:s|ed|ing)`, 40),
      ...near(
        "toilet|bath(?:tub)?|sink|washing machine|washer|dishwasher|tank|cistern|boiler",
        String.raw`(?:won't|wont|will not) stop filling|(?:spill|pour|gush|leak)(?:s|ed|ing)? (?:water )?all over`,
        60,
      ),
    ],
  },
  {
    id: "BURST_PIPE",
    hazard: "FLOODING",
    patterns: [
      ...near(
        String.raw`burst\w*|exploded|ruptured`,
        "pipes?|water mains?|mains?|water heater|boiler|cylinder|hose|tank|radiator",
        20,
      ),
      // "The boiler is bust" only means it is broken.
      ...near("bust(?:s|ed|ing)?", "pipes?|water mains?|mains?|hose|tank", 20),
      ...near(
        String.raw`split\w*`,
        "water heater|water tank|tank|cylinder",
        20,
      ),
      // Not boilers or tanks: "the boiler is broken" is an everyday report.
      ...near(
        "split|cracked|broke|broken|snapped",
        "pipes?|water main|hose",
        20,
      ),
    ],
  },
  {
    id: "WATER_GUSHING",
    hazard: "FLOODING",
    patterns: [
      ...near(
        "water",
        String.raw`pour(?:s|ed|ing)|gush(?:es|ed|ing)|spray(?:s|ed|ing)|spurt\w*|spew\w*|rushing|streaming|shooting|squirting|cascading|(?:coming|comes|came|running) (?:(?:in|up) )?(?:through|down) (?:from )?${OWNER}(?:ceiling|walls?|roof|light\w*|floor)|(?:coming|comes|came|pouring) (?:(?:in|up|out|through) )?(?:from )?(?:everywhere|all over|all sides)`,
        30,
      ),
      words("(?:pouring|gushing) (?:(?:out|in|down) )?(?:through|from|out of)"),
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
      words(
        "water (?:won't|wont|will not|would not) stop (?:coming|pouring|flowing|gushing)",
      ),
      ...near(
        "ceiling|roof|walls?",
        "(?:leaking|dripping) (?:(?:really|very|so) )?(?:badly|heavily)",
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
        String.raw`overflow\w*|back(?:s|ed|ing)? up|crack\w*|broken|broke|burst\w*|split|leak\w*|damaged|blocked|collapsed|full`,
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
      words("drains (?:(?:are|have|keep|all) )?back(?:s|ed|ing)? up"),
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
        String.raw`(?:waste|outflow|soil)(?: water)? pipe (?:from|of|behind|on|to) (?:the|my|our) (?:toilet|loo)|(?:toilet|loo) (?:waste )?pipe`,
        String.raw`leak\w*|burst\w*|broken|broke|cracked|split`,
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
      words("human waste|excrement|faeces|feces"),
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
  },
  {
    id: "COLLAPSE",
    hazard: "STRUCTURAL",
    patterns: [
      ...near(STRUCTURE, GIVING_WAY, 40),
      ...near(
        STRUCTURE,
        String.raw`(?:big|large|huge|massive|deep|wide|serious) crack\w*`,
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
  },
];
