import { prepareDatabase } from '../src/app.js';
import { ingestKnowledge } from '../src/rag/knowledge.js';

await prepareDatabase(false);
const result = await ingestKnowledge(false);
console.log(`[arenax] knowledge base rebuilt: ${result.documents} documents, ${result.chunks} chunks`);
