import type { LevelFilter, CalculatorFilter, Qualification, Board } from '../src/types/index.js';
import { buildFilter } from '../src/utils/searchFilter.js';

// Vercel Function: asks Pinecone for the page, so that the key stays on the server. Whenever this
// answers with an error, the page searches its own copy of the questions (src/utils/backupSearch.ts).
//
// Settings on Vercel: PINECONE_API_KEY is the secret and must never get a VITE_ name, because Vite
// writes those into the page. The addresses of the indexes are not secret.

const INDEXES: Record<Qualification, { host?: string; namespace?: string }> = {
  gcse: { host: process.env.VITE_PINECONE_INDEX_HOST, namespace: process.env.VITE_PINECONE_NAMESPACE },
  igcse: { host: process.env.VITE_PINECONE_INDEX_HOST_IGCSE, namespace: process.env.VITE_PINECONE_NAMESPACE_IGCSE },
  alevel: { host: process.env.VITE_PINECONE_INDEX_HOST_ALEVEL, namespace: process.env.VITE_PINECONE_NAMESPACE_ALEVEL },
};
const QUALIFICATIONS: Qualification[] = ['gcse', 'igcse', 'alevel'];
const LEVELS: LevelFilter[] = ['all', 'h', 'f', 'a', 'as'];
const CALCULATORS: CalculatorFilter[] = ['all', 'calculator', 'non-calculator'];
const BOARDS: Board[] = ['all', 'aqa', 'edexcel', 'ocr', 'cam', 'edexcela', 'edexcelb'];
const MAX_RESULTS = 50;
// A photographed page has about 2,000 characters. The monthly limit counts the searched text too.
const MAX_QUERY_LENGTH = 4000;

export async function POST(request: Request): Promise<Response> {
  const body = await request.json().catch(() => null);
  const { query, topK, level, calculator, qualification, board } = body ?? {};
  if (
    typeof query !== 'string' || !query.trim() || !QUALIFICATIONS.includes(qualification) ||
    !LEVELS.includes(level) || !CALCULATORS.includes(calculator) || !BOARDS.includes(board)
  ) {
    return Response.json({ error: 'Not a valid search' }, { status: 400 });
  }

  const { host, namespace } = INDEXES[qualification as Qualification];
  const key = process.env.PINECONE_API_KEY;
  if (!host || !key) {
    console.error(`Pinecone isn't set up for ${qualification}: ${host ? 'the key' : 'the index address'} is missing`);
    return Response.json({ error: 'Search is not set up' }, { status: 500 });
  }

  const filter = buildFilter(level, calculator, qualification, board);
  try {
    const response = await fetch(`https://${host}/records/namespaces/${namespace || '__default__'}/search`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Api-Key': key, 'X-Pinecone-API-Version': '2025-10' },
      body: JSON.stringify({
        query: {
          inputs: { text: query.slice(0, MAX_QUERY_LENGTH) },
          top_k: Math.min(Math.max(Math.trunc(Number(topK)) || 25, 1), MAX_RESULTS),
          filter: Object.keys(filter).length ? filter : undefined,
        },
        fields: ['text', 'exam_board', 'file'],
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) {
      console.error(`Pinecone answered ${response.status}`);
      return Response.json({ error: 'Pinecone refused' }, { status: response.status === 429 ? 429 : 502 });
    }
    const data = await response.json();
    return Response.json({ hits: data.result.hits });
  } catch (error) {
    console.error('Pinecone could not be reached:', error);
    return Response.json({ error: 'Pinecone could not be reached' }, { status: 502 });
  }
}
