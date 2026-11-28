import assert from 'node:assert/strict';
import test from 'node:test';
import { compareAnswer, factors, fixedProducts, makeFixedProductQuestion, makeQuestion } from '../src/game.ts';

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
    }
  }
});

test('each fixed product samples all four ordered combinations with equal buckets', () => {
  assert.deepEqual(fixedProducts, [12, 24]);
  for (const [product, combinations] of [
    [12, [[2, 6], [3, 4], [4, 3], [6, 2]]],
    [24, [[3, 8], [4, 6], [6, 4], [8, 3]]],
  ]) {
    for (const [index, [stage, answer]] of combinations.entries()) {
      for (const sample of [index / 4, (index + 1) / 4 - 0.001]) {
        const numbers = [sample, 0, 0.999];
        const question = makeFixedProductQuestion(product, () => numbers.shift());
        assert.deepEqual([question.stage, question.answer, question.product], [stage, answer, product]);
        assert.equal(new Set(question.choices).size, 3);
        assert.ok(question.choices.includes(answer));
        assert.ok(question.choices.every(choice => factors.includes(choice)));
      }
    }
  }
});

test('the number of groups determines whether the board is short, exact or over', () => {
  assert.equal(compareAnswer(2, 3), 'short');
  assert.equal(compareAnswer(3, 3), 'correct');
  assert.equal(compareAnswer(4, 3), 'over');
});
