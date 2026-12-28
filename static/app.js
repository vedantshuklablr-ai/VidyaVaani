const LANGUAGES = [
  ["en-IN", "English", "English"], ["as-IN", "Assamese", "অসমীয়া"],
  ["bn-IN", "Bengali", "বাংলা"], ["brx-IN", "Bodo", "बड़ो"],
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
const authDialog = document.querySelector("#auth-dialog");
const profileDialog = document.querySelector("#profile-dialog");
const quizArea = document.querySelector("#quiz-area");
let supabaseClient = null;
let currentUser = null;
let currentProfile = null;
let currentTopic = "";
let currentExplanation = "";
let currentLanguage = "en-IN";
let currentHistoryId = null;
let currentBookmarked = false;
let recorder = null;
let recordingStream = null;
let recordingTimer = null;
let authMode = "signin";
let toastTimer = null;
let historyRows = [];
let assistantMode = localStorage.getItem("vidyavaani-assistant-mode") === "standard" ? "standard" : "jarvis";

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
populateLanguages(document.querySelector("#profile-language"));
document.querySelectorAll('input[name="assistant-mode"]').forEach((input) => { input.checked = input.value === assistantMode; });
const savedLanguage = localStorage.getItem("vidyavaani-language") || "en-IN";
languageInput.value = savedLanguage;
headerLanguage.value = savedLanguage;
applyTheme(localStorage.getItem("vidyavaani-theme") || "light");

function applyTheme(theme) {
  const safeTheme = theme === "dark" ? "dark" : "light";
  document.documentElement.dataset.theme = safeTheme;
  document.querySelector("#theme-toggle").setAttribute("aria-label", `Switch to ${safeTheme === "dark" ? "light" : "dark"} mode`);
  document.querySelector("#profile-theme").value = safeTheme;
  localStorage.setItem("vidyavaani-theme", safeTheme);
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
  const lines = assistantMode === "jarvis"
    ? ["Analyzing your request...", "Accessing neural archives...", "Synthesizing audio briefing..."]
    : [simpler ? "Finding simpler words..." : "Preparing your explanation..."];
  let index = 0;
  busy(button, true, lines[index]);
  const timer = lines.length > 1 ? setInterval(() => {
    index = (index + 1) % lines.length;
    button.textContent = lines[index];
  }, 1600) : null;
  return () => { if (timer) clearInterval(timer); busy(button, false); };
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
  setAudio(data.audio_base64);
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
function setAudio(audioBase64) {
  const unavailable = document.querySelector("#audio-unavailable");
  const download = document.querySelector("#download-audio");
  if (audioBase64) {
    const source = `data:audio/wav;base64,${audioBase64}`;
    answerAudio.src = source;
    answerAudio.hidden = false;
    download.href = source;
    download.hidden = false;
    unavailable.hidden = true;
  } else {
    answerAudio.removeAttribute("src");
    answerAudio.load();
    answerAudio.hidden = true;
    download.removeAttribute("href");
    download.hidden = true;
    unavailable.hidden = false;
  }
}
function needsAuth() {
  if (currentUser && supabaseClient) return true;
  document.querySelector("#auth-message").textContent = "Sign in to sync history and save topics across devices.";
  document.querySelector("#auth-message").className = "modal-message";
  authDialog.showModal();
  return false;
}

topicInput.addEventListener("input", () => { document.querySelector("#char-count").textContent = `${topicInput.value.length} / 300`; });
languageInput.addEventListener("change", () => { headerLanguage.value = languageInput.value; localStorage.setItem("vidyavaani-language", languageInput.value); });
headerLanguage.addEventListener("change", () => { languageInput.value = headerLanguage.value; languageInput.dispatchEvent(new Event("change")); });
document.querySelectorAll('input[name="assistant-mode"]').forEach((input) => {
  input.addEventListener("change", (event) => {
    if (!event.currentTarget.checked) return;
    assistantMode = event.currentTarget.value;
    localStorage.setItem("vidyavaani-assistant-mode", assistantMode);
  });
});

document.querySelector("#explain-btn").addEventListener("click", async (event) => {
  setStatus("");
  let stopLoading;
  try {
    const topic = getTopic();
    const language = languageInput.value;
    stopLoading = startExplanationLoading(event.currentTarget);
    const data = await requestJson("/explain", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ topic, language, simpler: false, mode: assistantMode }) });
    renderExplanation(data, topic, language);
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
    setAudio(data.audio_base64);
    if (currentHistoryId) await persistHistory(currentBookmarked, true);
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
  try {
    busy(button, true, "Writing your quiz…");
    const data = await requestJson("/quiz", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ topic: currentTopic, explanation: currentExplanation, language: currentLanguage }) });
    renderQuiz(data.questions);
    quizArea.scrollIntoView({ behavior: "smooth", block: "start" });
  } catch (error) { showError(error); }
  finally { busy(button, false); }
}
document.querySelector("#quiz-btn").addEventListener("click", createQuiz);
document.querySelector("#quiz-from-tab").addEventListener("click", createQuiz);

