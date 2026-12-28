const LANGUAGES = [
  ["en-IN", "English", "English"], ["as-IN", "Assamese", "অসমীয়া"],
  ["bgc-IN", "Haryanvi", "हरियाणवी"], ["bn-IN", "Bengali", "বাংলা"], ["brx-IN", "Bodo", "बड़ो"],
  ["doi-IN", "Dogri", "डोगरी"], ["gu-IN", "Gujarati", "ગુજરાતી"],
  ["hi-IN", "Hindi", "हिन्दी"], ["kn-IN", "Kannada", "ಕನ್ನಡ"],
  ["ks-IN", "Kashmiri", "کٲشُر"], ["kok-IN", "Konkani", "कोंकणी"],
  ["mai-IN", "Maithili", "मैथिली"], ["ml-IN", "Malayalam", "മലയാളം"],
  ["mni-IN", "Manipuri", "মণিপুরী"], ["mr-IN", "Marathi", "मराठी"],
  ["ne-IN", "Nepali", "नेपाली"], ["od-IN", "Odia", "ଓଡ଼ିଆ"],
  ["pa-IN", "Punjabi", "ਪੰਜਾਬੀ"], ["sa-IN", "Sanskrit", "संस्कृतम्"],
  ["sat-IN", "Santali", "ᱥᱟᱱᱛᱟᱲᱤ"], ["sd-IN", "Sindhi", "سنڌي"],
  ["ta-IN", "Tamil", "தமிழ்"], ["te-IN", "Telugu", "తెలుగు"],
  ["ur-IN", "Urdu", "اردو"],
];
const topicInput = document.querySelector("#topic");
const languageInput = document.querySelector("#language");
const headerLanguage = document.querySelector("#header-language");
const result = document.querySelector("#result");
const answerText = document.querySelector("#answer-text");
const answerAudio = document.querySelector("#answer-audio");
const globalStatus = document.querySelector("#global-status");
const quizArea = document.querySelector("#quiz-area");
const HISTORY_STORAGE_KEY = "vidyavaani-history";
const READER_FONT_SIZE_KEY = "vidyavaani-reader-font-size";
let currentTopic = "";
let currentExplanation = "";
let currentLanguage = "en-IN";
let currentHistoryId = null;
let currentBookmarked = false;
let readerFontSize = clampReaderFontSize(readStoredValue(READER_FONT_SIZE_KEY, "18"));
let recorder = null;
let recordingStream = null;
let recordingTimer = null;
let toastTimer = null;
let historyRows = readLocalHistory();
let assistantMode = readStoredValue("vidyavaani-assistant-mode") === "standard" ? "standard" : "jarvis";

function populateLanguages(select, selected = "en-IN") {
  select.replaceChildren(...LANGUAGES.map(([code, name, native]) => {
    const option = document.createElement("option");
    option.value = code;
    option.textContent = `${name} (${native})`;
    return option;
  }));
  select.value = selected;
}
populateLanguages(languageInput);
populateLanguages(headerLanguage);
document.querySelectorAll('input[name="assistant-mode"]').forEach((input) => { input.checked = input.value === assistantMode; });
const storedLanguage = readStoredValue("vidyavaani-language", "en-IN");
const savedLanguage = LANGUAGES.some(([code]) => code === storedLanguage) ? storedLanguage : "en-IN";
languageInput.value = savedLanguage;
headerLanguage.value = savedLanguage;
applyTheme(readStoredValue("vidyavaani-theme", "light"));
renderHistory();

function readStoredValue(key, fallback = "") {
  try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; }
}
function readStoredJSON(key, fallback) {
  try {
    const value = localStorage.getItem(key);
    return value ? JSON.parse(value) : fallback;
  } catch { return fallback; }
}
function writeStoredJSON(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); return true; } catch { return false; }
}
function writeStoredValue(key, value) {
  try { localStorage.setItem(key, String(value)); return true; } catch { return false; }
}
function readLocalHistory() {
  const stored = readStoredJSON(HISTORY_STORAGE_KEY, []);
  return Array.isArray(stored) ? stored.filter((row) => row && typeof row.topic === "string" && typeof row.explanation === "string").slice(0, 100) : [];
}
function clampReaderFontSize(value) {
  const size = Number.parseInt(value, 10);
  return Number.isFinite(size) ? Math.max(14, Math.min(25, size)) : 18;
}

