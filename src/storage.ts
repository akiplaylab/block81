import type { Factor, makeQuestion } from './game';

export type Attempt = { selected: Factor; correct: boolean };

export function storagePrefix(base: string) {
  const preview = /\/test\/(pr-\d+)\/$/.exec(base)?.[1];
  return preview ? `block81.test.${preview}` : 'block81';
}

export function saveMultiplicationCompletion(
  base: string,
  { stage, product, choices }: ReturnType<typeof makeQuestion>,
  attempts: readonly Attempt[],
  startedAt: number,
) {
  const key = `${storagePrefix(base)}.multiplication.stage${stage}.history`;
  try {
    const raw = localStorage.getItem(key);
    let saved: unknown;
    try {
      saved = JSON.parse(raw ?? '[]');
    } catch {
      saved = [];
    }
    const history = Array.isArray(saved) ? saved : [];
    history.push({
      operation: 'multiplication',
      first: stage,
      product,
      choices,
      attempts,
      attemptCount: attempts.length,
      elapsedMs: Math.round(performance.now() - startedAt),
      completedAt: new Date().toISOString(),
    });
    localStorage.setItem(key, JSON.stringify(history));
  } catch {
    return;
  }
}
