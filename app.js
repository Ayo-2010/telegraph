const MORSE = {
  A: ".-", B: "-...", C: "-.-.", D: "-..", E: ".", F: "..-.", G: "--.", H: "....",
  I: "..", J: ".---", K: "-.-", L: ".-..", M: "--", N: "-.", O: "---", P: ".--.",
  Q: "--.-", R: ".-.", S: "...", T: "-", U: "..-", V: "...-", W: ".--", X: "-..-",
  Y: "-.--", Z: "--..", 0: "-----", 1: ".----", 2: "..---", 3: "...--", 4: "....-",
  5: ".....", 6: "-....", 7: "--...", 8: "---..", 9: "----.", ".": ".-.-.-",
  ",": "--..--", "?": "..--..", "'": ".----.", "!": "-.-.--", "/": "-..-.",
  "(": "-.--.", ")": "-.--.-", "&": ".-...", ":": "---...", ";": "-.-.-.",
  "=": "-...-", "+": ".-.-.", "-": "-....-", "_": "..--.-", '"': ".-..-.",
  "$": "...-..-", "@": ".--.-."
};

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
const PHRASES = [
  "THE TIDE TURNS AT MIDNIGHT",
  "MEET ME AT THE NORTH QUAY",
  "THE CROW FLIES NORTH BEFORE DAWN",
  "PACKAGE HELD AT THE HARBOUR OFFICE",
  "SEND MORE COAL FOR THE NIGHT TRAIN",
  "THE LIGHTHOUSE KEEPER HAS NOT WRITTEN",
  "A RED SAIL OFF THE WESTERN ROCKS",
  "KEEP THE LINE OPEN UNTIL MORNING",
  "THE BRIDGE IS OUT BEYOND THE MILL",
  "SIGNAL RECEIVED STOP PROCEED WITH CARE",
  "SIX CRATES ARRIVED ON THE NOON BOAT",
  "THE INSPECTOR CALLS AT SEVEN TONIGHT"
];

const STORAGE_LOG = "telegraph.stationLog.v1";
const STORAGE_WPM = "telegraph.wpm.v1";
const STORAGE_MUTED = "telegraph.muted.v1";

const byId = (id) => document.getElementById(id);
const composeForm = byId("composeForm");
const messageInput = byId("messageInput");
const charCount = byId("charCount");
const durationEstimate = byId("durationEstimate");
const sendBtn = byId("sendBtn");
const stopBtn = byId("stopBtn");
const clearMsgBtn = byId("clearMsgBtn");
const wpmRange = byId("wpmRange");
const wpmValue = byId("wpmValue");
const rateReadout = byId("rateReadout");
const audioToggle = byId("audioToggle");
const audioLabel = byId("audioLabel");
const keyBtn = byId("keyBtn");
const keyMarks = byId("keyMarks");
const lineLamp = byId("lineLamp");
const lineStatus = byId("lineStatus");
const tapeTrack = byId("tapeTrack");
const tapeWindow = byId("tapeWindow");
const tapeStatus = byId("tapeStatus");
const tapeProgress = byId("tapeProgress");
const receiveBtn = byId("receiveBtn");
const receivePaper = byId("receivePaper");
const receiveEmpty = byId("receiveEmpty");
const receiveCode = byId("receiveCode");
const receiveTime = byId("receiveTime");
const receiveAnswer = byId("receiveAnswer");
const checkReceiveBtn = byId("checkReceiveBtn");
const listenReceiveBtn = byId("listenReceiveBtn");
const revealReceiveBtn = byId("revealReceiveBtn");
const receiveFeedback = byId("receiveFeedback");
const receiveStamp = byId("receiveStamp");
const logList = byId("logList");
const logEmpty = byId("logEmpty");
const logCount = byId("logCount");
const clearLogBtn = byId("clearLogBtn");
const morseChart = byId("morseChart");
const stationClock = byId("stationClock");
const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");

