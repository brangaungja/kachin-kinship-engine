import { describe, it, expect } from 'vitest';
import {
  calculateGenerationDiff,
  areSiblings,
  calculateSeniority,
  getKinshipBoxesForPerson,
  calculateKinshipTerm,
  calculateAllKinshipTerms,
  computeAllianceZoneBoxes,
  allianceBoxesToRecords,
  allianceRecordsToBoxes,
  resolveDefaultAllianceZone,
  applyDefaultKinshipRulesToBoxes,
  findClanConnectionPath,
  isSameLineage,
  DEFAULT_KINSHIP_BOX_RULES,
  makeLineageKey,
  validateFamilyGraph,
  dobDayRange,
  siblingOrderKey,
  compareSiblingOrder,
} from './KinshipEngine.js';

// Wildcard term rules (generation: 99 matches any computed generation, per
// resolveTermForZone's exact-then-wildcard fallback) -- used wherever a test
// only cares about which ZONE gets resolved, not term-selection itself.
const ZONE_ONLY_TERM_RULES = [
  { alliance_zone: 'Kahpu Kanau', generation: 99, relative_age: 'any', target_gender: 'any', speaker_gender: 'any', term_you_call_them: 'KahpuKanauTerm', term_they_call_you: 'x' },
  { alliance_zone: 'Mayu', generation: 99, relative_age: 'any', target_gender: 'any', speaker_gender: 'any', term_you_call_them: 'MayuTerm', term_they_call_you: 'x' },
  { alliance_zone: 'Mayu ni a Mayu', generation: 99, relative_age: 'any', target_gender: 'any', speaker_gender: 'any', term_you_call_them: 'MnMTerm', term_they_call_you: 'x' },
  { alliance_zone: 'Dama', generation: 99, relative_age: 'any', target_gender: 'any', speaker_gender: 'any', term_you_call_them: 'DamaTerm', term_they_call_you: 'x' },
  { alliance_zone: 'Dama ni a Dama', generation: 99, relative_age: 'any', target_gender: 'any', speaker_gender: 'any', term_you_call_them: 'DnDTerm', term_they_call_you: 'x' },
];

// A trimmed but realistic slice of the app's real Kinship Dictionary --
// enough zones/generations to exercise every branch of calculateKinshipTerm
// with real Kachin terms, without importing the app's own blueprint (this
// package stays a standalone, dependency-free engine).
const REAL_TERM_RULES = [
  { alliance_zone: 'any', generation: 0, relative_age: 'any', target_gender: 'F', speaker_gender: 'any', term_you_call_them: 'Madu Jan', term_they_call_you: 'Madu Wa', exception_flag: 'direct_spouse' },
  { alliance_zone: 'any', generation: 0, relative_age: 'any', target_gender: 'M', speaker_gender: 'any', term_you_call_them: 'Madu Wa', term_they_call_you: 'Madu Jan', exception_flag: 'direct_spouse' },
  { alliance_zone: 'Kahpu Kanau', generation: 1, relative_age: 'any', target_gender: 'M', speaker_gender: 'M', term_you_call_them: 'Kawa', term_they_call_you: 'Kasha' },
  { alliance_zone: 'Mayu', generation: 1, relative_age: 'any', target_gender: 'F', speaker_gender: 'M', term_you_call_them: 'Kani', term_they_call_you: 'Hkri' },
  { alliance_zone: 'Kahpu Kanau', generation: 0, relative_age: 'older', target_gender: 'M', speaker_gender: 'M', term_you_call_them: 'Kahpu', term_they_call_you: 'Kanau' },
  { alliance_zone: 'Kahpu Kanau', generation: 0, relative_age: 'younger', target_gender: 'M', speaker_gender: 'M', term_you_call_them: 'Kanau', term_they_call_you: 'Kahpu' },
  { alliance_zone: 'Kahpu Kanau', generation: 1, relative_age: 'any', target_gender: 'F', speaker_gender: 'M', term_you_call_them: 'Kamoi', term_they_call_you: 'Kanam' },
  { alliance_zone: 'Dama', generation: 1, relative_age: 'any', target_gender: 'M', speaker_gender: 'M', term_you_call_them: 'Gu', term_they_call_you: 'Kanam' },
  { alliance_zone: 'Mayu ni a Mayu', generation: 1, relative_age: 'any', target_gender: 'M', speaker_gender: 'M', term_you_call_them: 'Katsa', term_they_call_you: 'Hkri' },
  // Grandparent/grandchild are zone-invariant in the real dictionary -- every
  // zone maps generation +/-2 to the same term.
  ...['Kahpu Kanau', 'Mayu', 'Dama'].flatMap((zone) => [
    { alliance_zone: zone, generation: 2, relative_age: 'any', target_gender: 'M', speaker_gender: 'any', term_you_call_them: 'Ji', term_they_call_you: 'Kashu' },
    { alliance_zone: zone, generation: 2, relative_age: 'any', target_gender: 'F', speaker_gender: 'any', term_you_call_them: 'Dwi', term_they_call_you: 'Kashu' },
    { alliance_zone: zone, generation: -2, relative_age: 'any', target_gender: 'M', speaker_gender: 'any', term_you_call_them: 'Kashu', term_they_call_you: 'Ji' },
    { alliance_zone: zone, generation: -2, relative_age: 'any', target_gender: 'F', speaker_gender: 'any', term_you_call_them: 'Kashu', term_they_call_you: 'Dwi' },
  ]),
  { alliance_zone: 'any', generation: 99, relative_age: 'any', target_gender: 'M', speaker_gender: 'any', term_you_call_them: 'Ji', term_they_call_you: 'Kashu' },
  { alliance_zone: 'any', generation: 99, relative_age: 'any', target_gender: 'F', speaker_gender: 'any', term_you_call_them: 'Dwi', term_they_call_you: 'Kashu' },
];

const male = (id, clanId, extra = {}) => ({ id, gender: 'Male', clanId, ...extra });
const female = (id, clanId, extra = {}) => ({ id, gender: 'Female', clanId, ...extra });
const parent = (parentId, childId) => ({ type: 'parent', person1Id: parentId, person2Id: childId });
const spouse = (aId, bId) => ({ type: 'spouse', person1Id: aId, person2Id: bId });
const sibling = (aId, bId) => ({ type: 'sibling', person1Id: aId, person2Id: bId });

describe('calculateGenerationDiff', () => {
  it('is 0 for the same person', () => {
    expect(calculateGenerationDiff('a', 'a', [])).toBe(0);
  });

  it('is 1 for a direct parent, -1 for a direct child', () => {
    const rels = [parent('p', 'c')];
    expect(calculateGenerationDiff('c', 'p', rels)).toBe(1);
    expect(calculateGenerationDiff('p', 'c', rels)).toBe(-1);
  });

  it('is 2 for a grandparent, -2 for a grandchild', () => {
    const rels = [parent('gp', 'p'), parent('p', 'c')];
    expect(calculateGenerationDiff('c', 'gp', rels)).toBe(2);
    expect(calculateGenerationDiff('gp', 'c', rels)).toBe(-2);
  });

  it('returns null when the two people are not connected', () => {
    const rels = [parent('p', 'c')];
    expect(calculateGenerationDiff('c', 'stranger', rels)).toBeNull();
  });

  it('prefers a blood path over an equally short in-law path, regardless of relationship order', () => {
    // T is both S's father's sibling (blood: +1, an uncle) and S's wife's
    // sibling (in-law: 0). Both paths are 2 links long; blood must win.
    const persons = [male('S', 'K'), male('F', 'K'), female('W', 'Z'), male('T', 'K')];
    const bloodFirst = [parent('F', 'S'), sibling('F', 'T'), spouse('S', 'W'), sibling('W', 'T')];
    const inLawFirst = [spouse('S', 'W'), sibling('W', 'T'), parent('F', 'S'), sibling('F', 'T')];
    expect(calculateGenerationDiff('S', 'T', bloodFirst, persons)).toBe(1);
    expect(calculateGenerationDiff('S', 'T', inLawFirst, persons)).toBe(1);
  });

  it('still takes a shorter in-law path over a longer blood path', () => {
    // W's father reached directly by marriage (2 links) beats a 3-link blood
    // route; shortest path stays the first rule.
    const persons = [male('S', 'K'), female('W', 'Z'), male('WF', 'Z'), male('X', 'K')];
    const rels = [spouse('S', 'W'), parent('WF', 'W'), parent('X', 'S'), sibling('X', 'Y'), parent('Y', 'WF')];
    expect(calculateGenerationDiff('S', 'WF', rels, persons)).toBe(1);
  });
});

