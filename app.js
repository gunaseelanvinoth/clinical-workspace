const sampleTranscript = `Patient Asha Raman, 42-year-old female, came for diabetes follow-up. She reports increased thirst, fatigue, mild blurred vision, and tingling in both feet for two weeks. Blood pressure is 132 over 84, pulse 86, oxygen saturation 98 percent, random glucose 168.

Assessment: type 2 diabetes mellitus with hyperglycemia, peripheral neuropathy symptoms, and medication non-adherence.

Plan: order HbA1c and basic metabolic panel, continue metformin 500 mg twice daily, add diet counseling, foot care education, schedule follow-up in four weeks.`;

const codeCatalog = [
  {
    keyword: /diabetes|glucose|hyperglycemia/i,
    system: "ICD-10",
    code: "E11.65",
    label: "Type 2 diabetes mellitus with hyperglycemia",
    confidence: 94
  },
  {
    keyword: /tingling|neuropathy|feet/i,
    system: "ICD-10",
    code: "E11.40",
    label: "Type 2 diabetes mellitus with diabetic neuropathy, unspecified",
    confidence: 86
  },
  {
    keyword: /follow-up|follow up|schedule/i,
    system: "CPT",
    code: "99214",
    label: "Established patient outpatient evaluation and management",
    confidence: 81
  },
  {
    keyword: /hba1c|metabolic panel|order/i,
    system: "CPT",
    code: "83036",
    label: "Hemoglobin A1c laboratory test",
    confidence: 90
  },
  {
    keyword: /prescription|medication|metformin/i,
    system: "RxNorm",
    code: "860975",
    label: "Metformin 500 MG oral tablet",
    confidence: 88
  }
];

const queues = [
  ["Doctor note", "AI draft waiting for physician sign-off", 75],
  ["Nurse task", "Foot-care education and vitals verification", 45],
  ["Medical record", "Encounter summary ready for MRD review", 62],
  ["Coding claim", "ICD, CPT, and RxNorm suggestions pending approval", 58]
];

const roleAccess = {
  doctor: "Doctor mode: dictation, diagnosis, orders, note signing, and coding suggestions are visible.",
  nurse: "Nurse mode: vitals, education tasks, patient snapshot, and care instructions are prioritized.",
  coder: "Coder mode: ICD, CPT, RxNorm suggestions and claim-ready evidence are prioritized.",
  admin: "Admin mode: workload reduction, ROI, rollout phases, and queue throughput are prioritized."
};

const transcriptInput = document.querySelector("#transcriptInput");
const processButton = document.querySelector("#processButton");
const sampleButton = document.querySelector("#sampleButton");
const micButton = document.querySelector("#micButton");
const soapNote = document.querySelector("#soapNote");
const codeList = document.querySelector("#codeList");
const queueGrid = document.querySelector("#queueGrid");
const roleSelect = document.querySelector("#roleSelect");
const accessPanel = document.querySelector("#accessPanel");
const statusLabel = document.querySelector("#listeningStatus");
const toast = document.querySelector("#toast");
const copyNoteButton = document.querySelector("#copyNoteButton");
const visionUpload = document.querySelector("#visionUpload");
const visionPreview = document.querySelector("#visionPreview");
const visionResult = document.querySelector("#visionResult");
const entityList = document.querySelector("#entityList");
const safetyList = document.querySelector("#safetyList");
const saveStatus = document.querySelector("#saveStatus");
const historyList = document.querySelector("#historyList");
const refreshHistoryButton = document.querySelector("#refreshHistoryButton");
const patientName = document.querySelector("#patientName");
const patientMeta = document.querySelector("#patientMeta");
const workflowSummary = document.querySelector("#workflowSummary");

let recognition;
let listening = false;

function init() {
  accessPanel.textContent = roleAccess.doctor;
  transcriptInput.value = sampleTranscript;
  renderQueues();
  renderDocumentation(sampleTranscript);
  renderCodes(sampleTranscript);
  configureSpeechRecognition();
  loadHistory();
}

