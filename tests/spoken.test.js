const test = require('node:test'), assert = require('node:assert');
const Sp = require('../src/lib/spoken');
test('voice commands are recognised only as whole short utterances', () => {
  assert.deepEqual(Sp.parseCommand('Next slide'), { cmd: 'next' });
  assert.deepEqual(Sp.parseCommand('go back'), { cmd: 'prev' });
  assert.deepEqual(Sp.parseCommand('Black screen.'), { cmd: 'black' });
  assert.deepEqual(Sp.parseCommand('reference only'), { cmd: 'refonly' });
  assert.deepEqual(Sp.parseCommand('switch to KJV', ['KJV', 'ASV']), { cmd: 'version', arg: 'KJV' });
  assert.equal(Sp.parseCommand('and the next thing we need to do is pray'), null);
  assert.equal(Sp.parseCommand('we will go back to the beginning of the story'), null);
});
test('wake word makes commands explicit', () => {
  assert.equal(Sp.parseCommand('next', [], 'verse flow'), null);
  assert.deepEqual(Sp.parseCommand('verse flow next', [], 'verse flow'), { cmd: 'next' });
});
test('"go to" a spoken reference', () => {
  const c = Sp.parseCommand('go to romans eight twenty eight');
  assert.equal(c.cmd, 'goto'); assert.equal(c.arg.chapter, 8); assert.equal(c.arg.vStart, 28);
});
test('verse follow-up after a chapter was announced', () => {
  assert.deepEqual(Sp.detectVerseFollowUp('now look at verse sixteen to eighteen'), { vStart: 16, vEnd: 18 });
  assert.equal(Sp.detectVerseFollowUp('nothing to see here'), null);
});