describe('areSiblings', () => {
  it('is true for an explicit sibling relationship', () => {
    expect(areSiblings('a', 'b', [sibling('a', 'b')])).toBe(true);
  });

  it('is true when the sibling relationship is stored in the other direction', () => {
    expect(areSiblings('a', 'b', [sibling('b', 'a')])).toBe(true);
  });

  it('is not fooled by a sibling row unrelated to the second person', () => {
    expect(areSiblings('a', 'b', [sibling('a', 'c'), sibling('c', 'a')])).toBe(false);
  });

  it('is true when two people share a recorded parent', () => {
    const rels = [parent('mom', 'a'), parent('mom', 'b')];
    expect(areSiblings('a', 'b', rels)).toBe(true);
  });

  it('is false for unrelated people', () => {
    expect(areSiblings('a', 'b', [])).toBe(false);
  });

  it('is false for the same person', () => {
    expect(areSiblings('a', 'a', [sibling('a', 'a')])).toBe(false);
  });
});

describe('calculateSeniority', () => {
  it('uses birthOrder between direct siblings when both have one', () => {
    // Return value describes the TARGET's seniority relative to the speaker.
    const speaker = { id: 's', birthOrder: 1 }; // born first -> older
    const target = { id: 't', birthOrder: 2 }; // born second -> younger
    const rels = [sibling('s', 't')];
    expect(calculateSeniority(speaker, target, rels, [speaker, target])).toBe('younger');
    expect(calculateSeniority(target, speaker, rels, [speaker, target])).toBe('older');
  });

  it('falls back to DOB when birthOrder is absent', () => {
    const speaker = { id: 's', dob: '1990-01-01' }; // earlier DOB -> older
    const target = { id: 't', dob: '1995-01-01' }; // later DOB -> younger
    expect(calculateSeniority(speaker, target, [], [speaker, target])).toBe('younger');
  });

  it('is unknown with no DOB, no birthOrder, and no relation to lean on', () => {
    const speaker = { id: 's' };
    const target = { id: 't' };
    expect(calculateSeniority(speaker, target, [], [speaker, target])).toBe('unknown');
  });

  it('inherits seniority through a sibling chain when the target has no DOB of their own', () => {
    // Speaker's cousin line: Wadi + Tung have two children. TungChild has a
    // DOB (younger than speaker); TungChild2 has no DOB, only a birthOrder
    // placed after TungChild on the same day-number scale.
    const dobDayNumber = Math.floor(new Date('2000-01-01').getTime() / 86400000);
    const speaker = { id: 'S', dob: '1994-01-01' };
    const tungChild = { id: 'TungChild', dob: '2000-01-01' };
    const tungChild2 = { id: 'TungChild2', birthOrder: dobDayNumber + 1000 };
    const persons = [speaker, tungChild, tungChild2];
    const rels = [
      sibling('TungChild', 'TungChild2'),
      parent('Wadi', 'TungChild'),
      parent('Wadi', 'TungChild2'),
    ];
    expect(calculateSeniority(speaker, tungChild2, rels, persons)).toBe('younger');
  });
});

describe('getKinshipBoxesForPerson', () => {
  it('cascades Kahpu Kanau -> Mayu -> Mayu ni a Mayu through recorded marriages', () => {
    const persons = [
      male('S', 'K'), male('F', 'K'), female('M', 'MayuClan'),
      male('MB', 'MayuClan'), female('W2', 'X'),
    ];
    const rels = [parent('F', 'S'), parent('M', 'S'), spouse('F', 'M'), sibling('M', 'MB'), spouse('MB', 'W2')];
    const boxes = getKinshipBoxesForPerson('S', persons, rels, DEFAULT_KINSHIP_BOX_RULES, null);
    expect(boxes['Kahpu Kanau'].has(makeLineageKey('K'))).toBe(true);
    expect(boxes['Mayu'].has(makeLineageKey('MayuClan'))).toBe(true);
    expect(boxes['Mayu ni a Mayu'].has(makeLineageKey('X'))).toBe(true);
  });

  it('folds a Mayu-woman-marries-out clan back into Kahpu Kanau', () => {
    const persons = [
      male('S', 'K'), male('F', 'K'), female('M', 'MayuClan'), female('MS', 'MayuClan'), male('MSH', 'ThirdClan'),
    ];
    // F isn't recorded as S's parent here (only M is) -- F just needs to be
    // someone of clan K married to M, so the Kahpu Kanau -> Mayu cascade has
    // a spouse link to classify MayuClan through in the first place.
    const rels = [parent('M', 'S'), spouse('F', 'M'), sibling('M', 'MS'), spouse('MS', 'MSH')];
    const boxes = getKinshipBoxesForPerson('S', persons, rels, DEFAULT_KINSHIP_BOX_RULES, null);
    expect(boxes['Kahpu Kanau'].has(makeLineageKey('ThirdClan'))).toBe(true);
    expect(boxes['Kahpu Kanau'].has(makeLineageKey('K'))).toBe(true);
  });

  it('folds a Dama-man-marries-out clan back into Kahpu Kanau (mirror case)', () => {
    const persons = [
      male('S', 'K'), male('F', 'K'), female('FSis', 'K'),
      male('FSisH', 'DamaClan'), male('FSisHBro', 'DamaClan'), female('FoldWife', 'FoldClan'),
    ];
    const rels = [
      parent('F', 'S'), sibling('F', 'FSis'), spouse('FSis', 'FSisH'),
      sibling('FSisH', 'FSisHBro'), spouse('FSisHBro', 'FoldWife'),
    ];
    const boxes = getKinshipBoxesForPerson('S', persons, rels, DEFAULT_KINSHIP_BOX_RULES, null);
    expect(boxes['Dama'].has(makeLineageKey('DamaClan'))).toBe(true);
    expect(boxes['Kahpu Kanau'].has(makeLineageKey('FoldClan'))).toBe(true);
  });

  it('returns empty boxes when the speaker has no clan', () => {
    const boxes = getKinshipBoxesForPerson('S', [{ id: 'S' }], [], DEFAULT_KINSHIP_BOX_RULES, null);
    expect(boxes['Kahpu Kanau'].size).toBe(0);
  });

  it('follows a long marriage cascade to the end (no fixed pass limit)', () => {
    // 15 levels of: a Kahpu Kanau man marries a woman of clan A_i (-> Mayu),
    // and a woman of A_i marries a man of clan K_{i+1} (-> folds back into
    // Kahpu Kanau), feeding the next level. Relationships are listed last
    // level first, so each propagation pass can only uncover one level --
    // the old 10-pass cap stopped partway down this chain.
    const LEVELS = 15;
    const persons = [male('S', 'K0')];
    const rels = [];
    for (let i = 0; i < LEVELS; i += 1) {
      const kahpuMan = i === 0 ? 'S' : `Y${i - 1}`;
      persons.push(female(`W${i}`, `A${i}`), female(`X${i}`, `A${i}`), male(`Y${i}`, `K${i + 1}`));
      rels.unshift(spouse(kahpuMan, `W${i}`), spouse(`X${i}`, `Y${i}`));
    }
    const boxes = getKinshipBoxesForPerson('S', persons, rels, DEFAULT_KINSHIP_BOX_RULES, null);
    expect(boxes['Mayu'].has(makeLineageKey(`A${LEVELS - 1}`))).toBe(true);
    expect(boxes['Kahpu Kanau'].has(makeLineageKey(`K${LEVELS}`))).toBe(true);
  });

  it('passes a group on only through a family that is in it, not a same-clan one whose branch is not recorded', () => {
    // An uncle married a Lahpai woman of the Ntap Htingnu branch: that Lahpai
    // family is Mayu, and her brother's wife's family Mayu ni a Mayu. Another
    // Lahpai man, branch not recorded, married a Kareng woman: Kareng does
    // not become Mayu ni a Mayu through him (owner, 17 November 2026).
    const persons = [
      male('S', 'K'), male('F', 'K'), male('U', 'K'),
      female('UW', 'L', { subClanId: 'ntap' }), male('UWB', 'L', { subClanId: 'ntap' }), female('X', 'XClan'),
      male('LM', 'L'), female('KW', 'Kareng'),
    ];
    const rels = [
      parent('F', 'S'), sibling('F', 'U'), spouse('U', 'UW'),
      sibling('UW', 'UWB'), spouse('UWB', 'X'), spouse('LM', 'KW'),
    ];
    const boxes = getKinshipBoxesForPerson('S', persons, rels, DEFAULT_KINSHIP_BOX_RULES, null);
    expect(boxes['Mayu'].has(makeLineageKey('L', 'ntap'))).toBe(true);
    expect(boxes['Mayu ni a Mayu'].has(makeLineageKey('XClan'))).toBe(true);
    expect(boxes['Mayu ni a Mayu'].has(makeLineageKey('Kareng'))).toBe(false);
  });
});