function applyTheme(theme) {
  const safeTheme = theme === "dark" ? "dark" : "light";
  document.documentElement.dataset.theme = safeTheme;
  document.querySelector("#theme-toggle").setAttribute("aria-label", `Switch to ${safeTheme === "dark" ? "light" : "dark"} mode`);
  writeStoredValue("vidyavaani-theme", safeTheme);
}
function showToast(message) {
  const toast = document.querySelector("#toast");
  toast.textContent = message;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove("show"), 2800);
}
function setStatus(message, kind = "") {
  globalStatus.textContent = message;
  globalStatus.classList.toggle("error-text", kind === "error");
  globalStatus.classList.toggle("success-text", kind === "success");
}
function showError(error) { setStatus(error.message || "Something went wrong. Please try again.", "error"); }
async function requestJson(url, options) {
  const response = await fetch(url, options);
  let data = {};
  try { data = await response.json(); } catch { /* The friendly fallback below is enough. */ }
  if (!response.ok) throw new Error(data.detail || "Something went wrong. Please try again.");
  return data;
}
function busy(button, active, text) {
  if (active) { button.dataset.originalText = button.textContent; button.textContent = text; button.disabled = true; }
  else { button.textContent = button.dataset.originalText || button.textContent; button.disabled = false; }
}
function startExplanationLoading(button, simpler = false) {
  const resultCard = document.querySelector("#result");
  const wasShowingResult = !resultCard.hidden;
  resultCard.hidden = true;
  document.querySelector("#explanation-loading").hidden = false;
  const lines = assistantMode === "jarvis"
    ? ["Analyzing your request...", "Accessing neural archives...", "Synthesizing audio briefing..."]
    : [simpler ? "Finding simpler words..." : "Preparing your explanation..."];
  let index = 0;
  busy(button, true, lines[index]);
  const timer = lines.length > 1 ? setInterval(() => {
    index = (index + 1) % lines.length;
    button.textContent = lines[index];
  }, 1600) : null;
  return () => {
    if (timer) clearInterval(timer);
    document.querySelector("#explanation-loading").hidden = true;
    if (wasShowingResult) resultCard.hidden = false;
    busy(button, false);
  };
}
function getTopic() {
  const topic = topicInput.value.trim();
  if (!topic) { topicInput.focus(); throw new Error("Add a topic or speak a question to begin."); }
  return topic;
}
function formatTime(value) {
  const elapsed = Math.max(0, Date.now() - new Date(value).getTime());
  if (elapsed < 60_000) return "just now";
  if (elapsed < 3_600_000) return `${Math.floor(elapsed / 60_000)}m ago`;
  if (elapsed < 86_400_000) return `${Math.floor(elapsed / 3_600_000)}h ago`;
  if (elapsed < 604_800_000) return `${Math.floor(elapsed / 86_400_000)}d ago`;
  return new Date(value).toLocaleDateString();
}
function languageLabel(code) { const found = LANGUAGES.find(([value]) => value === code); return found ? found[1] : code; }