function readStorage(key, fallback) {
  try {
    const raw = window.localStorage.getItem(key);
    return raw === null ? fallback : JSON.parse(raw);
  } catch (error) {
    return fallback;
  }
}

function writeStorage(key, value) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch (error) {
    return;
  }
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

let wpm = clamp(Number(readStorage(STORAGE_WPM, 18)) || 18, 5, 30);
let muted = Boolean(readStorage(STORAGE_MUTED, false));
let stationLog = readStorage(STORAGE_LOG, []);
let transmitting = false;
let transmissionToken = 0;
let stopRequested = false;
let audioContext = null;
let activeTones = new Set();
let manualTone = null;
let manualGain = null;
let keyHeld = false;
let keyStartedAt = 0;
let incomingMessage = null;
let incomingRevealed = false;
let receivePlaying = false;
let receiveToken = 0;
let chartToken = 0;
let lineAbort = null;

if (!Array.isArray(stationLog)) {
  stationLog = [];
}

stationLog = stationLog.filter((entry) => entry && typeof entry.text === "string" && entry.text.length > 0).slice(0, 60);

function ensureAudio() {
  if (!audioContext) {
    const AudioCtor = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtor) {
      return null;
    }
    audioContext = new AudioCtor();
  }
  if (audioContext.state === "suspended") {
    audioContext.resume().catch(() => {});
  }
  return audioContext;
}

function tone(durationMs, frequency = 610) {
  if (muted) {
    return;
  }
  const context = ensureAudio();
  if (!context) {
    return;
  }
  const now = context.currentTime;
  const duration = Math.max(0.035, durationMs / 1000);
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.type = "sine";
  oscillator.frequency.setValueAtTime(frequency, now);
  gain.gain.setValueAtTime(0, now);
  gain.gain.linearRampToValueAtTime(0.16, now + 0.006);
  gain.gain.setValueAtTime(0.16, now + Math.max(0.012, duration - 0.014));
  gain.gain.linearRampToValueAtTime(0, now + duration);
  oscillator.connect(gain);
  gain.connect(context.destination);
  oscillator.start(now);
  oscillator.stop(now + duration + 0.02);
  activeTones.add(oscillator);
  oscillator.addEventListener("ended", () => {
    activeTones.delete(oscillator);
    oscillator.disconnect();
    gain.disconnect();
  });
}

function stopAllTones() {
  activeTones.forEach((oscillator) => {
    try {
      oscillator.stop();
    } catch (error) {
      return;
    }
  });
  activeTones.clear();
}

function wait(ms) {
  return new Promise((resolve) => {
    let finished = false;
    const complete = () => {
      if (finished) {
        return;
      }
      finished = true;
      window.clearTimeout(timer);
      if (lineAbort === complete) {
        lineAbort = null;
      }
      resolve();
    };
    const timer = window.setTimeout(complete, Math.max(0, ms));
    lineAbort = complete;
  });
}

function shortDelay(ms) {
  return new Promise((resolve) => {
    window.setTimeout(resolve, Math.max(0, ms));
  });
}

function cancelWait() {
  if (lineAbort) {
    lineAbort();
    lineAbort = null;
  }
}

function normalizeMessage(raw) {
  const upper = raw
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .toUpperCase();
  let result = "";
  for (const character of upper) {
    if (character === " " || character === "\n" || character === "\t") {
      result += " ";
    } else if (MORSE[character]) {
      result += character;
    } else {
      result += " ";
    }
  }
  return result.replace(/\s+/g, " ").trim();
}

function countUnits(text) {
  let units = 0;
  for (const character of text) {
    if (character === " ") {
      units += 7;
      continue;
    }
    const code = MORSE[character];
    if (code) {
      units += code.length * 2 - 1 + 3;
    }
  }
  return units;
}

