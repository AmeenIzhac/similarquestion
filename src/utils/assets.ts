import type { Qualification, ExamBoard } from '../types/index';

const base = import.meta.env.VITE_R2_PUBLIC_URL?.replace(/\/+$/, '') ?? '';

// Storage sends no cache rules, so a browser may keep showing its old copy of a
// file for weeks. Raise this whenever files that already exist get replaced.
const FILES_VERSION = 5;

export type AssetKind = 'papers' | 'markschemes' | 'questions' | 'answers';

export function assetUrl(
  qualification: Qualification,
  kind: AssetKind,
  filename: string,
  board: ExamBoard = 'edexcel'
): string {
  // Question labels carry their board ("aqa:2022-june-f-1-q5.png"), because the
  // boards share file names. That board wins over the argument.
  const [, labelBoard, name] = filename.match(/^(?:([a-z]+):)?(.*)$/) as RegExpMatchArray;
  const cleanName = name.replace(/^\/+/, '');
  return `${base}/${labelBoard ?? board}-${qualification}-maths-${kind}/${cleanName}?v=${FILES_VERSION}`;
}
