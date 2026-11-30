import assert from 'node:assert/strict';
import test from 'node:test';
import { compareAnswer, divideBlocks, divisionPoolWidth, factors, formatEquation, makeQuestion } from '../src/game.ts';

test('the pool fits and each possible divisor conserves the block count', () => {
  for (let total = 1; total <= 81; total++) {
    const width = divisionPoolWidth(total);
    assert.ok(width <= 9 && Math.ceil(total / width) <= 9);
    for (const divisor of factors) {
      const { quotient, remainder } = divideBlocks(total, divisor);
      assert.equal(quotient * divisor + remainder, total);
      assert.ok(remainder >= 0 && remainder < divisor);
    }
  }
  assert.equal(divisionPoolWidth(14), 5);
});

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
