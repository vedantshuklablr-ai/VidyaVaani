const topicInput = document.querySelector("#topic");
const languageInput = document.querySelector("#language");
const explainButton = document.querySelector("#explain-btn");
const recordButton = document.querySelector("#record-btn");
const recordStatus = document.querySelector("#record-status");
const globalStatus = document.querySelector("#global-status");
const result = document.querySelector("#result");
const answerText = document.querySelector("#answer-text");
const answerAudio = document.querySelector("#answer-audio");
const quizArea = document.querySelector("#quiz-area");
let currentTopic = "";
let currentExplanation = "";
let currentLanguage = "en-IN";
let recorder = null;
let recordingStream = null;
let recordingTimer = null;

topicInput.addEventListener("input", () => {
  document.querySelector("#char-count").textContent = `${topicInput.value.length} / 300`;
});

function busy(button, isBusy, busyText) {
  if (isBusy) {
    button.dataset.originalText = button.textContent;
    button.textContent = busyText;
    button.disabled = true;
  } else {
    button.textContent = button.dataset.originalText || button.textContent;
    button.disabled = false;
  }
}

function showError(error) {
  globalStatus.textContent = error.message || "Something went wrong. Please try again.";
  globalStatus.classList.add("error-text");
}

async function requestJson(url, options) {
  const response = await fetch(url, options);
  let data = {};
  try { data = await response.json(); } catch { /* Friendly fallback below. */ }
  if (!response.ok) throw new Error(data.detail || "Something went wrong. Please try again.");
  return data;
}

function getTopic() {
  const topic = topicInput.value.trim();
  if (!topic) {
    topicInput.focus();
    throw new Error("Add a topic or speak a question to begin.");
  }
  return topic;
}

function renderExplanation(data, topic, language) {
  currentTopic = topic;
  currentExplanation = data.explanation;
  currentLanguage = language;
  answerText.textContent = data.explanation;
  setAudio(data.audio_base64);
  document.querySelector("#result-language").textContent = languageInput.selectedOptions[0].textContent;
  document.querySelector("#result-title").textContent = topic;
  quizArea.hidden = true;
  quizArea.replaceChildren();
  result.hidden = false;
}

function setAudio(audioBase64) {
  const unavailable = document.querySelector("#audio-unavailable");
  if (audioBase64) {
    answerAudio.src = `data:audio/wav;base64,${audioBase64}`;
    answerAudio.hidden = false;
    unavailable.hidden = true;
  } else {
    answerAudio.removeAttribute("src");
    answerAudio.load();
    answerAudio.hidden = true;
    unavailable.hidden = false;
  }
}

explainButton.addEventListener("click", async () => {
  globalStatus.textContent = "";
  globalStatus.classList.remove("error-text");
  try {
    const topic = getTopic();
    const language = languageInput.value;
    busy(explainButton, true, "Preparing your explanation…");
    const data = await requestJson("/explain", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ topic, language, simpler: false }),
    });
    renderExplanation(data, topic, language);
  } catch (error) { showError(error); }
  finally { busy(explainButton, false); }
});

document.querySelector("#simpler-btn").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  globalStatus.textContent = "";
  try {
    busy(button, true, "Simplifying…");
    const data = await requestJson("/explain", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ topic: currentTopic, language: currentLanguage, simpler: true }),
    });
    currentExplanation = data.explanation;
    answerText.textContent = data.explanation;
    setAudio(data.audio_base64);
  } catch (error) { showError(error); }
  finally { busy(button, false); }
});