function formatDuration(totalSeconds) {
  const seconds = Math.max(0, Math.round(totalSeconds));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

function updateRate() {
  wpmValue.innerHTML = `${wpm} <small>wpm</small>`;
  rateReadout.textContent = `${wpm} wpm`;
  wpmRange.value = String(wpm);
}

function refreshComposeMeta() {
  const clean = normalizeMessage(messageInput.value);
  const characters = messageInput.value.length;
  charCount.textContent = `${characters} ${characters === 1 ? "character" : "characters"}`;
  const seconds = (countUnits(clean) * (1200 / wpm)) / 1000;
  durationEstimate.textContent = clean ? `≈ ${formatDuration(seconds)} on the wire` : "≈ 0:00 on the wire";
}

function setLineStatus(message) {
  lineStatus.textContent = message;
}

function setBusyVisual(busy) {
  lineLamp.classList.toggle("busy", busy);
  keyBtn.disabled = busy;
}

function syncControls() {
  sendBtn.disabled = transmitting;
  stopBtn.disabled = !transmitting;
  clearMsgBtn.disabled = transmitting;
  wpmRange.disabled = transmitting;
  receiveBtn.disabled = transmitting || receivePlaying;
  listenReceiveBtn.disabled = transmitting || !incomingMessage;
  checkReceiveBtn.disabled = !incomingMessage;
  revealReceiveBtn.disabled = !incomingMessage;
  listenReceiveBtn.textContent = receivePlaying ? "Stop wire" : "Hear it";
  setBusyVisual(transmitting || receivePlaying);
}

function makeTapeCell(character) {
  const cell = document.createElement("span");
  cell.className = "tape-cell";
  if (character === " ") {
    cell.classList.add("tape-space");
    const code = document.createElement("span");
    code.className = "code";
    code.textContent = "/";
    cell.appendChild(code);
    const letter = document.createElement("span");
    letter.className = "letter";
    letter.textContent = "space";
    cell.appendChild(letter);
    return cell;
  }
  const code = document.createElement("span");
  code.className = "code";
  code.textContent = (MORSE[character] || "").replace(/\./g, "·").replace(/-/g, "–");
  const letter = document.createElement("span");
  letter.className = "letter";
  letter.textContent = character;
  cell.appendChild(code);
  cell.appendChild(letter);
  return cell;
}

function clearTape() {
  tapeTrack.replaceChildren();
}

function showTapeIdle() {
  const idle = document.createElement("p");
  idle.className = "tape-idle";
  idle.textContent = "THE TAPE IS BLANK · AWAITING TRANSMISSION";
  tapeTrack.replaceChildren(idle);
}

function appendTape(character) {
  const idle = tapeTrack.querySelector(".tape-idle");
  if (idle) {
    idle.remove();
  }
  tapeTrack.appendChild(makeTapeCell(character));
  if (reducedMotion.matches) {
    tapeWindow.scrollLeft = tapeWindow.scrollWidth;
  } else {
    tapeWindow.scrollTo({ left: tapeWindow.scrollWidth, behavior: "smooth" });
  }
}

function formatLogDate(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return "Time unrecorded";
  }
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  }).format(date).toUpperCase();
}

function renderLog() {
  logList.replaceChildren();
  const fragment = document.createDocumentFragment();
  stationLog.forEach((entry) => {
    const item = document.createElement("li");
    item.className = "log-entry";

    const sent = document.createElement("div");
    sent.className = "log-sent";
    sent.textContent = "Sent";
    const stampTime = document.createElement("span");
    stampTime.textContent = formatLogDate(entry.time);
    sent.appendChild(stampTime);

    const body = document.createElement("div");
    const copy = document.createElement("p");
    copy.className = "log-copy";
    copy.textContent = entry.text;
    const meta = document.createElement("p");
    meta.className = "log-meta";
    const entrySeconds = Number(entry.seconds) || 0;
    meta.textContent = `${entry.wpm || wpm} wpm · ${entry.chars || entry.text.length} characters · ${formatDuration(entrySeconds)} on the wire`;
    body.appendChild(copy);
    body.appendChild(meta);

    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "log-remove";
    remove.setAttribute("aria-label", `Remove logged message: ${entry.text.slice(0, 40)}`);
    remove.textContent = "×";
    remove.addEventListener("click", () => {
      stationLog = stationLog.filter((itemEntry) => itemEntry.id !== entry.id);
      writeStorage(STORAGE_LOG, stationLog);
      renderLog();
      setLineStatus("Log entry removed.");
    });

    item.appendChild(sent);
    item.appendChild(body);
    item.appendChild(remove);
    fragment.appendChild(item);
  });
  logList.appendChild(fragment);
  logCount.textContent = `${stationLog.length} ${stationLog.length === 1 ? "entry" : "entries"}`;
  clearLogBtn.disabled = stationLog.length === 0;
  logEmpty.hidden = stationLog.length > 0;
}

