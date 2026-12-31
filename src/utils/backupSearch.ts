import type { Qualification } from '../types/index';

// The site's own search, for when Pinecone refuses (its monthly limit is used
// up) or can't be reached. Pinecone compares meaning, this compares words, so
// it also knows the usual short forms and forgives spelling mistakes.
// The files in public/backup-search are written by
// paper_processors/split-papers/tools/backup_search.py.

export interface SearchHit {
  _id: string;
  _score: number;
  fields?: { text?: string; exam_board?: string; file?: string };
}

type SearchRecord = Record<'exam_board' | 'file' | 'level' | 'paper_number' | 'text', string>;

// `found`: word (or pair of words) -> record number, weight, record number, weight, ...
interface SearchIndex {
  records: SearchRecord[];
  found: Map<string, number[]>;
}

const FILLER = new Set(
  ('the a an of to in is and for on by with from at as it its this that these those are be was were has have ' +
    'his her he she they them their there or if so then than when where who whose which can will must should ' +
    'each all any only also into not here how many much does do what your you give given answer write down out ' +
    'find work show shown shows state use used using calculate determine hence below above total question marks mark ' +
    'page turn over').split(' ')
);

// What people type -> the words the descriptions use.
const SHORT_FORMS = new Map(Object.entries({
  average: 'mean',
  averages: 'mean median mode',
  bidmas: 'order operations',
  bodmas: 'order operations',
  boxplot: 'box plot',
  boxplots: 'box plot',
  cum: 'cumulative',
  derivative: 'differentiation',
  diff: 'differentiation',
  eq: 'equation',
  eqn: 'equation',
  eqns: 'equation',
  eqs: 'equation',
  exponents: 'indices powers',
  freq: 'frequency',
  gcd: 'highest common factor',
  gcf: 'highest common factor',
  hcf: 'highest common factor',
  index: 'indices',
  ineq: 'inequality',
  int: 'integration',
  iqr: 'interquartile range',
  lcm: 'lowest common multiple',
  ln: 'natural logarithm',
  log: 'logarithm',
  logs: 'logarithm',
  matrices: 'matrix',
  percent: 'percentage',
  perp: 'perpendicular',
  powers: 'indices',
  prob: 'probability',
  probs: 'probability',
  pythag: 'pythagoras',
  quad: 'quadratic',
  quads: 'quadratic',
  sd: 'standard deviation',
  sim: 'simultaneous',
  sohcahtoa: 'trigonometry',
  suvat: 'constant acceleration kinematics',
  trig: 'trigonometry',
}));

// Words as typed, or as read from a photo, which arrives as Markdown with LaTeX.
function splitWords(text: string): string[] {
  const plain = text
    .normalize('NFKC')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\\(begin|end|left|right|text|math[a-z]+|d?frac|q?quad|circ|times|cdot|l?dots|hline|array)\b/g, ' ')
    .replace(/√|\\sqrt/g, ' root ')
    .replace(/π/g, ' pi ')
    .replace(/θ/g, ' theta ')
    .replace(/%/g, ' percentage ')
    .toLowerCase();
  return (plain.match(/[a-z]+|\d+(?:\.\d+)?/g) ?? []).filter((word) => !FILLER.has(word) && (word.length > 1 || /\d/.test(word)));
}

// "factorising", "factorize" and "factorisation" all become "factoris".
function stem(word: string): string {
  if (word.length < 4 || /\d/.test(word)) return word;
  let short = word.replace(/iz(e|es|ed|ing|ation|ations)$/, 'is$1');
  for (const ending of ['ations', 'ation', 'ating', 'ates', 'ated', 'ate', 'ings', 'ing', 'ies', 'ied', 'es', 'ed', 's', 'e']) {
    const plural = ending === 'ies' || ending === 'ied';
    if (!short.endsWith(ending) || short.length - ending.length < (ending.length > 2 && !plural ? 4 : 3)) continue;
    if (ending === 's' && /(ss|us|is)$/.test(short)) continue;
    short = short.slice(0, -ending.length) + (plural ? 'i' : '');
    break;
  }
  if (short.length > 4 && /([bdglmnprt])\1$/.test(short)) short = short.slice(0, -1); // plotting -> plot
  return short.replace(/y$/, 'i').replace(/(.{4})al$/, '$1');
}

const withPairs = (words: string[]): string[] => [...words, ...words.slice(1).map((word, i) => `${words[i]} ${word}`)];

