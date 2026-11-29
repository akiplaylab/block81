export const factors = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;
export type Factor = typeof factors[number];

export function makeRandomQuestion(stages: readonly Factor[], random = Math.random) {
  return makeQuestion(stages[Math.floor(random() * stages.length)], random);
}

export function makeQuestion(stage: Factor, random = Math.random) {
  const answer = factors[Math.floor(random() * factors.length)];
  const available = factors.filter(factor => factor !== answer);
  const choices = [answer];
  while (choices.length < 3) {
    const index = Math.floor(random() * available.length);
    choices.push(...available.splice(index, 1));
  }
  return { stage, answer, product: stage * answer, choices: choices.sort((a, b) => a - b) };
}

export function compareAnswer(choice: Factor, answer: Factor) {
  if (choice < answer) return 'short';
  if (choice > answer) return 'over';
  return 'correct';
}