let activeBook = null;
let readerFontSize = 18;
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
  status.textContent = "Looking for a few good starting points…";
  bookReader.hidden = true;
  bookResults.hidden = true;
  bookResults.replaceChildren();
  busy(button, true, "Finding books…");
  try {
    const data = await requestJson("/books/recommend", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ topic: cleanTopic, language: languageInput.value }),
    });
    if (!Array.isArray(data.books) || data.books.length !== 3) throw new Error("The book list was incomplete. Please try again.");
    bookResults.append(...data.books.map(makeBookCard));
    bookResults.hidden = false;
    status.textContent = `Three reading ideas for “${cleanTopic}”.`;
  } catch (error) {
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
  } catch (error) {
    status.textContent = error.message || "This section couldn’t be loaded. Please try again.";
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
  readerContent.querySelector(".reader-prose")?.style.setProperty("--reader-font-size", `${readerFontSize}px`);
});
document.querySelector("#reader-larger").addEventListener("click", () => {
  readerFontSize = Math.min(25, readerFontSize + 1);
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
  document.querySelectorAll(".nav-link").forEach((item) => item.classList.toggle("active", item === button));
  const view = button.dataset.view;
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

async function persistHistory(bookmarked, updateExisting = false) {
  if (!needsAuth()) return false;
  const entry = { user_id: currentUser.id, topic: currentTopic, language: currentLanguage, explanation: currentExplanation, is_bookmarked: bookmarked };
  let query;
  if (updateExisting && currentHistoryId) query = await supabaseClient.from("learning_history").update(entry).eq("id", currentHistoryId).eq("user_id", currentUser.id).select().single();
  else query = await supabaseClient.from("learning_history").insert(entry).select().single();
  if (query.error) throw new Error(`Could not sync this topic. ${query.error.message}`);
  currentHistoryId = query.data.id; currentBookmarked = Boolean(query.data.is_bookmarked);
  document.querySelector("#saved-badge").hidden = false;
  document.querySelector("#save-btn").textContent = "Saved to history";
  document.querySelector("#bookmark-btn").textContent = currentBookmarked ? "Bookmarked" : "Bookmark";
  await loadHistory();
  return true;
}
document.querySelector("#save-btn").addEventListener("click", async () => {
  try { if (await persistHistory(currentBookmarked, Boolean(currentHistoryId))) showToast("Saved to your learning history."); }
  catch (error) { showError(error); }
});
document.querySelector("#bookmark-btn").addEventListener("click", async () => {
  try {
    if (!needsAuth()) return;
    const nextValue = !currentBookmarked;
    if (currentHistoryId) await persistHistory(nextValue, true);
    else await persistHistory(nextValue, false);
    showToast(nextValue ? "Added to saved topics." : "Removed from saved topics.");
  } catch (error) { showError(error); }
});
document.querySelector("#share-btn").addEventListener("click", async () => {
  try {
    const url = new URL(window.location.href); url.searchParams.set("topic", currentTopic); url.searchParams.set("language", currentLanguage);
    await navigator.clipboard.writeText(`${currentTopic}\n\n${currentExplanation}\n\n${url.toString()}`);
    showToast("Topic and explanation copied.");
  } catch { showToast("Sharing is unavailable in this browser. You can select and copy the explanation."); }
});
document.querySelector("#history-search").addEventListener("input", renderHistory);
document.querySelector("#clear-history").addEventListener("click", async () => {
  if (!needsAuth()) return;
  if (!confirm("Clear your learning history? Bookmarked topics will remain saved.")) return;
  const { error } = await supabaseClient.from("learning_history").delete().eq("user_id", currentUser.id).eq("is_bookmarked", false);
  if (error) { showError(new Error("Could not clear history. Please try again.")); return; }
  await loadHistory(); showToast("History cleared. Bookmarks kept.");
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
        languageInput.value = row.language; headerLanguage.value = row.language;
        document.querySelector('[data-view="learn"]').click();
        document.querySelector("#sidebar").classList.remove("mobile-open");
      });
      target.append(button);
    });
  };
  renderList(document.querySelector("#history-list"), all, "No matching learning history yet.");
  renderList(document.querySelector("#saved-list"), all.filter((row) => row.is_bookmarked), "Bookmark a topic to keep it close.");
}
async function loadHistory() {
  if (!currentUser || !supabaseClient) return;
  const { data, error } = await supabaseClient.from("learning_history").select("id,user_id,topic,language,explanation,is_bookmarked,created_at").eq("user_id", currentUser.id).order("created_at", { ascending: false }).limit(100);
  if (error) { showToast("Could not load your synced history. Check that the Supabase schema has been run."); return; }
  historyRows = data || []; renderHistory();
}

