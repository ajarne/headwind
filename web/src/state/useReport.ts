import { useCallback, useEffect, useState } from 'react';
import type { Line } from '../ui/script';

/** Silence between two sentences, in milliseconds. */
const BREATH = 450;

/** Time to read a sentence for those who have the sound off. */
const reading = (text: string) => 1200 + text.split(' ').length * 330;

/** Say a sentence with the voice of the operating system. Calls back when done; returns null if there is no voice. */
function speak(text: string, done: () => void): (() => void) | null {
  const voices = typeof speechSynthesis === 'undefined' ? [] : speechSynthesis.getVoices().filter((v) => v.localService);
  const voice = voices.find((v) => v.lang === 'en-GB') ?? voices.find((v) => v.lang.startsWith('en'));
  if (!voice) return null;
  const words = new SpeechSynthesisUtterance(text);
  words.voice = voice;
  words.lang = voice.lang;
  words.onend = done;
  speechSynthesis.speak(words);
  return () => {
    words.onend = null;
    speechSynthesis.cancel();
  };
}

export interface Report {
  /** what is being said; null off the air */
  line: Line | null;
  start: (lines: Line[]) => void;
  stop: () => void;
}

/** The spoken weather report: one sentence after the other, with the map following along. */
export function useReport(): Report {
  const [on, setOn] = useState<{ lines: Line[]; at: number } | null>(null);

  useEffect(() => {
    if (!on) return;
    const { lines, at } = on;
    const { text } = lines[at]!;
    let pause = 0;
    const next = () => {
      clearTimeout(pause);
      pause = window.setTimeout(() => setOn(at + 1 < lines.length ? { lines, at: at + 1 } : null), BREATH);
    };
    const hush = speak(text, next);
    // without a voice this is the pace; with one it only steps in when the voice gets stuck
    const limit = window.setTimeout(next, reading(text) * (hush ? 3 : 1));
    return () => {
      clearTimeout(limit);
      clearTimeout(pause);
      hush?.();
    };
  }, [on]);

  // some browsers only load their voices when asked for the first time
  useEffect(() => {
    if (typeof speechSynthesis !== 'undefined') speechSynthesis.getVoices();
  }, []);

  const start = useCallback((lines: Line[]) => setOn({ lines, at: 0 }), []);
  const stop = useCallback(() => setOn(null), []);
  return { line: on ? on.lines[on.at]! : null, start, stop };
}
