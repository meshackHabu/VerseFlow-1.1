/* Canonical 66-book table + book-name matching (typed and spoken). Works in Node and the browser. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else (root.VF = root.VF || {}).books = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  // [name, osis, aliases usable in speech, extra aliases for typing only]
  const RAW = [
    ['Genesis', 'Gen', 'genesis gen', 'ge gn'], ['Exodus', 'Exod', 'exodus exod exo', 'ex'],
    ['Leviticus', 'Lev', 'leviticus lev', 'le lv'], ['Numbers', 'Num', 'numbers num', 'nu nm nb'],
    ['Deuteronomy', 'Deut', 'deuteronomy deut', 'dt de'], ['Joshua', 'Josh', 'joshua josh', 'jos'],
    ['Judges', 'Judg', 'judges judg', 'jdg jg'], ['Ruth', 'Ruth', 'ruth', 'ru'],
    ['1 Samuel', '1Sam', 'samuel sam', 'sa sm'], ['2 Samuel', '2Sam', 'samuel sam', 'sa sm'],
    ['1 Kings', '1Kgs', 'kings kgs', 'ki kg'], ['2 Kings', '2Kgs', 'kings kgs', 'ki kg'],
    ['1 Chronicles', '1Chr', 'chronicles chron chr', 'ch'], ['2 Chronicles', '2Chr', 'chronicles chron chr', 'ch'],
    ['Ezra', 'Ezra', 'ezra', 'ezr'], ['Nehemiah', 'Neh', 'nehemiah neh', 'ne'],
    ['Esther', 'Esth', 'esther esth', 'es'], ['Job', 'Job', 'job', 'jb'],
    ['Psalms', 'Ps', 'psalms psalm psalter', 'ps psa pss'], ['Proverbs', 'Prov', 'proverbs prov', 'pr prv'],
    ['Ecclesiastes', 'Eccl', 'ecclesiastes eccl eccles', 'ec'], ['Song of Solomon', 'Song', 'song of solomon|song of songs|songs of solomon|song', 'sos ss'],
    ['Isaiah', 'Isa', 'isaiah isa', ''], ['Jeremiah', 'Jer', 'jeremiah jer', 'je'],
    ['Lamentations', 'Lam', 'lamentations lam', 'la'], ['Ezekiel', 'Ezek', 'ezekiel ezek', 'eze'],
    ['Daniel', 'Dan', 'daniel dan', 'da dn'], ['Hosea', 'Hos', 'hosea hos', 'ho'],
    ['Joel', 'Joel', 'joel', 'jl'], ['Amos', 'Amos', 'amos', 'am'], ['Obadiah', 'Obad', 'obadiah obad', 'ob'],
    ['Jonah', 'Jonah', 'jonah', 'jnh'], ['Micah', 'Mic', 'micah mic', 'mc'], ['Nahum', 'Nah', 'nahum nah', 'na'],
    ['Habakkuk', 'Hab', 'habakkuk hab', 'hb'], ['Zephaniah', 'Zeph', 'zephaniah zeph', 'zep'],
    ['Haggai', 'Hag', 'haggai hag', 'hg'], ['Zechariah', 'Zech', 'zechariah zech', 'zec'], ['Malachi', 'Mal', 'malachi mal', 'ml'],
    ['Matthew', 'Matt', 'matthew matt', 'mt'], ['Mark', 'Mark', 'mark', 'mk mr'], ['Luke', 'Luke', 'luke', 'lk lu'],
    ['John', 'John', 'john', 'jn jhn'], ['Acts', 'Acts', 'acts|acts of the apostles', 'ac'],
    ['Romans', 'Rom', 'romans rom', 'ro rm'], ['1 Corinthians', '1Cor', 'corinthians cor', 'co'], ['2 Corinthians', '2Cor', 'corinthians cor', 'co'],
    ['Galatians', 'Gal', 'galatians gal', 'ga'], ['Ephesians', 'Eph', 'ephesians eph', 'ep'],
    ['Philippians', 'Phil', 'philippians phil', 'php pp'], ['Colossians', 'Col', 'colossians col', 'cl'],
    ['1 Thessalonians', '1Thess', 'thessalonians thess', 'th'], ['2 Thessalonians', '2Thess', 'thessalonians thess', 'th'],
    ['1 Timothy', '1Tim', 'timothy tim', 'ti'], ['2 Timothy', '2Tim', 'timothy tim', 'ti'],
    ['Titus', 'Titus', 'titus', 'tit'], ['Philemon', 'Phlm', 'philemon philem', 'phm pm'],
    ['Hebrews', 'Heb', 'hebrews heb', ''], ['James', 'Jas', 'james jas', 'jm'],
    ['1 Peter', '1Pet', 'peter pet', 'pe pt'], ['2 Peter', '2Pet', 'peter pet', 'pe pt'],
    ['1 John', '1John', 'john', 'jn jhn'], ['2 John', '2John', 'john', 'jn jhn'], ['3 John', '3John', 'john', 'jn jhn'],
    ['Jude', 'Jude', 'jude', 'jd'], ['Revelation', 'Rev', 'revelation revelations rev', 're']
  ];
  const BOOKS = RAW.map((r, i) => {
    const m = /^([123]) (.+)$/.exec(r[0]);
    return {
      id: i, name: r[0], osis: r[1], num: m ? +m[1] : 0, base: (m ? m[2] : r[0]).toLowerCase(),
      spoken: [],
      typed: r[3].split(' ').filter(Boolean), testament: i < 39 ? 'OT' : 'NT'
    };
  });
  // Spoken aliases: space-separated, or '|'-separated when any alias has several words.
  BOOKS.forEach((b, i) => {
    const raw = RAW[i][2];
    b.spoken = raw.includes('|') ? raw.split('|').map(s => s.trim()) : raw.split(' ');
    b.spoken = Array.from(new Set(b.spoken.concat([b.base])));
  });

  const ORDINALS = { '1': 1, '2': 2, '3': 3, first: 1, '1st': 1, i: 1, one: 1, second: 2, '2nd': 2, ii: 2, two: 2, third: 3, '3rd': 3, iii: 3, three: 3 };
  const norm = s => s.toLowerCase().replace(/[.,]/g, '').replace(/\s+/g, ' ').trim();

  // alias -> [book ids]. Numbered books share base aliases and are disambiguated by the prefix number.
  const spokenMap = new Map(), typedMap = new Map();
  for (const b of BOOKS) {
    for (const a of b.spoken) { const k = norm(a); if (!spokenMap.has(k)) spokenMap.set(k, []); spokenMap.get(k).push(b); }
    for (const a of b.typed.concat(b.spoken)) { const k = norm(a); if (!typedMap.has(k)) typedMap.set(k, []); if (!typedMap.get(k).includes(b)) typedMap.get(k).push(b); }
  }
  const spokenKeys = Array.from(spokenMap.keys()).sort((a, b) => b.split(' ').length - a.split(' ').length || b.length - a.length);

  function pick(list, num) {
    if (!list) return null;
    const withNum = list.filter(b => b.num === num);
    if (num) return withNum[0] || null;
    // no number given: prefer an un-numbered book (e.g. "John" = Gospel); numbered-only names fail
    return list.find(b => b.num === 0) || null;
  }
  /** Typed lookup: "1 jn", "jn", "Song of Solomon", "2cor" -> book or null */
  function findBook(text) {
    let s = norm(text).replace(/^(\d)([a-z])/, '$1 $2');
    let num = 0;
    const m = /^(first|second|third|1st|2nd|3rd|[123]|iii|ii|i) (.+)$/.exec(s);
    if (m) { num = ORDINALS[m[1]] || +m[1]; s = m[2]; }
    return pick(typedMap.get(s), num);
  }
  /** Spoken lookup at token position i: returns {book, len} (tokens consumed) or null. tokens are lowercase words. */
  function matchBookAt(tokens, i) {
    let num = 0, j = i;
    if (ORDINALS[tokens[j]] && j + 1 < tokens.length) { num = ORDINALS[tokens[j]]; j++; }
    for (const key of spokenKeys) {
      const parts = key.split(' ');
      if (parts.every((p, k) => tokens[j + k] === p)) {
        const b = pick(spokenMap.get(key), num);
        if (b) return { book: b, len: j - i + parts.length, numbered: !!num };
      }
    }
    return null;
  }
  return { BOOKS, findBook, matchBookAt, ORDINALS };
});