describe('calculateKinshipTerm: direct relations', () => {
  it('resolves a direct spouse via the exception rule', () => {
    const s = male('S', 'K');
    const w = female('W', 'MayuClan');
    const res = calculateKinshipTerm(s, w, [s, w], [spouse('S', 'W')], DEFAULT_KINSHIP_BOX_RULES, REAL_TERM_RULES);
    expect(res?.youCallThem).toBe('Madu Jan');
  });

  it('resolves a direct father', () => {
    const s = male('S', 'K');
    const f = male('F', 'K');
    const res = calculateKinshipTerm(s, f, [s, f], [parent('F', 'S')], DEFAULT_KINSHIP_BOX_RULES, REAL_TERM_RULES);
    expect(res?.youCallThem).toBe('Kawa');
  });

  it('resolves a direct mother', () => {
    const s = male('S', 'K');
    const m = female('M', 'MayuClan');
    const res = calculateKinshipTerm(s, m, [s, m], [parent('M', 'S')], DEFAULT_KINSHIP_BOX_RULES, REAL_TERM_RULES);
    expect(res?.youCallThem).toBe('Kani');
  });

  it('resolves an older vs younger sibling to different terms', () => {
    const s = male('S', 'K', { birthOrder: 2 });
    const older = male('Older', 'K', { birthOrder: 1 });
    const younger = male('Younger', 'K', { birthOrder: 3 });
    const rels = [sibling('S', 'Older'), sibling('S', 'Younger')];
    const persons = [s, older, younger];
    expect(calculateKinshipTerm(s, older, persons, rels, DEFAULT_KINSHIP_BOX_RULES, REAL_TERM_RULES)?.youCallThem).toBe('Kahpu');
    expect(calculateKinshipTerm(s, younger, persons, rels, DEFAULT_KINSHIP_BOX_RULES, REAL_TERM_RULES)?.youCallThem).toBe('Kanau');
  });

  it('returns null for someone with no clan link and no tree relation', () => {
    const s = male('S', 'K');
    const stranger = male('X', 'UnrelatedClan');
    const res = calculateKinshipTerm(s, stranger, [s, stranger], [], DEFAULT_KINSHIP_BOX_RULES, REAL_TERM_RULES);
    expect(res).toBeNull();
  });
});

describe('calculateKinshipTerm: structural branches (aunt/uncle, cousins, in-laws)', () => {
  it("resolves a parent's sibling (aunt/uncle)", () => {
    const s = male('S', 'K');
    const f = male('F', 'K');
    const fSis = female('FSis', 'K');
    const persons = [s, f, fSis];
    const rels = [parent('F', 'S'), sibling('F', 'FSis')];
    const res = calculateKinshipTerm(s, fSis, persons, rels, DEFAULT_KINSHIP_BOX_RULES, REAL_TERM_RULES);
    expect(res?.youCallThem).toBe('Kamoi');
  });

  it("resolves a father's sister's husband to Dama", () => {
    const persons = [male('S', 'K'), male('F', 'K'), female('FSis', 'K'), male('FSisH', 'DamaClan')];
    const rels = [parent('F', 'S'), sibling('F', 'FSis'), spouse('FSis', 'FSisH')];
    const res = calculateKinshipTerm(persons[0], persons[3], persons, rels, DEFAULT_KINSHIP_BOX_RULES, ZONE_ONLY_TERM_RULES);
    expect(res?.zone).toBe('Dama');
  });

  it("resolves a mother's sister's child (first cousin) structurally", () => {
    const persons = [
      male('S', 'K'), male('F', 'K'), female('M', 'MayuClan'),
      female('MS', 'MayuClan'), male('MSH', 'ThirdClan'), female('C', 'ThirdClan'),
    ];
    const rels = [
      parent('F', 'S'), parent('M', 'S'), spouse('F', 'M'),
      sibling('M', 'MS'), spouse('MS', 'MSH'), parent('MSH', 'C'), parent('MS', 'C'),
    ];
    const res = calculateKinshipTerm(persons[0], persons[5], persons, rels, DEFAULT_KINSHIP_BOX_RULES, ZONE_ONLY_TERM_RULES);
    expect(res?.zone).toBe('Kahpu Kanau');
  });

  it("resolves a mother's brother's child to Mayu", () => {
    const persons = [
      male('S', 'K'), male('F', 'K'), female('M', 'MayuClan'),
      male('MB', 'MayuClan'), female('MBW', 'Z'), male('MBChild', 'MayuClan'),
    ];
    const rels = [
      parent('F', 'S'), parent('M', 'S'), sibling('M', 'MB'),
      spouse('MB', 'MBW'), parent('MB', 'MBChild'), parent('MBW', 'MBChild'),
    ];
    const res = calculateKinshipTerm(persons[0], persons[5], persons, rels, DEFAULT_KINSHIP_BOX_RULES, ZONE_ONLY_TERM_RULES);
    expect(res?.zone).toBe('Mayu');
  });

  // A spouse's parent has no exception-flag rule anymore (removed -- the
  // team decided the zone system, not a hardcoded exception, is the source
  // of truth for this relationship). The father who heads the spouse's own
  // clan shares the spouse's zone; the in-marrying mother is one hop
  // further out, same "ni a" pattern as branches F/H.
  it("resolves a wife's father to Mayu (same zone as the wife herself)", () => {
    const persons = [male('S', 'K'), female('W', 'WifeClan'), male('WF', 'WifeClan')];
    const rels = [spouse('S', 'W'), parent('WF', 'W')];
    const res = calculateKinshipTerm(persons[0], persons[2], persons, rels, DEFAULT_KINSHIP_BOX_RULES, ZONE_ONLY_TERM_RULES);
    expect(res?.zone).toBe('Mayu');
  });

  it("resolves a wife's mother to Mayu ni a Mayu (married into the wife's father's clan)", () => {
    const persons = [male('S', 'K'), female('W', 'WifeClan'), female('WM', 'InLawClan')];
    const rels = [spouse('S', 'W'), parent('WM', 'W')];
    const res = calculateKinshipTerm(persons[0], persons[2], persons, rels, DEFAULT_KINSHIP_BOX_RULES, ZONE_ONLY_TERM_RULES);
    expect(res?.zone).toBe('Mayu ni a Mayu');
  });

  it("resolves a husband's mother to Dama ni a Dama (mirrors the wife's-mother case for a female speaker)", () => {
    const persons = [female('S', 'K'), male('H', 'HusbandClan'), female('HM', 'InLawClan')];
    const rels = [spouse('S', 'H'), parent('HM', 'H')];
    const res = calculateKinshipTerm(persons[0], persons[2], persons, rels, DEFAULT_KINSHIP_BOX_RULES, ZONE_ONLY_TERM_RULES);
    expect(res?.zone).toBe('Dama ni a Dama');
  });

  it("resolves a husband's father to Dama (same zone as the husband himself)", () => {
    const persons = [female('S', 'K'), male('H', 'HusbandClan'), male('HF', 'HusbandClan')];
    const rels = [spouse('S', 'H'), parent('HF', 'H')];
    const res = calculateKinshipTerm(persons[0], persons[2], persons, rels, DEFAULT_KINSHIP_BOX_RULES, ZONE_ONLY_TERM_RULES);
    expect(res?.zone).toBe('Dama');
  });
});