function renderExplanation(data, topic, language, row = null) {
  currentTopic = topic;
  currentExplanation = data.explanation;
  currentLanguage = language;
  currentHistoryId = row?.id || null;
  currentBookmarked = Boolean(row?.is_bookmarked);
  topicInput.value = topic;
  answerText.textContent = data.explanation;
  setAudio(data.audio_base64, { autoplay: true });
  document.querySelector("#result-language").textContent = LANGUAGES.find(([code]) => code === language)?.slice(1).join(" · ") || language;
  document.querySelector("#result-title").textContent = topic;
  document.querySelector("#saved-badge").hidden = !row;
  document.querySelector("#bookmark-btn").textContent = currentBookmarked ? "Bookmarked" : "Bookmark";
  document.querySelector("#save-btn").textContent = row ? "Saved to history" : "Save to history";
  quizArea.hidden = true;
  quizArea.replaceChildren();
  result.hidden = false;
  document.querySelector("#learn-view").hidden = false;
  document.querySelector("#explore-view").hidden = true;
  document.querySelector("#quiz-view").hidden = true;
  document.querySelector("#books-view").hidden = true;
  document.querySelector("#result").scrollIntoView({ behavior: "smooth", block: "nearest" });
}
function setAudio(audioBase64, { autoplay = false } = {}) {
  const unavailable = document.querySelector("#audio-unavailable");
  const download = document.querySelector("#download-audio");
  const audioCard = document.querySelector("#answer-audio-card");
  if (audioBase64) {
    const source = `data:audio/wav;base64,${audioBase64}`;
    answerAudio.pause();
    answerAudio.src = source;
    answerAudio.hidden = false;
    download.href = source;
    download.hidden = false;
    audioCard.hidden = false;
    unavailable.hidden = true;
    if (autoplay) {
      answerAudio.play().catch(() => showToast("Audio is ready. Tap play to hear it."));
    }
  } else {
    answerAudio.removeAttribute("src");
    answerAudio.load();
    answerAudio.hidden = true;
    download.removeAttribute("href");
    download.hidden = true;
    audioCard.hidden = true;
    unavailable.hidden = false;
  }
}
topicInput.addEventListener("input", () => { document.querySelector("#char-count").textContent = `${topicInput.value.length} / 300`; });
languageInput.addEventListener("change", () => { headerLanguage.value = languageInput.value; writeStoredValue("vidyavaani-language", languageInput.value); });
headerLanguage.addEventListener("change", () => { languageInput.value = headerLanguage.value; languageInput.dispatchEvent(new Event("change")); });
document.querySelectorAll('input[name="assistant-mode"]').forEach((input) => {
  input.addEventListener("change", (event) => {
    if (!event.currentTarget.checked) return;
    assistantMode = event.currentTarget.value;
    writeStoredValue("vidyavaani-assistant-mode", assistantMode);
  });
});
document.querySelectorAll(".suggestion-chip").forEach((button) => button.addEventListener("click", () => {
  topicInput.value = button.dataset.topic || "";
  topicInput.dispatchEvent(new Event("input"));
  topicInput.focus();
}));

document.querySelector("#explain-btn").addEventListener("click", async (event) => {
  setStatus("");
  let stopLoading;
  try {
    const topic = getTopic();
    const language = languageInput.value;
    stopLoading = startExplanationLoading(event.currentTarget);
    const data = await requestJson("/explain", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ topic, language, simpler: false, mode: assistantMode }) });
    renderExplanation(data, topic, language);
    persistHistory(false, false);
  } catch (error) { showError(error); }
  finally { if (stopLoading) stopLoading(); }
});
document.querySelector("#simpler-btn").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  let stopLoading;
  try {
    stopLoading = startExplanationLoading(button, true);
    const data = await requestJson("/explain", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ topic: currentTopic, language: currentLanguage, simpler: true, mode: assistantMode }) });
    currentExplanation = data.explanation;
    answerText.textContent = data.explanation;
    setAudio(data.audio_base64, { autoplay: true });
    persistHistory(currentBookmarked, Boolean(currentHistoryId));
  } catch (error) { showError(error); }
  finally { if (stopLoading) stopLoading(); }
});