function recordTransmission(text, seconds, characters) {
  stationLog.unshift({
    id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    time: new Date().toISOString(),
    text,
    wpm,
    seconds: Math.round(seconds),
    chars: characters
  });
  stationLog = stationLog.slice(0, 60);
  writeStorage(STORAGE_LOG, stationLog);
  renderLog();
}

async function transmitMessage() {
  if (transmitting) {
    return;
  }
  const text = normalizeMessage(messageInput.value);
  if (!text) {
    setLineStatus("No copy on the form. Set a message before sending.");
    tapeStatus.textContent = "No copy";
    messageInput.focus();
    return;
  }

  ensureAudio();
  messageInput.value = text;
  refreshComposeMeta();
  chartToken += 1;
  transmitting = true;
  stopRequested = false;
  transmissionToken += 1;
  const token = transmissionToken;
  syncControls();
  clearTape();
  tapeStatus.textContent = "Transmitting";
  tapeStatus.classList.add("active");
  tapeProgress.textContent = `0 / ${text.length}`;
  setLineStatus(`Sending ${text.length} characters at ${wpm} words per minute.`);
  const unitMs = 1200 / wpm;
  const started = performance.now();
  const characters = Array.from(text);
  let index = 0;

  for (; index < characters.length; index += 1) {
    if (stopRequested || token !== transmissionToken) {
      break;
    }
    const character = characters[index];
    appendTape(character);
    tapeProgress.textContent = `${index + 1} / ${characters.length}`;
    if (character === " ") {
      await wait(unitMs * 7);
      continue;
    }
    const code = MORSE[character];
    if (!code) {
      await wait(unitMs * 3);
      continue;
    }
    for (let symbolIndex = 0; symbolIndex < code.length; symbolIndex += 1) {
      if (stopRequested) {
        break;
      }
      const duration = code[symbolIndex] === "." ? unitMs : unitMs * 3;
      tone(duration);
      await wait(duration);
      if (symbolIndex < code.length - 1) {
        await wait(unitMs);
      }
    }
    await wait(unitMs * 3);
  }

  const completed = !stopRequested && token === transmissionToken && index >= characters.length;
  const elapsed = (performance.now() - started) / 1000;
  transmitting = false;
  tapeStatus.classList.remove("active");
  syncControls();

  if (completed) {
    recordTransmission(text, elapsed, characters.length);
    tapeStatus.textContent = "Transmission complete";
    setLineStatus("Message received at G.P.O. London. The copy is entered in the station log.");
    tapeProgress.textContent = `${characters.length} / ${characters.length}`;
  } else {
    tapeStatus.textContent = "Transmission stopped";
    setLineStatus("Transmission interrupted. The tape holds a partial copy.");
  }
}

function stopTransmission() {
  if (!transmitting) {
    return;
  }
  stopRequested = true;
  transmissionToken += 1;
  cancelWait();
  stopAllTones();
  setLineStatus("Stopping the tape...");
}

function updateAudioControl() {
  audioToggle.setAttribute("aria-pressed", String(!muted));
  audioLabel.textContent = muted ? "Sounder muted" : "Sounder on";
  audioToggle.classList.toggle("muted", muted);
  writeStorage(STORAGE_MUTED, muted);
}

