export const factors = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;
export type Factor = typeof factors[number];
export const fixedProducts = [12, 24] as const;
export type FixedProduct = typeof fixedProducts[number];
export type PlayMode = { stage: Factor } | { product: FixedProduct };

export function makeQuestion(stage: Factor, random = Math.random) {
  const answer = factors[Math.floor(random() * factors.length)];
  return questionWithChoices(stage, answer, random);
}

export function makeFixedProductQuestion(product: FixedProduct, random = Math.random) {
  const combinations = factors.flatMap(stage =>
    factors.filter(answer => stage * answer === product).map(answer => ({ stage, answer }))
  );
  const { stage, answer } = combinations[Math.floor(random() * combinations.length)];
  return questionWithChoices(stage, answer, random);
}

function questionWithChoices(stage: Factor, answer: Factor, random: () => number) {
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