function renderQuiz(questions) {
  quizArea.replaceChildren();
  const heading = document.createElement("h3"); heading.textContent = "Check what you remember"; quizArea.append(heading);
  const form = document.createElement("form");
  questions.forEach((question, index) => {
    const fieldset = document.createElement("fieldset"); fieldset.className = "quiz-question";
    const legend = document.createElement("legend"); legend.textContent = `${index + 1}. ${question.question}`; fieldset.append(legend);
    question.options.forEach((option, choice) => {
      const label = document.createElement("label"); const input = document.createElement("input");
      input.type = "radio"; input.name = `question-${index}`; input.value = String(choice); input.required = true;
      label.append(input, document.createTextNode(option)); fieldset.append(label);
    });
    form.append(fieldset);
  });
  const submit = document.createElement("button"); submit.className = "button button-primary"; submit.type = "submit"; submit.textContent = "Check answers";
  const score = document.createElement("p"); score.className = "score"; score.setAttribute("role", "status"); form.append(submit, score);
  form.addEventListener("submit", (event) => {
    event.preventDefault(); let correct = 0;
    questions.forEach((question, index) => {
      const selected = form.querySelector(`input[name="question-${index}"]:checked`);
      const fieldset = form.querySelectorAll(".quiz-question")[index];
      fieldset.querySelectorAll("label").forEach((label, choice) => {
        label.classList.remove("correct-answer", "wrong-answer");
        if (choice === question.answer_index) label.classList.add("correct-answer");
        if (selected && choice === Number(selected.value) && choice !== question.answer_index) label.classList.add("wrong-answer");
      });
      if (selected && Number(selected.value) === question.answer_index) correct += 1;
    });
    score.textContent = `Your score: ${correct} / ${questions.length}`;
    submit.disabled = true;
  });
  quizArea.append(form); quizArea.hidden = false;
}
function showLoadingSkeleton(target, kind, count) {
  const stack = document.createElement("div");
  stack.className = `loading-stack loading-stack-${kind}`;
  stack.setAttribute("aria-hidden", "true");
  for (let index = 0; index < count; index += 1) {
    const card = document.createElement("div");
    card.className = "loading-card";
    card.innerHTML = '<span class="skeleton-block skeleton-eyebrow"></span><span class="skeleton-block skeleton-title"></span><span class="skeleton-block skeleton-copy"></span><span class="skeleton-block skeleton-copy short"></span>';
    stack.append(card);
  }
  target.replaceChildren(stack);
}
async function createQuiz() {
  document.querySelector('[data-view="learn"]').click();
  if (!currentExplanation) {
    setStatus("Ask for an explanation first, then your quiz will be based on it.", "error");
    document.querySelector('[data-view="learn"]').click();
    document.querySelector("#topic").focus();
    return;
  }
  document.querySelector("#learn-view").hidden = false;
  document.querySelector("#explore-view").hidden = true;
  document.querySelector("#quiz-view").hidden = true;
  document.querySelector("#books-view").hidden = true;
  const button = document.querySelector("#quiz-btn");
  quizArea.hidden = false;
  showLoadingSkeleton(quizArea, "quiz", 3);
  try {
    busy(button, true, "Writing your quiz…");
    const data = await requestJson("/quiz", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ topic: currentTopic, explanation: currentExplanation, language: currentLanguage }) });
    renderQuiz(data.questions);
    quizArea.scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (error) { showError(error); }
  finally {
    if (quizArea.querySelector(".loading-stack")) { quizArea.replaceChildren(); quizArea.hidden = true; }
    busy(button, false);
  }
}
document.querySelector("#quiz-btn").addEventListener("click", createQuiz);
document.querySelector("#quiz-from-tab").addEventListener("click", createQuiz);

let activeBook = null;
let activeReaderSection = "summary";
const bookResults = document.querySelector("#book-results");
const bookReader = document.querySelector("#book-reader");
const readerContent = document.querySelector("#reader-content");

function renderReaderText(text) {
  const prose = document.createElement("div");
  prose.className = "reader-prose";
  prose.style.setProperty("--reader-font-size", `${readerFontSize}px`);
  let paragraphLines = [];
  let list = null;
  const flushParagraph = () => {
    if (!paragraphLines.length) return;
    const paragraph = document.createElement("p");
    paragraph.textContent = paragraphLines.join(" ");
    prose.append(paragraph);
    paragraphLines = [];
  };
  const flushList = () => { list = null; };

  for (const rawLine of String(text).split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) { flushParagraph(); flushList(); continue; }
    const heading = line.match(/^#{1,3}\s+(.+)$/);
    if (heading) {
      flushParagraph(); flushList();
      const headingElement = document.createElement("h4");
      headingElement.textContent = heading[1].replace(/\*\*/g, "");
      prose.append(headingElement);
      continue;
    }
    const bullet = line.match(/^(?:[-*•]|\d+[.)])\s+(.+)$/);
    if (bullet) {
      flushParagraph();
      if (!list) { list = document.createElement("ul"); prose.append(list); }
      const item = document.createElement("li");
      item.textContent = bullet[1].replace(/\*\*/g, "");
      list.append(item);
      continue;
    }
    flushList();
    paragraphLines.push(line.replace(/\*\*/g, ""));
  }
  flushParagraph();
  readerContent.replaceChildren(prose);
}

function makeBookCard(book) {
  const card = document.createElement("article");
  card.className = "book-card";
  const top = document.createElement("div"); top.className = "book-card-top";
  const titleWrap = document.createElement("div");
  const title = document.createElement("h3"); title.textContent = book.title;
  const author = document.createElement("p"); author.className = "book-author"; author.textContent = `by ${book.author}`;
  titleWrap.append(title, author);
  const level = document.createElement("span"); level.className = "book-level"; level.textContent = book.level;
  top.append(titleWrap, level);
  const why = document.createElement("p"); why.className = "book-why"; why.textContent = book.why_read;
  const read = document.createElement("button"); read.type = "button"; read.className = "button button-primary"; read.textContent = "Read summary";
  read.addEventListener("click", () => openBook(book));
  card.append(top, why, read);
  return card;
}

