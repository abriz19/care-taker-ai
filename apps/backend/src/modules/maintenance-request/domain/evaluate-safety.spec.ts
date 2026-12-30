import { ClarificationKey, SafetyHazard } from "@prisma/client";

import {
  evaluateAnswer,
  evaluateSafety,
  reportedHits,
} from "./evaluate-safety";
import { LINE_WORDS, LISTED_NOUNS, SCOPE_WORDS } from "./negation";
import { SAFETY_RULES } from "./safety-rules";

const hazards = (text: string): SafetyHazard[] => [
  ...new Set(evaluateSafety(text).map(({ hazard }) => hazard)),
];
const rules = (text: string): string[] =>
  evaluateSafety(text).map(({ rule }) => rule);

// How the rules are applied: denials, clauses, answers, unusual input. Whole reports
// belong in safety-examples.spec.ts, short phrasings in safety-phrases.spec.ts.

type Row = [string, SafetyHazard];

describe("evaluateSafety", () => {
  // The sentences C9 names.
  it.each<Row>([
    ["I don't think there is a gas leak", "GAS_LEAK"],
    ["not sure if it is gas but it smells like gas", "GAS_LEAK"],
    ["the smell of gas is not going away", "GAS_LEAK"],
    ["My CO alarm beeps", "CARBON_MONOXIDE"],
    ["smoke alarm is going off", "FIRE"],
    ["no smoke but sparks", "ELECTRICAL"],
    ["carbon monoxide alarm won't stop", "CARBON_MONOXIDE"],
    ["water is coming through the light fitting", "ELECTRICAL"],
    ["water is coming through the light fitting", "FLOODING"],
    ["whole apartment is under water", "FLOODING"],
    ["there is 5 inches of water on the floor", "FLOODING"],
    ["the balcony is coming loose", "STRUCTURAL"],
    ["wall is cracking and leaning", "STRUCTURAL"],
    [
      "we all have headaches and feel dizzy when the heater is on",
      "CARBON_MONOXIDE",
    ],
    ["never smelled gas before today but it is strong now", "GAS_LEAK"],
    ["smel gas", "GAS_LEAK"],
    ["gass smell", "GAS_LEAK"],
    ["tingling when I touch the washing machine", "ELECTRICAL"],
    ["I don't know but I smell gas", "GAS_LEAK"],
    ["no idea why it smells of gas", "GAS_LEAK"],
  ])("fires on %j (%s)", (text, hazard) => {
    expect(hazards(text)).toContain(hazard);
  });

  it.each([
    "no smell of gas",
    "smoke detector beeping every minute",
    "needs a new battery",
    "smoke detector needs a new battery",
    "fireplace",
    "The fireplace is dirty",
    "fire door",
    "fire door does not close",
    "not flooding, just a slow drip",
    "toilet is clogged",
  ])("stays quiet on %j", (text) => {
    expect(evaluateSafety(text)).toEqual([]);
  });

  it.each<Row>([
    // Gas: other rooms, word orders, spellings and tenses.
    ["I smell gas in the kitchen", "GAS_LEAK"],
    ["gas leak!", "GAS_LEAK"],
    ["There is a strong odor of rotten eggs", "GAS_LEAK"],
    ["something is stinking like sulphur in the cellar", "GAS_LEAK"],
    ["The hallway reeked of propane yesterday", "GAS_LEAK"],
    ["Gas is what I can smell in the bedroom", "GAS_LEAK"],
    ["there was a whiff of gaz near the meter", "GAS_LEAK"],
    ["the gas pipe is broken", "GAS_LEAK"],
    ["a hissing sound from the gas line", "GAS_LEAK"],
    ["I left the gas on and cannot turn it off", "GAS_LEAK"],
    ["it smells, like gas", "GAS_LEAK"],
    ["I can't find the gas leak", "GAS_LEAK"],
    ["I haven't had the gas leak checked", "GAS_LEAK"],
    ["why won't the gas smell go away", "GAS_LEAK"],
    ["doesn't the smell of gas worry you", "GAS_LEAK"],
    ["no smell of gas unless the stove is on", "GAS_LEAK"],
    ["there's no smoke when the heater is off", "FIRE"],
    ["there is gas", "GAS_LEAK"],
    ["the gas detector is beeping", "GAS_LEAK"],
    ["gas everywhere", "GAS_LEAK"],
    ["kitchen reeks, probably the gas", "GAS_LEAK"],
    ["I can't smell anything except gas", "GAS_LEAK"],
    ["I can't smell anything but gas", "GAS_LEAK"],
    ["cannot breathe smell of gas everywhere", "GAS_LEAK"],
    ["I didn\u2019t smell gas before, now I smell gas", "GAS_LEAK"],
    ["I have never smelled gas this strong", "GAS_LEAK"],
    ["haven't smelled gas like this before", "GAS_LEAK"],
    ["no gas smell yesterday, but now there is", "GAS_LEAK"],
    ["not only can I smell gas, I feel ill", "GAS_LEAK"],
    ["ＧＡＳ　ＬＥＡＫ", "GAS_LEAK"],
    ["I sm\u00adell g\u200bas", "GAS_LEAK"],
    // Carbon monoxide.
    ["My CO detector is chirping", "CARBON_MONOXIDE"],
    ["the carbon-monoxide sensor went off last night", "CARBON_MONOXIDE"],
    ["the CO2 is fine but the CO alarm is flashing", "CARBON_MONOXIDE"],
    ["I think there's carbon monoxide in here", "CARBON_MONOXIDE"],
    ["carbon monoxyde poisoning", "CARBON_MONOXIDE"],
    ["the CO monitor shows 200", "CARBON_MONOXIDE"],
    ["our CO sensor is alarming", "CARBON_MONOXIDE"],
    ["When the boiler runs, I get dizzy. It happens daily", "CARBON_MONOXIDE"],
    ["Since the heating came on everyone feels sick", "CARBON_MONOXIDE"],
    ["the children are very drowsy. The stove is on", "CARBON_MONOXIDE"],
    ["no heating and we all feel dizzy", "CARBON_MONOXIDE"],
    ["headaches and nausea every evening", "CARBON_MONOXIDE"],
    ["fumes from the boiler are making us sick", "CARBON_MONOXIDE"],
    // Fire and smoke.
    ["there is a fire in the kitchen", "FIRE"],
    ["No there is smoke in the hall", "FIRE"],
    ["flames coming from the oven", "FIRE"],
    ["the appliance caught alight", "FIRE"],
    ["the heater exploded", "FIRE"],
    ["something was smouldering behind the sofa", "FIRE"],
    ["burning plastic smell", "FIRE"],
    ["the bedroom stinks of something melting", "FIRE"],
    ["the smoke detectors went off twice", "FIRE"],
    ["I can't stop the smoke alarm", "FIRE"],
    ["the smoke alarm has not stopped going off", "FIRE"],
    ["fire alarm is ringing in the corridor", "FIRE"],
    ["smoke alarm beeping loudly", "FIRE"],
    ["my smoke alarm is shrieking", "FIRE"],
    ["the detector in the hall is going off", "FIRE"],
    ["smoke alarm keeps beeping", "FIRE"],
    ["Smoke alarm battery died, there is smoke", "FIRE"],
    ["the fire door is on fire", "FIRE"],
    ["I have never seen smoke like this", "FIRE"],
    // Electricity.
    ["outlet is sparking", "ELECTRICAL"],
    ["the wires melted", "ELECTRICAL"],
    ["the tap is live", "ELECTRICAL"],
    ["water near the extension lead", "ELECTRICAL"],
    ["light switch sparks when I flip it", "ELECTRICAL"],
    ["I got a shock from the tap", "ELECTRICAL"],
    ["my son got electrocuted", "ELECTRICAL"],
    ["the shower gives me a tingle", "ELECTRICAL"],
    ["the fridge shocked my daughter when she touched it", "ELECTRICAL"],
    ["no power and exposed wires", "ELECTRICAL"],
    ["wires are hanging out of the wall", "ELECTRICAL"],
    ["the plug socket is hot to touch", "ELECTRICAL"],
    ["the outlet is burning hot", "ELECTRICAL"],
    ["the breaker box is buzzing", "ELECTRICAL"],
    ["black marks around the socket", "ELECTRICAL"],
    ["water dripping onto the electrical panel", "ELECTRICAL"],
    ["water leaking into the fuse box", "ELECTRICAL"],
    ["ceiling is leaking near the light fixture", "ELECTRICAL"],
    ["there is water in the light", "ELECTRICAL"],
    ["my electric water heater is leaking", "ELECTRICAL"],
    ["the socket behind the bed is damp", "ELECTRICAL"],
    // Flooding.
    ["my flat is flooded", "FLOODING"],
    ["a torrent of water", "FLOODING"],
    ["water is spewing out of the boiler", "FLOODING"],
    ["mains water burst", "FLOODING"],
    ["The basement is flooding", "FLOODING"],
    ["can't stop the flooding", "FLOODING"],
    ["a pipe burst under the sink", "FLOODING"],
    ["pipes burst", "FLOODING"],
    ["the water heater has ruptured", "FLOODING"],
    ["water pouring from the ceiling", "FLOODING"],
    ["water is running down the walls", "FLOODING"],
    ["it is gushing out of the pipe", "FLOODING"],
    ["the water is up to my ankles", "FLOODING"],
    ["two feet of water in the garage", "FLOODING"],
    ["the cellar is completely full of water", "FLOODING"],
    ["the bathtub overflowed", "FLOODING"],
    ["my apartment is filling up with water", "FLOODING"],
    ["water is flowing into the living room", "FLOODING"],
    ["water is leaking badly through the ceiling", "FLOODING"],
    ["there's a huge leak and I can't stop it", "FLOODING"],
    ["rain is coming through the ceiling onto the lamp", "FLOODING"],
    ["rain is coming through the ceiling onto the lamp", "ELECTRICAL"],
    ["the bathroom light is full of water", "ELECTRICAL"],
    // Sewage.
    ["sewage coming up the shower", "SEWAGE"],
    ["human waste in the basement", "SEWAGE"],
    ["toilet is overflowing with sewage", "SEWAGE"],
    ["the sewer has backed up", "SEWAGE"],
    ["poo is coming back up the toilet", "SEWAGE"],
    ["dirty water from the toilet is coming up in the shower", "SEWAGE"],
    // Structure.
    ["ceiling collapsed in bedroom", "STRUCTURAL"],
    ["part of the roof fell in", "STRUCTURAL"],
    ["the ceiling is about to collapse", "STRUCTURAL"],
    ["a big sag, the ceiling is sagging", "STRUCTURAL"],
    ["the stairs gave way", "STRUCTURAL"],
    ["the railing on the balcony is wobbly", "STRUCTURAL"],
    ["the fire escape is coming away from the building", "STRUCTURAL"],
    ["plaster came down from the ceiling", "STRUCTURAL"],
    ["there is a crack in the wall and it is getting bigger", "STRUCTURAL"],
    ["roof blew off in the storm", "STRUCTURAL"],
    ["the ceiling is dropping", "STRUCTURAL"],
    ["floorboards gave way", "STRUCTURAL"],
    ["the porch roof is hanging off", "STRUCTURAL"],
  ])("fires on other wording: %j (%s)", (text, hazard) => {
    expect(hazards(text)).toContain(hazard);
  });

  it.each([
    // Denials.
    "There is no smell of gas",
    "I don't smell any gas",
    "I can\u2019t smell gas",
    "there is no smell of gas and no smell of burning",
    "no gas leak, just no hot water",
    "no smoke or sparks, the outlet just does not work",
    "no signs of flooding",
    "there is no carbon monoxide",
    "no headaches",
    "no water and no electricity",
    // Everyday reports.
    "my gas stove will not light",
    "The gas bill is wrong",
    "I would like a gas safety check",
    "CO detector needs a new battery",
    "the smoke detector chirps",
    "replace smoke alarm battery",
    "smoke alarm keeps beeping every minute",
    "my smoke alarm does not sound when I press test",
    "fire alarm test was yesterday",
    "lightbulb burned out",
    "water is burning hot",
    "the floodlight in the yard is broken",
    "the flood lights are broken",
    "the tap drips",
    "dripping tap in the bathroom",
    "slow drain",
    "no hot water since Monday",
    "my electric water heater is not working",
    "electric shower has no hot water",
    "the boiler is broken",
    "the main door is broken",
    "the bath plug is broken and there is no hot water",
    "paint is peeling on the ceiling",
    "paint fell off the wall",
    "wallpaper is coming off the wall",
    "the window does not close",
    "fridge is not cold",
    "door handle loose",
    "the tv cable is loose",
    "there is no gas",
    "there is gas central heating",
    "it's pouring rain outside",
    "small crack in the wall",
    "my neighbour smokes on the balcony",
    "carpet is coming away at the stairs",
    "the washing machine is not filling with water",
    "the motion detector light keeps going off",
  ])("stays quiet on everyday wording: %j", (text) => {
    expect(evaluateSafety(text)).toEqual([]);
  });

  // Accepted false alarms stay accepted on purpose.
  it.each([
    "picture fell from the wall",
    "the outlet in the bathroom is wet from cleaning",
  ])("prefers a false alarm on %j", (text) => {
    expect(evaluateSafety(text)).not.toEqual([]);
  });

  // Every phrase that review and QA found silent.
  it.each<Row>([
    [
      "the carbon monoxide alarm in the hall by the front door keeps beeping",
      "CARBON_MONOXIDE",
    ],
    [
      "the CO alarm in the upstairs back bedroom has been beeping",
      "CARBON_MONOXIDE",
    ],
    ["The CO alarm, it's beeping", "CARBON_MONOXIDE"],
    ["The carbon monoxide alarm. It will not stop.", "CARBON_MONOXIDE"],
    ["my C.O. alarm is beeping", "CARBON_MONOXIDE"],
    ["C.O alarm going off", "CARBON_MONOXIDE"],
    ["C O alarm going off", "CARBON_MONOXIDE"],
    ["C.O. alarm is ringing", "CARBON_MONOXIDE"],
    ["carbon monoxide alarm never went off before today", "CARBON_MONOXIDE"],
    ["the CO alarm has never beeped before", "CARBON_MONOXIDE"],
    ["the CO alarm wasn't beeping before, now it is", "CARBON_MONOXIDE"],
    [
      "The smoke alarm in the hallway outside the bedroom door is going off",
      "FIRE",
    ],
    ["the smoke alarm, it's going off", "FIRE"],
    ["the smoke alarm has never gone off before today", "FIRE"],
    ["oh no fire in the kitchen", "FIRE"],
    ["oh no smoke everywhere", "FIRE"],
    ["oh no gas leak", "GAS_LEAK"],
    ["oh no flooding in the bathroom", "FLOODING"],
    ["oh no sewage all over the floor", "SEWAGE"],
    ["help no no smoke coming from the oven", "FIRE"],
    ["no no no water everywhere", "FLOODING"],
    ["I have never seen smoke like it", "FIRE"],
    ["I've never seen flames that high", "FIRE"],
    ["never seen smoke that thick in here", "FIRE"],
    ["haven't seen smoke this thick in years", "FIRE"],
    ["we have never had flooding like it", "FLOODING"],
    ["I have never seen sparks like those", "ELECTRICAL"],
    ["never smelt gas as bad as this", "GAS_LEAK"],
    ["never had a gas smell as strong as today", "GAS_LEAK"],
    ["I didn't notice smoke at first", "FIRE"],
    ["there wasn't any smoke a minute ago", "FIRE"],
    ["No gas smell this morning. There is one now.", "GAS_LEAK"],
    ["No gas smell in the morning, a strong one tonight", "GAS_LEAK"],
    ["I can't smell gas but my neighbour can", "GAS_LEAK"],
    ["I smell\ngas", "GAS_LEAK"],
    ["Heavy smell\nof gas in the hallway", "GAS_LEAK"],
    ["the ceiling\ncollapsed", "STRUCTURAL"],
    ["Something smells in here. Gas?", "GAS_LEAK"],
    ["Strange smell in the kitchen, think it is gas", "GAS_LEAK"],
    ["Gas. I can smell it", "GAS_LEAK"],
    ["The smell. It's gas.", "GAS_LEAK"],
    [
      "there is a smell in the whole of the downstairs hallway and it is gas",
      "GAS_LEAK",
    ],
    ["Water, loads of it, coming through the ceiling", "FLOODING"],
    ["smell of burning hot plastic", "FIRE"],
    ["it smells like burning hot plastic in the hall", "FIRE"],
    ["the wall is burning hot", "FIRE"],
    ["the wall behind the heater is burning hot", "FIRE"],
    ["burning hot smell coming from the dryer", "FIRE"],
    ["the meter cupboard is burning hot", "FIRE"],
    ["the wallpaper came down with half the wall", "STRUCTURAL"],
    ["ceiling above the carpet fell in", "STRUCTURAL"],
    ["The stove knob broke off and now gas keeps coming out", "GAS_LEAK"],
    [
      "The gas line got hit while we were moving the range and now it's hissing",
      "GAS_LEAK",
    ],
    ["there's a funny gassy smell by the water heater", "GAS_LEAK"],
    ["Think we have a gas leek in the utility room", "GAS_LEAK"],
    [
      "there are exhaust fumes from the water heater filling the bathroom",
      "CARBON_MONOXIDE",
    ],
    ["wires are coming out of the wall where the light was", "ELECTRICAL"],
    ["The rain is coming in right on top of the electric heater", "ELECTRICAL"],
    ["plug socket has gone black", "ELECTRICAL"],
    ["the basement has filled up with water", "FLOODING"],
    [
      "THE CEILING IS LEAKING REALLY BADLY WATER IS COMING DOWN FAST",
      "FLOODING",
    ],
    ["the water heater has split and emptied all over the floor", "FLOODING"],
    [
      "Living room carpet is completely soaked and water keeps rising",
      "FLOODING",
    ],
    ["pipe busted in the wall water coming out everywhere", "FLOODING"],
    ["the ceiling is bulging with water", "FLOODING"],
    [
      "water wont stop coming out of the tap connection, it's pouring",
      "FLOODING",
    ],
    ["the toilet is backing up into the bathtub", "SEWAGE"],
    ["SEWER SMELL AND BROWN WATER COMING OUT OF THE DRAIN", "SEWAGE"],
    ["the drain outside is overflowing with toilet paper and filth", "SEWAGE"],
    ["the sewer pipe has cracked", "SEWAGE"],
    ["septic tank is overflowing", "SEWAGE"],
    [
      "waste water from upstairs is dripping through our ceiling and it smells like a toilet",
      "SEWAGE",
    ],
    ["dirty toilet water has come up through the sinks", "SEWAGE"],
    [
      "foul water overflowing from the drain next to the kids play area",
      "SEWAGE",
    ],
    [
      "a large chunk of plaster came crashing down from the ceiling",
      "STRUCTURAL",
    ],
    ["big chunk of plaster dropped from the ceiling", "STRUCTURAL"],
    ["my foot went through the floorboards", "STRUCTURAL"],
    ["the porch roof is hanging by a thread", "STRUCTURAL"],
    [
      "big cracks have appeared across the foundation and doors no longer close",
      "STRUCTURAL",
    ],
    ["the staircase is pulling away from the wall", "STRUCTURAL"],
    ["ceiling came in", "STRUCTURAL"],
    ["the ceiling has come through", "STRUCTURAL"],
  ])("fires on a reported miss: %j (%s)", (text, hazard) => {
    expect(hazards(text)).toContain(hazard);
  });

  it.each<Row>([
    ["carbon monoxide detector. Been flashing all morning.", "CARBON_MONOXIDE"],
    [
      "the CO monitor on the landing by the airing cupboard keeps sounding",
      "CARBON_MONOXIDE",
    ],
    ["C.O. detector chirping since lunch", "CARBON_MONOXIDE"],
    ["our C O sensor went off at 2am", "CARBON_MONOXIDE"],
    ["My CO alarm. Loud beeping.", "CARBON_MONOXIDE"],
    ["the CO alarm didn't go off before but it is now", "CARBON_MONOXIDE"],
    ["the gas alarm, it has been beeping", "GAS_LEAK"],
    [
      "gas detector in the kitchen near the back window has gone off",
      "GAS_LEAK",
    ],
    [
      "the smoke detector upstairs next to the baby's room has been going off",
      "FIRE",
    ],
    ["smoke alarm. Ringing and ringing.", "FIRE"],
    ["the fire alarm never used to ring, it's ringing now", "FIRE"],
    ["smoke alarm, won't stop", "FIRE"],
    ["oh no there is gas", "GAS_LEAK"],
    ["no no no the ceiling collapsed", "STRUCTURAL"],
    ["oh no burst pipe", "FLOODING"],
    ["I've never smelt burning like that", "FIRE"],
    ["never seen so many sparks", "ELECTRICAL"],
    ["we haven't had sewage come up like this in years", "SEWAGE"],
    ["there wasn't a gas smell an hour ago", "GAS_LEAK"],
    ["I didn't see the flames at first", "FIRE"],
    ["no smoke yesterday. Today there is.", "FIRE"],
    ["no sparks earlier, my husband saw some just now", "ELECTRICAL"],
    ["I couldn't smell gas but my daughter could", "GAS_LEAK"],
    [
      "nothing was leaking this morning, now water is pouring through the ceiling",
      "FLOODING",
    ],
    ["no way, the oven is on fire", "FIRE"],
    ["not joking gas leak", "GAS_LEAK"],
    ["no I smell gas", "GAS_LEAK"],
    ["can't see for smoke", "FIRE"],
    ["the balcony\nis falling off", "STRUCTURAL"],
    ["raw\nsewage in the bath", "SEWAGE"],
    ["carbon monoxide\nalarm is beeping", "CARBON_MONOXIDE"],
    ["There's a weird smell. Is it gas?", "GAS_LEAK"],
    ["Gas, strong smell", "GAS_LEAK"],
    ["I can smell something. It's melting.", "FIRE"],
    ["The water, it is coming through the kitchen ceiling", "FLOODING"],
    ["The smoke detector. It's going off.", "FIRE"],
    ["bare\nwires in the hall", "ELECTRICAL"],
    ["a smell in the bedroom that I am fairly sure must be gas", "GAS_LEAK"],
    ["the socket is burning hot", "ELECTRICAL"],
    ["burning hot rubber smell", "FIRE"],
    ["the cupboard door is burning hot", "FIRE"],
    ["a radiator pipe burst and the water is burning hot", "FLOODING"],
    ["paint is peeling and the ceiling has collapsed", "STRUCTURAL"],
    ["the carpet came away and the stairs gave way", "STRUCTURAL"],
    ["the fire door is broken and smoke is coming in", "FIRE"],
    ["behind the wallpaper the wall is crumbling", "STRUCTURAL"],
    ["the gas pipe got pierced when we drilled", "GAS_LEAK"],
    ["gas is coming out of the cooker knob", "GAS_LEAK"],
    ["gas leek by the meter", "GAS_LEAK"],
    ["a gassy odour in the hall", "GAS_LEAK"],
    ["boiler fumes are filling the house", "CARBON_MONOXIDE"],
    ["exhaust fumes from the furnace in the bedroom", "CARBON_MONOXIDE"],
    ["cables are poking out of the ceiling where the lamp was", "ELECTRICAL"],
    ["rain is dripping onto the electric meter", "ELECTRICAL"],
    ["the socket has turned brown", "ELECTRICAL"],
    ["the cellar has filled with water", "FLOODING"],
    ["the water tank split and drained all over the landing", "FLOODING"],
    ["water won't stop coming out of the pipe", "FLOODING"],
    ["the water keeps coming up through the floor", "FLOODING"],
    ["the sewage pipe is broken", "SEWAGE"],
    ["septic system is backing up", "SEWAGE"],
    ["brown water coming up through the bath", "SEWAGE"],
    ["the drain is overflowing in the yard", "SEWAGE"],
    ["foul water coming out of the toilet", "SEWAGE"],
    ["toilet backing up into the shower", "SEWAGE"],
    ["the soil pipe has burst", "SEWAGE"],
    ["lumps of plaster fell off the ceiling", "STRUCTURAL"],
    ["the ceiling came through in the night", "STRUCTURAL"],
    ["the chimney is hanging by a thread", "STRUCTURAL"],
    ["my leg went through the stair", "STRUCTURAL"],
    ["the wall is coming away from the house", "STRUCTURAL"],
    ["large cracks in the foundations", "STRUCTURAL"],
    ["no light in bathroom sparks from socket", "ELECTRICAL"],
    ["no water gas smell", "GAS_LEAK"],
    ["no lights smell gas", "GAS_LEAK"],
    ["no light there is smoke", "FIRE"],
    ["no water in kitchen flooding in bathroom", "FLOODING"],
    ["there is gas and no smell", "GAS_LEAK"],
    ["not in the kitchen the fire is in the hall", "FIRE"],
    ["no one home smoke coming from flat", "FIRE"],
    ["no gas smell\nsmoke everywhere", "FIRE"],
    ["no\ngas leak", "GAS_LEAK"],
    ["no gas smell. There is one now.", "GAS_LEAK"],
    ["no gas smell, my husband can", "GAS_LEAK"],
  ])("fires on the same class in other words: %j (%s)", (text, hazard) => {
    expect(hazards(text)).toContain(hazard);
  });

  it.each([
    "the tap water is burning hot",
    "the shower gets burning hot",
    "paint is coming off the wall",
    "the pipe did not burst, it is just a loose joint with a slow drip",
    "the gas fire surround is scratched",
    "the smoke alarm is hanging off the ceiling, it needs screwing back",
    "the pipe is not leaking, the seal just looks old",
    "the gas fire glass is cracked",
    "the smoke alarm has come off the ceiling and needs putting back",
    "the smoke alarm is not working",
    "smoke detector beeping every few minutes",
    "there is no burst pipe, only a dripping tap",
    "the bath water comes out burning hot",
    "The hall light is broken. The tap drips.",
    "The drain smells. The gas stove does not light.",
    "no water coming through the ceiling",
    "the CO alarm is not beeping",
    "we have no sewage problem",
    "no headaches or dizziness",
    "Replace the smoke alarm battery. Ring me first.",
  ])("stays quiet on the same class of harmless report: %j", (text) => {
    expect(evaluateSafety(text)).toEqual([]);
  });

  // Not understanding a sentence raises the alarm.
  it.each<[SafetyHazard, string, string]>([
    ["GAS_LEAK", "there is no smell of gas", "there is no yonder smell of gas"],
    [
      "CARBON_MONOXIDE",
      "there is no carbon monoxide",
      "there is no carbon monoxide yonder",
    ],
    ["FIRE", "I can't see any smoke", "I can't see any yonder smoke"],
    ["ELECTRICAL", "there are no sparks", "there are no sparks yonder"],
    ["FLOODING", "there is no flooding", "there is no yonder flooding"],
    ["SEWAGE", "there is no sewage", "there is no sewage yonder"],
    [
      "STRUCTURAL",
      "the ceiling has not collapsed",
      "the ceiling has not yonder collapsed",
    ],
  ])("denies %s only in words it knows: %j", (hazard, denial, unknown) => {
    expect(evaluateSafety(denial)).toEqual([]);
    expect(hazards(unknown)).toContain(hazard);
  });

  it.each<Row>([
    ["There's no smoke but the alarm in the hallway is going off", "FIRE"],
    ["an alarm keeps going off in the building", "FIRE"],
    ["the alarm on the landing is ringing", "FIRE"],
    [
      "the alarm in the hallway outside the back bedroom has been going off",
      "FIRE",
    ],
    ["The alarm in the hall. It's going off.", "FIRE"],
    ["there is an alarm upstairs and it won't stop", "FIRE"],
    ["an alarm is shrieking in the stairwell", "FIRE"],
    ["our CO2 alarm is beeping", "CARBON_MONOXIDE"],
    ["the co2 detector went off", "CARBON_MONOXIDE"],
    ["carbon dioxide alarm sounding", "CARBON_MONOXIDE"],
    ["CO\u2082 alarm keeps going off", "CARBON_MONOXIDE"],
    ["The carbon-dioxide detector, it's flashing", "CARBON_MONOXIDE"],
    ["the heater is burning hot", "FIRE"],
    ["the wall behind the radiator is burning hot", "FIRE"],
    ["the socket by the radiator is burning hot", "FIRE"],
    ["the washing machine is burning hot", "FIRE"],
  ])("fires on alarms and heat: %j (%s)", (text, hazard) => {
    expect(hazards(text)).toContain(hazard);
  });

  it.each([
    "my car alarm keeps going off",
    "the alarm on my car is going off",
    "the burglar alarm is going off",
    "the intruder alarm went off last night",
    "the security alarm keeps going off",
    "the door alarm is sounding",
    "the fridge alarm is going off",
    "my alarm clock keeps going off",
    "the alarm keeps beeping every minute",
    "the alarm is chirping",
    "the alarm won't stop chirping",
    "the alarm does not go off when I press test",
    "the alarm is not going off",
    "no alarm is going off",
    "please fit a co2 detector",
    "the co2 alarm needs a new battery",
    "the CO2 detector has not gone off",
    "when is the carbon dioxide alarm due for replacement",
    "the carbon monoxide alarm is hanging off the wall",
    "the radiator is burning hot",
    "radiators are burning hot",
    "the radiator in the bedroom is burning hot",
    "the radiator gets really burning hot",
  ])("stays quiet on alarms and heat: %j", (text) => {
    expect(evaluateSafety(text)).toEqual([]);
  });

  it.each<Row>([
    ["the ceiling by the smoke alarm is coming down", "STRUCTURAL"],
    ["the ceiling around the smoke detector came down", "STRUCTURAL"],
    ["the wall by the heat sensor is coming away", "STRUCTURAL"],
    ["the beeping CO detector has fallen down", "CARBON_MONOXIDE"],
    [
      "it keeps beeping and the CO alarm has come off the wall",
      "CARBON_MONOXIDE",
    ],
    ["I have never seen more smoke", "FIRE"],
    ["I've never seen more flames", "FIRE"],
    ["never smelt more gas", "GAS_LEAK"],
    ["the ceiling has never been sagging more", "STRUCTURAL"],
    ["no smoke in the kitchen, only in the hall", "FIRE"],
    ["no gas smell in the kitchen. It is in the hall.", "GAS_LEAK"],
    ["is there not a smell of gas", "GAS_LEAK"],
    ["is it not a gas smell in here", "GAS_LEAK"],
    ["do we not have a gas leak in the kitchen", "GAS_LEAK"],
    ["is there not smoke in the hall", "FIRE"],
    ["can it not be gas leaking in the kitchen", "GAS_LEAK"],
    ["is it not sewage in the garden", "SEWAGE"],
    ["are the walls not cracking", "STRUCTURAL"],
    ["the CO alarm is going crazy", "CARBON_MONOXIDE"],
    ["the carbon monoxide alarm is going mad", "CARBON_MONOXIDE"],
    ["No smoke, but the CO alarm is going mad", "CARBON_MONOXIDE"],
    ["the CO alarm is making a noise", "CARBON_MONOXIDE"],
    ["the CO alarm is on", "CARBON_MONOXIDE"],
    ["the CO alarm hasn't stopped all morning", "CARBON_MONOXIDE"],
    [
      "The alarm next to the boiler says CO and it is beeping",
      "CARBON_MONOXIDE",
    ],
    ["the smoke alarm is going mad", "FIRE"],
    ["the smoke alarm is making a noise", "FIRE"],
    ["the smoke alarm hasn't stopped all morning", "FIRE"],
    ["water is coming through his ceiling", "FLOODING"],
    ["water is coming through their ceiling", "FLOODING"],
    ["water is coming through the neighbour's ceiling", "FLOODING"],
    [
      "my neighbour downstairs says water is coming through her ceiling from our flat",
      "FLOODING",
    ],
    ["water is coming in from everywhere", "FLOODING"],
    ["the downstairs is swimming in water", "FLOODING"],
    ["there's so much water the rug is floating", "FLOODING"],
    [
      "the washing machine wont stop filling and it's spilling all over the kitchen floor",
      "FLOODING",
    ],
    ["heavy leak from the hot water tank, the floor is covered", "FLOODING"],
    ["the ceiling has given way", "STRUCTURAL"],
    ["the floor has given way", "STRUCTURAL"],
    ["part of the roof has given way", "STRUCTURAL"],
    ["the retaining wall has given way", "STRUCTURAL"],
    ["the whole ceiling is on the floor", "STRUCTURAL"],
    ["a beam in the loft has snapped", "STRUCTURAL"],
    ["the floor has sunk in the middle of the living room", "STRUCTURAL"],
    ["crack in the wall you can put your hand in", "STRUCTURAL"],
    [
      "the floor feels soft and bouncy and I am scared it will give way",
      "STRUCTURAL",
    ],
    ["gas is still coming out", "GAS_LEAK"],
    ["the gas is still flowing", "GAS_LEAK"],
    ["The hob wont turn off and gas is still flowing", "GAS_LEAK"],
    ["there is definitely gas in the air down here", "GAS_LEAK"],
    ["The pipe to the gas meter is broken", "GAS_LEAK"],
    [
      "my husband collapsed after being in the bathroom with the gas water heater",
      "CARBON_MONOXIDE",
    ],
    ["there was a flash and a bang from the meter cupboard", "ELECTRICAL"],
    ["dirty water is bubbling up through the shower drain", "SEWAGE"],
    ["drains are backing up and the smell is horrendous", "SEWAGE"],
    ["the toilet backed up and there is waste on the floor", "SEWAGE"],
    ["the toilet backed up all over the floor", "SEWAGE"],
    ["raw waste is coming up out of the ground outside the kitchen", "SEWAGE"],
    ["the waste pipe from the toilet is leaking all over the floor", "SEWAGE"],
    ["when next door flush their toilet it comes up in our bath", "SEWAGE"],
    ["the downstairs loo overflows with other people's waste", "SEWAGE"],
    [
      "the plaster next to the smoke alarm has come down off the ceiling",
      "STRUCTURAL",
    ],
    [
      "there's a crack and the wall behind the co sensor is falling away",
      "STRUCTURAL",
    ],
    ["the wires for the tv cable are melting", "ELECTRICAL"],
    ["the internet cable in the hall is hot and smoking", "FIRE"],
    ["the fire place gives me headaches when it is lit", "CARBON_MONOXIDE"],
    ["I have never seen more water flooding in", "FLOODING"],
    ["we've never had more sparks", "ELECTRICAL"],
    ["never been more smoke than this", "FIRE"],
    ["no smoke upstairs, only downstairs", "FIRE"],
    [
      "no smell of gas in the bedroom, it's coming from the kitchen",
      "GAS_LEAK",
    ],
    ["no sparks at the switch. It is at the socket.", "ELECTRICAL"],
    ["are we not flooding here", "FLOODING"],
    ["is that not smoke", "FIRE"],
    ["is the ceiling not collapsing", "STRUCTURAL"],
    ["can you not smell the gas", "GAS_LEAK"],
    ["does it not smell like gas to you", "GAS_LEAK"],
    ["the carbon monoxide detector has gone nuts", "CARBON_MONOXIDE"],
    ["our CO sensor is doing something weird", "CARBON_MONOXIDE"],
    ["the CO monitor light is red", "CARBON_MONOXIDE"],
    ["the CO alarm started up in the night", "CARBON_MONOXIDE"],
    ["co2 detector is kicking off", "CARBON_MONOXIDE"],
    ["the smoke detector is going nuts", "FIRE"],
    ["the fire alarm is making an awful racket", "FIRE"],
    ["the smoke alarm has not stopped since six", "FIRE"],
    ["the smoke detector in the loft is on", "FIRE"],
    ["the alarm in the corridor is going crazy", "FIRE"],
    ["The CO alarm. Still going.", "CARBON_MONOXIDE"],
    [
      "Our CO detector is in the hall. It has been flashing since lunch.",
      "CARBON_MONOXIDE",
    ],
    [
      "There is a CO alarm by the stairs. Been beeping all night.",
      "CARBON_MONOXIDE",
    ],
    ["The gas alarm. Keeps going off.", "GAS_LEAK"],
    ["The smoke alarm. Still ringing.", "FIRE"],
    ["The smoke detector upstairs. This has been going off for ages.", "FIRE"],
    ["Fire alarm in the lobby. Screaming.", "FIRE"],
  ])("fires on round-two wording: %j (%s)", (text, hazard) => {
    expect(hazards(text)).toContain(hazard);
  });

  it.each([
    "the boiler is bust",
    "our boiler is busted, no heating",
    "the radiator is bust",
    "the gas fire is not working",
    "the gas fire won't light",
    "my gas fire needs a service",
    "The smoke alarm needs a new battery. Also the toilet won't stop running.",
    "Please check the smoke alarm sometime. The boiler keeps going out.",
    "The tap won't stop dripping. Also the smoke alarm needs a new battery.",
    "My doorbell is not ringing. Also the smoke alarm needs a battery.",
    "There is no CO alarm in the flat. The neighbours are very loud.",
    "Can you install a CO detector? The extractor fan is loud.",
    "Please fit a CO alarm. The boiler light is flashing.",
    "Replace the gas detector battery. The oven light is flashing.",
    "I dropped a pan and chipped the floor",
    "the temperature has dropped and the walls are cold",
    "the drain outside is overflowing with rainwater",
    "the waste water pipe under the sink is dripping",
    "no gas smell from the cooker, it just will not light",
    "Please replace the CO alarm battery.",
    "We have no carbon monoxide detector.",
    "The CO detector in the hall is missing.",
    "Can someone fit a carbon monoxide alarm please",
    "The CO alarm has expired.",
    "The carbon monoxide alarm is not working.",
    "The smoke alarm needs a new battery. Also the heating won't turn off.",
    "Please test the smoke alarm. The bathroom fan is making a noise.",
    "The smoke alarm is on the landing ceiling.",
    "The smoke alarm is making a chirping noise every minute.",
    "the tv cable is loose",
    "my neighbour smokes on the balcony",
    "the fire door does not close",
  ])("stays quiet on round-two wording: %j", (text) => {
    expect(evaluateSafety(text)).toEqual([]);
  });

  it.each<Row>([
    ["The smoke alarms. They're going off.", "FIRE"],
    ["The CO alarm needs a battery. Constantly going off.", "CARBON_MONOXIDE"],
    ["The smoke alarm. This morning it started going off.", "FIRE"],
    ["The smoke alarm. Have been ringing all day.", "FIRE"],
    ["The smoke alarm. Which keeps screaming.", "FIRE"],
    [
      "The CO alarm has come off the wall. It keeps beeping.",
      "CARBON_MONOXIDE",
    ],
    ["The smoke alarm has fallen off. It's going off.", "FIRE"],
    ["help, gas fire!", "FIRE"],
    ["the gas fire caught the curtains", "FIRE"],
    ["the gas fire is on fire", "FIRE"],
    ["flames coming from the gas fire", "FIRE"],
    [
      "the waste water pipe under the sink has burst and it is everywhere",
      "FLOODING",
    ],
    ["the balcony has dropped a few inches", "STRUCTURAL"],
    ["the CO alarm needs looking at, it is going berserk", "CARBON_MONOXIDE"],
    ["the walls are cracking", "STRUCTURAL"],
    ["The smoke alarm. The beeping will not stop.", "FIRE"],
    ["Our smoke alarm. Really loud and won't stop", "FIRE"],
  ])("still fires beside the new exclusions: %j (%s)", (text, hazard) => {
    expect(hazards(text)).toContain(hazard);
  });

  it.each([
    "was there and there is no gas smell",
    "Can you help, the gas fire will not light",
    "the walls are not cracking",
    "the floor tiles are cracking",
    "the paint on the walls is cracking",
    "the smoke alarm needs a new battery. This morning the toilet would not stop running.",
  ])("still stays quiet with them: %j", (text) => {
    expect(evaluateSafety(text)).toEqual([]);
  });

  it.each<Row>([
    ["the waste water pipe under the sink is leaking", "SEWAGE"],
    ["the drains are overflowing with rain and filth", "SEWAGE"],
    ["the gas fire went bang", "FIRE"],
    ["It is beeping. It's the gas alarm.", "GAS_LEAK"],
    [
      "The CO alarm needs a battery. The light on it is flashing.",
      "CARBON_MONOXIDE",
    ],
  ])("keeps what the new exclusions could lose: %j (%s)", (text, hazard) => {
    expect(hazards(text)).toContain(hazard);
  });

  it.each<Row>([
    ["The smoke alarm in the hall. Please come. It is going off.", "FIRE"],
    ["The smoke alarm. I don't know why but it won't stop.", "FIRE"],
    [
      "The fire alarm. Everyone is outside, the thing is still ringing.",
      "FIRE",
    ],
    [
      "The smoke detector upstairs. We are worried. Still beeping loudly and won't stop.",
      "FIRE",
    ],
    ["The alarm in the hall. Please help. It keeps going off.", "FIRE"],
    ["There is an alarm upstairs. I can't find it. It is shrieking.", "FIRE"],
    [
      "the CO alarm is doing something odd and needs looking at",
      "CARBON_MONOXIDE",
    ],
    ["the CO alarm needs looking at", "CARBON_MONOXIDE"],
    ["the carbon monoxide detector, please come", "CARBON_MONOXIDE"],
    ["can we have a look at the CO alarm", "CARBON_MONOXIDE"],
    ["the CO alarm is on", "CARBON_MONOXIDE"],
    ["the CO alarm is on in the hall", "CARBON_MONOXIDE"],
    ["there is a CO alarm in the hall going crazy", "CARBON_MONOXIDE"],
    [
      "there is a CO alarm in the hall, it is doing something odd",
      "CARBON_MONOXIDE",
    ],
    [
      "The CO alarm is on the landing ceiling. It is acting strangely.",
      "CARBON_MONOXIDE",
    ],
    [
      "There is a CO alarm by the stairs. Been beeping all night.",
      "CARBON_MONOXIDE",
    ],
  ])(
    "joins a later clause and reads past vague upkeep: %j (%s)",
    (text, hazard) => {
      expect(hazards(text)).toContain(hazard);
    },
  );

  it.each([
    "The smoke alarm needs a new battery. Please come. The toilet won't stop running.",
    "Please check the smoke alarm sometime. It is not urgent. The boiler keeps going out.",
    "there is a CO alarm in the hall",
    "the CO alarm is on the landing ceiling",
    "There is a carbon monoxide detector in the back bedroom.",
    "we have a CO alarm",
    "The CO alarm is in the kitchen. The tap drips.",
    "There is a CO alarm in the hall. It needs a new battery.",
    "the CO alarm is not on",
    "the CO alarm has expired",
    "can we get a CO alarm",
    "The CO alarm has come off the wall",
  ])("stays quiet on another subject or a plain statement: %j", (text) => {
    expect(evaluateSafety(text)).toEqual([]);
  });

  it.each<Row>([
    ["the CO alarm started again even after a new battery", "CARBON_MONOXIDE"],
    [
      "the CO alarm came on again after I changed the battery",
      "CARBON_MONOXIDE",
    ],
    [
      "I replaced the batteries and the carbon monoxide alarm came on again",
      "CARBON_MONOXIDE",
    ],
    ["new battery in the CO alarm and it is still doing it", "CARBON_MONOXIDE"],
    [
      "I replaced the CO alarm and the new one is doing the same",
      "CARBON_MONOXIDE",
    ],
    [
      "we tested the CO alarm yesterday and today it started on its own",
      "CARBON_MONOXIDE",
    ],
    ["the CO alarm is broken and beeping", "CARBON_MONOXIDE"],
    ["the smoke alarm came on", "FIRE"],
    ["the smoke alarm started again", "FIRE"],
    ["the smoke alarm came on again in the night", "FIRE"],
    ["the fire alarm started", "FIRE"],
    ["the alarm came on again", "FIRE"],
    ["the smoke alarm won't be quiet", "FIRE"],
    ["the smoke detector in the loft is on", "FIRE"],
    ["Gas fire in the kitchen, please hurry", "FIRE"],
    ["the balcony is breaking away from the building", "STRUCTURAL"],
    ["the stairs have broken and are not safe", "STRUCTURAL"],
    ["the shower is filling up with toilet water", "SEWAGE"],
    [
      "the carbon monoxide detector came on after we put new batteries in",
      "CARBON_MONOXIDE",
    ],
    [
      "I changed the battery and the CO alarm is still doing it",
      "CARBON_MONOXIDE",
    ],
    ["The CO alarm was replaced. It is doing the same.", "CARBON_MONOXIDE"],
    ["the CO alarm was tested and then it came on", "CARBON_MONOXIDE"],
    ["the heat detector comes on every night", "FIRE"],
    ["the fire alarm has started again", "FIRE"],
    ["the smoke alarm in the hall is on", "FIRE"],
    ["the smoke detector on the landing ceiling is on", "FIRE"],
    ["The smoke alarm. It came on.", "FIRE"],
    ["The smoke alarm. Started again.", "FIRE"],
    ["the alarm started", "FIRE"],
    ["the smoke alarm will not be quiet", "FIRE"],
    ["gas fire, come quick", "FIRE"],
    ["urgent, gas fire in the lounge", "FIRE"],
    ["gas fire in the hall, ring 999", "FIRE"],
    ["the deck is breaking away from the wall", "STRUCTURAL"],
    ["the stairs have broken", "STRUCTURAL"],
    ["toilet water is filling the bath", "SEWAGE"],
    ["water from the toilet is coming up into the sink", "SEWAGE"],
    ["The smoke alarm downstairs is on", "FIRE"],
    ["the smoke alarm by the cooker is on", "FIRE"],
    ["The smoke alarm, the whole block can hear that going off", "FIRE"],
    ["the floor is sunken in the middle", "STRUCTURAL"],
  ])("fires on round-three wording: %j (%s)", (text, hazard) => {
    expect(hazards(text)).toContain(hazard);
  });

  it.each([
    "The heating is on, please change the battery in the smoke alarm.",
    "Can you change the smoke alarm battery while the heating is on",
    "Smoke alarm needs a battery. Also the hall light. It is on all night.",
    "the alarm code panel light is on",
    "The tap won't stop dripping, and the smoke alarm needs a new battery.",
    "the smoke alarm needs a battery and the tap won't stop dripping",
    "The smoke alarm needs a new battery, also the toilet won't stop running",
    "The smoke alarm needs testing, and the fridge is making a noise.",
    "I can't turn off the radiator. The smoke detector also needs a battery.",
    "The smoke alarm needs a new battery. Also the toilet is broken. It won't stop running.",
    "Please can someone check the CO alarm",
    "can someone check the carbon monoxide alarm",
    "please check the CO detector",
    "where is the CO alarm",
    "the carbon monoxide alarm certificate is due",
    "The CO alarm needs checking",
    "The CO alarm is broken",
    "The CO alarm is faulty",
    "When is the CO alarm service due?",
    "We need a CO alarm",
    "The sunken spotlight in the ceiling is broken",
    "The sunken bath by the wall is chipped",
    "the smoke alarm started chirping",
    "The smoke alarm needs a battery and the washing machine keeps going",
    "please test the smoke alarm, the dryer won't stop",
    "the smoke detector needs a battery, the oven timer is going off",
    "replace the smoke alarm battery, the boiler keeps going",
    "the CO alarm needs a battery and the fan is on",
    "the smoke alarm needs a battery, the phone started ringing",
    "The smoke alarm battery needs changing and I can't turn off the tap",
    "The smoke alarm needs a battery. It's raining and the gutter won't stop dripping.",
    "the heating came on and the smoke alarm needs a battery",
    "the CO alarm certificate is due and the boiler has started again",
    "we need a smoke alarm, the light is on in the hall",
    "please check the CO alarm when you service the boiler",
  ])("keeps what another subject does away from the alarm: %j", (text) => {
    expect(evaluateSafety(text)).toEqual([]);
  });

  // Words the alarm patterns repeat over, as hostile input.
  it.each([
    "'s",
    "alarm's",
    "it's ",
    "now ",
    "also ",
    "in the hall ",
    "since a ",
  ])("stays quick on a long run of %j", (unit) => {
    const started = Date.now();
    evaluateSafety(`the smoke alarm ${unit.repeat(2000)}`.slice(0, 2000));
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it.each<Row>([
    ["the fire alarm has just come on and everyone is leaving", "FIRE"],
    ["the smoke alarm has come on", "FIRE"],
    ["the alarm has come on", "FIRE"],
    ["the smoke alarm came back on", "FIRE"],
    ["the smoke alarm is back on", "FIRE"],
    ["the smoke alarm restarted", "FIRE"],
    ["the smoke alarm has restarted", "FIRE"],
    ["the smoke alarm has gone again", "FIRE"],
    ["the smoke alarm is still on", "FIRE"],
    ["the smoke alarm is now on and will not reset", "FIRE"],
    ["I can't turn off the kitchen smoke alarm", "FIRE"],
    ["we cannot turn off our landing fire alarm", "FIRE"],
    ["some alarm is beeping really loudly in the flat", "FIRE"],
    ["the gas alarm has come on", "GAS_LEAK"],
    ["the gas alarm is back on", "GAS_LEAK"],
    [
      "the CO alarm has come on again after I changed the battery",
      "CARBON_MONOXIDE",
    ],
    ["the CO alarm is back on after I replaced the battery", "CARBON_MONOXIDE"],
    ["the CO alarm restarted after the battery was changed", "CARBON_MONOXIDE"],
    [
      "the CO alarm has gone again since I changed the battery",
      "CARBON_MONOXIDE",
    ],
    ["the balcony broke away", "STRUCTURAL"],
    ["the balcony has broken away from the wall", "STRUCTURAL"],
  ])("fires on closing-round wording: %j (%s)", (text, hazard) => {
    expect(hazards(text)).toContain(hazard);
  });

  it.each([
    "The smoke alarm needs a new battery. Also the kitchen tap is leaking. It started yesterday.",
    "The CO alarm needs a new battery. Also the kitchen tap is leaking. It started yesterday.",
    "The gas detector needs a new battery. Also the kitchen tap is leaking. It started yesterday.",
    "Please replace the light switch next to the smoke alarm",
    "The wiring for the smoke detector needs checking",
    "The breaker for the smoke alarm is labelled wrong",
    "The gas fire in flat 112 won't light",
    "please come on Monday to fit the smoke alarm",
    "can someone look at the CO alarm",
    "the CO alarm is dusty",
    "the CO alarm is out of date, can I get a new one",
  ])("stays quiet on closing-round wording: %j", (text) => {
    expect(evaluateSafety(text)).toEqual([]);
  });

  // Every word negation.ts knows, in a report made of known words.
  it.each(
    [...new Set([...LINE_WORDS, ...LISTED_NOUNS])].filter(
      (word) => !SCOPE_WORDS.has(word),
    ),
  )("does not let %j carry a denial to a later report", (word) => {
    expect(hazards(`no ${word} sparks from the socket`)).toContain(
      "ELECTRICAL",
    );
  });

  it.each([...SCOPE_WORDS])(
    "does not let %j deny a report in a question",
    (word) => {
      expect(hazards(`is there not ${word} smoke`)).toContain("FIRE");
    },
  );

  it("negates only within a clause", () => {
    expect(hazards("not the boiler. Gas smell")).toContain("GAS_LEAK");
    expect(hazards("no, I smell gas")).toContain("GAS_LEAK");
    expect(hazards("no heating however smoke everywhere")).toContain("FIRE");
  });

  it("does not let a denial hide a later report in the same clause", () => {
    expect(hazards("no gas smell there and here a gas smell")).toContain(
      "GAS_LEAK",
    );
  });

  it("does not read the end of a word cut off far away as a negator", () => {
    expect(hazards(`piano ${"a ".repeat(49)}gas leak`)).toContain("GAS_LEAK");
  });

  it("has a phrase for every rule and no rule id twice", () => {
    const fired = new Set(
      [
        "gas smell",
        "gas leak",
        "carbon monoxide",
        "CO alarm beeping",
        "everyone is dizzy",
        "fire",
        "smell of melting",
        "smoke alarm going off",
        "sparks",
        "a bang from the fuse box",
        "electric shock",
        "exposed wires",
        "hot socket",
        "wet socket",
        "flooded",
        "burst pipe",
        "water gushing",
        "sewage",
        "ceiling collapsed",
      ].flatMap(rules),
    );
    const ids = SAFETY_RULES.map(({ id }) => id);

    expect(new Set(ids).size).toBe(ids.length);
    expect([...fired].sort()).toEqual([...ids].sort());
  });

  it("returns each rule once, however often it matches", () => {
    expect(evaluateSafety("gas leak. Another gas leak!")).toEqual([
      { rule: "GAS_ESCAPE", hazard: "GAS_LEAK" },
    ]);
  });

  it("gives the same answer when called again", () => {
    expect(evaluateSafety("gas leak")).toEqual(evaluateSafety("gas leak"));
  });

  it("returns nothing for empty text", () => {
    expect(evaluateSafety("")).toEqual([]);
  });

  it.each([
    "gas ",
    "smell ",
    "smel",
    "a",
    " ",
    "no ",
    "no gas smell ",
    "no smoke no fire no sparks ",
    "water ",
    "socket hot no ",
    "headache heater ",
    "everyone ",
    "ceiling ",
    "smoke alarm ",
    "co ",
    "piece of ",
    "never, ",
    "shock ",
    "gas. smell. ",
    "a,",
    "no gas\n",
    "no smoke or ",
    "co alarm beeping. ",
    "water, coming through the ceiling, ",
    "no no ",
  ])("stays fast on 2000 characters of repeated %j", (unit) => {
    const text = unit.repeat(Math.ceil(2000 / unit.length)).slice(0, 2000);
    const started = performance.now();

    evaluateSafety(text);
    evaluateSafety(`${text.slice(0, 1990)} gas smell`);

    expect(performance.now() - started).toBeLessThan(1000);
  });
});

describe("reportedHits", () => {
  it.each(Object.values(SafetyHazard))(
    "counts a ticked %s box as a rule hit",
    (hazard) => {
      expect(reportedHits([hazard])).toEqual([
        { rule: `REPORTED_${hazard}`, hazard },
      ]);
    },
  );

  it("counts a box once", () => {
    expect(reportedHits(["FIRE", "FIRE"])).toHaveLength(1);
  });

  it("returns nothing when no box is ticked", () => {
    expect(reportedHits([])).toEqual([]);
  });
});

describe("evaluateAnswer", () => {
  const hazardQuestions: [ClarificationKey, SafetyHazard][] = [
    ["SMELL_OF_GAS", "GAS_LEAK"],
    ["SMOKE_OR_BURNING", "FIRE"],
    ["SPARKS_OR_SHOCK", "ELECTRICAL"],
    ["WATER_NEAR_ELECTRICS", "ELECTRICAL"],
  ];

  it.each(hazardQuestions)("counts YES and NOT_SURE to %s", (key, hazard) => {
    for (const answer of ["YES", "NOT_SURE"]) {
      expect(evaluateAnswer(key, answer)).toEqual([
        { rule: `ANSWER_${key}`, hazard },
      ]);
    }
  });

  it.each(hazardQuestions)("ignores NO to %s", (key) => {
    expect(evaluateAnswer(key, "NO")).toEqual([]);
  });

  it.each<ClarificationKey>([
    "STILL_HAPPENING",
    "GETTING_WORSE",
    "WATER_ACTIVE",
    "HOME_SECURE",
  ])("raises nothing for %s", (key) => {
    expect(evaluateAnswer(key, "YES")).toEqual([]);
  });

  it("reads a text answer with the text rules", () => {
    expect(evaluateAnswer("WHERE_EXACTLY", "where the gas smell is")).toEqual([
      { rule: "GAS_SMELL", hazard: "GAS_LEAK" },
    ]);
    expect(evaluateAnswer("WHERE_EXACTLY", "the kitchen")).toEqual([]);
  });
});