function addKeyMark(durationMs) {
  const mark = document.createElement("span");
  mark.className = "key-mark";
  mark.textContent = durationMs >= 160 ? "–" : "·";
  keyMarks.appendChild(mark);
  while (keyMarks.children.length > 26) {
    keyMarks.firstElementChild.remove();
  }
}

function startManualTone() {
  if (keyHeld || transmitting) {
    return;
  }
  ensureAudio();
  keyHeld = true;
  keyStartedAt = performance.now();
  keyBtn.classList.add("down");
  keyBtn.setAttribute("aria-pressed", "true");
  if (muted) {
    return;
  }
  const context = ensureAudio();
  if (!context) {
    return;
  }
  const now = context.currentTime;
  manualTone = context.createOscillator();
  manualGain = context.createGain();
  manualTone.type = "sine";
  manualTone.frequency.setValueAtTime(610, now);
  manualGain.gain.setValueAtTime(0, now);
  manualGain.gain.linearRampToValueAtTime(0.15, now + 0.008);
  manualTone.connect(manualGain);
  manualGain.connect(context.destination);
  manualTone.start(now);
}

function stopManualTone() {
  if (!keyHeld) {
    return;
  }
  const held = performance.now() - keyStartedAt;
  keyHeld = false;
  keyBtn.classList.remove("down");
  keyBtn.setAttribute("aria-pressed", "false");
  if (manualTone && manualGain && audioContext) {
    const now = audioContext.currentTime;
    try {
      manualGain.gain.cancelScheduledValues(now);
      manualGain.gain.setValueAtTime(manualGain.gain.value, now);
      manualGain.gain.linearRampToValueAtTime(0, now + 0.02);
      manualTone.stop(now + 0.03);
      manualTone.addEventListener("ended", () => {
        if (manualTone) {
          manualTone.disconnect();
        }
        if (manualGain) {
          manualGain.disconnect();
        }
      });
    } catch (error) {
      return;
    }
  }
  manualTone = null;
  manualGain = null;
  addKeyMark(held);
}

function renderMorseChart() {
  const fragment = document.createDocumentFragment();
  Array.from(ALPHABET).forEach((character) => {
    const code = MORSE[character];
    const button = document.createElement("button");
    button.type = "button";
    button.className = "morse-key";
    const spoken = Array.from(code).map((symbol) => (symbol === "." ? "dot" : "dash")).join(" ");
    button.setAttribute("aria-label", `Play Morse for ${character}: ${spoken}`);
    const letter = document.createElement("span");
    letter.className = "morse-letter";
    letter.textContent = character;
    const codeLabel = document.createElement("span");
    codeLabel.className = "morse-code";
    codeLabel.textContent = code.replace(/\./g, "·").replace(/-/g, "–");
    button.appendChild(letter);
    button.appendChild(codeLabel);
    button.addEventListener("click", () => {
      ensureAudio();
      button.classList.add("flash");
      window.setTimeout(() => button.classList.remove("flash"), 360);
      playChartCode(code);
    });
    fragment.appendChild(button);
  });
  morseChart.replaceChildren(fragment);
}

async function playChartCode(code) {
  chartToken += 1;
  const token = chartToken;
  const unitMs = 64;
  for (let index = 0; index < code.length; index += 1) {
    if (token !== chartToken) {
      return;
    }
    const duration = code[index] === "." ? unitMs : unitMs * 3;
    tone(duration, 730);
    await shortDelay(duration + unitMs);
  }
}

function randomPhrase() {
  let next = incomingMessage;
  while (next === incomingMessage) {
    next = PHRASES[Math.floor(Math.random() * PHRASES.length)];
  }
  return next;
}