describe("calculateKinshipTerm: children of siblings and of a spouse's siblings", () => {
  // The owner's own terms (2026-11-12), as the staging dictionary has them.
  const rules = [
    { alliance_zone: 'Mayu', generation: -1, relative_age: 'any', target_gender: 'any', speaker_gender: 'M', term_you_call_them: 'Kanam', term_they_call_you: 'Kagu' },
    { alliance_zone: 'Kahpu Kanau', generation: -1, relative_age: 'any', target_gender: 'any', speaker_gender: 'M', term_you_call_them: 'Kasha', term_they_call_you: 'Kawa' },
    { alliance_zone: 'Dama', generation: -1, relative_age: 'any', target_gender: 'any', speaker_gender: 'M', term_you_call_them: 'Kahkri', term_they_call_you: 'Katsa' },
  ];
  const termsOf = (persons, rels, targetId) => {
    const res = calculateKinshipTerm(persons[0], persons.find((p) => p.id === targetId), persons, rels, DEFAULT_KINSHIP_BOX_RULES, rules);
    return [res?.zone, res?.youCallThem, res?.theyCallYou];
  };

  it("gives a wife's brother's child Mayu: Kanam, who answers Kagu", () => {
    const persons = [male('S', 'K'), female('W', 'WifeClan'), male('WB', 'WifeClan'), female('WBW', 'Other'), female('Child', 'WifeClan')];
    const rels = [spouse('S', 'W'), sibling('W', 'WB'), spouse('WB', 'WBW'), parent('WBW', 'Child'), parent('WB', 'Child')];
    expect(termsOf(persons, rels, 'Child')).toEqual(['Mayu', 'Kanam', 'Kagu']);
  });

  it("gives a wife's sister's child Kahpu Kanau: Kasha, who answers Kawa", () => {
    const persons = [male('S', 'K'), female('W', 'WifeClan'), female('WS', 'WifeClan'), male('WSH', 'Other'), male('Child', 'Other')];
    const rels = [spouse('S', 'W'), sibling('W', 'WS'), spouse('WS', 'WSH'), parent('WSH', 'Child'), parent('WS', 'Child')];
    expect(termsOf(persons, rels, 'Child')).toEqual(['Kahpu Kanau', 'Kasha', 'Kawa']);
  });

  it("gives a brother's child Kahpu Kanau (Kasha / Kawa) and a sister's child Dama (Kahkri / Katsa)", () => {
    const persons = [
      male('S', 'K'), male('B', 'K'), male('BChild', 'K'),
      female('Sis', 'K'), male('SisH', 'DamaClan'), female('SisChild', 'DamaClan'),
    ];
    const rels = [
      sibling('S', 'B'), parent('B', 'BChild'),
      sibling('S', 'Sis'), spouse('Sis', 'SisH'), parent('SisH', 'SisChild'), parent('Sis', 'SisChild'),
    ];
    expect(termsOf(persons, rels, 'BChild')).toEqual(['Kahpu Kanau', 'Kasha', 'Kawa']);
    expect(termsOf(persons, rels, 'SisChild')).toEqual(['Dama', 'Kahkri', 'Katsa']);
  });

  it("gives a woman's husband's brother's child Dama and husband's sister's child Dama ni a Dama", () => {
    const persons = [
      female('S', 'K'), male('H', 'HClan'),
      male('HB', 'HClan'), male('HBChild', 'HClan'),
      female('HS', 'HClan'), male('HSH', 'Other'), female('HSChild', 'Other'),
    ];
    const rels = [
      spouse('S', 'H'), sibling('H', 'HB'), parent('HB', 'HBChild'),
      sibling('H', 'HS'), spouse('HS', 'HSH'), parent('HSH', 'HSChild'), parent('HS', 'HSChild'),
    ];
    const zoneOf = (id) => calculateKinshipTerm(persons[0], persons.find((p) => p.id === id), persons, rels, DEFAULT_KINSHIP_BOX_RULES, ZONE_ONLY_TERM_RULES)?.zone;
    expect(zoneOf('HBChild')).toBe('Dama');
    expect(zoneOf('HSChild')).toBe('Dama ni a Dama');
  });
});

describe('calculateKinshipTerm: the husband of a Dama woman is Dama ni a Dama', () => {
  // Father's sister's daughter (Dama) married a man whose clan is ALSO Mayu
  // to the speaker, through the father's brother's wife -- the owner's own
  // tree on staging, where he used to come out as Mayu "Kahkau".
  const tree = () => {
    const persons = [
      male('S', 'K'), male('F', 'K'), female('FSis', 'K'), male('FSisH', 'DamaClan'),
      female('Cousin', 'DamaClan'), male('CousinH', 'Lahpai'),
      male('Son', 'Lahpai'), female('Daughter', 'Lahpai'), male('GrandSon', 'Lahpai'),
      male('FBro', 'K'), female('FBroW', 'Lahpai'),
    ];
    const rels = [
      parent('F', 'S'), sibling('F', 'FSis'), spouse('FSis', 'FSisH'),
      parent('FSisH', 'Cousin'), parent('FSis', 'Cousin'), spouse('Cousin', 'CousinH'),
      parent('CousinH', 'Son'), parent('Cousin', 'Son'),
      parent('CousinH', 'Daughter'), parent('Cousin', 'Daughter'),
      parent('Son', 'GrandSon'),
      sibling('F', 'FBro'), spouse('FBro', 'FBroW'),
    ];
    const of = (id) => persons.find((p) => p.id === id);
    return { persons, rels, of };
  };

  it('resolves the husband to Dama ni a Dama, not his clan\'s other box', () => {
    const { persons, rels, of } = tree();
    const res = calculateKinshipTerm(of('S'), of('CousinH'), persons, rels, DEFAULT_KINSHIP_BOX_RULES, ZONE_ONLY_TERM_RULES);
    expect(res?.zone).toBe('Dama ni a Dama');
  });

  it('resolves his children and his son\'s children to Dama ni a Dama', () => {
    const { persons, rels, of } = tree();
    ['Son', 'Daughter', 'GrandSon'].forEach((id) => {
      const res = calculateKinshipTerm(of('S'), of(id), persons, rels, DEFAULT_KINSHIP_BOX_RULES, ZONE_ONLY_TERM_RULES);
      expect(res?.zone, id).toBe('Dama ni a Dama');
    });
  });

  it('gives the real Kashu / Ji pair', () => {
    const { persons, rels, of } = tree();
    const rules = [
      { alliance_zone: 'Dama ni a Dama', generation: 0, relative_age: 'any', target_gender: 'any', speaker_gender: 'M', term_you_call_them: 'Kashu', term_they_call_you: 'Ji' },
      { alliance_zone: 'Dama ni a Dama', generation: -1, relative_age: 'any', target_gender: 'any', speaker_gender: 'M', term_you_call_them: 'Kashu', term_they_call_you: 'Ji' },
    ];
    const husband = calculateKinshipTerm(of('S'), of('CousinH'), persons, rels, DEFAULT_KINSHIP_BOX_RULES, rules);
    expect([husband?.youCallThem, husband?.theyCallYou]).toEqual(['Kashu', 'Ji']);
    const son = calculateKinshipTerm(of('S'), of('Son'), persons, rels, DEFAULT_KINSHIP_BOX_RULES, rules);
    expect([son?.youCallThem, son?.theyCallYou]).toEqual(['Kashu', 'Ji']);
  });

  it('keeps a sister\'s husband as Dama (she is Kahpu Kanau, not Dama)', () => {
    const persons = [male('S', 'K'), female('Sis', 'K'), male('SisH', 'DamaClan')];
    const rels = [sibling('S', 'Sis'), spouse('Sis', 'SisH')];
    const res = calculateKinshipTerm(persons[0], persons[2], persons, rels, DEFAULT_KINSHIP_BOX_RULES, ZONE_ONLY_TERM_RULES);
    expect(res?.zone).toBe('Dama');
  });
});

