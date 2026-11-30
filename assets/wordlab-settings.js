(() => {
  'use strict';
  const root = document.documentElement;
  const defaults = {word: 36, meaning: 30, example: 16, rate: 1, auto: false, hidden: false, theme: 'light', alignment: 'default', placement: 'default'};
  const sliders = {
    word: ['영어 단어', 20, 64, 1, 'px'],
    meaning: ['한글 뜻', 14, 56, 1, 'px'],
    example: ['예문', 12, 36, 1, 'px'],
    rate: ['발음 속도', 0.6, 1.4, 0.05, '×']
  };
  const selects = {
    alignment: ['텍스트 정렬', {default: '기본', left: '왼쪽', center: '가운데', right: '오른쪽'}],
    placement: ['단어·뜻 높이', {default: '기본', upper: '위', middle: '가운데', lower: '아래'}],
    theme: ['화면 테마', {light: '밝게', dark: '어둡게', system: '시스템 설정'}]
  };
  const trigger = document.getElementById('wordlab-settings-button');
  const dialog = document.createElement('dialog');
  dialog.className = 'wl-settings';
  dialog.setAttribute('aria-labelledby', 'wl-settings-title');
  dialog.innerHTML = '<form method="dialog" class="wl-settings-header"><h2 id="wl-settings-title">설정</h2><button type="submit" class="secondary" autofocus>닫기</button></form>' +
    '<p class="wl-settings-scope"></p><div class="wl-settings-controls">' +
    Object.entries(sliders).map(([name, [label, min, max, step]]) =>
      '<div class="wl-range"><label for="wl-' + name + '">' + label + '</label><output for="wl-' + name + '"></output>' +
      '<input id="wl-' + name + '" name="' + name + '" type="range" min="' + min + '" max="' + max + '" step="' + step + '"></div>'
    ).join('') +
    Object.entries(selects).map(([name, [label, options]]) =>
      '<label class="wl-select">' + label + ' <select name="' + name + '">' +
      Object.entries(options).map(([value, text]) => '<option value="' + value + '">' + text + '</option>').join('') +
      '</select></label>'
    ).join('') +
    '<label class="wl-check"><input type="checkbox" name="auto"> 새 카드 영어 자동 발음</label>' +
    '<label class="wl-check"><input type="checkbox" name="hidden"> 한글 뜻 가리기</label></div>' +
    '<section class="wl-preview" aria-label="실시간 미리보기"><div class="wl-preview-position"><div class="wl-preview-word">Discover</div>' +
    '<div class="wl-meaning-slot"><span class="wl-ko-content wl-preview-meaning" tabindex="-1">발견하다</span><button type="button" class="wl-reveal secondary">뜻 보기</button></div>' +
    '</div><div class="wl-preview-example">We can discover something new today.</div>' +
    '<button type="button" class="secondary" data-preview-audio>🔊 발음 듣기</button></section>' +
    '<div class="wl-settings-footer"><span role="status"></span><button type="button" class="secondary" data-reset-settings>기본값으로 초기화</button></div>';
  document.body.append(dialog);
  const status = dialog.querySelector('[role="status"]');
  const scopeLine = dialog.querySelector('.wl-settings-scope');
  const system = matchMedia('(prefers-color-scheme: dark)');
  let scope = '';
  let label = '';
  let saved = {};
  let lastCard = '';

  function apply() {
    const values = {...defaults, ...saved};
    for (const [name, [, , , , unit]] of Object.entries(sliders)) {
      dialog.querySelector('[name="' + name + '"]').value = values[name];
      dialog.querySelector('output[for="wl-' + name + '"]').textContent = values[name] + unit;
      if (name !== 'rate') {
        root.style.setProperty('--wl-preview-' + name, values[name] + 'px');
        root.toggleAttribute('data-wl-size-' + name, name in saved);
        if (name in saved) root.style.setProperty('--wl-' + name, values[name] + 'px');
        else root.style.removeProperty('--wl-' + name);
      }
    }
    for (const name of ['auto', 'hidden', ...Object.keys(selects)]) {
      const field = dialog.querySelector('[name="' + name + '"]');
      if (field.type === 'checkbox') field.checked = values[name];
      else field.value = values[name];
    }
    root.dataset.wlAlignment = values.alignment;
    root.dataset.wlPlacement = values.placement;
    root.dataset.wlTheme = values.theme === 'system' ? (system.matches ? 'dark' : 'light') : values.theme;
    root.toggleAttribute('data-wl-hide-meaning', values.hidden);
    document.querySelectorAll('.wl-meaning-slot.is-revealed').forEach(element => element.classList.remove('is-revealed'));
  }

  function setScope(key, name) {
    if (scope === key) return;
    scope = key;
    label = name;
    lastCard = '';
    saved = {};
    try {
      const stored = JSON.parse(localStorage.getItem(scope) || '{}');
      for (const [field, [, min, max]] of Object.entries(sliders)) {
        if (Number.isFinite(stored?.[field]) && stored[field] >= min && stored[field] <= max) saved[field] = stored[field];
      }
      for (const field of ['auto', 'hidden']) if (typeof stored?.[field] === 'boolean') saved[field] = stored[field];
      for (const [field, [, options]] of Object.entries(selects)) {
        if (Object.hasOwn(options, stored?.[field])) saved[field] = stored[field];
      }
    } catch {}
    trigger.disabled = !scope;
    scopeLine.textContent = label + ' · 이 브라우저에 자동 저장';
    status.textContent = '';
    apply();
  }

  function persist() {
    if (!scope) return;
    try {
      localStorage.setItem(scope, JSON.stringify(saved));
      status.textContent = '저장됨';
    } catch {
      status.textContent = '이 브라우저에 설정을 저장할 수 없습니다.';
    }
    apply();
  }

  trigger.disabled = true;
  trigger.addEventListener('click', () => {
    status.textContent = '';
    dialog.showModal();
  });
  dialog.addEventListener('input', event => {
    const {name, type, checked, value} = event.target;
    if (name in sliders) saved[name] = Number(value);
    else if (name === 'auto' || name === 'hidden') saved[name] = checked;
    else if (type === 'select-one' && Object.hasOwn(selects, name) && Object.hasOwn(selects[name][1], value)) saved[name] = value;
    else return;
    if (name === 'auto') lastCard = '';
    persist();
  });
  dialog.addEventListener('click', event => {
    if (event.target.closest('[data-reset-settings]')) {
      saved = {};
      lastCard = '';
      persist();
    }
    if (event.target.closest('[data-preview-audio]')) {
      if (!('speechSynthesis' in window)) {
        status.textContent = '이 브라우저는 음성 읽기를 지원하지 않습니다.';
        return;
      }
      const utterance = new SpeechSynthesisUtterance('Discover');
      utterance.lang = 'en-US';
      utterance.rate = saved.rate ?? defaults.rate;
      speechSynthesis.cancel();
      speechSynthesis.speak(utterance);
    }
  });
  document.addEventListener('click', event => {
    const button = event.target.closest('.wl-reveal');
    if (!button) return;
    event.stopPropagation();
    button.closest('.wl-meaning-slot').classList.add('is-revealed');
    button.parentElement.querySelector('.wl-ko-content')?.focus();
  }, true);
  system.addEventListener('change', apply);
  window.WordLabSettings = {
    setScope,
    rate: fallback => saved.rate ?? fallback,
    resetCard: () => { lastCard = ''; },
    cardAppeared(id, speak) {
      if (!saved.auto || !id || id === lastCard || dialog.open) return;
      lastCard = id;
      speak();
    }
  };
})();