function initials(name, email) {
  const value = name?.trim() || email || "Learner";
  return value.split(/[\s@._-]+/).filter(Boolean).slice(0, 2).map((piece) => piece[0].toUpperCase()).join("");
}
function renderUser() {
  const area = document.querySelector("#user-area"); area.replaceChildren();
  if (!currentUser) {
    const button = document.createElement("button"); button.id = "auth-open"; button.className = "button button-small"; button.type = "button"; button.textContent = "Sign in";
    button.addEventListener("click", () => authDialog.showModal()); area.append(button);
    document.querySelector("#welcome-line").textContent = "YOUR LEARNING SPACE";
    document.querySelector("#sync-label").textContent = "Sign in to sync your learning";
    return;
  }
  const wrapper = document.createElement("div"); wrapper.className = "user-actions";
  const button = document.createElement("button"); button.className = "user-menu-button"; button.type = "button"; button.setAttribute("aria-haspopup", "true"); button.setAttribute("aria-expanded", "false");
  const avatar = document.createElement("span"); avatar.className = "avatar"; avatar.textContent = initials(currentProfile?.full_name, currentUser.email);
  const meta = document.createElement("span"); meta.className = "user-meta";
  const name = document.createElement("strong"); name.textContent = currentProfile?.full_name || currentUser.email;
  const sub = document.createElement("small"); sub.textContent = "Your learning space"; meta.append(name, sub); button.append(avatar, meta);
  const menu = document.createElement("div"); menu.className = "user-menu"; menu.hidden = true;
  const profile = document.createElement("button"); profile.type = "button"; profile.textContent = "Profile & settings";
  const logout = document.createElement("button"); logout.type = "button"; logout.textContent = "Sign out";
  profile.addEventListener("click", () => { menu.hidden = true; openProfile(); });
  logout.addEventListener("click", async () => { await supabaseClient.auth.signOut(); menu.hidden = true; });
  menu.append(profile, logout); button.addEventListener("click", () => { menu.hidden = !menu.hidden; button.setAttribute("aria-expanded", String(!menu.hidden)); });
  wrapper.append(button, menu); area.append(wrapper);
  const displayName = currentProfile?.full_name?.trim();
  document.querySelector("#welcome-line").textContent = `WELCOME BACK, ${(displayName || currentUser.email.split("@")[0]).toUpperCase()} · YOUR LEARNING SPACE`;
  document.querySelector("#sync-label").textContent = "Synced to your Supabase account";
}

