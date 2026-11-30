'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {grades, key, parseData, verifyLesson} = require('./add-daily-words.cjs');
const {loadStories} = require('./generate-daily-stories.cjs');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

function checkJS(content, type, label) {
  if (type === 'module') new vm.SourceTextModule(content, {identifier: label});
  else new vm.Script(content, {filename: label});
}

const pages = ['index.html', 'kids/index.html'];
for (const page of pages) {
  for (const [, attributes, script] of read(page).matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    if (script.trim()) checkJS(script, /type=["']module["']/.test(attributes) ? 'module' : 'commonjs', page);
  }
}
for (const dir of ['assets', 'scripts']) {
  for (const file of fs.readdirSync(path.join(root, dir), {recursive: true})) {
    if (/\.(js|cjs)$/.test(file)) checkJS(read(path.join(dir, file)), 'commonjs', file);
  }
}

const adult = parseData(read(pages[0]), 'adult').data;
const kids = parseData(read(pages[1]), 'kids').data;
const {stories} = loadStories(read('assets/wordlab-stories.js'));
const history = JSON.parse(read('data/word-update-history.json')).history;
const validated = history.filter(record => record.type === 'validated');
const publishedWords = new Set();
const publishedTitles = new Set();
const dates = new Set();
for (const record of validated) {
  assert(!dates.has(record.date), 'Multiple daily lessons for ' + record.date);
  dates.add(record.date);
  const rows = (words, deck) => words.map(word => {
    const matches = deck.filter(row => key(row[0]) === key(word));
    assert.equal(matches.length, 1, 'Expected exactly one entry for ' + word);
    assert.equal(matches[0][0], word);
    return matches[0];
  });
  const lesson = {
    adult: rows(record.adult, adult),
    kids: Object.fromEntries(grades.map(grade => [grade, rows(record.kids[grade], kids[grade])]))
  };
  const matchingStories = stories.filter(story => story.sourceDate === record.date && story.sourceSlot === 0);
  assert.equal(matchingStories.length, 1, 'Expected exactly one dated story for ' + record.date);
  lesson.story = matchingStories[0];
  assert.equal(lesson.story.title, record.story);
  verifyLesson(lesson, record.date, publishedWords, publishedTitles);
  for (const row of [...lesson.adult, ...grades.flatMap(grade => lesson.kids[grade])]) {
    assert.equal([...adult, ...grades.flatMap(grade => kids[grade])].filter(x => key(x[0]) === key(row[0])).length, 1);
    publishedWords.add(key(row[0]));
  }
  publishedTitles.add(key(record.story));
}
console.log(JSON.stringify({
  adult: adult.length,
  kids: Object.fromEntries(grades.map(grade => [grade, kids[grade].length])),
  stories: stories.length,
  validatedDates: validated.map(record => record.date),
  historyRecords: history.length
}));