function configureSpeechRecognition() {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;

  if (!SpeechRecognition) {
    micButton.textContent = "Voice unavailable";
    micButton.title = "This browser does not expose the speech-recognition API. You can type or use the demo encounter.";
    return;
  }

  recognition = new SpeechRecognition();
  recognition.continuous = true;
  recognition.interimResults = true;
  recognition.lang = "en-US";

  recognition.onresult = event => {
    const text = Array.from(event.results)
      .map(result => result[0].transcript)
      .join(" ");
    transcriptInput.value = `${sampleTranscript}\n\nLive dictation: ${text}`;
  };

  recognition.onend = () => {
    listening = false;
    updateListeningState();
  };
}

function updateListeningState() {
  statusLabel.textContent = listening ? "Listening" : "Ready";
  statusLabel.classList.toggle("listening", listening);
  micButton.textContent = listening ? "Stop voice" : "Start voice";
}

function renderDocumentation(sourceText, serverDocumentation) {
  const extracted = serverDocumentation || extractClinicalData(sourceText);
  soapNote.innerHTML = "";

  [
    ["Subjective", extracted.subjective],
    ["Objective", extracted.objective],
    ["Assessment", extracted.assessment],
    ["Plan", extracted.plan],
    ["Safety Checks", Array.isArray(extracted.safety) ? extracted.safety.map(item => item.message).join(" ") : extracted.safety]
  ].forEach(([heading, text]) => {
    const section = document.createElement("section");
    section.className = "soap-section";
    section.innerHTML = `<h4>${heading}</h4><p>${text}</p>`;
    soapNote.appendChild(section);
  });

  document.querySelector("#riskScore").textContent = extracted.risk;
}

function extractClinicalData(text) {
  const sentences = text.split(/(?<=[.!?])\s+/).filter(Boolean);
  const complaint = findSentence(sentences, /reports|complains|came|visit|follow/i);
  const assessment = findSentence(sentences, /assessment|diagnosis|impression|diabetes|infection|asthma/i);
  const plan = findSentence(sentences, /plan|order|continue|start|schedule|follow-up|follow up/i);
  const vitals = findVitals(text);
  const safety = [];

  if (/blurred vision|chest pain|shortness of breath|fever/i.test(text)) {
    safety.push("Flag red-flag symptom for physician review.");
  }
  if (/non-adherence|not taking|missed/i.test(text)) {
    safety.push("Medication adherence counseling needed.");
  }
  if (!/allerg/i.test(text)) {
    safety.push("Allergy status not dictated.");
  }

  return {
    subjective: complaint || "Patient narrative captured from doctor dictation.",
    objective: vitals || "No vitals detected. Ask nurse to verify and attach current observations.",
    assessment: extractNamedSection(text, "Assessment") || assessment || "AI could not identify a clear diagnosis. Keep draft unsigned until doctor adds assessment.",
    plan: extractNamedSection(text, "Plan") || plan || "Plan is incomplete. Add medications, tests, referrals, coding evidence, and follow-up.",
    safety: safety.join(" ") || "No immediate missing-field alerts from the prototype rule set.",
    risk: /chest pain|shortness of breath|severe|blurred vision/i.test(text) ? "Review" : "Low risk"
  };
}

function findSentence(sentences, pattern) {
  return sentences.find(sentence => pattern.test(sentence)) || "";
}

function extractNamedSection(text, label) {
  const pattern = new RegExp(`${label}:\\s*([^\\n.]+(?:\\.[^\\n.]*)?)`, "i");
  const match = text.match(pattern);
  return match ? match[1].trim() : "";
}

function findVitals(text) {
  const matches = [];
  const bp = text.match(/\b(\d{2,3}\s*(?:\/|over)\s*\d{2,3})\b/i);
  const pulse = text.match(/\bpulse\s*(?:is)?\s*(\d{2,3})/i);
  const spo2 = text.match(/(?:spo2|oxygen saturation)\s*(?:is)?\s*(\d{2,3})\s*(?:percent|%)/i);
  const glucose = text.match(/glucose\s*(?:is)?\s*(\d{2,3})/i);

  if (bp) matches.push(`BP ${bp[1].replace(/over/i, "/")}`);
  if (pulse) matches.push(`Pulse ${pulse[1]}`);
  if (spo2) matches.push(`SpO2 ${spo2[1]}%`);
  if (glucose) matches.push(`Glucose ${glucose[1]} mg/dL`);

  document.querySelector("#bpValue").textContent = bp ? bp[1].replace(/over/i, "/") : "--";
  document.querySelector("#pulseValue").textContent = pulse ? pulse[1] : "--";
  document.querySelector("#spoValue").textContent = spo2 ? `${spo2[1]}%` : "--";
  document.querySelector("#glucoseValue").textContent = glucose ? glucose[1] : "--";

  return matches.join(" | ");
}