function renderQuiz(questions) {
  quizArea.replaceChildren();
  const heading = document.createElement("h3");
  heading.textContent = "Check what you remember";
  quizArea.append(heading);
  const form = document.createElement("form");
  questions.forEach((question, index) => {
    const fieldset = document.createElement("fieldset");
    fieldset.className = "quiz-question";
    const legend = document.createElement("legend");
    legend.textContent = `${index + 1}. ${question.question}`;
    fieldset.append(legend);
    question.options.forEach((option, choice) => {
      const label = document.createElement("label");
      const input = document.createElement("input");
      input.type = "radio";
      input.name = `question-${index}`;
      input.value = String(choice);
      input.required = true;
      label.append(input, document.createTextNode(option));
      fieldset.append(label);
    });
    form.append(fieldset);
  });
  const submit = document.createElement("button");
  submit.className = "button button-primary";
  submit.type = "submit";
  submit.textContent = "Check Answers";
  const score = document.createElement("p");
  score.className = "score";
  score.setAttribute("role", "status");
  form.append(submit, score);
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    let correct = 0;
    questions.forEach((question, index) => {
      const selected = form.querySelector(`input[name="question-${index}"]:checked`);
      const fieldset = form.querySelectorAll(".quiz-question")[index];
      fieldset.querySelectorAll("label").forEach((label, choice) => {
        label.classList.remove("correct-answer", "wrong-answer");
        if (choice === question.answer_index) label.classList.add("correct-answer");
        if (selected && choice === Number(selected.value) && choice !== question.answer_index) label.classList.add("wrong-answer");
      });
      if (Number(selected.value) === question.answer_index) correct += 1;
    });
    score.textContent = `Your score: ${correct} / ${questions.length}`;
    submit.disabled = true;
  });
  quizArea.append(form);
  quizArea.hidden = false;
}

document.querySelector("#quiz-btn").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  globalStatus.textContent = "";
  try {
    busy(button, true, "Writing your quiz…");
    const data = await requestJson("/quiz", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ topic: currentTopic, explanation: currentExplanation, language: currentLanguage }),
    });
    renderQuiz(data.questions);
  } catch (error) { showError(error); }
  finally { busy(button, false); }
});

recordButton.addEventListener("click", async () => {
  globalStatus.textContent = "";
  if (recorder && recorder.state === "recording") { recorder.stop(); return; }
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
    showError(new Error("Voice recording is not available in this browser. Please type your question."));
    return;
  }
  try {
    recordingStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const supported = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"].find((type) => MediaRecorder.isTypeSupported(type));
    recorder = supported ? new MediaRecorder(recordingStream, { mimeType: supported }) : new MediaRecorder(recordingStream);
    const chunks = [];
    recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
    recorder.onstop = async () => {
      clearTimeout(recordingTimer);
      recordingStream?.getTracks().forEach((track) => track.stop());
      recordButton.textContent = "Microphone · Speak";
      recordButton.setAttribute("aria-pressed", "false");
      recordButton.disabled = true;
      recordStatus.textContent = "Transcribing your question…";
      try {
        const blob = new Blob(chunks, { type: recorder.mimeType || "audio/webm" });
        const extension = blob.type.includes("ogg") ? "ogg" : blob.type.includes("mp4") ? "m4a" : "webm";
        const form = new FormData();
        form.append("audio", blob, `question.${extension}`);
        form.append("language", languageInput.value);
        const data = await requestJson("/transcribe", { method: "POST", body: form });
        topicInput.value = data.transcript;
        topicInput.dispatchEvent(new Event("input"));
        topicInput.focus();
        recordStatus.textContent = "Your question is in the box. Select Explain when you’re ready.";
      } catch (error) { showError(error); recordStatus.textContent = ""; }
      finally { recordButton.disabled = false; }
    };
    recorder.start();
    recordButton.textContent = "Stop recording";
    recordButton.setAttribute("aria-pressed", "true");
    recordStatus.textContent = "Recording… stop when you’re done. The recording ends after 25 seconds.";
    recordingTimer = setTimeout(() => { if (recorder?.state === "recording") recorder.stop(); }, 25000);
  } catch {
    recordingStream?.getTracks().forEach((track) => track.stop());
    showError(new Error("Microphone access was unavailable. Check browser permission or type your question instead."));
  }
});
