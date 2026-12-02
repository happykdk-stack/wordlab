'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {themes, loadStories, validate: validateStory} = require('./generate-daily-stories.cjs');
const root = path.resolve(__dirname, '..');
const grades = ['1-2', '3-4', '5-6'];
const groups = ['adult', ...grades];
const start = '2026-11-30';
const dailyCount = 10;
const headword = /^[A-Za-z]+$/;
const hangul = /[가-힣]/;
const key = text => text.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' ');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const nextDay = date => new Date(Date.parse(date + 'T00:00:00Z') + 86400000).toISOString().slice(0, 10);
const todayKST = () => new Intl.DateTimeFormat('en-CA', {timeZone: 'Asia/Seoul'}).format(new Date());

function parseData(html, group) {
  const pattern = group === 'adult' ? /const DATA=(\[[^\n]+?\]);/ : /const DATA=(\{[^\n]+?\});/;
  const match = html.match(pattern);
  if (!match) throw Error(group + ': DATA assignment missing');
  return {match, data: JSON.parse(match[1])};
}

function dictionary() {
  const folder = process.env.WORDLAB_WORDNET || '/usr/share/wordnet';
  return new Set(['noun', 'verb', 'adj', 'adv'].flatMap(pos =>
    fs.readFileSync(path.join(folder, 'index.' + pos), 'utf8').split(/\r?\n/)
      .filter(line => /^[a-z]/.test(line)).map(line => line.split(' ', 1)[0])
  ));
}

function verifyRow(row, group, seen, lexicon) {
  const adult = group === 'adult';
  if (!Array.isArray(row) || row.length !== (adult ? 5 : 4) ||
      !row.every(field => typeof field === 'string' && field.trim() === field && field.length > 0 && field.length <= 420 && !/[<>\r\n]/.test(field))) {
    throw Error(group + ': invalid vocabulary fields');
  }
  const [word, korean, note, example, translation] = row;
  if (!headword.test(word)) {
    throw Error(group + ': vocabulary cards require a single word; idioms and phrases are excluded (' + word + ')');
  }
  if (word.length > 32 || (lexicon && !lexicon.has(key(word)))) {
    throw Error(group + ': unrecognized single headword ' + word);
  }
  const id = key(word);
  if (seen.has(id)) throw Error(group + ': duplicate ' + word);
  if (!hangul.test(korean) || (adult && (!hangul.test(note) || !hangul.test(translation))) ||
      (!adult && !/\p{Extended_Pictographic}/u.test(note)) ||
      hangul.test(example) || !(example.toLowerCase().match(/[a-z]+/g) || []).includes(key(word)) ||
      example.split(/\s+/).length < 3 || !/[.!?]$/.test(example)) {
    throw Error(group + ': incomplete meaning, example, or translation for ' + word);
  }
  seen.add(id);
}

function verifyLesson(lesson, date, usedWords, titles, lexicon) {
  const batch = {adult: lesson?.adult, ...lesson?.kids};
  const seen = new Set(usedWords);
  for (const group of groups) {
    if (!Array.isArray(batch[group]) || batch[group].length !== dailyCount) throw Error(group + ': expected exactly 10 rows');
    for (const row of batch[group]) verifyRow(row, group, seen, lexicon);
  }
  const words = lesson.story?.words;
  const adults = new Set(batch.adult.map(row => row[0]));
  if (!Array.isArray(words) || words.length !== 5 || new Set(words).size !== 5 || !words.every(word => adults.has(word))) {
    throw Error('Story must use five different headwords from the same adult batch');
  }
  const story = validateStory(lesson.story, {date, slot: 0, words}, titles);
  return {batch, story};
}

const FREE_MODEL = 'gemini-3.1-flash-lite';

async function requestJson(prompt, date, label, validate) {
  let correction = '';
  let lastError;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const response = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + FREE_MODEL + ':generateContent', {
        method: 'POST',
        signal: AbortSignal.timeout(120_000),
        headers: {'x-goog-api-key': process.env.GEMINI_API_KEY, 'Content-Type': 'application/json'},
        body: JSON.stringify({
          contents: [{role: 'user', parts: [{text: prompt + (correction ? '\\n' + correction : '')}]}],
          generationConfig: {temperature: 0.4, responseMimeType: 'application/json', maxOutputTokens: 6144}
        })
      });
      const result = await response.json();
      if (!response.ok) {
        const status = result.error?.status;
        lastError = 'Gemini Free Tier HTTP ' + response.status + (typeof status === 'string' ? ' ' + status : '');
        if ([400, 401, 403, 404, 429].includes(response.status)) break;
        throw Error(lastError);
      }
      const content = result.candidates?.[0]?.content?.parts?.map(part => part.text || '').join('');
      if (!content) throw Error('Gemini returned no ' + label);
      return validate(JSON.parse(content));
    } catch (error) {
      lastError = error.message;
      console.warn(FREE_MODEL + ' ' + label + ' attempt ' + attempt + ': ' + lastError);
      correction = 'Return the complete JSON again. Follow the candidate allowlist and every rule exactly. Previous validation issue: ' + error.message;
    }
  }
  throw Error(date + ': free-tier ' + label + ' failed; no paid fallback was used · ' + (lastError || 'no valid response'));
}