async function findBooks(topic) {
  const cleanTopic = topic.trim();
  const status = document.querySelector("#books-status");
  if (!cleanTopic) {
    status.textContent = "Enter a topic to find books.";
    status.classList.add("error-text");
    document.querySelector("#books-topic").focus();
    return;
  }
  const button = document.querySelector("#book-search-btn");
  status.classList.remove("error-text");
  status.textContent = "";
  bookReader.hidden = true;
  showLoadingSkeleton(bookResults, "books", 3);
  bookResults.hidden = false;
  busy(button, true, "Finding books…");
  try {
    const data = await requestJson("/books/recommend", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ topic: cleanTopic, language: languageInput.value }),
    });
    if (!Array.isArray(data.books) || data.books.length !== 3) throw new Error("The book list was incomplete. Please try again.");
    bookResults.replaceChildren(...data.books.map(makeBookCard));
    bookResults.hidden = false;
    status.textContent = `Three reading ideas for “${cleanTopic}”.`;
  } catch (error) {
    bookResults.replaceChildren();
    bookResults.hidden = true;
    status.textContent = error.message || "We couldn’t find book suggestions right now.";
    status.classList.add("error-text");
  } finally { busy(button, false); }
}

document.querySelector("#book-search-form").addEventListener("submit", (event) => {
  event.preventDefault();
  void findBooks(document.querySelector("#books-topic").value);
});

async function loadBookSection(section) {
  if (!activeBook) return;
  activeReaderSection = section;
  document.querySelectorAll(".reader-tab").forEach((tab) => {
    const selected = tab.dataset.section === section;
    tab.classList.toggle("active", selected);
    tab.setAttribute("aria-selected", String(selected));
  });
  const loading = document.querySelector("#reader-loading");
  const status = document.querySelector("#reader-status");
  const audio = document.querySelector("#reader-audio");
  const audioWrap = document.querySelector("#reader-audio-wrap");
  const unavailable = document.querySelector("#reader-audio-unavailable");
  status.classList.remove("error-text");
  status.textContent = "Preparing this section…";
  status.classList.add("sr-only");
  loading.hidden = false;
  readerContent.setAttribute("aria-busy", "true");
  audioWrap.hidden = true;
  unavailable.hidden = true;
  audio.removeAttribute("src"); audio.load();
  try {
    const data = await requestJson("/books/read", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: activeBook.title, author: activeBook.author, language: languageInput.value, section }),
    });
    renderReaderText(data.content);
    if (data.audio_base64) {
      const source = `data:audio/wav;base64,${data.audio_base64}`;
      audio.src = source;
      document.querySelector("#reader-download").href = source;
      document.querySelector("#reader-audio-label").textContent = `Listen to ${section === "key_takeaways" ? "Key Takeaways" : section === "chapter_guide" ? "Chapter Guide" : "Summary"}`;
      audioWrap.hidden = false;
    } else {
      unavailable.hidden = false;
    }
    status.textContent = "";
    status.classList.remove("sr-only");
  } catch (error) {
    status.textContent = error.message || "This section couldn’t be loaded. Please try again.";
    status.classList.remove("sr-only");
    status.classList.add("error-text");
  } finally {
    loading.hidden = true;
    readerContent.removeAttribute("aria-busy");
  }
}

function openBook(book) {
  activeBook = book;
  document.querySelector("#reader-title").textContent = book.title;
  document.querySelector("#reader-author").textContent = `by ${book.author}`;
  bookReader.hidden = false;
  void loadBookSection("summary");
  bookReader.scrollIntoView({ behavior: "smooth", block: "start" });
}

document.querySelectorAll(".reader-tab").forEach((tab) => tab.addEventListener("click", () => void loadBookSection(tab.dataset.section)));
document.querySelector("#reader-smaller").addEventListener("click", () => {
  readerFontSize = Math.max(14, readerFontSize - 1);
  writeStoredValue(READER_FONT_SIZE_KEY, readerFontSize);
  readerContent.querySelector(".reader-prose")?.style.setProperty("--reader-font-size", `${readerFontSize}px`);
});
document.querySelector("#reader-larger").addEventListener("click", () => {
  readerFontSize = Math.min(25, readerFontSize + 1);
  writeStoredValue(READER_FONT_SIZE_KEY, readerFontSize);
  readerContent.querySelector(".reader-prose")?.style.setProperty("--reader-font-size", `${readerFontSize}px`);
});
document.querySelector("#books-from-explanation").addEventListener("click", () => {
  document.querySelector("#books-topic").value = currentTopic;
  document.querySelector('[data-view="books"]').click();
  document.querySelector("#books-topic").focus();
});

