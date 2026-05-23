// ===== State =====
const CIRCUMFERENCE = 2 * Math.PI * 90;

const state = {
  mode: 'work',
  status: 'idle', // 'idle' | 'running' | 'paused'
  timeRemaining: 25 * 60,
  totalDuration: 25 * 60,
  settings: {
    workDuration: 25,
    breakDuration: 5,
    theme: 'dark',
  },
  stats: {},
};

let timerInterval = null;
let audioCtx = null;

// ===== DOM refs =====
const $ = (id) => document.getElementById(id);

const el = {
  timerDisplay: $('timerDisplay'),
  modeLabel: $('modeLabel'),
  progressCircle: $('progressCircle'),
  btnStart: $('btnStart'),
  btnPause: $('btnPause'),
  btnReset: $('btnReset'),
  workInput: $('workDuration'),
  breakInput: $('breakDuration'),
  themeToggle: $('themeToggle'),
  statToday: $('statToday'),
  statHistory: $('statHistory'),
};

// ===== Helpers =====
function getLocalDate(date) {
  var d = date || new Date();
  return d.getFullYear() + '-' +
    String(d.getMonth() + 1).padStart(2, '0') + '-' +
    String(d.getDate()).padStart(2, '0');
}

// ===== Persistence =====
function loadSettings() {
  try {
    const raw = localStorage.getItem('pomodoro-settings');
    if (raw) {
      const parsed = JSON.parse(raw);
      var wd = Number(parsed.workDuration);
      var bd = Number(parsed.breakDuration);
      state.settings.workDuration = (wd > 0 && wd <= 120) ? wd : 25;
      state.settings.breakDuration = (bd > 0 && bd <= 60) ? bd : 5;
      state.settings.theme = (parsed.theme === 'light' || parsed.theme === 'dark') ? parsed.theme : 'dark';
    }
  } catch (_) { /* use defaults */ }
}

function saveSettings() {
  try {
    localStorage.setItem('pomodoro-settings', JSON.stringify(state.settings));
  } catch (_) { /* silently fail */ }
}

function loadStats() {
  try {
    const raw = localStorage.getItem('pomodoro-stats');
    if (raw) {
      const parsed = JSON.parse(raw);
      const yearAgo = new Date();
      yearAgo.setFullYear(yearAgo.getFullYear() - 1);
      for (const [date, count] of Object.entries(parsed)) {
        if (new Date(date) >= yearAgo) {
          state.stats[date] = count;
        }
      }
    }
  } catch (_) { /* use empty object */ }
}

function saveStats() {
  try {
    localStorage.setItem('pomodoro-stats', JSON.stringify(state.stats));
  } catch (_) { /* silently fail */ }
}

// ===== Timer engine =====
var timerEndAt = null; // wall-clock timestamp when timer should finish

function tick() {
  var remaining = Math.max(0, Math.round((timerEndAt - Date.now()) / 1000));
  state.timeRemaining = remaining;
  if (remaining <= 0) {
    clearInterval(timerInterval);
    timerInterval = null;
    timerEndAt = null;
    onTimerComplete();
    return;
  }
  updateTimerDisplay();
  updateProgressRing();
}

function startTimer() {
  if (state.status === 'running') return;
  if (state.status === 'idle') {
    state.timeRemaining = state.settings[state.mode === 'work' ? 'workDuration' : 'breakDuration'] * 60;
    state.totalDuration = state.timeRemaining;
    state.mode = 'work';
  }
  state.status = 'running';
  timerEndAt = Date.now() + state.timeRemaining * 1000;
  timerInterval = setInterval(tick, 250);
  updateUI();
}

function pauseTimer() {
  clearInterval(timerInterval);
  timerInterval = null;
  timerEndAt = null;
  state.status = 'paused';
  updateUI();
}

function resetTimer() {
  clearInterval(timerInterval);
  timerInterval = null;
  timerEndAt = null;
  state.status = 'idle';
  state.mode = 'work';
  state.timeRemaining = state.settings.workDuration * 60;
  state.totalDuration = state.timeRemaining;
  updateUI();
}

// ===== Timer complete =====
function onTimerComplete() {
  var completedMode = state.mode;

  if (state.mode === 'work') {
    recordCompletedPomodoro();
    state.mode = 'break';
    state.timeRemaining = state.settings.breakDuration * 60;
    state.totalDuration = state.timeRemaining;
    state.status = 'running';
  } else {
    state.mode = 'work';
    state.timeRemaining = state.settings.workDuration * 60;
    state.totalDuration = state.timeRemaining;
    state.status = 'idle';
  }

  playChime();
  showNotification(completedMode);
  updateUI();

  if (state.status === 'running') {
    timerEndAt = Date.now() + state.timeRemaining * 1000;
    timerInterval = setInterval(tick, 250);
  }
}

function recordCompletedPomodoro() {
  var today = getLocalDate();
  state.stats[today] = (state.stats[today] || 0) + 1;
  saveStats();
}

