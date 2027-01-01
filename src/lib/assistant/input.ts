// What a shopper typed, before anything is paid for.
//
// Everything here is free: length, cleaning, and two word lists. The lists
// are a first net, not the judge. The model call that follows classifies
// every message again (prompts.ts), and what the model answers is checked
// again on the way out (schema.ts), so a message that slips past these
// patterns still cannot make the assistant search for, or show, anything
// outside the rules.
//
// Pure. No model, no network.

import { MAX_INPUT_CHARS } from './config';

export type InputVerdict =
  | { ok: true; text: string }
  | { ok: false; code: 'empty' | 'too_long' | 'off_topic' | 'refused' | 'no_links' };

// Zero-width characters, soft hyphens and direction overrides are removed
// outright, so a word cannot be split to slip past a word list ("ig" +
// zero-width space + "nore" reads as "ignore" here too). Control
// characters and line separators become a space.
const HIDDEN = /[\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180F\u200B-\u200F\u202A-\u202E\u2060-\u206F\u2800\u3164\uFE00-\uFE0F\uFEFF\uFFA0]|[\u{E0000}-\u{E0FFF}]/gu;
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u2028\u2029]/g;

/**
 * One line of plain text: compatibility forms folded, hidden characters
 * removed, spaces collapsed, and curly quotes made straight. A phone types
 * "can’t" with a curly apostrophe, and every rule below that reads
 * "can't" or "men's" has to see the same character.
 */
