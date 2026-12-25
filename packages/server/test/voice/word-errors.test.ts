// The counting of wrong words (TAS3S07), every number counted by hand.
import { describe, expect, it } from 'vitest';
import { wordErrors } from './word-errors.ts';

describe('wordErrors', () => {
  it('counts English words replaced, left out and added', () => {
    // sat -> sit, the second "the" left out, "today" added
    expect(wordErrors('The cat sat on the mat', 'the cat sit on mat today', 'en')).toEqual({
      words: 6,
      wrong: 3,
    });
  });

  it('counts a Swedish word heard as two', () => {
    // härifrån -> här, nu -> ifrån
    expect(wordErrors('Jag åker härifrån nu', 'jag åker här ifrån', 'sv')).toEqual({
      words: 4,
      wrong: 2,
    });
  });

  it('counts German words', () => {
    // "eine" left out, Arbeit -> Arbeiten
    expect(wordErrors('Ich habe eine neue Arbeit.', 'ich habe neue Arbeiten', 'de')).toEqual({
      words: 5,
      wrong: 2,
    });
  });

  it('counts Arabic words', () => {
    // only الباب -> باب; the alef with hamza is the bare alef
    expect(wordErrors('من فضلك أغلق الباب.', 'من فضلك اغلق باب', 'ar')).toEqual({
      words: 4,
      wrong: 1,
    });
  });

  it('counts words added at the start and the end, more than were said', () => {
    expect(wordErrors('yes', 'oh yes it is', 'en')).toEqual({ words: 1, wrong: 3 });
  });

  it.each([
    ['en', 'It is nothing personal'],
    ['sv', 'Vad är oddsen på det'],
    ['de', 'Alles entfernen'],
    ['ar', 'لقد فاجأت الجميع'],
  ])('counts nothing for equal texts (%s)', (lang, text) => {
    expect(wordErrors(text, text, lang).wrong).toBe(0);
  });

  it('counts every word of an empty hearing', () => {
    expect(wordErrors('Du bist spät dran.', '', 'de')).toEqual({ words: 4, wrong: 4 });
    expect(wordErrors('لا يمكنك السباحة هنا.', ' … ', 'ar')).toEqual({ words: 4, wrong: 4 });
  });

  it('takes punctuation, case, spacing and the form of a letter as no error', () => {
    expect(wordErrors('"Nej, det  räcker!"', 'NEJ det räcker', 'sv').wrong).toBe(0);
    expect(wordErrors("The boy didn't know.", 'the boy didn’t know', 'en').wrong).toBe(0);
    expect(wordErrors('a well-known pudding', 'A well known pudding.', 'en').wrong).toBe(0);
    // ä written as a and a combining mark is the same letter after NFKC
    expect(wordErrors('spät', 'spa\u0308t', 'de').wrong).toBe(0);
  });

  it('takes Arabic with and without vowel signs and tatweel as equal', () => {
    const marked = '.أَبْقِ غُرْفَتَكَ نَظِيفَةً بِقَدْرِ الإِمْكَانِ';
    const plain = 'ابق غرفتك نظيفة بقدر الامــكان';
    expect(wordErrors(marked, plain, 'ar-SA')).toEqual({ words: 5, wrong: 0 });
    expect(wordErrors(plain, marked, 'ar')).toEqual({ words: 5, wrong: 0 });
  });
});