function renderCodes(sourceText, serverCodes) {
  const matches = serverCodes || codeCatalog.filter(item => item.keyword.test(sourceText));
  codeList.innerHTML = "";

  if (!matches.length) {
    codeList.innerHTML = '<p class="placeholder-text">No codes identified yet. Add diagnosis, procedure, order, or medication details.</p>';
    return;
  }

  matches.forEach(item => {
    const card = document.createElement("article");
    card.className = "code-card";
    card.innerHTML = `
      <h4><strong>${item.system} ${item.code}</strong>${item.label}</h4>
      <p>${item.confidence}% AI confidence. Requires medical coding team approval before billing.</p>
    `;
    codeList.appendChild(card);
  });
}

function renderQueues(serverQueues) {
  const queueSource = serverQueues
    ? serverQueues.map(item => [item.title, item.description, item.progress])
    : queues;

  queueGrid.innerHTML = "";

  queueSource.forEach(([title, description, progress]) => {
    const card = document.createElement("article");
    card.className = "queue-card";
    card.innerHTML = `
      <h4>${title}</h4>
      <p>${description}</p>
      <progress max="100" value="${progress}">${progress}%</progress>
    `;
    queueGrid.appendChild(card);
  });
}

function renderEntities(entities) {
  entityList.innerHTML = "";
  const groups = entities || { medications: [], tests: [], symptoms: [] };

  Object.entries(groups).forEach(([title, values]) => {
    const section = document.createElement("section");
    section.className = "entity-group";
    const chips = values.length
      ? values.map(value => `<span>${value}</span>`).join("")
      : "<span>None detected</span>";
    section.innerHTML = `<h4>${title}</h4><div class="chip-row">${chips}</div>`;
    entityList.appendChild(section);
  });
}

function renderSafety(warnings) {
  safetyList.innerHTML = "";
  const items = warnings && warnings.length
    ? warnings
    : [{ severity: "low", message: "No server-side safety warnings returned for this encounter." }];

  items.forEach(item => {
    const alert = document.createElement("article");
    alert.className = `safety-alert ${item.severity}`;
    alert.innerHTML = `<h4>${item.severity} priority</h4><p>${item.message}</p>`;
    safetyList.appendChild(alert);
  });
}

function renderHistory(encounters) {
  historyList.innerHTML = "";

  if (!encounters || !encounters.length) {
    historyList.innerHTML = '<p class="placeholder-text">No saved encounters yet. Generate a note while the Node server is running.</p>';
    return;
  }

  encounters.slice(0, 8).forEach(encounter => {
    const card = document.createElement("article");
    card.className = "history-card";
    card.innerHTML = `
      <h4>${encounter.patientName} | ${encounter.risk}</h4>
      <p>${new Date(encounter.createdAt).toLocaleString()} | ${encounter.suggestedCodes.join(", ") || "No suggested codes"}</p>
    `;
    historyList.appendChild(card);
  });
}

async function processEncounter() {
  processButton.disabled = true;
  processButton.textContent = "Analyzing...";

  try {
    const response = await fetch("/api/analyze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        transcript: transcriptInput.value,
        patient: {
          id: "PAT-1001",
          name: patientName.textContent,
          meta: patientMeta.textContent
        },
        context: {
          hospital: {
            id: "HOSP-CHENNAI-01",
            name: "Technoverse Partner Hospital",
            department: "General Medicine"
          },
          insurance: {
            payer: "CareSure Insurance",
            policyNumber: "POL-2026-8842",
            memberId: "MEM-ASH-1001"
          }
        }
      })
    });

    if (!response.ok) throw new Error("Server analysis failed");

    const analysis = await response.json();
    renderDocumentation(transcriptInput.value, analysis.documentation);
    renderCodes(transcriptInput.value, analysis.codes);
    renderQueues(analysis.queues);
    renderEntities(analysis.entities);
    renderSafety(analysis.documentation.safety);
    updateVitalsFromServer(analysis.vitals);
    renderWorkflowSummary(analysis);
    saveStatus.textContent = `Saved ${analysis.savedEncounter.id} to the Node.js encounter history.`;
    renderHistory(await fetchEncounters());
    showToast("Node backend generated the note, codes, alerts, queue, and saved history.");
  } catch (error) {
    renderDocumentation(transcriptInput.value);
    renderCodes(transcriptInput.value);
    saveStatus.textContent = "Using in-browser fallback. Start with npm start for backend saving.";
    showToast("Using browser-only analysis. Run the Node server for saved history.");
  } finally {
    processButton.disabled = false;
    processButton.textContent = "Generate note + codes";
  }
}

