import { useState, useCallback, useEffect } from 'react';
import { Mistral } from '@mistralai/mistralai';
import { searchPinecone, convertFileToBase64 } from '../utils/api';
import type { Match, LevelFilter, CalculatorFilter, Qualification, Board } from '../types/index';

interface UseSearchProps {
  levelFilter: LevelFilter;
  calculatorFilter: CalculatorFilter;
  numMatches: number;
  qualification: Qualification;
  board: Board;
}

const ERROR_MATCH: Match = {
  labelId: 'error',
  text: 'Sorry, the search service is broken today. Please try again later.',
  similarity: 0
};

const NOTHING_FOUND: Match = {
  labelId: 'error',
  text: 'Nothing found. Try other words or change the filters.',
  similarity: 0
};

export function useSearch({ levelFilter, calculatorFilter, numMatches, qualification, board }: UseSearchProps) {
  const [client, setClient] = useState<Mistral | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [topMatches, setTopMatches] = useState<Match[]>([]);
  const [currentMatchIndex, setCurrentMatchIndex] = useState(0);
  const [hasStarted, setHasStarted] = useState(false);
  const [searchDown, setSearchDown] = useState(false);

  useEffect(() => {
    const mistralApiKey = import.meta.env.VITE_MISTRAL_API_KEY;
    if (mistralApiKey) {
      setClient(new Mistral({ apiKey: mistralApiKey }));
    }
  }, []);

  useEffect(() => {
    setTopMatches([]);
    setCurrentMatchIndex(0);
  }, [qualification]);

  const currentMatch = topMatches[currentMatchIndex];

  const nextMatch = useCallback(() => {
    if (topMatches.length > 0) {
      setCurrentMatchIndex((prev) => (prev + 1) % topMatches.length);
    }
  }, [topMatches.length]);

  const prevMatch = useCallback(() => {
    if (topMatches.length > 0) {
      setCurrentMatchIndex((prev) => (prev - 1 + topMatches.length) % topMatches.length);
    }
  }, [topMatches.length]);

  const findMatches = useCallback(async (text: string) => {
    const { hits, refused } = await searchPinecone(text, numMatches, levelFilter, calculatorFilter, qualification, board);
    const matches: Match[] | undefined = hits?.map((hit) => ({
      // The boards share paper filenames, so the label carries the board:
      // "aqa:2022-june-f-1-q5.png". `file` is the plain R2 filename.
      labelId: `${hit.fields?.exam_board || 'edexcel'}:${hit.fields?.file || hit._id}`,
      text: hit.fields?.text || 'No text found',
      similarity: hit._score,
      board: (hit.fields?.exam_board as Match['board']) || 'edexcel'
    }));
    setSearchDown(Boolean(refused));
    setTopMatches(matches?.length ? matches : [matches ? NOTHING_FOUND : ERROR_MATCH]);
    setCurrentMatchIndex(0);
  }, [levelFilter, calculatorFilter, numMatches, qualification, board]);

  const searchByText = useCallback(async (text: string) => {
    if (!text.trim()) return;
    
    setIsProcessing(true);
    try {
      await findMatches(text);
    } catch (error) {
      console.error("Error searching by text:", error);
      setTopMatches([ERROR_MATCH]);
      setCurrentMatchIndex(0);
    } finally {
      setIsProcessing(false);
    }
  }, [findMatches]);

  const processImageWithOCR = useCallback(async (file: File) => {
    if (!client) {
      console.error('Mistral client not initialized');
      return;
    }

    setIsProcessing(true);
    try {
      const base64Image = await convertFileToBase64(file);
      
      const ocrResponse = await client.ocr.process({
        model: "mistral-ocr-latest",
        document: {
          type: "image_url",
          imageUrl: "data:image/jpeg;base64," + base64Image
        },
        includeImageBase64: true
      });
      
      const extractedText = ocrResponse.pages?.[0]?.markdown || 'No text found';
      
      await findMatches(extractedText);
    } catch (error) {
      console.error("Error processing OCR:", error);
      setTopMatches([ERROR_MATCH]);
      setCurrentMatchIndex(0);
    } finally {
      setIsProcessing(false);
    }
  }, [client, findMatches]);

  return {
    isProcessing,
    topMatches,
    currentMatch,
    currentMatchIndex,
    hasStarted,
    setHasStarted,
    searchDown,
    nextMatch,
    prevMatch,
    searchByText,
    processImageWithOCR
  };
}
