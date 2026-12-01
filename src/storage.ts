import { factors, type Factor, type makeQuestion, type Operation } from './game';

export type Attempt = { selected: Factor; correct: boolean };

export function storagePrefix(base: string) {
  const preview = /\/test\/(pr-\d+)\/$/.exec(base)?.[1];
  return preview ? `block81.test.${preview}` : 'block81';
}

export function readLastStage(base: string): Factor {
  try {
    const stored = localStorage.getItem(`${storagePrefix(base)}.lastStage`);
    return factors.find(stage => String(stage) === stored) ?? 2;
  } catch {
    return 2;
  }
}

export function saveLastStage(base: string, stage: Factor) {
  try {
    localStorage.setItem(`${storagePrefix(base)}.lastStage`, String(stage));
  } catch {
    return;
  }
}

export function saveCompletion(
  base: string,
  operation: Operation,
  { stage, answer, product, choices }: ReturnType<typeof makeQuestion>,
  attempts: readonly Attempt[],
  startedAt: number,
) {
  const key = `${storagePrefix(base)}.${operation}.stage${stage}.history`;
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
      operation,
      first: operation === 'division' ? product : stage,
      product,
      ...(operation === 'division' ? { divisor: answer, quotient: stage } : {}),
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