function renderIncomingCode(phrase) {
  receiveCode.replaceChildren();
  const fragment = document.createDocumentFragment();
  const allGroups = [];
  phrase.split(" ").forEach((word, wordIndex, words) => {
    Array.from(word).forEach((character) => {
      const code = MORSE[character] || "";
      allGroups.push(code);
      const group = document.createElement("span");
      group.className = "code-group";
      group.textContent = code.replace(/\./g, "·").replace(/-/g, "–");
      fragment.appendChild(group);
    });
    if (wordIndex < words.length - 1) {
      const gap = document.createElement("span");
      gap.className = "code-word-gap";
      gap.setAttribute("aria-hidden", "true");
      fragment.appendChild(gap);
    }
  });
  receiveCode.appendChild(fragment);
  receiveCode.setAttribute("aria-label", `Incoming Morse code: ${allGroups.join(" / ")}`);
}

function setReceiveFeedback(message, good = false) {
  receiveFeedback.textContent = message;
  receiveFeedback.classList.toggle("good", good);
}

function takeIncoming() {
  if (transmitting) {
    return;
  }
  incomingMessage = randomPhrase();
  incomingRevealed = false;
  receiveToken += 1;
  receivePlaying = false;
  receivePaper.hidden = false;
  receiveEmpty.hidden = true;
  receiveAnswer.value = "";
  receiveStamp.hidden = true;
  receiveStamp.textContent = "Decoded";
  setReceiveFeedback("");
  renderIncomingCode(incomingMessage);
  receiveTime.textContent = new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  }).format(new Date());
  receiveTime.setAttribute("datetime", new Date().toISOString());
  setLineStatus("An incoming wire is in the tray. Set down the reading when ready.");
  syncControls();
  receiveAnswer.focus();
}

function normalizeAnswer(value) {
  return value.toUpperCase().replace(/[^A-Z0-9 ]/g, "").replace(/\s+/g, " ").trim();
}

function checkIncoming() {
  if (!incomingMessage) {
    return;
  }
  const attempt = normalizeAnswer(receiveAnswer.value);
  if (!attempt) {
    setReceiveFeedback("Set down a reading before comparing the copy.");
    receiveAnswer.focus();
    return;
  }
  if (attempt === normalizeAnswer(incomingMessage)) {
    receiveStamp.hidden = false;
    receiveStamp.textContent = "Decoded";
    setReceiveFeedback("Copy verified against the wire. Filed by the night operator.", true);
    setLineStatus("Incoming wire decoded correctly.");
  } else {
    const firstLetter = incomingMessage.charAt(0);
    receiveStamp.hidden = true;
    setReceiveFeedback(`Not the copy yet. The first character is ${firstLetter}. Read the groups again.`);
    setLineStatus("The reading does not match the incoming wire.");
  }
}

function revealIncoming() {
  if (!incomingMessage) {
    return;
  }
  incomingRevealed = true;
  receiveAnswer.value = incomingMessage;
  receiveStamp.hidden = false;
  receiveStamp.textContent = "Answer shown";
  setReceiveFeedback(`The dispatch reads: ${incomingMessage}.`);
  receiveAnswer.focus();
}

async function playIncoming() {
  if (!incomingMessage || transmitting) {
    return;
  }
  if (receivePlaying) {
    receiveToken += 1;
    cancelWait();
    stopAllTones();
    receivePlaying = false;
    syncControls();
    setLineStatus("Incoming playback stopped.");
    return;
  }
  ensureAudio();
  receiveToken += 1;
  const token = receiveToken;
  receivePlaying = true;
  syncControls();
  setLineStatus("Replaying the incoming wire over the sounder.");
  const unitMs = 1200 / wpm;

  for (const character of incomingMessage) {
    if (token !== receiveToken) {
      break;
    }
    if (character === " ") {
      await wait(unitMs * 7);
      continue;
    }
    const code = MORSE[character] || "";
    for (let index = 0; index < code.length; index += 1) {
      if (token !== receiveToken) {
        break;
      }
      const duration = code[index] === "." ? unitMs : unitMs * 3;
      tone(duration, 680);
      await wait(duration);
      if (index < code.length - 1) {
        await wait(unitMs);
      }
    }
    await wait(unitMs * 3);
  }

  if (token === receiveToken) {
    receivePlaying = false;
    syncControls();
    setLineStatus("Incoming wire replay complete. Compare your reading.");
  }
}