describe('calculateKinshipTerm: ancestor/descendant chains (grandparent fix)', () => {
  // Regression coverage for the bug where a grandparent added before their
  // own spouse existed in the tree resolved to no kinship term at all,
  // because the old code depended entirely on a spouse-linked clan cascade
  // to classify anyone 2+ generations away.
  it('resolves a maternal grandmother even before her husband is recorded', () => {
    const persons = [male('root', 'A'), male('dad', 'A'), female('mom', 'B'), female('grandma', 'C')];
    const rels = [parent('dad', 'root'), parent('mom', 'root'), spouse('dad', 'mom'), parent('grandma', 'mom')];
    const res = calculateKinshipTerm(persons[0], persons[3], persons, rels, DEFAULT_KINSHIP_BOX_RULES, REAL_TERM_RULES);
    expect(res?.youCallThem).toBe('Dwi');
  });

  it('resolves both grandparents once the second one (and their spouse link) is added', () => {
    const persons = [male('root', 'A'), male('dad', 'A'), female('mom', 'B'), female('grandma', 'C'), male('grandpa', 'B')];
    const rels = [
      parent('dad', 'root'), parent('mom', 'root'), spouse('dad', 'mom'),
      parent('grandma', 'mom'), parent('grandpa', 'mom'), spouse('grandpa', 'grandma'),
    ];
    expect(calculateKinshipTerm(persons[0], persons[3], persons, rels, DEFAULT_KINSHIP_BOX_RULES, REAL_TERM_RULES)?.youCallThem).toBe('Dwi');
    expect(calculateKinshipTerm(persons[0], persons[4], persons, rels, DEFAULT_KINSHIP_BOX_RULES, REAL_TERM_RULES)?.youCallThem).toBe('Ji');
  });

  it('resolves a great-grandparent with no spouse links recorded anywhere in the chain', () => {
    const persons = [male('root', 'A'), male('dad', 'A'), male('gpa', 'A'), male('ggpa', 'A')];
    const rels = [parent('dad', 'root'), parent('gpa', 'dad'), parent('ggpa', 'gpa')];
    const res = calculateKinshipTerm(persons[0], persons[3], persons, rels, DEFAULT_KINSHIP_BOX_RULES, REAL_TERM_RULES);
    expect(res?.youCallThem).toBe('Ji');
  });

  it('resolves a grandchild and great-grandchild symmetrically', () => {
    const persons = [female('root', 'A'), male('child', 'A'), female('gc', 'A'), male('ggc', 'A')];
    const rels = [parent('root', 'child'), parent('child', 'gc'), parent('gc', 'ggc')];
    expect(calculateKinshipTerm(persons[0], persons[2], persons, rels, DEFAULT_KINSHIP_BOX_RULES, REAL_TERM_RULES)?.youCallThem).toBe('Kashu');
    expect(calculateKinshipTerm(persons[0], persons[3], persons, rels, DEFAULT_KINSHIP_BOX_RULES, REAL_TERM_RULES)?.youCallThem).toBe('Kashu');
  });

  it('does not treat an unrelated same-generation person as an ancestor/descendant', () => {
    const s = male('S', 'K');
    const other = male('O', 'K'); // same clan, but zero recorded relationship
    // Same-clan-as-speaker still resolves via the Kahpu Kanau same-clan
    // fallback, so use a different clan to isolate the ancestor-chain branch.
    const unrelated = male('U', 'UnrelatedClan');
    const res = calculateKinshipTerm(s, unrelated, [s, other, unrelated], [], DEFAULT_KINSHIP_BOX_RULES, REAL_TERM_RULES);
    expect(res).toBeNull();
  });
});

describe('calculateKinshipTerm: unknown seniority', () => {
  const seniorityTermRules = [
    { alliance_zone: 'Kahpu Kanau', generation: 0, relative_age: 'older', target_gender: 'M', speaker_gender: 'any', term_you_call_them: 'Kahpu', term_they_call_you: 'Kanau' },
    { alliance_zone: 'Kahpu Kanau', generation: 0, relative_age: 'younger', target_gender: 'M', speaker_gender: 'any', term_you_call_them: 'Kanau', term_they_call_you: 'Kahpu' },
  ];

  it('combines both terms when neither side has any basis for seniority', () => {
    const persons = [
      male('S', 'K'), male('F', 'K'), female('M', 'Lahtaw', { birthOrder: 2 }),
      female('Tung', 'Lahtaw', { birthOrder: 3 }), male('Wadi', 'Maran'), male('TungChild', 'Maran'),
    ];
    const rels = [
      parent('F', 'S'), parent('M', 'S'), spouse('F', 'M'),
      sibling('M', 'Tung'), spouse('Wadi', 'Tung'), parent('Wadi', 'TungChild'), parent('Tung', 'TungChild'),
    ];
    const res = calculateKinshipTerm(persons[0], persons[5], persons, rels, DEFAULT_KINSHIP_BOX_RULES, seniorityTermRules);
    expect(res?.youCallThem).toBe('Kahpu / Kanau');
  });

  it('resolves definitively once both people have a DOB', () => {
    const persons = [
      { ...male('S', 'K'), dob: '1994-01-01' }, male('F', 'K'), female('M', 'Lahtaw'),
      female('Tung', 'Lahtaw'), male('Wadi', 'Maran'), { ...male('TungChild', 'Maran'), dob: '2000-01-01' },
    ];
    const rels = [
      parent('F', 'S'), parent('M', 'S'), spouse('F', 'M'),
      sibling('M', 'Tung'), spouse('Wadi', 'Tung'), parent('Wadi', 'TungChild'), parent('Tung', 'TungChild'),
    ];
    const res = calculateKinshipTerm(persons[0], persons[5], persons, rels, DEFAULT_KINSHIP_BOX_RULES, seniorityTermRules);
    expect(res?.youCallThem).toBe('Kanau');
  });
});

