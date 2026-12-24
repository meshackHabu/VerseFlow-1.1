const test = require('node:test'), assert = require('node:assert');
const { Follower, PhraseIndex, toks } = require('../src/lib/matcher');
const { Bible, formatRef } = require('../src/lib/bible');
const Sp = require('../src/lib/spoken');

const song = [
  'Amazing grace how sweet the sound\nThat saved a wretch like me',
  'I once was lost but now am found\nWas blind but now I see',
  "'Twas grace that taught my heart to fear\nAnd grace my fears relieved",
  'How precious did that grace appear\nThe hour I first believed'
];

test('follower advances when the last line of a slide is heard (with ASR typos)', () => {
  const f = new Follower(song);
  assert.equal(f.feed('amazing grace how sweet the sound'), null);
  const r = f.feed('that saved a rich like me');          // "wretch" misheard as "rich"
  assert.equal(r.index, 1);
});
test('follower: sung words arrive in small chunks, speaker skips ahead', () => {
  const f = new Follower(song);
  f.feed('amazing grace'); f.feed('how sweet the sound'); f.feed('that saved a wretch');
  assert.equal(f.index, 0);
  f.feed('like me');
  assert.equal(f.index, 1);
  f.feed('i once was lost but now am found was blind but now i see');
  assert.equal(f.index, 2);
  // jumps back when the singer repeats a verse
  f.feed("amazing grace how sweet the sound that saved a wretch like me");
  assert.equal(f.index, 0);
});
test('follower: noise and chatter do not move slides', () => {
  const f = new Follower(song);
  f.feed('good morning church please stand with me as we worship together today');
  assert.equal(f.index, 0);
});
test('follower: manual navigation resets state', () => {
  const f = new Follower(song);
  f.feed('amazing grace how sweet the sound');
  f.setIndex(2);
  assert.equal(f.feed('that saved a wretch like me'), null);   // belongs to slide 0, buffer was reset, no jump needed from partial
});

const kjv = new Bible(require('../data/bibles/KJV.json'));
let idx;
test('verse finder identifies a quoted verse', () => {
  idx = new PhraseIndex();
  kjv.chapters.forEach((bk, b) => bk.forEach((ch, c) => ch.forEach((t, v) => idx.add(t, { key: [b, c + 1, v + 1], b, c: c + 1, v: v + 1 }))));
  const r = idx.searchTail(toks('and so brothers the word says for god so loved the world that he gave his only begotten son').slice(-16));
  assert.ok(r, 'expected a match');
  assert.equal(formatRef({ book: r.meta.b, chapter: r.meta.c, vStart: r.meta.v }), 'John 3:16');
  assert.ok(r.confidence > 0.7, 'confidence ' + r.confidence);
});
test('verse finder ignores ordinary talk', () => {
  const r = idx.searchTail(toks('we want to thank everyone who came out this morning and welcome our visitors'));
  assert.ok(!r || r.confidence < 0.6, JSON.stringify(r));
});
test('verse finder: partial quote of Psalm 23:1', () => {
  const r = idx.searchTail(toks('the lord is my shepherd i shall not want'));
  assert.equal(formatRef({ book: r.meta.b, chapter: r.meta.c, vStart: r.meta.v }), 'Psalms 23:1');
});

test('spoken references', () => {
  const g = s => Sp.detectReferences(s, kjv).map(r => formatRef(r));
  assert.deepEqual(g('turn with me to John chapter three verse sixteen'), ['John 3:16']);
  assert.deepEqual(g('Romans eight twenty eight'), ['Romans 8:28']);
  assert.deepEqual(g('Psalm one hundred nineteen verse 105'), ['Psalms 119:105']);
  assert.deepEqual(g('second Corinthians five seventeen'), ['2 Corinthians 5:17']);
  assert.deepEqual(g('Jude 3'), ['Jude 1:3']);
  assert.deepEqual(g('the book of John is great'), []);
  assert.deepEqual(g('John 99:1'), []);           // chapter does not exist
});