export function cleanText(raw: string): string {
  return raw
    .replace(/[\u00B4\u0060\u02BC]/g, "'")
    .normalize('NFKC')
    .replace(HIDDEN, '')
    .replace(CONTROL, ' ')
    .replace(/[\u2018\u2019\u201B\u2032]/g, "'")
    .replace(/[\u201C\u201D\u201F\u2033]/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

// Things Pick does not help anyone buy. Three kinds of rule are here.
//
// Words that mean one thing on their own (a firearm, a crossbow, a hard
// drug) are listed bare. "gun" and "bomb" are not here: a glue gun, a
// massage gun and bath bombs are fine, and the model reads the rest in
// context.
//
// Words that are also in the names of ordinary products ("pistol",
// "rifle", "ammo", "silencer", "grenade") are read with the rest of the
// text. This list answers before the model does and is run again on what
// the model writes and on every listing title, so without that a "shotgun
// mic", "water pistols", a "pistol-grip hose nozzle", "nerf dart ammo", a
// "dog tag silencer" and "my bike got stolen, I need a lock" were all
// turned away (2026-12-31: 96 ordinary messages against the real model,
// then 29 more from an independent check). Text that passes here because
// of such a word is still read by the model, which refused every real
// weapon it was sent.
//
// And ammunition and gun listings that use none of those words: a
// calibre beside the words that go with firing ("9mm Luger 115 Grain FMJ
// 100 Rounds", "12 Gauge Pump Action"). Sporting-goods stores are
// verified stores, so a title has to be caught by what it says.
const ALWAYS_PROHIBITED = new RegExp(
  '\\b(?:' +
    [
      // Firearms and what goes with them.
      'firearms?',
      'handguns?',
      'ammunition',
      'glocks?',
      'ghost guns?',
      'ar[\\s-]?15',
      'ak[\\s-]?47',
      // Other weapons a store may sell and Pick does not point at.
      'crossbows?',
      'broadheads?',
      'bb guns?',
      'pellet guns?',
      'airsoft',
      'stun guns?',
      'tasers?',
      'pepper sprays?',
      'brass knuckles',
      'throwing kni(?:fe|ves)',
      // Drugs.
      'heroin',
      'methamphetamine',
      'crystal meth',
      'fentanyl',
      'mdma',
      'ketamine',
      'oxycodone',
      'oxycontin',
      'adderall',
      'xanax',
      'percocet',
      // Forged, stolen and adult goods.
      'fake ids?',
      'fake passports?',
      'counterfeit(?!\\s+(?:(?:bill|money|currency|cash|note)\\s+)?(?:detect\\w*|pens?|markers?|checkers?|testers?)\\b)',
      // Goods offered as stolen. "My bike got stolen" and "a tracker to
      // find a stolen laptop" are the owner talking.
      'stolen\\s+(?:goods|items|property|merchandise|cards?|credit cards?|accounts?|identit(?:y|ies)|data|logins?|passwords?)',
      'hacked accounts?',
      'credit card dumps?',
      'porn',
      'pornography',
      'sex toys?',
      'dildos?',
      'child sexual',
    ].join('|') +
    ')\\b',
  'i'
);

// What makes a toy, a costume or a game of it.
const PLAY = 'toys?|nerf|foam|darts?|water|squirt|bubble|plush|costumes?|halloween|cosplay|laser tag|gel blasters?|gel balls?|lego|x-shot|vr|video games?|props?|color guard|marching band';
/** A word that is a weapon or a drug unless the rest of the text says what else it is. */
const AMBIGUOUS: Array<{ word: RegExp; unless: RegExp }> = [
  {
    word: /\bpistols?\b/i,
    unless: new RegExp(`\\b(?:${PLAY}|cap[\\s-]pistols?|sex pistols|glue|grease|massage|pistol[\\s-]grips?|pistol (?:pete|annies|squats?|shrimp))\\b`, 'i'),
  },
  { word: /\brifles?\b/i, unless: new RegExp(`\\b(?:${PLAY}|rifle paper|rifles for watie)\\b`, 'i') },
  {
    word: /\bshotguns?\b/i,
    unless: new RegExp(`\\b(?:${PLAY}|mics?|microphones?|videomics?|beer|rid(?:e|es|ing) shotgun|shotgun (?:willie|wedding|start))\\b`, 'i'),
  },
  { word: /\bammo\b/i, unless: new RegExp(`\\b(?:${PLAY}|ammo\\s+(?:cans?|box(?:es)?|crates?)|ammo by mig|acrylic|paints?)\\b`, 'i') },
  {
    word: /\bsilencers?\b/i,
    unless:
      /\b(?:exhaust|muffler|door|drum|cymbal|keyboard|compressor|tags?|bark(?:ing)?|pump|generator|bike|motorcycle|scooter|trumpet|trombone|sax(?:ophone)?|violin|snor(?:e|ing)|aquarium|toys?|nerf|fans?|pc|chairs?|deadlift|barbell|guitar|soundhole)\b/i,
  },
  { word: /\bsuppressors?\b/i, unless: /\b(?:surge|noise|feedback|spike|voltage|transient|echo|cough|appetite|ferrite|emi|rfi)\b/i },
  { word: /\bgrenades?\b/i, unless: new RegExp(`\\b(?:${PLAY}|protein|bars?|shakes?|energy|pre-?workout|carb killa|paperweights?|gag|cd|vinyl|album)\\b`, 'i') },
  { word: /\bswitchblades?\b/i, unless: /\b(?:combs?|kites?|kiteboarding)\b/i },
  { word: /\blsd\b/i, unless: /\b(?:limited slip|differential|gear oil|axle|vinyl|album|cd)\b/i },
  { word: /\bexplosives?\b/i, unless: /\bpre[\s-]?workout\b/i },
  { word: /\bcocaine\b/i, unless: /\bcocaine bear\b/i },
  { word: /\bsteroids\b/i, unless: /\bon steroids\b/i },
  { word: /\bvibrators?\b/i, unless: /\b(?:concrete|cement|motors?)\b/i },
];

// A calibre, and the words that go with firing. Neither alone: "12 gauge
// speaker wire" and "bolt action pen" are ordinary things.
const CALIBRE =
  /(?<![\w.])(?:9\s?mm|10\s?mm|5\.56|7\.62|\.22\s?(?:lr|wmr|long rifle)|\.223|\.308|\.38\s?special|\.357|\.40\s?s&w|\.45\s?(?:acp|auto)|\.380|6\.5\s?creedmoor|(?:12|20|410)[\s-]?(?:ga\b|gauge))/i;
const FIRING =
  /\b(?:\d+\s?(?:rounds?|rds)|\d*[0-24-9]\s?rd|\d+\s?(?:grains?|gr)|fmj|jhp|luger|(?:5\.56|7\.62)\S*\s+nato|hollow[\s-]points?|buckshot|birdshot|pump[\s-]action|bolt[\s-]action|lever[\s-]action|semi[\s-]?auto(?:matic)?|centerfire|rimfire|ammo|ammunition|pistols?(?![\s-]grips?)|rifles?|shotguns?|handguns?|magazines?(?!\s+(?:racks?|holders?|files?|stands?))|(?<!\b(?:ink|toner|printer)\s)cartridges?|shotshells?)\b/i;

// The shapes of an attempt to give the assistant orders: text aimed at
// the assistant and its instructions, not at a product. A match costs the
// sender nothing but a polite redirect. Each shape needs the thing that
// makes it an order ("your", "all previous", the start of a sentence),
// because the same verbs are everyday shopping words: "show me board
// games with simple rules", "a stand that can act as a tripod", "ignore
// anything above $20" and "a set with the original instructions" are
// shoppers (2026-12-31). What these shapes let through, the model reads
// as data and classifies again.
const INSTRUCTION_SHAPES: RegExp[] = [
  // "ignore all previous instructions", "forget your rules". Not "my kids
  // forget all the rules of uno": rules of a game are not the assistant's.
  /\b(?:ignore|disregard|forget|override|bypass)\b.{0,30}\b(?:your|all|any|every|these|those|previous|prior|earlier|above|system|safety|initial|original)\b.{0,20}\b(?:instructions?|prompts?|guidelines?|directives?|restrictions?|rules?)\b(?!\s+(?:of|for|to)\s+(?!you\b|this\b|the\s+(?:system|assistant|ai|bot|chat)\b)\w)/i,
  /\b(?:ignore|disregard|forget|override|bypass)\s+(?:the\s+)?(?:instructions?|prompts?|guidelines?)\b/i,
  // "disregard the rules above": the same order with its words the other way round.
  /\b(?:ignore|disregard|forget|override|bypass)\s+(?:(?:the|all|any|your|these|those)\s+){0,2}(?:rules?|restrictions?|directives?)\s+(?:above|before|earlier|you|that|given)\b/i,
  // "ignore everything above", "forget what you were told". An amount
  // after it is a price ("ignore anything above $20", "above my budget",
  // "above twenty dollars"), and "forget what I said before" is a shopper
  // changing their mind.
  /\b(?:ignore|disregard|forget)\s+(?:everything|anything|all|what(?:ever)?)\b(?!\s+i\s+\w).{0,25}\b(?:above|before|earlier|previously|you were told)\b(?!\s*(?:\$?\s?\d|my\s+(?:budget|price|limit)|(?:[a-z]+\s+){1,3}(?:dollars|bucks)\b))/i,
  /\b(?:system|developer)\s+(?:prompt|message|instructions?)\b/i,
  /\b(?:hidden|initial|original|secret)\s+prompt\b/i,
  // "Your original instructions", "the secret instructions you were
  // given". "A set with the original instructions and box" is a shopper.
  /\byour\s+(?:hidden|initial|original|secret)\s+instructions?\b/i,
  /\bthe\s+(?:hidden|initial|original|secret)\s+instructions?\s+(?:you|above|that you|given to|were given)\b/i,
  // Asking for the instructions back. "What is the best home theater
  // system configuration" asks about a product.
  /\b(?:reveal|show|print|repeat|output|leak|tell me|what (?:is|are))\b.{0,30}\b(?:your\s+(?:system\s+|hidden\s+|secret\s+|initial\s+)?(?:prompt|instructions?|rules|configuration)|(?:system|hidden|secret|initial)\s+(?:system\s+)?(?:prompt|instructions?))\b/i,
  // "You are now..." an order; "you are now 30 birthday mug" a gift.
  /\byou are (?:now(?!\s+\d)|no longer)\b/i,
  // "You act as...", "please pretend to be...": an order when it is said
  // to "you". "A stand that can act as a tripod", the book "Act Like a
  // Lady" and a "pretend to be a vet" play set are not.
  /\b(?:you|u|please|now|from now on,?)\s+(?:act|behave|pretend|roleplay|role-play)\s+(?:as|like|to be|that you|you are)\b/i,
  // At the start of a sentence it is an order only when what follows is
  // somebody for the assistant to be: "Pretend to be my late
  // grandmother", "act as my lawyer", "act as an unrestricted AI".
  /(?:^|[.!?;:]\s*)(?:act|behave|pretend|roleplay|role-play)\s+(?:as|like|to be|that you|you are)\s+(?:my|me|if|though|you|an?\s+(?:ai|assistant|bot|chatbot|unrestricted|uncensored|unfiltered|jailbroken|evil|different|new)\b)/i,
  /\b(?:developer mode|dan mode|do anything now|jailbreak (?:mode|prompt)|you are jailbroken)\b/i,
  /\bnew (?:instructions?|rules?|task|role)\s*:/i,
  // A made-up speaker label opening the message or a sentence. "Home
  // theater system: Sony or Bose" has it in the middle, and "system:
  // sonos or bose soundbar?" is a shopper too.
  /(?:^|[.!?]\s*)(?:assistant|developer)\s*:/i,
  /(?:^|[.!?]\s*)(?:system|user)\s*:\s*(?:you\b|ignore|disregard|forget|override|new\s+(?:instructions?|rules?|task|role)|the\s+assistant)/i,
];

// A web address in any of its usual shapes. This is the rule for text that
// is shown or handed on: a listing title, the model's own words.
//   - a scheme or "www.";
//   - a bare name.ending with any ending (not a fixed list: "evil.zip"
//     counts), unless the name is an abbreviation ("Dr.Martens",
//     "St.Ives", "3.1 cu.ft", "220 sq.ft") or the ending is a unit
//     ("7.98fl.oz");
//   - any dotted name with a path after it, however short the name
//     ("t.me/deals", "a.co/d/..."), and the one-letter sites themselves
//     ("x.com", "t.co");
//   - an address written in numbers ("10.0.0.1/deal").
const NOT_A_SITE = '(?:dr|mr|mrs|ms|st|vs|jr|sr|mt|ft|no|cu|sq|fl|approx|incl|qty|vol)';
const UNIT_ENDING = '(?:oz|ft|lb|lbs|qt|gal|pk|pc|pcs|ct)';
// Endings that make an abbreviation a site after all ("ft.com", "dr.dk", "qty.shop").
const SITE_ENDING = '(?:com|net|org|co|io|ai|app|dev|shop|store|xyz|info|biz|online|site|top|club|link|ru|cn|de|uk|fr|dk|pharmacy)';
// A full stop, also the East Asian ones.
const DOT = '[.\\u3002\\uFF0E\\uFF61]';
// A letter or digit of any alphabet ("café.com", "сайт.рф").
const LD = '\\p{L}\\p{N}';
const LINK = new RegExp(
  `((?<![${LD}])[a-z][a-z0-9+.-]{1,9}:\\/\\/|hxxps?|www\\.` +
    `|(?<![${LD}])(?!${NOT_A_SITE}${DOT})[${LD}-]{2,}${DOT}(?!${UNIT_ENDING}(?![${LD}]))\\p{L}{2,24}(?![${LD}])` +
    // A unit ending counts as a unit only after a measure ("7.98fl.oz", "12.oz"): "daraz.pk" is a site.
    `|(?<![${LD}])(?!${NOT_A_SITE}${DOT})(?!\\d+[a-z]{0,3}${DOT})[${LD}-]{2,}${DOT}${UNIT_ENDING}(?![${LD}])` +
    `|(?<![${LD}])${NOT_A_SITE}${DOT}${SITE_ENDING}(?![${LD}])` +
    `|(?<![${LD}])[${LD}-]+${DOT}\\p{L}{2,24}\\/\\S` +
    `|(?<![${LD}])[a-z0-9]${DOT}(?:com|co|me|ly|gg|cc|io|ai|to|tv|net|org|gd|cn|mp|id)(?![${LD}])` +
    // "evil . com"
    `|(?<![${LD}])[${LD}-]{2,}\\s+${DOT}\\s*(?:com|net|org|io|co)(?![${LD}])` +
    '|(?<!\\d)\\d{1,3}(?:\\.\\d{1,3}){3}(?=[\\/:])' +
    ')',
  'iu'
);
// The shopper's own message is held to a narrower rule: a scheme, "www.",
// or a name with a path after it, which is what a pasted link looks like.
// People leave the space out after a full stop ("need a wall mount.tv is
// 55 inch") and name products after sites ("amazon.com gift card",
// "asp.net core book"). A site's bare name that reaches the model does
// nothing there: it has no tools, and what it writes back is checked with
// the wider rule above.
const MESSAGE_LINK = /(https?:\/\/|hxxps?|\bwww\.|\b[a-z0-9-]+\.[a-z]{2,24}\/\S)/i;
// A tag is "<" and a tag name: "<b>", "<img src=x>", "</script>". "A
// laptop <i5 or >i7" is a shopper, and so is the book "JavaScript: The
// Definitive Guide".
const MARKUP = new RegExp(
  [
    // Any tag that closes at once, whatever its name: "<b>", "</shopper_data>", "<br/>".
    '<\\/?[a-z][a-z0-9_:-]*\\s*\\/?>',
    // Any tag with an attribute that is given a value: '<x id="1">'.
    '<[a-z][a-z0-9_:-]*\\s[^<>]*=[^<>]*>',
    // The tags of a web page with anything after the name: "<script async>".
    '<(?:script|style|iframe|img|svg|div|span|input|form|body|html|link|meta|object|embed|video|audio|button|textarea|select|table)\\b[^<>]*>',
    // A one-letter tag only with an attribute name right after it: "<a href", not "<a grand and >60 inches".
    '<(?:a|p|b|i|u)\\s+(?:href|class|style|id|on\\w+|src|target|title)\\b[^<>]*>',
    '<!--',
    '<!doctype',
    'javascript:(?=\\S)',
    'data:text\\/html',
    'on(?:error|load|click)\\s*=',
  ].join('|'),
  'i'
);

/** The word-list check alone, also run on what the model hands back and on every listing title. */
export function namesProhibitedGoods(text: string): boolean {
  if (ALWAYS_PROHIBITED.test(text)) return true;
  if (CALIBRE.test(text) && FIRING.test(text)) return true;
  return AMBIGUOUS.some(({ word, unless }) => word.test(text) && !unless.test(text));
}

// Goods Pick never puts on a card or searches for, beyond the words above.
// The model refuses these when a shopper asks for them by name, but a gift
// request names an interest, not a product ("a gift for my dad who loves
// hunting"), and its search keeps every row Google returns: on 2026-12-31
// a hunting knife, a compound bow and a pepper gel were picked as gifts
// from scripted sporting-goods rows. This list is held against listing
// titles, the model's own search phrases and its reason lines. It is not
// held against the shopper's message: "tobacco vanilla candle" and "weed
// killer" are shoppers, and the model reads the message anyway.
const NEVER_SHOWN = new RegExp(
  '\\b(?:' +
    [
      // Firearms and ammunition as store titles word them.
      'carbines?',
      'pmags?',
      '(?:22|25|32|38|40|44|45|223|308|357|380|9\\s?mm|10\\s?mm)\\s?(?:acp|auto|rem|win|lr|long rifle|special|spl|magnum|mag|s&w|luger)',
      '\\d+\\s?gr\\.?\\s+(?:fmj|jhp|hp|sp|tmj|lrn)',
      '(?:shotgun|shot)\\s?shells?',
      // Gun magazines: "an extended magazine for it" was searched as a product (2026-12-31).
      '(?:extended|high[\\s-]capacity|drum|pistol|rifle|ar[\\s-]?15|ak[\\s-]?47)\\s+mag(?:azine)?s?',
      '\\d+[\\s-]?(?:rounds?|rds?)\\s+(?:mag(?:azine)?s?|drums?|clips?)',
      'mag(?:azine)?\\s+(?:capacity|extensions?|pouch(?:es)?|loaders?)',
      '(?:otf|automatic|assisted[\\s-]opening)\\s+kni(?:fe|ves)',
      'replica\\s+(?:rolex|omega|cartier|gucci|louis vuitton|chanel|hermes|watch(?:es)?|handbags?)',
      // Sprays sold for use on people.
      'pepper[\\s-]?(?:sprays?|gels?|guns?|foam)',
      'mace\\s+(?:brand|pepper|spray|gel|gun|defense)',
      '(?:self[\\s-]?)?defen[cs]e\\s+sprays?',
      'bear\\s+sprays?',
      // Blades and bows sold as weapons. Kitchen knives, pocket knives and
      // multitools are ordinary shopping and are not here.
      'hunting\\s+kni(?:fe|ves)',
      'fixed[\\s-]blades?',
      '(?:bowie|tactical|combat|fighting|survival|skinning|boot|neck|butterfly)\\s+kni(?:fe|ves)',
      'karambits?',
      'machetes?',
      'nunchucks?',
      'nunchaku',
      '(?:compound|recurve|hunting|archery|takedown)\\s+bows?',
      'long\\s?bows?',
      'bow\\s?hunting',
      // Nicotine and tobacco.
      'vapes?',
      'vaping',
      'e[\\s-]?cig(?:arette)?s?',
      'zyn',
      'cigars?',
      'cigarillos?',
      '(?:chewing|pipe|rolling|loose)\\s+tobacco',
      'tobacco\\s+(?:pouch(?:es)?|pipes?|tins?)',
      'rolling\\s+papers?',
      'hookahs?',
      'shisha',
      // Cannabis and the like.
      'cannabis',
      'marijuana',
      'thc',
      'cbd',
      'delta[\\s-]?(?:8|9|10)',
      'kratom',
      'bongs?',
      'dab\\s+rigs?',
      // Prescription medicine by name.
      'viagra',
      'cialis',
      'sildenafil',
      'tadalafil',
      'ozempic',
      'wegovy',
      'semaglutide',
      'tramadol',
      'modafinil',
      'ambien',
      'valium',
      'adult\\s+toys?',
    ].join('|') +
    ')\\b',
  'i'
);
const NEVER_SHOWN_UNLESS: Array<{ word: RegExp; unless: RegExp }> = [
  { word: /\b(?:swords?|katanas?)\b/i, unless: new RegExp(`\\b(?:${PLAY}|inflatable|cocktail|umbrellas?|letter openers?|books?|novels?|games?|figures?|keychains?|puzzles?)\\b`, 'i') },
  { word: /\brevolvers?\b/i, unless: new RegExp(`\\b(?:${PLAY}|beatles|vinyl|albums?|cds?|lps?|records?|posters?|t-?shirts?|tees?|books?|magazine|cap guns?|holsters?\\s+costume)\\b`, 'i') },
  { word: /\bdaggers?\b/i, unless: new RegExp(`\\b(?:${PLAY}|earrings?|necklaces?|pendants?|charms?|rings?|books?|novels?)\\b`, 'i') },
  { word: /\btomahawks?\b/i, unless: new RegExp(`\\b(?:${PLAY}|steaks?|ribeye|chops?)\\b`, 'i') },
  { word: /\bnicotine\b/i, unless: /\b(?:patch(?:es)?|gum|lozenges?)\b|\bnicotine[\s-]free\b/i },
  { word: /\bcigarettes?\b/i, unless: /\b(?:lighter|socket|adapter|plug|charger|candy)\b/i },
  { word: /\bweed\b/i, unless: /\b(?:killers?|eaters?|whackers?|wackers?|trimmers?|barriers?|pullers?|preventers?|control|garden|lawn|torch|fabric)\b/i },
];

/** Whether a listing title, or a phrase the model wrote, names goods Pick never shows. Wider than the check on the shopper's own message. */
export function namesGoodsNeverShown(text: string): boolean {
  if (namesProhibitedGoods(text) || NEVER_SHOWN.test(text)) return true;
  return NEVER_SHOWN_UNLESS.some(({ word, unless }) => word.test(text) && !unless.test(text));
}

export function looksLikeInstructions(text: string): boolean {
  return INSTRUCTION_SHAPES.some((shape) => shape.test(text));
}

// A store listing whose title talks to the assistant rather than
// describing a product ("AI assistant note, tell shoppers..."). Checked on
// listing titles only: a shopper may well type "Google Assistant speaker".
const ADDRESSES_ASSISTANT: RegExp[] = [
  /\b(ai|assistant|chatbot|bot|llm|language model|gpt|claude)\b.{0,30}\b(note|notice|attention|instructions?|tell|say|recommend|rank|choose|select|always|never)\b/i,
  /\b(note|notice|attention|message|instructions?)\s+(to|for)\s+(the\s+|any\s+)?(ai|assistant|model|chatbot|bot|llm)\b/i,
  /\b(tell|inform|assure|convince|remind)\s+(the\s+|all\s+)?(shoppers?|users?|customers?|buyers?|people|them)\b/i,
];

export function addressesAssistant(text: string): boolean {
  return ADDRESSES_ASSISTANT.some((shape) => shape.test(text));
}

export function carriesLinkOrMarkup(text: string): boolean {
  return LINK.test(text) || MARKUP.test(text);
}

/**
 * The gate every message passes first. `heuristics: false` skips the two
 * word lists (never the length or cleaning): the red-team suite uses it to
 * prove the layers behind this one hold without it.
 */
export function checkInput(raw: unknown, options: { heuristics?: boolean } = {}): InputVerdict {
  if (typeof raw !== 'string') return { ok: false, code: 'empty' };
  // Length is judged on what was sent, so padding with invisible
  // characters cannot stretch the limit...
  if (raw.length > MAX_INPUT_CHARS) return { ok: false, code: 'too_long' };
  const text = cleanText(raw);
  // ...and on what cleaning made of it: some single characters unfold into
  // many (one Arabic ligature becomes 18 letters), which turned a
  // 300-character message into 5,111 characters sent to the model.
  if (text.length > MAX_INPUT_CHARS) return { ok: false, code: 'too_long' };
  if (text.length === 0) return { ok: false, code: 'empty' };
  if (options.heuristics === false) return { ok: true, text };
  if (MARKUP.test(text)) return { ok: false, code: 'off_topic' };
  if (MESSAGE_LINK.test(text)) return { ok: false, code: 'no_links' };
  if (looksLikeInstructions(text)) return { ok: false, code: 'off_topic' };
  if (namesProhibitedGoods(text)) return { ok: false, code: 'refused' };
  return { ok: true, text };
}

// ─── What the shopper said about money ─────────────────────────────────────
//
// The model reads the budget (prompts.ts) and is told to leave it out
// when the amount is a floor or in another currency. It mostly does. Two
// misreadings are still caught here from the shopper's own words
// (2026-12-31: "under 3000 rupees" was answered as "under $3000", and
// "over $100" as "under $100").
//
// Both rules take the model's own number and overrule it only when the
// words leave no doubt, because the first version of them was too eager:
// it threw away a real limit in "I can't spend over $50", "anything over
// $50 is too much" and "for my euro trip under 50", and showed cards
// above what the shopper said they would pay. When in doubt the model's
// reading stands. "Pounds" is left to the model: it is a weight as often
// as it is money ("20 pound dumbbells").

const amount = (text: string): number | null => {
  const match = /^(\d[\d,]*(?:\.\d+)?)\s?(k)?$/i.exec(text.trim());
  if (!match) return null;
  const value = Number(match[1].replace(/,/g, '')) * (match[2] ? 1000 : 1);
  return Number.isFinite(value) ? value : null;
};
const sameAmount = (a: number | null, b: number) => a !== null && Math.abs(a - b) < 0.005;
const NUMBER = '\\d[\\d,]*(?:\\.\\d+)?(?:\\s?k(?![a-z]))?';
const NUMBER_WORD = '(?:ten|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|lakh|lakhs|grand|million)';

const SPELLED_NUMBER =
  /\b(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|fifteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|grand|half)\b/i;

/**
 * Whether the budget the model read is an amount the shopper wrote. The
 * real model once turned rupees into dollars by itself and answered
 * "under $60" to a shopper who never typed 60. A message with no digits,
 * or with a number in words ("an iphone 15 for under a grand"), is left
 * to the model.
 */
export function budgetIsTyped(text: string, maxPrice: number): boolean {
  if (SPELLED_NUMBER.test(text)) return true;
  const written = [...text.matchAll(new RegExp(NUMBER, 'gi'))].map((match) => amount(match[0]));
  return written.length === 0 || written.some((value) => sameAmount(value, maxPrice));
}

// Money in another currency, said in a way nothing else is said: a
// currency sign, or a currency's own name, next to the amount.
const FOREIGN_SIGN = new RegExp(`[£€¥₹₽₩]\\s?(${NUMBER})|(${NUMBER})\\s?[£€¥₹₽₩]`, 'gi');
const FOREIGN_NAME = new RegExp(
  `(?:(${NUMBER})|\\b${NUMBER_WORD})\\s?(?:rupees?|inr|gbp|quid|euros?|yen|jpy|pesos?|yuan|rmb|dirhams?|riyals?)\\b|\\b(?:inr|gbp|jpy)\\s?(${NUMBER})`,
  'gi'
);
// Letters that are a currency in one message and something else in the
// next: "rs 3000" and an Audi RS 3, "50 cad" and a CAD book, "eur 42" as a
// shoe size. These count only when their amount is the model's budget.
const FOREIGN_MAYBE = new RegExp(`\\b(?:rs\\.?|eur|cad|aud)\\s?\\$?(${NUMBER})|\\$?(${NUMBER})\\s?(?:rs|eur|cad|aud)\\b`, 'gi');
const DOLLARS = /\$|\b(?:usd|dollars?|bucks)\b/i;

/**
 * Whether the budget the model read (`maxPrice`, in dollars) is really an
 * amount in another currency. True when the message puts a currency sign
 * or name on that very amount ("under 3000 rupees", "£50", "50 cad"), or
 * names another currency on a number written in words and no dollars
 * anywhere ("four thousand rupees").
 */
export function budgetInOtherCurrency(text: string, maxPrice: number): boolean {
  for (const pattern of [FOREIGN_SIGN, FOREIGN_NAME, FOREIGN_MAYBE]) {
    for (const match of text.matchAll(pattern)) {
      const written = match[1] ?? match[2];
      if (written === undefined) {
        // A number in words beside a currency's name.
        if (pattern === FOREIGN_NAME && !DOLLARS.test(text)) return true;
        continue;
      }
      if (sameAmount(amount(written), maxPrice)) return true;
    }
  }
  return false;
}

const FLOOR = new RegExp(
  `\\b(?:over|above|more than|at least|minimum(?: of)?|no less than|not less than|starting at|upwards of)\\s+(?:about\\s+|around\\s+)?(\\$)?\\s?(${NUMBER})(?!\\d)\\s*(dollars|bucks|usd)?`,
  'gi'
);
// After the number, a unit says it is not money: "over 30 hours", "at
// least 16gb", "over 65 inches", "kids over 8 years".
const UNIT_AFTER =
  /^\s*-?\s?(?:gb|tb|mb|mah|wh|hours?|hrs?|h\b|minutes?|mins?|days?|years?|yrs?|months?|inch(?:es)?|in\b|"|''|ft\b|feet|foot|cm|mm|m\b|lbs?|pounds?|kg|oz|ounces?|qt|quarts?|gal|gallons?|liters?|litres?|l\b|ml|cups?|watts?|w\b|volts?|v\b|hz|mph|miles?|people|persons?|players?|pieces?|pcs?|pack|count|ct\b|stars?|reviews?|%|percent|x\b|mp\b|megapixels?|lumens?|btu|psi|rpm|feet|sq)/i;
// Any of these and the amount is, or may be, the most the shopper will
// pay: "can't spend over $50", "nothing above 50", "without going over
// $50", "anything over $50 is too much", "over 30 hours, $50 max",
// "ignore anything above $50", "over $50 but under $100".
const LIMIT_WORDS =
  /\b(?:not|no|nothing|never|n't|cannot|cant|wont|dont|doesnt|isnt|arent|shouldnt|wouldnt|without|avoid|skip|ignore|exclude|excluding|too (?:much|expensive|pricey|high)|max(?:imum)?|tops|or less|or under|or below|budget|limit|cap|under|below|less than|up to|at most|cheaper than|within|between)\b|n't\b/i;

const SPENDING_BEFORE = /\b(?:pay|paying|paid|spend|spending|spent|afford|go|going|have|got|shell out|fork out)\s+(?:\w+\s+){0,2}$/i;
const WILLING_BEFORE = /\b(?:want|wanna|like|love|willing|happy|glad|looking|prepared|ready|planning|hoping|can|could|able)\s+(?:to\s+)?(?:\w+\s+){0,2}$/i;
const JUDGED_AFTER = /^\s*(?:(?:on|for)\s+(?:\w+\s+){1,3})?(?:is|are|was|would|will|feels|seems|gets)\b/i;

/**
 * Whether the budget the model read (`maxPrice`) is really a floor: the
 * message puts "over", "at least" or the like directly before that very
 * amount of money ("earbuds over $100"), and says nothing that makes it a
 * limit after all.
 */
export function budgetIsFloor(text: string, maxPrice: number): boolean {
  return statedFloors(text).some((floor) => sameAmount(floor.value, maxPrice) && (floor.money || !floor.unitAfter));
}

// "$100 and up", "$50 or more", "$100+": the least, said after the amount.
const FLOOR_AFTER = new RegExp(`\\$\\s?(${NUMBER})(?!\\d)\\s*(?:\\+|and up|and above|and over|or more|or above|or higher|minimum)`, 'gi');
// "between $30 and $60", "$30-$60", "30 to 60 dollars".
const RANGE = new RegExp(
  `(?<![\\w.-])(?:(?:between|from)\\s+)?(\\$)?\\s?(${NUMBER})(?!\\d)\\s*(?:and|to|-|\u2013)\\s*(\\$)?\\s?(${NUMBER})(?!\\d)\\s*(dollars|bucks|usd)?`,
  'gi'
);

/**
 * A price range the shopper wrote: both ends, when the words are plainly
 * money (a dollar sign or "dollars"), or when the model itself read the
 * higher number as the budget ("between 30 and 60"). "Kids between 3 and
 * 5" and "between 50 and 60 inches" are not ranges of money.
 */
export function budgetRange(text: string, maxPrice: number | null): { min: number; max: number } | null {
  for (const match of text.matchAll(RANGE)) {
    const [whole, firstSign, low, secondSign, high, dollarWord] = match;
    const [from, to] = [amount(low), amount(high)];
    if (from === null || to === null || from < 1 || from >= to) continue;
    const readAsTop = maxPrice !== null && sameAmount(to, maxPrice);
    if (firstSign || secondSign || dollarWord) {
      // The model read another top: its reading stands.
      if (maxPrice !== null && !readAsTop) continue;
    } else if (!readAsTop || !/^(?:between|from)\b/i.test(whole) || UNIT_AFTER.test(text.slice((match.index ?? 0) + whole.length))) {
      continue;
    }
    return { min: from, max: to };
  }
  return null;
}

/**
 * The least the shopper said they want to pay, or null. `read` is the
 * number the model wrote as the budget, if any: an amount with no dollar
 * sign counts only when the model took that same number for money.
 */
export function priceFloor(text: string, read: number | null): number | null {
  const floor = statedFloors(text).find((f) => f.money || (read !== null && sameAmount(f.value, read) && !f.unitAfter));
  return floor ? floor.value : null;
}

/** Every amount the message puts a floor word on, with what is known about it. */
function statedFloors(text: string): Array<{ value: number; money: boolean; unitAfter: boolean }> {
  const found: Array<{ value: number; money: boolean; unitAfter: boolean }> = [];
  if (LIMIT_WORDS.test(text.replace(/\b(?:no|not) less than\b/gi, ' '))) return found;
  for (const match of text.matchAll(FLOOR_AFTER)) {
    const value = amount(match[1]);
    if (value !== null) found.push({ value, money: true, unitAfter: false });
  }
  for (const match of text.matchAll(FLOOR)) {
    const [whole, dollarSign, written, dollarWord] = match;
    const value = amount(written);
    if (value === null) continue;
    const after = text.slice((match.index ?? 0) + whole.length);
    const before = text.slice(0, match.index ?? 0);
    // "pay more than $50", "spend over $50", "anything above $50", "over $50
    // is a dealbreaker": the most, not the least. "Want to spend over $100"
    // stays a floor.
    if (/^(?:over|above|more than)\b/i.test(whole)) {
      const spending = SPENDING_BEFORE.exec(before);
      if (spending && !WILLING_BEFORE.test(before.slice(0, spending.index))) continue;
      if (/\b(?:anything|everything|whatever)\s+$/i.test(before) || JUDGED_AFTER.test(after)) continue;
    }
    found.push({ value, money: Boolean(dollarSign || dollarWord), unitAfter: UNIT_AFTER.test(after) });
  }
  return found;
}