async function generate(usedWords, titles, date) {
  const token = process.env.GEMINI_API_KEY;
  if (!token) throw Error('GEMINI_API_KEY is missing. Add a Google AI Studio key on the Gemini API Free Tier; do not enable billing.');
  const lexicon = dictionary();
  const excluded = new Set([...usedWords].map(key));
  const candidates = [...lexicon].filter(word => /^[a-z]{4,18}$/.test(word) && !excluded.has(key(word)));
  let seed = [...date].reduce((value, char) => (Math.imul(value, 31) + char.charCodeAt(0)) | 0, 7);
  for (let i = candidates.length - 1; i > 0; i--) {
    seed = (Math.imul(seed ^ (seed >>> 15), 1 | seed) + 0x6d2b79f5) | 0;
    let value = seed ^ (seed >>> 14);
    value = Math.imul(value ^ (value >>> 15), 1 | value);
    value ^= value + Math.imul(value ^ (value >>> 7), 61 | value);
    const j = (value ^ (value >>> 14)) >>> 0;
    const index = j % (i + 1);
    [candidates[i], candidates[index]] = [candidates[index], candidates[i]];
  }
  const candidateWords = candidates.slice(0, groups.length * 60);
  if (candidateWords.length < groups.length * 60) throw Error('Not enough unused dictionary headwords');
  const batch = {};
  const seen = new Set(usedWords);
  for (let index = 0; index < groups.length; index++) {
    const group = groups[index];
    const allowed = candidateWords.slice(index * 60, (index + 1) * 60);
    const adult = group === 'adult';
    const format = adult
      ? 'Each row must be [English headword, Korean workplace meaning, accurate Korean etymology or transparent word-formation note, natural English example, faithful Korean translation]. Use practical intermediate or advanced American workplace vocabulary.'
      : 'Each row must be [English headword, Korean meaning, one suitable emoji, natural English example]. Audience is grades ' + group + '.';
    const prompt = [
      'Return JSON only in the form {"rows":[...]} with exactly 10 rows.',
      format,
      'Choose all 10 distinct headwords only from this candidate allowlist: ' + allowed.join(', '),
      'Each headword must be one standard English dictionary word using only letters A-Z. No idioms, phrasal verbs, fixed expressions, multiword terms, hyphens, inflections, artificial combinations, or proper nouns.',
      'Every example must contain its exact headword as a standalone word, case insensitive. Keep examples natural and age appropriate.',
      'Do not include commentary or additional properties.'
    ].join('\\n');
    batch[group] = await requestJson(prompt, date, group + ' vocabulary', parsed => {
      if (!Array.isArray(parsed.rows) || parsed.rows.length !== dailyCount) throw Error(group + ': expected exactly 10 rows');
      const checkSeen = new Set(seen), checkAllowed = new Set(allowed.map(key));
      for (const row of parsed.rows) {
        verifyRow(row, group, checkSeen, lexicon);
        if (!checkAllowed.has(key(row[0]))) throw Error(group + ': headword outside candidate allowlist ' + row[0]);
      }
      for (const row of parsed.rows) seen.add(key(row[0]));
      return parsed.rows;
    });
  }
  const storyWords = batch.adult.slice(0, 5).map(row => row[0]);
  const storyPrompt = [
    'Return JSON only in the form {"story":{"title":...,"topic":...,"words":[...],"paragraphs":[...],"translation":...}}.',
    'Write a unique natural English workplace story of 90-170 words in exactly two paragraphs, each at least 130 characters. Provide a faithful Korean translation in two paragraphs separated by a blank line.',
    'Set words to exactly this array in this order: ' + JSON.stringify(storyWords),
    'In the English paragraphs, wrap each selected word in double braces exactly once, matching spelling and capitalization. Do not use braces in Korean.',
    'Do not use these previous story titles: ' + [...titles].slice(-80).join('; '),
    'Choose a topic from: ' + themes.join(', '),
    'Return only the story object and do not add commentary.'
  ].join('\\n');
  const story = await requestJson(storyPrompt, date, 'story', parsed => {
    if (!parsed.story) throw Error('Story object missing');
    return validateStory(parsed.story, {date, slot: 0, words: storyWords}, titles);
  });
  return {batch, story};
}

