import assert from 'node:assert/strict';
import test from 'node:test';
import { compareAnswer, factors, formatEquation, makeQuestion } from '../src/game.ts';

test('all stages and multiplier buckets produce valid questions', () => {
  for (const stage of factors) {
    for (const multiplier of factors) {
      const numbers = [(multiplier - 0.5) / 9, 0, 0.999];
      const question = makeQuestion(stage, () => numbers.shift());
      assert.equal(question.stage, stage);
      assert.equal(question.answer, multiplier);
      assert.equal(question.product, stage * multiplier);
      assert.equal(new Set(question.choices).size, 3);
      assert.ok(question.choices.includes(multiplier));
      assert.ok(question.choices.every(choice => factors.includes(choice)));
      assert.deepEqual(formatEquation('multiplication', stage, question.product),
        { first: stage, operator: '×', result: stage * multiplier });
      assert.deepEqual(formatEquation('division', stage, question.product),
        { first: stage * multiplier, operator: '÷', result: stage });
      assert.equal(question.product / question.answer, stage);
    }
  }
});

test('the number of groups determines whether the board is short, exact or over', () => {
  assert.equal(compareAnswer(2, 3), 'short');
  assert.equal(compareAnswer(3, 3), 'correct');
  assert.equal(compareAnswer(4, 3), 'over');
});