// Well-known word ranking (BM25): rare words count more, long descriptions a little less.
function buildIndex(records: SearchRecord[]): SearchIndex {
  const texts = records.map((record) => splitWords(record.text).map(stem));
  const averageLength = texts.reduce((sum, words) => sum + words.length, 0) / texts.length;
  const found: SearchIndex['found'] = new Map();
  texts.forEach((words, number) => {
    const counts = new Map<string, number>();
    for (const term of withPairs(words)) counts.set(term, (counts.get(term) ?? 0) + 1);
    const length = 0.25 + 0.75 * (words.length / averageLength);
    for (const [term, count] of counts) {
      const weight = (count * 2.2) / (count + 1.2 * length);
      const list = found.get(term);
      if (list) list.push(number, weight);
      else found.set(term, [number, weight]);
    }
  });
  for (const [term, list] of found) {
    const count = list.length / 2;
    const rarity = Math.log(1 + (records.length - count + 0.5) / (count + 0.5)) * (term.includes(' ') ? 0.3 : 1);
    for (let i = 1; i < list.length; i += 2) list[i] *= rarity;
  }
  return { records, found };
}

// Letters to add, drop, change or swap to get from one word to the other.
function mistakes(a: string, b: string): number {
  let before: number[] = [];
  let last = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(row[j - 1] + 1, last[j] + 1, last[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1);
    }
    before = last;
    last = row;
  }
  return last[b.length];
}

// A word no description has: the most common one that starts with it ("coord"),
// otherwise the one with the fewest mistakes ("pythagorus").
function closestWord(word: string, found: SearchIndex['found']): string {
  let best = word;
  let fewest = word.length < 4 ? 0 : word.length < 8 ? 1 : 2;
  let mostCommon = 0;
  for (const [known, list] of found) {
    if (known.includes(' ') || /\d/.test(known)) continue;
    const startsWithIt = known.startsWith(word);
    if (!startsWithIt && Math.abs(known.length - word.length) > fewest) continue;
    const count = startsWithIt ? 0 : mistakes(word, known);
    if (count < fewest || (count === fewest && list.length > mostCommon)) {
      best = known;
      fewest = count;
      mostCommon = list.length;
    }
  }
  return best;
}

function understand(query: string, found: SearchIndex['found']): string[] {
  const words = splitWords(query);
  const typed = words.length <= 8; // a whole question has names in it, those aren't spelling mistakes
  return words.flatMap((word) => {
    const known = stem(word);
    const full = SHORT_FORMS.get(word);
    if (full) return [known, ...full.split(' ').map(stem)];
    if (!typed || found.has(known) || word.length < 3 || /\d/.test(word)) return [known];
    return [closestWord(known, found)];
  });
}

// The part of Pinecone's filter language that api.ts uses.
function fits(record: Record<string, string>, filter: Record<string, unknown>): boolean {
  return Object.entries(filter).every(([field, wanted]) => {
    if (field === '$or') return (wanted as Record<string, unknown>[]).some((option) => fits(record, option));
    if (typeof wanted === 'string') return record[field] === wanted;
    return (wanted as { $in: string[] }).$in.includes(record[field]);
  });
}

const indexes = new Map<Qualification, Promise<SearchIndex>>();

function loadIndex(qualification: Qualification): Promise<SearchIndex> {
  const loaded = indexes.get(qualification);
  if (loaded) return loaded;
  const loading = fetch(`/backup-search/${qualification}.json`)
    .then((response) => {
      if (!response.ok) throw new Error(`Backup search file: ${response.status}`);
      return response.json();
    })
    .then(buildIndex);
  indexes.set(qualification, loading);
  loading.catch(() => indexes.delete(qualification)); // try again at the next search
  return loading;
}

export async function searchBackup(
  query: string,
  topK: number,
  qualification: Qualification,
  filter: Record<string, unknown>
): Promise<SearchHit[]> {
  const { records, found } = await loadIndex(qualification);
  const scores = new Map<number, number>();
  for (const term of new Set(withPairs(understand(query, found)))) {
    const list = found.get(term) ?? [];
    for (let i = 0; i < list.length; i += 2) scores.set(list[i], (scores.get(list[i]) ?? 0) + list[i + 1]);
  }
  return [...scores]
    .filter(([number]) => fits(records[number], filter))
    .sort((a, b) => b[1] - a[1])
    .slice(0, topK)
    .map(([number, score]) => {
      const { exam_board, file, text } = records[number];
      return { _id: `${exam_board}:${file}`, _score: score, fields: { exam_board, file, text } };
    });
}