function renderWorkflowSummary(analysis) {
  const patient = analysis.patientRecord;
  const ehr = analysis.ehrRecord;
  const claim = analysis.insuranceClaim;
  const encounter = analysis.savedEncounter;

  if (!patient || !ehr || !claim || !encounter) return;

  workflowSummary.innerHTML = `
    <article class="workflow-card">
      <b>Patient</b>
      <span>${patient.id}</span>
      <span>${patient.name}</span>
    </article>
    <article class="workflow-card">
      <b>Hospital Treatment</b>
      <span>${encounter.hospital.name}</span>
      <span>${encounter.hospital.department}</span>
    </article>
    <article class="workflow-card">
      <b>EHR Updated</b>
      <span>${ehr.id}</span>
      <span>${ehr.status}</span>
    </article>
    <article class="workflow-card">
      <b>Insurance Claim</b>
      <span>${claim.id}</span>
      <span>${claim.payer} | Rs. ${claim.estimatedAmount}</span>
    </article>
  `;
}

async function loadHistory() {
  try {
    renderHistory(await fetchEncounters());
  } catch {
    renderHistory([]);
  }
}

async function fetchEncounters() {
  const response = await fetch("/api/encounters");
  if (!response.ok) throw new Error("Could not fetch encounter history");
  return response.json();
}

function updateVitalsFromServer(vitals) {
  if (!vitals) return;
  document.querySelector("#bpValue").textContent = vitals.bp || "--";
  document.querySelector("#pulseValue").textContent = vitals.pulse || "--";
  document.querySelector("#spoValue").textContent = vitals.spo2 || "--";
  document.querySelector("#glucoseValue").textContent = vitals.glucose || "--";
}

function showToast(message) {
  toast.textContent = message;
  toast.classList.add("visible");
  window.setTimeout(() => toast.classList.remove("visible"), 2600);
}

function fallbackCopy(text) {
  const temp = document.createElement("textarea");
  temp.value = text;
  temp.setAttribute("readonly", "");
  temp.style.position = "fixed";
  temp.style.opacity = "0";
  document.body.appendChild(temp);
  temp.select();
  document.execCommand("copy");
  document.body.removeChild(temp);
}

sampleButton.addEventListener("click", () => {
  transcriptInput.value = sampleTranscript;
  showToast("Demo clinical encounter loaded.");
});

processButton.addEventListener("click", () => {
  processEncounter();
});

micButton.addEventListener("click", () => {
  if (!recognition) {
    showToast("Speech recognition is not available in this browser. Type or load the demo encounter.");
    return;
  }

  listening = !listening;
  updateListeningState();

  if (listening) {
    recognition.start();
  } else {
    recognition.stop();
  }
});

copyNoteButton.addEventListener("click", async () => {
  const text = soapNote.innerText.trim();
  if (!text) return;

  try {
    if (navigator.clipboard) {
      await navigator.clipboard.writeText(text);
    } else {
      fallbackCopy(text);
    }
    showToast("Structured note copied for EMR handoff.");
  } catch (error) {
    fallbackCopy(text);
    showToast("Structured note copied with browser fallback.");
  }
});

roleSelect.addEventListener("change", event => {
  accessPanel.textContent = roleAccess[event.target.value];
  showToast(`${event.target.options[event.target.selectedIndex].text} workspace enabled.`);
});

visionUpload.addEventListener("change", event => {
  const file = event.target.files[0];
  if (!file) return;

  visionPreview.src = URL.createObjectURL(file);
  visionPreview.style.display = "block";
  visionResult.textContent = "Vision assistant flagged the uploaded file for AI review: extract printed meds, detect report values, and attach evidence to the encounter.";
});

refreshHistoryButton.addEventListener("click", loadHistory);

init();
