import assert from 'node:assert/strict';
import test from 'node:test';
import { compareAnswer, factors, makeQuestion, makeRandomQuestion } from '../src/game.ts';

test('random questions draw a fresh eligible stage and multiplier for every question', () => {
  const stages = [2, 5, 9];
  for (const [index, stage] of stages.entries()) {
    for (const multiplier of factors) {
      const samples = [(index + .5) / stages.length, (multiplier - .5) / 9, 0, 0];
      const question = makeRandomQuestion(stages, () => samples.shift());
      assert.equal(question.stage, stage);
      assert.equal(question.answer, multiplier);
      assert.equal(question.product, stage * multiplier);
    }
  }
  assert.equal(makeRandomQuestion([5], () => .999).stage, 5);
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
    }
  }
});

test('the number of groups determines whether the board is short, exact or over', () => {
  assert.equal(compareAnswer(2, 3), 'short');
  assert.equal(compareAnswer(3, 3), 'correct');
  assert.equal(compareAnswer(4, 3), 'over');
});