async function transcribeRecording(blob) {
  const form = new FormData();
  const extension = blob.type.includes("ogg") ? "ogg" : blob.type.includes("mp4") ? "m4a" : "webm";
  form.append("audio", blob, `question.${extension}`); form.append("language", languageInput.value);
  const data = await requestJson("/transcribe", { method: "POST", body: form });
  topicInput.value = data.transcript; topicInput.dispatchEvent(new Event("input")); topicInput.focus();
}
document.querySelector("#record-btn").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  if (recorder?.state === "recording") { recorder.stop(); return; }
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) { showError(new Error("Voice recording is not available in this browser. Please type your question.")); return; }
  try {
    recordingStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const mimeType = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"].find((type) => MediaRecorder.isTypeSupported(type));
    recorder = mimeType ? new MediaRecorder(recordingStream, { mimeType }) : new MediaRecorder(recordingStream);
    const chunks = [];
    recorder.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    recorder.onstop = async () => {
      clearTimeout(recordingTimer); recordingStream?.getTracks().forEach((track) => track.stop());
      button.textContent = "Microphone · Speak"; button.setAttribute("aria-pressed", "false"); button.disabled = true;
      document.querySelector("#record-status").textContent = "Transcribing your question…";
      try { await transcribeRecording(new Blob(chunks, { type: recorder.mimeType || "audio/webm" })); document.querySelector("#record-status").textContent = "Your question is in the box. Select Explain when ready."; }
      catch (error) { showError(error); document.querySelector("#record-status").textContent = ""; }
      finally { button.disabled = false; }
    };
    recorder.start(); button.textContent = "Stop recording"; button.setAttribute("aria-pressed", "true");
    document.querySelector("#record-status").textContent = "Recording… the recording ends after 25 seconds.";
    recordingTimer = setTimeout(() => { if (recorder?.state === "recording") recorder.stop(); }, 25_000);
  } catch { recordingStream?.getTracks().forEach((track) => track.stop()); showError(new Error("Microphone access was unavailable. Check browser permission or type your question instead.")); }
});

document.querySelectorAll(".nav-link").forEach((button) => button.addEventListener("click", () => {
  const view = button.dataset.view;
  document.querySelectorAll(".nav-link").forEach((item) => item.classList.toggle("active", item === button));
  document.querySelector("#learn-view").hidden = false;
  document.querySelector("#input-card").hidden = view !== "learn";
  document.querySelector("#result").hidden = view !== "learn";
  document.querySelector("#explore-view").hidden = view !== "explore";
  document.querySelector("#quiz-view").hidden = view !== "quiz";
  document.querySelector("#books-view").hidden = view !== "books";
  document.querySelector("#sidebar").classList.toggle("mobile-open", view === "history");
  if (view === "history") { document.querySelector("#sidebar").classList.remove("collapsed"); }
  if (view === "learn") document.querySelector("#sidebar").classList.remove("mobile-open");
}));
document.querySelectorAll(".explore-topic").forEach((button) => button.addEventListener("click", () => {
  topicInput.value = button.dataset.topic; topicInput.dispatchEvent(new Event("input"));
  document.querySelector('[data-view="learn"]').click(); topicInput.focus();
}));
document.querySelector("#sidebar-toggle").addEventListener("click", () => document.querySelector("#sidebar").classList.toggle("collapsed"));