composeForm.addEventListener("submit", (event) => {
  event.preventDefault();
  transmitMessage();
});

sendBtn.addEventListener("click", () => {
  ensureAudio();
});

stopBtn.addEventListener("click", stopTransmission);

clearMsgBtn.addEventListener("click", () => {
  messageInput.value = "";
  refreshComposeMeta();
  messageInput.focus();
  setLineStatus("The message form is clear.");
});

messageInput.addEventListener("input", refreshComposeMeta);
messageInput.addEventListener("keydown", (event) => {
  if ((event.ctrlKey || event.metaKey) && event.key === "Enter") {
    event.preventDefault();
    if (!transmitting) {
      composeForm.requestSubmit();
    }
  }
});

wpmRange.addEventListener("input", () => {
  wpm = clamp(Number(wpmRange.value) || 18, 5, 30);
  updateRate();
  refreshComposeMeta();
  writeStorage(STORAGE_WPM, wpm);
});

wpmRange.addEventListener("change", () => {
  setLineStatus(`Line speed set to ${wpm} words per minute.`);
});

audioToggle.addEventListener("click", () => {
  muted = !muted;
  if (!muted) {
    ensureAudio();
    tone(90, 760);
  } else {
    stopAllTones();
    if (manualTone) {
      try {
        manualTone.stop();
      } catch (error) {
        manualTone = null;
      }
      manualTone = null;
      manualGain = null;
    }
  }
  updateAudioControl();
  setLineStatus(muted ? "Sounder muted. The line remains open." : "Sounder on. The line is audible.");
});

keyBtn.addEventListener("pointerdown", (event) => {
  if (event.button !== 0) {
    return;
  }
  event.preventDefault();
  keyBtn.setPointerCapture(event.pointerId);
  startManualTone();
});

keyBtn.addEventListener("pointerup", stopManualTone);
keyBtn.addEventListener("pointercancel", stopManualTone);
keyBtn.addEventListener("lostpointercapture", stopManualTone);
keyBtn.addEventListener("blur", stopManualTone);
keyBtn.addEventListener("keydown", (event) => {
  if ((event.key === " " || event.key === "Enter") && !event.repeat) {
    event.preventDefault();
    startManualTone();
  }
});
keyBtn.addEventListener("keyup", (event) => {
  if (event.key === " " || event.key === "Enter") {
    event.preventDefault();
    stopManualTone();
  }
});

receiveBtn.addEventListener("click", takeIncoming);
checkReceiveBtn.addEventListener("click", checkIncoming);
listenReceiveBtn.addEventListener("click", playIncoming);
revealReceiveBtn.addEventListener("click", revealIncoming);
receiveAnswer.addEventListener("keydown", (event) => {
  if (event.key === "Enter") {
    event.preventDefault();
    checkIncoming();
  }
});

clearLogBtn.addEventListener("click", () => {
  if (stationLog.length === 0) {
    return;
  }
  const approved = window.confirm("Clear every entry from the station log? This cannot be undone.");
  if (!approved) {
    return;
  }
  stationLog = [];
  writeStorage(STORAGE_LOG, stationLog);
  renderLog();
  setLineStatus("The station log has been cleared.");
});

function updateClock() {
  const now = new Date();
  stationClock.textContent = new Intl.DateTimeFormat("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false
  }).format(now);
  stationClock.setAttribute("datetime", now.toISOString());
}

updateRate();
updateAudioControl();
refreshComposeMeta();
renderLog();
renderMorseChart();
syncControls();
updateClock();
window.setInterval(updateClock, 1000);