describe('calculateAllKinshipTerms', () => {
  it('returns multiple candidate zones for a clan that is ambiguous by construction', () => {
    const persons = [
      male('S', 'K'), male('F', 'K'), female('M', 'MayuClan'), male('MB', 'MayuClan'),
      female('W2', 'X'), male('FB', 'K'), female('W3', 'X'),
    ];
    const rels = [
      parent('F', 'S'), parent('M', 'S'), spouse('F', 'M'), sibling('M', 'MB'),
      spouse('MB', 'W2'), sibling('F', 'FB'), spouse('FB', 'W3'),
    ];
    const speaker = persons[0];
    const strangerTarget = { id: 'stranger', clanId: 'X', gender: 'F' };
    const results = calculateAllKinshipTerms(
      speaker, strangerTarget, persons, rels, DEFAULT_KINSHIP_BOX_RULES, ZONE_ONLY_TERM_RULES,
      0, 'any', null, null,
    );
    expect(results.length).toBe(2);
    expect(results.map((r) => r.zone).sort()).toEqual(['Mayu', 'Mayu ni a Mayu']);
  });

  it('surfaces a manual zone override even with zero tree relation', () => {
    const speaker = male('S', 'K');
    const manualOnlyTarget = { id: 'stranger', clanId: 'Y', gender: 'F' };
    const results = calculateAllKinshipTerms(
      speaker, manualOnlyTarget, [speaker], [], DEFAULT_KINSHIP_BOX_RULES, ZONE_ONLY_TERM_RULES,
      0, 'any', { Dama: ['Y'] }, null,
    );
    expect(results.length).toBe(1);
    expect(results[0]?.zone).toBe('Dama');
  });

  it('falls back to an admin default rule when there is zero box match', () => {
    const speaker = male('S', 'K');
    const noRelationTarget = { id: 'stranger', clanId: 'UnrelatedClan', gender: 'F' };
    const defaultRules = [{ speakerClanId: 'K', targetClanId: 'UnrelatedClan', defaultAlliance: 'Dama', priority: 1 }];

    const withDefault = calculateAllKinshipTerms(
      speaker, noRelationTarget, [speaker], [], DEFAULT_KINSHIP_BOX_RULES, ZONE_ONLY_TERM_RULES,
      0, 'any', null, defaultRules,
    );
    expect(withDefault.length).toBe(1);
    expect(withDefault[0]?.zone).toBe('Dama');

    const withoutDefault = calculateAllKinshipTerms(
      speaker, noRelationTarget, [speaker], [], DEFAULT_KINSHIP_BOX_RULES, ZONE_ONLY_TERM_RULES,
      0, 'any', null, null,
    );
    expect(withoutDefault.length).toBe(0);
  });
});

describe('resolveDefaultAllianceZone', () => {
  it('picks the highest-priority rule for a speaker/target clan pair', () => {
    const rules = [
      { speakerClanId: 'K', targetClanId: 'Z', defaultAlliance: 'Dama', priority: 1 },
      { speakerClanId: 'K', targetClanId: 'Z', defaultAlliance: 'Mayu', priority: 5 },
    ];
    expect(resolveDefaultAllianceZone('K', 'Z', rules)).toBe('Mayu');
  });

  it('returns null with no matching rule', () => {
    expect(resolveDefaultAllianceZone('K', 'Z', [])).toBeNull();
  });
});

describe('computeAllianceZoneBoxes / allianceBoxesToRecords / allianceRecordsToBoxes', () => {
  it('round-trips a computed zone map through the record format', () => {
    const rootPerson = male('S', 'K');
    const persons = [rootPerson, male('F', 'K'), female('M', 'MayuClan')];
    const rels = [parent('F', 'S'), parent('M', 'S'), spouse('F', 'M')];

    const boxes = computeAllianceZoneBoxes({
      rootPerson,
      persons,
      relationships: rels,
      kinshipRules: DEFAULT_KINSHIP_BOX_RULES,
      kinshipTermRules: ZONE_ONLY_TERM_RULES,
    });
    expect(boxes['Mayu'].has(makeLineageKey('MayuClan'))).toBe(true);

    const records = allianceBoxesToRecords(boxes, { treeId: 't1', anchorClanId: 'K' });
    expect(records).toContainEqual({ treeId: 't1', anchorClanId: 'K', clanId: 'MayuClan', subClanId: null, familyNameId: null, zone: 'Mayu', source: 'engine' });

    const rebuilt = allianceRecordsToBoxes(records, 'K');
    expect(rebuilt['Mayu'].has(makeLineageKey('MayuClan'))).toBe(true);
  });

  it('returns empty boxes when the root person has no clan', () => {
    const boxes = computeAllianceZoneBoxes({
      rootPerson: { id: 'S' },
      persons: [{ id: 'S' }],
      relationships: [],
      kinshipRules: DEFAULT_KINSHIP_BOX_RULES,
      kinshipTermRules: ZONE_ONLY_TERM_RULES,
    });
    expect(boxes['Kahpu Kanau'].size).toBe(0);
  });
});

// Real-world case that surfaced the bug: a person's father and mother share
// a Clan name ("Marip") but belong to different Clan Branches and Family
// Names -- culturally distinct lineages that can legitimately marry. The old
// clan-only engine silently dropped the mother's side out of Mayu because
// her clanId equaled the root's own clanId.
describe('isSameLineage', () => {
  it('treats missing branch/family data as compatible, not proof of a split', () => {
    expect(isSameLineage({ clanId: 'Marip' }, { clanId: 'Marip', subClanId: 'branchB' })).toBe(true);
  });

  it('treats two confirmed-different branches of the same clan as different lineages', () => {
    expect(isSameLineage({ clanId: 'Marip', subClanId: 'branchA' }, { clanId: 'Marip', subClanId: 'branchB' })).toBe(false);
  });

  it('treats two confirmed-different family names under the same clan+branch as different lineages', () => {
    expect(isSameLineage(
      { clanId: 'Marip', subClanId: 'branchA', familyNameId: 'familyX' },
      { clanId: 'Marip', subClanId: 'branchA', familyNameId: 'familyY' },
    )).toBe(false);
  });

  it('is false for different clans regardless of branch/family', () => {
    expect(isSameLineage({ clanId: 'Marip' }, { clanId: 'Hpauyu' })).toBe(false);
  });
});

