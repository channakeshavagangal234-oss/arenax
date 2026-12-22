/**
 * Local, dependency free text embedding.
 *
 * Feature hashing turns words and word pairs into a fixed 384 dimension vector.
 * It is deterministic, needs no model download, no API key and no network.
 * Quality is lower than a trained sentence model, so every chunk keeps its text and
 * answers always cite the chunk. See docs/RAG.md for the sentence-transformers upgrade path.
 */

export const EMBEDDING_DIM = 384;
export const EMBEDDING_VERSION = 'hash-tf-v1';

const STOP_WORDS = new Set([
  'the', 'a', 'an', 'and', 'or', 'of', 'to', 'in', 'on', 'for', 'is', 'are', 'was', 'were',
  'do', 'does', 'how', 'what', 'which', 'who', 'can', 'i', 'my', 'me', 'you', 'your', 'it',
  'this', 'that', 'with', 'at', 'by', 'from', 'be', 'as', 'if', 'we', 'our', 'they', 'their',
]);

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((token) => token.length > 1 && !STOP_WORDS.has(token));
}

function hash(token: string): number {
  // FNV-1a, 32 bit.
  let value = 0x811c9dc5;
  for (let index = 0; index < token.length; index += 1) {
    value ^= token.charCodeAt(index);
    value = Math.imul(value, 0x01000193) >>> 0;
  }
  return value;
}

export function embed(text: string): number[] {
  const vector = new Array<number>(EMBEDDING_DIM).fill(0);
  const tokens = tokenize(text);
  if (!tokens.length) return vector;

  const counts = new Map<string, number>();
  for (const token of tokens) counts.set(token, (counts.get(token) ?? 0) + 1);
  for (let index = 0; index < tokens.length - 1; index += 1) {
    const pair = `${tokens[index]}_${tokens[index + 1]}`;
    counts.set(pair, (counts.get(pair) ?? 0) + 0.5);
  }

  for (const [term, count] of counts) {
    const bucket = hash(term) % EMBEDDING_DIM;
    const sign = hash(`${term}#sign`) % 2 === 0 ? 1 : -1;
    vector[bucket] += sign * (1 + Math.log(count));
  }

  let norm = 0;
  for (const value of vector) norm += value * value;
  norm = Math.sqrt(norm);
  if (norm === 0) return vector;
  return vector.map((value) => value / norm);
}

export function cosine(a: number[], b: number[]): number {
  if (a.length !== b.length) return 0;
  let score = 0;
  for (let index = 0; index < a.length; index += 1) score += a[index] * b[index];
  return score;
}

/** Keyword overlap helps when a short query has few tokens for the hashed vector. */
export function lexicalScore(query: string, text: string): number {
  const queryTokens = new Set(tokenize(query));
  if (!queryTokens.size) return 0;
  const textTokens = new Set(tokenize(text));
  let hits = 0;
  for (const token of queryTokens) if (textTokens.has(token)) hits += 1;
  return hits / queryTokens.size;
}
