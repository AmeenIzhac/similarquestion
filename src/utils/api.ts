import type { LevelFilter, CalculatorFilter, Qualification, Board } from '../types/index';
import { searchBackup, type SearchHit } from './backupSearch';
import { buildFilter } from './searchFilter';

interface SearchResults {
  hits?: SearchHit[];
  // Pinecone turned the search away and the backup search didn't work either.
  refused?: boolean;
}

export const searchPinecone = async (
  query: string,
  topK: number = 25,
  levelFilter: LevelFilter = 'all',
  calculatorFilter: CalculatorFilter = 'all',
  qualification: Qualification = 'gcse',
  board: Board = 'all'
): Promise<SearchResults> => {
  let refused = false;
  try {
    // api/search.ts asks Pinecone. The key must not get into the page, where everyone could read it.
    const response = await fetch('/api/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, topK, level: levelFilter, calculator: calculatorFilter, qualification, board })
    });

    if (!response.ok) {
      // 429: the plan's monthly limit is used up. Every search is refused until it resets.
      refused = response.status === 429 || response.status >= 500;
      throw new Error(`Search error: ${response.status}`);
    }

    const data = await response.json();
    return { hits: data.hits };
  } catch (error) {
    console.error('Error searching Pinecone, using the backup search:', error);
  }

  try {
    const filter = buildFilter(levelFilter, calculatorFilter, qualification, board);
    return { hits: await searchBackup(query, topK, qualification, filter) };
  } catch (error) {
    console.error('Error in the backup search:', error);
    return { refused };
  }
};