async function syncProfile() {
  if (!currentUser || !supabaseClient) return;
  const { data, error } = await supabaseClient.from("profiles").select("id,full_name,preferred_language,theme,updated_at").eq("id", currentUser.id).maybeSingle();
  if (error) { showToast("Profile settings are unavailable. Check the Supabase schema and RLS policies."); return; }
  currentProfile = data || { id: currentUser.id, full_name: currentUser.user_metadata?.full_name || "", preferred_language: "en-IN", theme: localStorage.getItem("vidyavaani-theme") || "light" };
  if (!data) {
    const created = await supabaseClient.from("profiles").upsert(currentProfile, { onConflict: "id" });
    if (created.error) showToast("Your account is ready, but profile defaults could not be stored yet.");
  }
  document.querySelector("#profile-name").value = currentProfile.full_name || "";
  document.querySelector("#profile-language").value = currentProfile.preferred_language || "en-IN";
  applyTheme(currentProfile.theme || localStorage.getItem("vidyavaani-theme") || "light");
  languageInput.value = currentProfile.preferred_language || "en-IN";
  headerLanguage.value = languageInput.value;
  renderUser();
  await loadHistory();
}
async function initSupabase() {
  try {
    const config = await requestJson("/config");
    const supabaseUrl = String(config.supabase_url || "").trim();
    const supabaseAnonKey = String(config.supabase_anon_key || "").trim();
    if (!supabaseUrl || !supabaseAnonKey || !window.supabase?.createClient) {
      document.querySelector("#sync-label").textContent = "Guest mode · Supabase not configured";
      return;
    }
    supabaseClient = window.supabase.createClient(supabaseUrl, supabaseAnonKey);
    const { data: { session } } = await supabaseClient.auth.getSession();
    currentUser = session?.user || null;
    renderUser();
    if (currentUser) await syncProfile();
    supabaseClient.auth.onAuthStateChange((_event, sessionUpdate) => {
      currentUser = sessionUpdate?.user || null;
      if (!currentUser) { currentProfile = null; historyRows = []; renderHistory(); renderUser(); }
      else { void syncProfile(); }
    });
  } catch {
    document.querySelector("#sync-label").textContent = "Guest mode · account sync unavailable";
  }
}
document.querySelector("#auth-open").addEventListener("click", () => authDialog.showModal());
function setAuthMode(mode) {
  authMode = mode;
  const signup = mode === "signup";
  document.querySelector("#signin-tab").classList.toggle("active", !signup);
  document.querySelector("#signup-tab").classList.toggle("active", signup);
  document.querySelector("#signin-tab").setAttribute("aria-selected", String(!signup));
  document.querySelector("#signup-tab").setAttribute("aria-selected", String(signup));
  document.querySelector("#auth-name-wrap").hidden = !signup;
  document.querySelector("#auth-name").required = signup;
  document.querySelector("#auth-password").autocomplete = signup ? "new-password" : "current-password";
  document.querySelector("#auth-submit").textContent = signup ? "Create account" : "Sign in";
  document.querySelector("#auth-message").textContent = "";
}
document.querySelector("#signin-tab").addEventListener("click", () => setAuthMode("signin"));
document.querySelector("#signup-tab").addEventListener("click", () => setAuthMode("signup"));
document.querySelector("#auth-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!supabaseClient) { document.querySelector("#auth-message").textContent = "Account sync is not configured yet. You can still learn as a guest."; return; }
  const email = document.querySelector("#auth-email").value.trim();
  const password = document.querySelector("#auth-password").value;
  const message = document.querySelector("#auth-message");
  const button = document.querySelector("#auth-submit");
  busy(button, true, authMode === "signup" ? "Creating account…" : "Signing in…");
  try {
    if (authMode === "signup") {
      const fullName = document.querySelector("#auth-name").value.trim();
      const { data, error } = await supabaseClient.auth.signUp({ email, password, options: { data: { full_name: fullName }, emailRedirectTo: window.location.origin } });
      if (error) throw error;
      if (!data.session) { message.textContent = "Account created. Check your email to confirm, then sign in."; return; }
      authDialog.close(); showToast("Your account is ready.");
    } else {
      const { error } = await supabaseClient.auth.signInWithPassword({ email, password });
      if (error) throw error;
      authDialog.close(); showToast("Welcome back.");
    }
  } catch (error) { message.textContent = error.message || "Authentication failed. Please try again."; message.classList.add("error-text"); }
  finally { busy(button, false); }
});

function openProfile() {
  if (!needsAuth()) return;
  document.querySelector("#profile-name").value = currentProfile?.full_name || "";
  document.querySelector("#profile-language").value = currentProfile?.preferred_language || languageInput.value;
  document.querySelector("#profile-theme").value = document.documentElement.dataset.theme;
  document.querySelector("#profile-message").textContent = "";
  profileDialog.showModal();
}
document.querySelector("#profile-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!needsAuth()) return;
  const fullName = document.querySelector("#profile-name").value.trim();
  const preferredLanguage = document.querySelector("#profile-language").value;
  const theme = document.querySelector("#profile-theme").value;
  const profile = { id: currentUser.id, full_name: fullName, preferred_language: preferredLanguage, theme, updated_at: new Date().toISOString() };
  const { error } = await supabaseClient.from("profiles").upsert(profile, { onConflict: "id" });
  if (error) { document.querySelector("#profile-message").textContent = "Could not save preferences. Check Supabase setup and try again."; return; }
  currentProfile = profile; applyTheme(theme); languageInput.value = preferredLanguage; headerLanguage.value = preferredLanguage;
  renderUser(); profileDialog.close(); showToast("Your preferences are saved.");
});
document.querySelector("#theme-toggle").addEventListener("click", async () => {
  const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
  applyTheme(next);
  if (currentUser && supabaseClient) {
    currentProfile = { ...(currentProfile || {}), id: currentUser.id, theme: next, updated_at: new Date().toISOString() };
    const { error } = await supabaseClient.from("profiles").upsert(currentProfile, { onConflict: "id" });
    if (error) showToast("Theme changed here. It could not sync to your profile yet.");
  }
});

const shareTopic = new URLSearchParams(window.location.search).get("topic");
const shareLanguage = new URLSearchParams(window.location.search).get("language");
if (shareTopic) { topicInput.value = shareTopic.slice(0, 300); topicInput.dispatchEvent(new Event("input")); }
if (LANGUAGES.some(([code]) => code === shareLanguage)) { languageInput.value = shareLanguage; headerLanguage.value = shareLanguage; }
initSupabase();