function persistHistory(bookmarked = currentBookmarked, updateExisting = false) {
  if (!currentTopic || !currentExplanation) return false;
  const existing = updateExisting && currentHistoryId ? historyRows.find((row) => row.id === currentHistoryId) : null;
  const row = {
    id: existing?.id || globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`,
    topic: currentTopic,
    language: currentLanguage,
    explanation: currentExplanation,
    is_bookmarked: Boolean(bookmarked),
    created_at: existing?.created_at || new Date().toISOString(),
  };
  historyRows = [row, ...historyRows.filter((item) => item.id !== row.id)].slice(0, 100);
  currentHistoryId = row.id;
  currentBookmarked = row.is_bookmarked;
  const stored = writeStoredJSON(HISTORY_STORAGE_KEY, historyRows);
  document.querySelector("#saved-badge").hidden = false;
  document.querySelector("#save-btn").textContent = "Saved to history";
  document.querySelector("#bookmark-btn").textContent = currentBookmarked ? "Bookmarked" : "Bookmark";
  renderHistory();
  if (!stored) showToast("Browser storage is unavailable. This topic will remain until you close the page.");
  return true;
}
document.querySelector("#save-btn").addEventListener("click", async () => {
  try { if (await persistHistory(currentBookmarked, Boolean(currentHistoryId))) showToast("Saved to your learning history."); }
  catch (error) { showError(error); }
});
document.querySelector("#bookmark-btn").addEventListener("click", async () => {
  try {
    const nextValue = !currentBookmarked;
    if (persistHistory(nextValue, Boolean(currentHistoryId))) showToast(nextValue ? "Added to saved topics." : "Removed from saved topics.");
  } catch (error) { showError(error); }
});
document.querySelector("#share-btn").addEventListener("click", async () => {
  try {
    const url = new URL(window.location.href); url.searchParams.set("topic", currentTopic); url.searchParams.set("language", currentLanguage);
    await navigator.clipboard.writeText(`${currentTopic}\n\n${currentExplanation}\n\n${url.toString()}`);
    showToast("Topic and explanation copied.");
  } catch { showToast("Sharing is unavailable in this browser. You can select and copy the explanation."); }
});
document.querySelector("#result-copy-btn").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(currentExplanation);
    showToast("Explanation copied.");
  } catch { showToast("Copy is unavailable in this browser. Select the explanation to copy it."); }
});
document.querySelector("#history-search").addEventListener("input", renderHistory);
document.querySelector("#clear-history").addEventListener("click", async () => {
  if (!confirm("Clear your learning history? Bookmarked topics will remain saved.")) return;
  historyRows = historyRows.filter((row) => row.is_bookmarked);
  if (currentHistoryId && !historyRows.some((row) => row.id === currentHistoryId)) {
    currentHistoryId = null;
    currentBookmarked = false;
    document.querySelector("#saved-badge").hidden = true;
    document.querySelector("#save-btn").textContent = "Save to history";
    document.querySelector("#bookmark-btn").textContent = "Bookmark";
  }
  writeStoredJSON(HISTORY_STORAGE_KEY, historyRows);
  renderHistory();
  showToast("History cleared. Bookmarks kept.");
});

function renderHistory() {
  const filter = document.querySelector("#history-search").value.trim().toLocaleLowerCase();
  const all = historyRows.filter((row) => `${row.topic} ${languageLabel(row.language)}`.toLocaleLowerCase().includes(filter));
  const renderList = (target, rows, emptyText) => {
    target.replaceChildren();
    if (!rows.length) { const empty = document.createElement("p"); empty.className = "empty-note"; empty.textContent = emptyText; target.append(empty); return; }
    rows.slice(0, 25).forEach((row) => {
      const button = document.createElement("button"); button.type = "button"; button.className = "history-item";
      const title = document.createElement("strong"); title.textContent = row.topic;
      const meta = document.createElement("small"); meta.textContent = `${languageLabel(row.language)} · ${formatTime(row.created_at)}`;
      button.append(title, meta); button.addEventListener("click", () => {
        renderExplanation({ explanation: row.explanation, audio_base64: null }, row.topic, row.language, row);
        languageInput.value = row.language; languageInput.dispatchEvent(new Event("change"));
        document.querySelector('[data-view="learn"]').click();
        document.querySelector("#sidebar").classList.remove("mobile-open");
      });
      target.append(button);
    });
  };
  renderList(document.querySelector("#history-list"), all, "No matching learning history yet.");
  renderList(document.querySelector("#saved-list"), all.filter((row) => row.is_bookmarked), "Bookmark a topic to keep it close.");
}
function loadHistory() { renderHistory(); }

document.querySelector("#theme-toggle").addEventListener("click", () => {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  applyTheme(next);
});

const shareTopic = new URLSearchParams(window.location.search).get("topic");
const shareLanguage = new URLSearchParams(window.location.search).get("language");
if (shareTopic) { topicInput.value = shareTopic.slice(0, 300); topicInput.dispatchEvent(new Event("input")); }
if (LANGUAGES.some(([code]) => code === shareLanguage)) { languageInput.value = shareLanguage; languageInput.dispatchEvent(new Event("change")); }
loadHistory();
