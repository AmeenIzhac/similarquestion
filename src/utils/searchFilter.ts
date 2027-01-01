import type { LevelFilter, CalculatorFilter, Qualification, Board } from '../types/index.js';

// The filter in Pinecone's format. Used by api/search.ts on the server and by the backup search in the browser.
export function buildFilter(
  levelFilter: LevelFilter,
  calculatorFilter: CalculatorFilter,
  qualification: Qualification,
  board: Board
): Record<string, unknown> {
  const filter: Record<string, unknown> = {};

  if (levelFilter !== 'all') {
    filter.level = levelFilter;
  }

  // Every record carries exam_board ('edexcel' | 'aqa' | 'ocr').
  if (board !== 'all') {
    filter.exam_board = board;
  }

  if (qualification === 'gcse' && calculatorFilter !== 'all') {
    // Edexcel/AQA GCSE: paper 1 is non-calculator, papers 2-3 calculator.
    // OCR (J560): papers 2 and 5 are non-calculator, the rest calculator.
    const wantCalc = calculatorFilter === 'calculator';
    if (board === 'ocr') {
      filter.paper_number = wantCalc ? { $in: ['1', '3', '4', '6'] } : { $in: ['2', '5'] };
    } else if (board === 'all') {
      filter.$or = [
        { exam_board: { $in: ['edexcel', 'aqa'] }, paper_number: wantCalc ? { $in: ['2', '3'] } : '1' },
        { exam_board: 'ocr', paper_number: wantCalc ? { $in: ['1', '3', '4', '6'] } : { $in: ['2', '5'] } },
      ];
    } else {
      filter.paper_number = wantCalc ? { $in: ['2', '3'] } : '1';
    }
  }

  return filter;
}