async function main() {
  const today = process.env.WORDLAB_TEST_DATE || todayKST();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(today) || !Number.isFinite(Date.parse(today)) || new Date(today).toISOString().slice(0,10) !== today) throw Error('Invalid WordLab date');
  const adultPath = 'index.html', kidsPath = 'kids/index.html';
  const historyPath = 'data/word-update-history.json', storyPath = 'assets/wordlab-stories.js';
  const adultHTML = read(adultPath), kidsHTML = read(kidsPath), storyJS = read(storyPath);
  const adult = parseData(adultHTML, 'adult'), kids = parseData(kidsHTML, 'kids');
  const history = JSON.parse(read(historyPath)), seeds = JSON.parse(read('data/daily-lessons.json'));
  const {original, stories} = loadStories(storyJS);
  const titles = new Set(stories.map(story => key(story.title)));
  const seen = new Set([...adult.data, ...grades.flatMap(grade => kids.data[grade])].map(row => key(row[0])));
  if (process.argv.includes('--probe')) {
    let unseeded = today;
    while (seeds[unseeded] || history.history.some(record => record.type === 'validated' && record.date === unseeded)) unseeded = nextDay(unseeded);
    for (const seed of Object.values(seeds)) {
      for (const row of [...seed.adult, ...grades.flatMap(grade => seed.kids[grade])]) seen.add(key(row[0]));
      titles.add(key(seed.story.title));
    }
    await generate(seen, titles, unseeded);
    console.log(unseeded + ': live Gemini Free Tier generation validated 10 adult + 30 Kids single headwords and one story. No content published.');
    return;
  }
  const pending = [];
  for (let date = start; date <= today; date = nextDay(date)) {
    if (!history.history.some(record => record.date === date && record.type === 'validated')) pending.push(date);
  }
  if (!pending.length) {
    console.log('Daily vocabulary and story already complete through ' + today);
    return;
  }

  // Fill today's lesson first, then recover past dates without publishing any partial lesson.
  pending.sort((a, b) => a === today ? -1 : b === today ? 1 : a.localeCompare(b));
  let failure;
  for (const date of pending.slice(0, 3)) {
    let lesson;
    try {
      lesson = seeds[date] ? verifyLesson(seeds[date], date, seen, titles) : await generate(seen, titles, date);
    } catch (error) {
      failure = error;
      console.error(error.message);
      continue;
    }
    const {batch, story} = lesson;
    adult.data.unshift(...batch.adult);
    for (const grade of grades) kids.data[grade].push(...batch[grade]);
    const words = group => batch[group].map(row => row[0]);
    const record = {date, type: 'validated', adult: words('adult'), kids: Object.fromEntries(grades.map(grade => [grade, words(grade)])), story: story.title};
    if (date !== today) record.backfilledAtKST = today;
    history.history.push(record);
    history.completedDates = [...new Set([...history.completedDates, date])].sort();
    history.lastUpdatedKST = today;
    stories.unshift(story);
    titles.add(key(story.title));
    for (const group of groups) for (const word of words(group)) seen.add(key(word));
    console.log(date + ': adult +10, Kids 1-2 +10, 3-4 +10, 5-6 +10, stories +1');
  }
  if (history.history.some(record => record.type === 'validated' && pending.includes(record.date))) {
    history.history.sort((a, b) => a.date.localeCompare(b.date));
    const inline = data => JSON.stringify(data).replace(/</g, '\\u003c');
    for (const [file, contents] of [
      [adultPath, adultHTML.replace(adult.match[0], () => 'const DATA=' + inline(adult.data) + ';')],
      [kidsPath, kidsHTML.replace(kids.match[0], () => 'const DATA=' + inline(kids.data) + ';')],
      [storyPath, storyJS.replace(original, () => 'window.WORDLAB_STORIES=' + inline(stories) + ';\n')],
      [historyPath, JSON.stringify(history, null, 2) + '\n']
    ]) fs.writeFileSync(path.join(root, file), contents);
  }
  if (failure) process.exitCode = 1;
}

if (require.main === module) main().catch(error => {
  const message = error.message.replace(/[\r\n]+/g, ' ').replace(/%/g, '%25');
  console.error(process.env.GITHUB_ACTIONS === 'true' ? '::error title=WordLab generation::' + message : error.message);
  process.exitCode = 1;
});
module.exports = {grades, key, parseData, verifyLesson};
