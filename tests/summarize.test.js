const test = require('node:test'), assert = require('node:assert');
const { summarize, wrapLines, needsSummary } = require('../src/lib/summarize');
const { rtfToText } = require('../src/lib/rtf');

const long = `Dear brethren, we would like to remind everyone that the annual Youth Retreat will hold from Friday 5th January to Sunday 7th January at Hope Valley Camp. Registration is ongoing and the fee is 5,000 naira per person, which covers feeding and accommodation. All parents are kindly requested to sign the consent forms available at the church office before Wednesday. Thank you all for your continued support and prayers. God bless you.`;

test('long announcements shrink to two lines and keep the key facts', () => {
  const r = summarize(long, { maxLines: 2, cpl: 60 });
  assert.ok(r.changed);
  assert.ok(wrapLines(r.summary, 60) <= 2, r.summary);
  assert.match(r.summary, /Youth Retreat/i);
  assert.ok(!/God bless/i.test(r.summary));
  console.log('      summary:', r.summary);
});
test('short announcements are left alone', () => {
  const r = summarize('Choir rehearsal Thursday 6pm at the church.', { cpl: 60 });
  assert.equal(r.changed, false);
});
test('works with a renderer-supplied line counter and tighter budgets', () => {
  const r = summarize(long, { maxLines: 2, measureLines: t => Math.ceil(t.length / 40) });
  assert.ok(r.summary.length <= 80, r.summary.length + ': ' + r.summary);
  assert.ok(needsSummary(long, { cpl: 60 }));
});
test('tight budget keeps what / when / where instead of garbage', () => {
  const r = summarize(long, { maxLines: 2, measureLines: t => Math.ceil(t.length / 38) });
  console.log('      tight summary:', r.summary);
  assert.match(r.summary, /Youth Retreat/);
  assert.match(r.summary, /Friday 5th January/);
  assert.ok(r.summary.length <= 76);
  assert.ok(!/ from to | at \u2014/.test(r.summary));
  const c = summarize('Choir rehearsal will hold on Thursday at 5pm in the main auditorium. All choir members must attend. Please come with your uniform and be punctual. Newcomers are welcome to join us as we prepare for the harvest thanksgiving programme.', { maxLines: 2, measureLines: t => Math.ceil(t.length / 38) });
  console.log('      choir summary:', c.summary);
  assert.match(c.summary, /Choir rehearsal/); assert.match(c.summary, /Thursday/);
});
test('rtf: paragraphs, unicode, hex escapes, skipped tables', () => {
  const rtf = String.raw`{\rtf1\ansi\ansicpg1252{\fonttbl{\f0 Arial;}}{\colortbl;\red0\green0\blue0;}\pard Verse 1\par Amazing grace\line how sweet the sound\par\par Chorus\par It\'92s \u8212? done\par}`;
  assert.equal(rtfToText(rtf), 'Verse 1\nAmazing grace\nhow sweet the sound\n\nChorus\nIt\u2019s \u2014 done');
});