// ===== Sound =====
function playChime() {
  try {
    if (!audioCtx) {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (audioCtx.state === 'suspended') {
      audioCtx.resume();
    }
    const now = audioCtx.currentTime;
    playTone(523.25, now, 0.15);
    playTone(659.25, now + 0.15, 0.2);
    playTone(783.99, now + 0.35, 0.25);
  } catch (_) { /* audio not available */ }
}

function playTone(frequency, startTime, duration) {
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.type = 'sine';
  osc.frequency.value = frequency;
  gain.gain.setValueAtTime(0, startTime);
  gain.gain.linearRampToValueAtTime(0.25, startTime + 0.02);
  gain.gain.linearRampToValueAtTime(0, startTime + duration);
  osc.connect(gain);
  gain.connect(audioCtx.destination);
  osc.start(startTime);
  osc.stop(startTime + duration);
}

// ===== Notification =====
function showNotification(completedMode) {
  if (!('Notification' in window)) return;
  if (Notification.permission === 'granted') {
    sendNotification(completedMode);
  } else if (Notification.permission !== 'denied') {
    Notification.requestPermission().then(function (perm) {
      if (perm === 'granted') sendNotification(completedMode);
    });
  }
}

function sendNotification(completedMode) {
  var isWork = completedMode === 'work';
  new Notification(isWork ? '专注完成！' : '休息结束！', {
    body: isWork ? '太棒了！休息一下吧。' : '准备好开始下一个番茄钟了吗？',
    silent: false,
  });
}

// ===== UI updates =====
function updateUI() {
  updateTimerDisplay();
  updateProgressRing();
  updateModeLabel();
  updateButtons();
  updateStatsDisplay();
}

function updateTimerDisplay() {
  var m = Math.floor(state.timeRemaining / 60);
  var s = state.timeRemaining % 60;
  el.timerDisplay.textContent = String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
}

function updateProgressRing() {
  var progress = state.timeRemaining / state.totalDuration;
  var offset = CIRCUMFERENCE * (1 - progress);
  el.progressCircle.style.strokeDasharray = CIRCUMFERENCE;
  el.progressCircle.style.strokeDashoffset = offset;
}

function updateModeLabel() {
  if (state.mode === 'work') {
    el.modeLabel.textContent = '专注';
    el.modeLabel.classList.remove('break');
    el.progressCircle.classList.remove('break');
  } else {
    el.modeLabel.textContent = '休息';
    el.modeLabel.classList.add('break');
    el.progressCircle.classList.add('break');
  }
}

function updateButtons() {
  if (state.status === 'running') {
    el.btnStart.classList.add('hidden');
    el.btnPause.classList.remove('hidden');
  } else {
    el.btnStart.classList.remove('hidden');
    el.btnPause.classList.add('hidden');
  }
}

function updateStatsDisplay() {
  var today = getLocalDate();
  el.statToday.textContent = state.stats[today] || 0;

  var container = el.statHistory;
  container.innerHTML = '';
  var maxCount = 1;
  var keys = Object.keys(state.stats);
  for (var i = 0; i < keys.length; i++) {
    if (state.stats[keys[i]] > maxCount) maxCount = state.stats[keys[i]];
  }

  for (var d = 6; d >= 0; d--) {
    var date = new Date();
    date.setDate(date.getDate() - d);
    var key = getLocalDate(date);
    var count = state.stats[key] || 0;
    var heightPercent = (count / maxCount) * 100;

    var bar = document.createElement('div');
    bar.className = 'stat-bar';
    var fill = document.createElement('div');
    fill.className = 'stat-bar__fill';
    fill.style.height = heightPercent + '%';
    var label = document.createElement('span');
    label.className = 'stat-bar__label';
    label.textContent = date.toLocaleDateString('zh-CN', { weekday: 'short' });
    var countEl = document.createElement('span');
    countEl.className = 'stat-bar__count';
    countEl.textContent = count;

    bar.appendChild(fill);
    bar.appendChild(label);
    bar.appendChild(countEl);
    container.appendChild(bar);
  }
}

// ===== Theme =====
function applyTheme() {
  document.documentElement.setAttribute('data-theme', state.settings.theme);
}

function toggleTheme() {
  state.settings.theme = state.settings.theme === 'dark' ? 'light' : 'dark';
  applyTheme();
  saveSettings();
}

// ===== Event listeners =====
el.btnStart.addEventListener('click', startTimer);
el.btnPause.addEventListener('click', pauseTimer);
el.btnReset.addEventListener('click', resetTimer);
el.themeToggle.addEventListener('click', toggleTheme);

el.workInput.addEventListener('change', function () {
  var val = parseInt(el.workInput.value, 10);
  if (val > 0 && val <= 120) {
    state.settings.workDuration = val;
    saveSettings();
    if (state.status === 'idle' && state.mode === 'work') {
      state.timeRemaining = val * 60;
      state.totalDuration = val * 60;
      updateUI();
    }
  } else {
    el.workInput.value = state.settings.workDuration;
  }
});

el.breakInput.addEventListener('change', function () {
  var val = parseInt(el.breakInput.value, 10);
  if (val > 0 && val <= 60) {
    state.settings.breakDuration = val;
    saveSettings();
  } else {
    el.breakInput.value = state.settings.breakDuration;
  }
});

// ===== Init =====
loadSettings();
loadStats();
applyTheme();
el.workInput.value = state.settings.workDuration;
el.breakInput.value = state.settings.breakDuration;
state.timeRemaining = state.settings.workDuration * 60;
state.totalDuration = state.timeRemaining;
updateUI();
