import fs from 'node:fs';
import path from 'node:path';
import { all, run, transaction } from '../db.js';
import { id, nowIso, parseJson } from '../http.js';
import { SERVER_ROOT } from '../env.js';
import { cosine, embed, lexicalScore, tokenize } from './embed.js';

export const KNOWLEDGE_DIR = path.join(SERVER_ROOT, 'knowledge');

export interface KnowledgeChunk {
  id: string;
  documentId: string;
  collection: string;
  title: string;
  heading: string | null;
  content: string;
  source: string;
  allowedRoles: string[];
  embedding: number[];
}

interface ParsedDocument {
  collection: string;
  title: string;
  roles: string[];
  source: string;
  body: string;
}

function parseDocument(raw: string, fileName: string): ParsedDocument {
  const meta: Record<string, string> = {};
  let body = raw;
  const match = /^---\n([\s\S]*?)\n---\n/.exec(raw);
  if (match) {
    body = raw.slice(match[0].length);
    for (const line of match[1].split('\n')) {
      const [key, ...rest] = line.split(':');
      if (!key || !rest.length) continue;
      meta[key.trim()] = rest.join(':').trim();
    }
  }
  const title = meta.title ?? /^#\s+(.+)$/m.exec(body)?.[1] ?? fileName.replace(/\.md$/, '');
  return {
    collection: meta.collection ?? 'general',
    title,
    roles: (meta.roles ?? 'PLAYER,FACULTY,OWNER,ADMIN')
      .split(',')
      .map((role) => role.trim().toUpperCase())
      .filter(Boolean),
    source: meta.source ?? fileName,
    body: body.replace(/^#\s+.+$/m, '').trim(),
  };
}

/** Split by "## " headings, then by size, while keeping the heading with each chunk. */
export function chunkDocument(document: ParsedDocument, maxChars = 900): Array<{ heading: string; content: string }> {
  const sections = document.body.split(/\n(?=##\s)/g);
  const chunks: Array<{ heading: string; content: string }> = [];
  for (const section of sections) {
    const headingMatch = /^##\s+(.+)$/m.exec(section);
    const heading = headingMatch ? headingMatch[1].trim() : document.title;
    const text = section.trim();
    if (!text) continue;
    if (text.length <= maxChars) {
      chunks.push({ heading, content: text });
      continue;
    }
    const paragraphs = text.split(/\n\n+/);
    let buffer = '';
    for (const paragraph of paragraphs) {
      if ((buffer + paragraph).length > maxChars && buffer) {
        chunks.push({ heading, content: buffer.trim() });
        buffer = '';
      }
      buffer += `${paragraph}\n\n`;
    }
    if (buffer.trim()) chunks.push({ heading, content: buffer.trim() });
  }
  return chunks;
}

export async function ingestKnowledge(verbose = false): Promise<{ documents: number; chunks: number }> {
  if (!fs.existsSync(KNOWLEDGE_DIR)) return { documents: 0, chunks: 0 };
  const files = fs.readdirSync(KNOWLEDGE_DIR).filter((file) => file.endsWith('.md'));
  let documentCount = 0;
  let chunkCount = 0;

  await transaction(async () => {
    await run('DELETE FROM knowledge_chunks');
    await run('DELETE FROM knowledge_documents');
    for (const file of files) {
      const parsed = parseDocument(fs.readFileSync(path.join(KNOWLEDGE_DIR, file), 'utf8'), file);
      const documentId = id('kdoc');
      await run(
        `INSERT INTO knowledge_documents (id, collection, title, allowed_roles, source, version, updated_at)
         VALUES (?, ?, ?, ?, ?, '1', ?)`,
        [documentId, parsed.collection, parsed.title, JSON.stringify(parsed.roles), parsed.source, nowIso()],
      );
      documentCount += 1;
      const chunks = chunkDocument(parsed);
      for (const [index, chunk] of chunks.entries()) {
        const content = `${parsed.title} - ${chunk.heading}\n\n${chunk.content}`;
        await run(
          `INSERT INTO knowledge_chunks (id, document_id, ordinal, heading, content, embedding, token_count)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [
            id('kch'),
            documentId,
            index,
            chunk.heading,
            content,
            JSON.stringify(embed(content)),
            tokenize(chunk.content).length,
          ],
        );
        chunkCount += 1;
      }
    }
  });

  if (verbose) console.log(`[arenax] knowledge base: ${documentCount} documents, ${chunkCount} chunks`);
  return { documents: documentCount, chunks: chunkCount };
}

/** Loads only the chunks this role may read. */
async function loadChunksForRole(role: string): Promise<KnowledgeChunk[]> {
  return (await all<Record<string, unknown>>(
    `SELECT kc.id, kc.document_id, kc.heading, kc.content, kc.embedding,
            kd.collection, kd.title, kd.source, kd.allowed_roles
     FROM knowledge_chunks kc JOIN knowledge_documents kd ON kd.id = kc.document_id`
  ))
    .map((row) => ({
      id: String(row.id),
      documentId: String(row.document_id),
      collection: String(row.collection),
      title: String(row.title),
      heading: row.heading as string | null,
      content: String(row.content),
      source: String(row.source),
      allowedRoles: parseJson<string[]>(row.allowed_roles, []),
      embedding: parseJson<number[]>(row.embedding, []),
    }))
    .filter((chunk) => chunk.allowedRoles.includes(role) || chunk.allowedRoles.length === 0);
}

export interface RetrievedChunk extends KnowledgeChunk {
  score: number;
}

/**
 * Semantic search with a small keyword boost.
 * `collectionBoost` lets the router prefer policies or guides for a question type.
 */
export async function retrieveForRole(
  query: string,
  role: string,
  options: { limit?: number; collectionBoost?: string[] } = {},
): Promise<RetrievedChunk[]> {
  const limit = options.limit ?? 4;
  const queryVector = embed(query);
  const boost = options.collectionBoost ?? [];
  const scored = (await loadChunksForRole(role)).map((chunk) => {
    const semantic = cosine(queryVector, chunk.embedding);
    const lexical = lexicalScore(query, chunk.content);
    const collectionBonus = boost.includes(chunk.collection) ? 0.12 : 0;
    return { ...chunk, score: semantic * 0.65 + lexical * 0.35 + collectionBonus };
  });
  return scored
    .filter((chunk) => chunk.score > 0.05)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}