describe('Lineage-aware alliance zones (Clan Branch + Family Name)', () => {
  const buildMaripFamily = () => {
    const father = male('F', 'Marip', { subClanId: 'branchA', familyNameId: 'familyX' });
    const mother = female('M', 'Marip', { subClanId: 'branchB', familyNameId: 'familyY' });
    const root = male('S', 'Marip', { subClanId: 'branchA', familyNameId: 'familyX' });
    const persons = [root, father, mother];
    const rels = [parent('F', 'S'), parent('M', 'S'), spouse('F', 'M')];
    return { root, father, mother, persons, rels };
  };

  it('a same-clan different-branch mother correctly enters Mayu, not Kahpu Kanau', () => {
    const { root, persons, rels } = buildMaripFamily();
    const boxes = getKinshipBoxesForPerson(root.id, persons, rels, DEFAULT_KINSHIP_BOX_RULES, null);
    expect(boxes['Mayu'].has(makeLineageKey('Marip', 'branchB', 'familyY'))).toBe(true);
    expect(boxes['Kahpu Kanau'].has(makeLineageKey('Marip', 'branchA', 'familyX'))).toBe(true);
    expect(boxes['Kahpu Kanau'].has(makeLineageKey('Marip', 'branchB', 'familyY'))).toBe(false);
  });

  it('calculateKinshipTerm for the mother herself still resolves to Mayu (regression guard -- this path is relationship/gender-based, not clan-based, and must keep working)', () => {
    const { root, mother, persons, rels } = buildMaripFamily();
    const term = calculateKinshipTerm(root, mother, persons, rels, DEFAULT_KINSHIP_BOX_RULES, ZONE_ONLY_TERM_RULES);
    expect(term?.zone).toBe('Mayu');
  });

  it('computeAllianceZoneBoxes keeps the same-clan different-branch mother out of Kahpu Kanau too (it had the identical duplicate bug)', () => {
    const { root, persons, rels } = buildMaripFamily();
    const boxes = computeAllianceZoneBoxes({
      rootPerson: root,
      persons,
      relationships: rels,
      kinshipRules: DEFAULT_KINSHIP_BOX_RULES,
      kinshipTermRules: ZONE_ONLY_TERM_RULES,
    });
    expect(boxes['Mayu'].has(makeLineageKey('Marip', 'branchB', 'familyY'))).toBe(true);
    expect(boxes['Kahpu Kanau'].has(makeLineageKey('Marip', 'branchB', 'familyY'))).toBe(false);
  });

  it('a clan-only stranger lookup with the branch specified resolves to Mayu, not Kahpu Kanau', () => {
    const { root, persons, rels } = buildMaripFamily();
    const results = calculateAllKinshipTerms(
      root, { id: 'stranger', clanId: 'Marip', subClanId: 'branchB', gender: 'Female' },
      persons, rels, DEFAULT_KINSHIP_BOX_RULES, ZONE_ONLY_TERM_RULES,
      0, 'any', null, null,
    );
    expect(results.length).toBe(1);
    expect(results[0]?.zone).toBe('Mayu');
  });

  it('partial information on only one side does not cause a false split (missing data must behave exactly like the old clan-only engine)', () => {
    const father = male('F2', 'Marip'); // branch/family never recorded
    const mother = female('M2', 'Marip', { subClanId: 'branchB' }); // only her side is known
    const root = male('S2', 'Marip'); // inherits father's unrecorded branch
    const persons = [root, father, mother];
    const rels = [parent('F2', 'S2'), parent('M2', 'S2'), spouse('F2', 'M2')];

    const boxes = getKinshipBoxesForPerson(root.id, persons, rels, DEFAULT_KINSHIP_BOX_RULES, null);
    expect(boxes['Mayu'].size).toBe(0);
    expect(boxes['Kahpu Kanau'].has(makeLineageKey('Marip'))).toBe(true);
  });

  it('a more specific branch-tagged default rule wins over a clan-wide one for the same clan pair', () => {
    const rules = [
      { speakerClanId: 'Marip', targetClanId: 'Hpauyu', defaultAlliance: 'Dama', priority: 1 },
      { speakerClanId: 'Marip', speakerSubClanId: 'branchB', targetClanId: 'Hpauyu', defaultAlliance: 'Mayu', priority: 1 },
    ];
    expect(resolveDefaultAllianceZone({ clanId: 'Marip', subClanId: 'branchB' }, { clanId: 'Hpauyu' }, rules)).toBe('Mayu');
    expect(resolveDefaultAllianceZone({ clanId: 'Marip', subClanId: 'branchA' }, { clanId: 'Hpauyu' }, rules)).toBe('Dama');
    expect(resolveDefaultAllianceZone({ clanId: 'Marip' }, { clanId: 'Hpauyu' }, rules)).toBe('Dama');
  });

  it('resolveDefaultAllianceZone still accepts plain clanId strings (backward compatible)', () => {
    const rules = [{ speakerClanId: 'K', targetClanId: 'Z', defaultAlliance: 'Mayu', priority: 1 }];
    expect(resolveDefaultAllianceZone('K', 'Z', rules)).toBe('Mayu');
  });

  it('findClanConnectionPath: the old 5-arg call still matches any branch of the clan', () => {
    const s = male('S', 'K');
    const wrongBranch = male('WB', 'Marip', { subClanId: 'branchA' });
    const rels = [sibling('S', 'WB')];
    const path = findClanConnectionPath('S', 'Marip', rels, [s, wrongBranch], 6);
    expect(path?.[0]?.person?.id).toBe('WB');
  });

  it('findClanConnectionPath: a supplied branch only matches the person confirmed to be in it', () => {
    const s = male('S', 'K');
    const wrongBranch = male('WB', 'Marip', { subClanId: 'branchA' });
    const rightBranch = male('RB', 'Marip', { subClanId: 'branchB' });
    const persons = [s, wrongBranch, rightBranch];
    const rels = [sibling('S', 'WB'), sibling('S', 'RB')];

    const pathB = findClanConnectionPath('S', 'Marip', rels, persons, 6, 'branchB');
    expect(pathB?.[0]?.person?.id).toBe('RB');

    const pathA = findClanConnectionPath('S', 'Marip', rels, persons, 6, 'branchA');
    expect(pathA?.[0]?.person?.id).toBe('WB');
  });

  it('findClanConnectionPath: does not duplicate the matched person when the first hop is already the target', () => {
    const s = male('S', 'K');
    const father = male('F', 'Marip');
    const rels = [parent('F', 'S')];
    const path = findClanConnectionPath('S', 'Marip', rels, [s, father], 6);
    expect(path).toHaveLength(1);
    expect(path[0].person.id).toBe('F');
    expect(path[0].relation).toBe('Parent');
  });
});

