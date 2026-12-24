const test = require('node:test'), assert = require('node:assert');
const S = require('../src/lib/splitter'), { Bible, formatRef } = require('../src/lib/bible');
const kjv = new Bible(require('../data/bibles/KJV.json'));

function chunksFor(ref, max) {
  const words = []; kjv.passage(ref).forEach(v => v.text.split(/\s+/).forEach(w => words.push({ text: w, verse: v.v })));
  return S.splitWords(words, t => t.length <= max);
}
const ENDS = /[,.:;?!]["'\u201d\u2019]?$/;   // ? and ! can only occur here as the end of a verse, which is always an allowed break

test('a passage that fits stays on one slide', () => {
  assert.equal(chunksFor({ book: 42, chapter: 3, vStart: 16 }, 400).length, 1);
});
test('breaks only fall after a comma, full stop, colon or semicolon (or a verse end)', () => {
  const cases = [[{ book: 42, chapter: 3, vStart: 16, vEnd: 18 }, 120], [{ book: 44, chapter: 8, vStart: 28, vEnd: 39 }, 110], [{ book: 18, chapter: 23, vStart: 1, vEnd: 6 }, 70], [{ book: 0, chapter: 1, vStart: 1, vEnd: 5 }, 90], [{ book: 18, chapter: 119, vStart: 1, vEnd: 16 }, 200]];
  for (const [ref, max] of cases) {
    const cs = chunksFor(ref, max);
    assert.ok(cs.length > 1, formatRef(ref) + ' should need several slides');
    cs.slice(0, -1).forEach(c => assert.ok(ENDS.test(c.text), `${formatRef(ref)}: slide ends mid-clause: "...${c.text.slice(-30)}"`));
    cs.forEach(c => assert.ok(c.text.length <= max));
  }
});
test('no stub slides such as a single "yea," on its own', () => {
  const cs = chunksFor({ book: 43, chapter: 4, vStart: 10, vEnd: 12 }, 90);
  cs.forEach(c => assert.ok(c.words.length >= 3, 'tiny slide: ' + c.text));
});
test('all words are preserved, in order', () => {
  const ref = { book: 44, chapter: 8, vStart: 28, vEnd: 39 };
  const joined = chunksFor(ref, 100).map(c => c.text).join(' ');
  assert.equal(joined, kjv.passage(ref).map(v => v.text).join(' '));
});
test('mid-clause break is only a last resort and is flagged', () => {
  const cs = S.splitText('one two three four five six seven eight nine ten', t => t.length <= 20);
  assert.ok(cs.length >= 3 && cs.every(c => c.fallback || c === cs[cs.length - 1]));
});
test('custom delimiter set is honoured', () => {
  const words = 'alpha beta gamma, delta epsilon zeta, eta theta iota kappa'.split(' ').map(t => ({ text: t, verse: 1 }));
  const cs = S.splitWords(words, t => t.length <= 36, { delims: ',' });
  assert.ok(cs.slice(0, -1).every(c => c.text.endsWith(',')));
});
