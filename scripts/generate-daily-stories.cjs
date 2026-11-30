'use strict';

const themes=['고객 응대','글로벌 회의','문제 해결','프로젝트','데이터 분석','리더십','일상 영어'];
const key = title => String(title).normalize('NFKC').trim().toLowerCase();
function loadStories(source){
 const m=source.match(/^window\.WORDLAB_STORIES=(\[[^\n]*\]);?\s*$/m);
 if(!m)throw Error('Story file format has changed; stop rather than overwrite');
 return {original:m[0],stories:JSON.parse(m[1])};
}
function validate(obj,task,titles){
 if(!obj||!themes.includes(obj.topic)||typeof obj.title!=='string'||obj.title.length<10||obj.title.length>95||titles.has(key(obj.title)))throw Error('Invalid theme/title or duplicate title');
 if(!Array.isArray(obj.paragraphs)||obj.paragraphs.length!==2||obj.paragraphs.some(x=>typeof x!=='string'||x.length<130||x.length>1100))throw Error('Expected two complete English paragraphs');
 if(typeof obj.translation!=='string'||obj.translation.length<90||obj.translation.length>2200||obj.translation.split(/\n\s*\n/).length!==2||!/[가-힣]/.test(obj.translation))throw Error('Korean paragraphs missing');
 const body=obj.paragraphs.join(' ');
 const marks=[...body.matchAll(/\{\{([^{}]+)\}\}/g)].map(x=>x[1]);
 if(marks.length!==5||task.words.some(w=>marks.filter(x=>x===w).length!==1))throw Error('Five exact vocabulary markers required');
 if(/\{\{|\}\}/.test(body.replace(/\{\{[^{}]+\}\}/g,'')))throw Error('Broken markers');
 const n=body.replace(/\{\{|\}\}/g,'').trim().split(/\s+/).length;
 if(n<85||n>190)throw Error('Wrong English word count '+n);
 return {title:obj.title.trim(),topic:obj.topic,words:task.words,paragraphs:obj.paragraphs,translation:obj.translation.trim(),sourceDate:task.date,sourceSlot:task.slot};
}

module.exports = {themes, loadStories, validate};