describe('validateFamilyGraph', () => {
  const codes = (result) => result.issues.map((i) => i.code).sort();

  it('passes a clean family', () => {
    const persons = [male('F', 'K'), female('M', 'Z'), male('S', 'K'), female('D', 'K')];
    const rels = [spouse('F', 'M'), parent('F', 'S'), parent('M', 'S'), parent('F', 'D'), sibling('S', 'D')];
    expect(validateFamilyGraph(persons, rels)).toEqual({ ok: true, issues: [] });
  });

  it('reports a relationship pointing at a missing person', () => {
    const result = validateFamilyGraph([male('A', 'K')], [parent('A', 'ghost')]);
    expect(result.ok).toBe(false);
    expect(codes(result)).toEqual(['dangling_relationship']);
    expect(result.issues[0].relationshipIndex).toBe(0);
  });

  it('reports an unknown relationship type and a self-relationship', () => {
    const persons = [male('A', 'K'), male('B', 'K')];
    const result = validateFamilyGraph(persons, [
      { type: 'cousin', person1Id: 'A', person2Id: 'B' },
      sibling('A', 'A'),
    ]);
    expect(codes(result)).toEqual(['self_relationship', 'unknown_relationship_type']);
  });

  it('reports someone who is their own ancestor', () => {
    const persons = [male('A', 'K'), male('B', 'K'), male('C', 'K')];
    const result = validateFamilyGraph(persons, [parent('A', 'B'), parent('B', 'C'), parent('C', 'A')]);
    expect(result.ok).toBe(false);
    expect(codes(result)).toEqual(['parent_cycle']);
    expect(result.issues[0].personIds.sort()).toEqual(['A', 'B', 'C']);
  });

  it('reports the same pair recorded as two different relationships', () => {
    const persons = [male('A', 'K'), female('B', 'Z')];
    const result = validateFamilyGraph(persons, [spouse('A', 'B'), parent('A', 'B')]);
    expect(codes(result)).toEqual(['conflicting_relationship']);
  });

  it('warns (without failing) about duplicates, extra parents, and missing gender', () => {
    const persons = [male('A', 'K'), female('B', 'Z'), { id: 'C', clanId: 'K' }, male('P1', 'K'), male('P2', 'K'), male('P3', 'K')];
    const result = validateFamilyGraph(persons, [
      spouse('A', 'B'), spouse('B', 'A'),
      spouse('A', 'C'),
      parent('P1', 'A'), parent('P2', 'A'), parent('P3', 'A'),
    ]);
    expect(result.ok).toBe(true);
    expect(codes(result)).toEqual(['duplicate_relationship', 'missing_gender_in_marriage', 'too_many_parents']);
  });

  it('reports a duplicate person id', () => {
    const result = validateFamilyGraph([male('A', 'K'), female('A', 'Z')], []);
    expect(codes(result)).toEqual(['duplicate_person_id']);
  });
});
describe('birth order when the dates cannot decide', () => {
  const day = (iso) => Math.floor(new Date(iso).getTime() / 86400000);
  const seniority = (speaker, target) =>
    calculateSeniority(speaker, target, [sibling(speaker.id, target.id)], [speaker, target]);

  it('reads a year or a month as the range of days it allows', () => {
    expect(dobDayRange('1985')).toEqual({ start: day('1985-01-01'), end: day('1985-12-31') });
    expect(dobDayRange('1984-02')).toEqual({ start: day('1984-02-01'), end: day('1984-02-29') });
    expect(dobDayRange('1985-06-10')).toEqual({ start: day('1985-06-10'), end: day('1985-06-10') });
    expect(dobDayRange('')).toBeNull();
    expect(dobDayRange('not a date')).toBeNull();
  });

  it('places a year-only sibling by an order set by hand inside that year', () => {
    const yearOnly = { id: 'a', dob: '1985' };
    const dated = { id: 'b', dob: '1985-06-10' };
    // By default the year-only sibling sits at the start of the year.
    expect(seniority(dated, yearOnly)).toBe('older');
    // Placed by hand after the June sibling, still inside 1985.
    const placed = { ...yearOnly, birthOrder: day('1985-09-01') };
    expect(siblingOrderKey(placed)).toBe(day('1985-09-01'));
    expect(seniority(dated, placed)).toBe('younger');
  });

  it('never lets an order set by hand contradict the date', () => {
    const older = { id: 'a', dob: '1980', birthOrder: day('1990-01-01') };
    const younger = { id: 'b', dob: '1985-06-10' };
    expect(siblingOrderKey(older)).toBe(day('1980-01-01'));
    expect(seniority(younger, older)).toBe('older');
    // A full date leaves no room at all.
    expect(siblingOrderKey({ dob: '1985-06-10', birthOrder: day('1985-06-11') })).toBe(day('1985-06-10'));
  });

  it('tells twins apart only by an order set by hand on both', () => {
    const first = { id: 'a', dob: '1990-03-03' };
    const second = { id: 'b', dob: '1990-03-03' };
    expect(compareSiblingOrder(first, second)).toBe(0);
    expect(seniority(first, second)).toBe('unknown');
    expect(seniority({ ...first, birthOrder: 1 }, second)).toBe('unknown');
    expect(seniority({ ...first, birthOrder: 1 }, { ...second, birthOrder: 2 })).toBe('younger');
    expect(seniority({ ...second, birthOrder: 2 }, { ...first, birthOrder: 1 })).toBe('older');
  });

  it('keeps the sign of an order anchored before 1970', () => {
    // Born 1960; an undated sibling placed BEFORE them gets a lower number.
    const dated = { id: 'a', dob: '1960-05-01' };
    const placedBefore = { id: 'b', birthOrder: day('1960-05-01') - 1000 };
    expect(siblingOrderKey(placedBefore)).toBeLessThan(0);
    expect(seniority(dated, placedBefore)).toBe('older');
    expect(siblingOrderKey({ birth_order: '-250' })).toBe(-250);
  });

  it('has nothing to say when either sibling has no date and no order', () => {
    expect(compareSiblingOrder({ id: 'a' }, { id: 'b', dob: '1990' })).toBeNull();
    expect(siblingOrderKey(null)).toBeNull();
  });

  it('reads only the forms a birth date is stored in', () => {
    expect(dobDayRange(' 1985-3 ')).toEqual({ start: day('1985-03-01'), end: day('1985-03-31') });
    expect(dobDayRange('1984-02-29')).toEqual({ start: day('1984-02-29'), end: day('1984-02-29') });
    // A timestamp copied in: the day it names.
    expect(dobDayRange('1985-03-15T10:30:00Z')).toEqual({ start: day('1985-03-15'), end: day('1985-03-15') });
    expect(dobDayRange('1985-03-15 00:00:00+00')).toEqual({ start: day('1985-03-15'), end: day('1985-03-15') });
    // Not "some day in 1985", and not rolled into the next month or year.
    for (const wrong of ['1985/03/15', '19850315', '1985-13', '1985-00', '1985-02-30',
      '1900-02-29', '1985-03-00', '1985-03-15x', '1985-03-15T', 'March 15, 1985', '03/15/1985']) {
      expect(dobDayRange(wrong), wrong).toBeNull();
    }
  });

  it('takes a year below 100 as it is, not as 19xx', () => {
    expect(dobDayRange('0085').end).toBeLessThan(dobDayRange('1985').start);
  });

  it('does not put siblings in order by a date it cannot read', () => {
    // '1985/09/15' used to count as "some day in 1985", so 1 January: older
    // than a June sibling although it names September.
    const unreadable = { id: 'a', dob: '1985/09/15' };
    const june = { id: 'b', dob: '1985-06-01' };
    expect(compareSiblingOrder(unreadable, june)).toBeNull();
    expect(seniority(june, unreadable)).toBe('unknown');
  });
});

describe('seniority between people of different families, from partial dates', () => {
  // No sibling link: only the dates can say (case C).
  const seniority = (speakerDob, targetDob) =>
    calculateSeniority({ id: 's', dob: speakerDob }, { id: 't', dob: targetDob }, [], []);

  it('does not read a year as its 1 January', () => {
    expect(seniority('1990-05-01', '1990')).toBe('unknown');
    expect(seniority('1990', '1990-05-01')).toBe('unknown');
    expect(seniority('1990-05-20', '1990-05')).toBe('unknown');
  });

  it('decides when the dates do not overlap', () => {
    expect(seniority('1990-05-01', '1989')).toBe('older');
    expect(seniority('1990-05-01', '1990-04')).toBe('older');
    expect(seniority('1990-05-01', '1990-06')).toBe('younger');
    expect(seniority('1990', '1991-01-01')).toBe('younger');
  });

  it('keeps full dates as before, and a tie unknown', () => {
    expect(seniority('1990-05-01', '1990-05-02')).toBe('younger');
    expect(seniority('1990-05-02', '1990-05-01')).toBe('older');
    expect(seniority('1990-05-01', '1990-05-01')).toBe('unknown');
  });

  it('is unknown when either date cannot be read', () => {
    expect(seniority('1990-05-01', '1985/03/15')).toBe('unknown');
  });
});

describe('two default rules that disagree', () => {
  // A clan-wide rule with the higher priority, and one written for family
  // A1 of the speaker's clan.
  const rules = [
    { speakerClanId: 'A', targetClanId: 'B', defaultAlliance: 'Mayu', priority: 10 },
    { speakerClanId: 'A', speakerFamilyNameId: 'A1', targetClanId: 'B', defaultAlliance: 'Dama', priority: 1 },
  ];
  const zonesOf = (speaker, clanId) => {
    const boxes = applyDefaultKinshipRulesToBoxes(speaker, {}, rules);
    return Object.keys(boxes).filter((zone) => [...boxes[zone]].some((key) => key.startsWith(`${clanId}::`)));
  };

  it('gives a speaker of that family the rule written for it, in the boxes as in the direct answer', () => {
    const speaker = { clanId: 'A', familyNameId: 'A1' };
    expect(resolveDefaultAllianceZone(speaker, { clanId: 'B' }, rules)).toBe('Dama');
    expect(zonesOf(speaker, 'B')).toEqual(['Dama']);
  });

  it('gives everyone else in the clan the clan-wide rule', () => {
    const other = { clanId: 'A', familyNameId: 'A2' };
    expect(resolveDefaultAllianceZone(other, { clanId: 'B' }, rules)).toBe('Mayu');
    expect(zonesOf(other, 'B')).toEqual(['Mayu']);
    expect(zonesOf('A', 'B')).toEqual(['Mayu']);
  });

  it('still lets priority decide between equally specific rules', () => {
    const equal = [
      { speakerClanId: 'A', targetClanId: 'B', defaultAlliance: 'Mayu', priority: 1 },
      { speakerClanId: 'A', targetClanId: 'B', defaultAlliance: 'Dama', priority: 5 },
    ];
    const boxes = applyDefaultKinshipRulesToBoxes('A', {}, equal);
    expect(Object.keys(boxes)).toEqual(['Dama']);
    expect(resolveDefaultAllianceZone('A', 'B', equal)).toBe('Dama');
  });
});
