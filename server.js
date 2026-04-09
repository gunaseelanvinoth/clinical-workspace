const http = require("node:http");
const fs = require("node:fs/promises");
const path = require("node:path");

const PORT = Number(process.env.PORT) || 3000;
const MAX_PORT_ATTEMPTS = 10;
const ROOT = __dirname;
const DATA_DIR = path.join(ROOT, "data");
const ENCOUNTERS_FILE = path.join(DATA_DIR, "encounters.json");
const PATIENTS_FILE = path.join(DATA_DIR, "patients.json");
const EHR_FILE = path.join(DATA_DIR, "ehr.json");
const CLAIMS_FILE = path.join(DATA_DIR, "insurance_claims.json");

const staticTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml"
};

const codeCatalog = [
  {
    pattern: /diabetes|glucose|hyperglycemia/i,
    system: "ICD-10",
    code: "E11.65",
    label: "Type 2 diabetes mellitus with hyperglycemia",
    confidence: 94
  },
  {
    pattern: /tingling|neuropathy|feet|foot/i,
    system: "ICD-10",
    code: "E11.40",
    label: "Type 2 diabetes mellitus with diabetic neuropathy, unspecified",
    confidence: 86
  },
  {
    pattern: /follow-up|follow up|schedule|outpatient/i,
    system: "CPT",
    code: "99214",
    label: "Established patient outpatient evaluation and management",
    confidence: 81
  },
  {
    pattern: /hba1c|metabolic panel|lab|order/i,
    system: "CPT",
    code: "83036",
    label: "Hemoglobin A1c laboratory test",
    confidence: 90
  },
  {
    pattern: /metformin|medication|tablet|prescription/i,
    system: "RxNorm",
    code: "860975",
    label: "Metformin 500 MG oral tablet",
    confidence: 88
  },
  {
    pattern: /blood pressure|hypertension|bp/i,
    system: "ICD-10",
    code: "I10",
    label: "Essential hypertension",
    confidence: 72
  }
];

const queueTemplate = [
  ["doctor-review", "Doctor note", "AI draft waiting for physician sign-off", 75],
  ["nurse-task", "Nurse task", "Vitals verification and patient education", 45],
  ["mrd-review", "Medical record", "Encounter summary ready for MRD review", 62],
  ["claim-coding", "Coding claim", "Medical coding suggestions pending approval", 58]
];

async function main() {
  await fs.mkdir(DATA_DIR, { recursive: true });
  await ensureDataFiles();

  const server = http.createServer(async (request, response) => {
    try {
      const url = new URL(request.url, `http://${request.headers.host}`);

      if (request.method === "GET" && url.pathname === "/api/health") {
        return sendJson(response, { ok: true, service: "Technoverse clinical AI prototype" });
      }

      if (request.method === "GET" && url.pathname === "/api/encounters") {
        return sendJson(response, await readEncounters());
      }

      if (request.method === "GET" && url.pathname === "/api/patients") {
        return sendJson(response, await readJson(PATIENTS_FILE));
      }

      if (request.method === "GET" && url.pathname === "/api/ehr") {
        return sendJson(response, await readJson(EHR_FILE));
      }

      if (request.method === "GET" && url.pathname === "/api/claims") {
        return sendJson(response, await readJson(CLAIMS_FILE));
      }

      if (request.method === "POST" && url.pathname === "/api/analyze") {
        const body = await readBody(request);
        const analysis = analyzeEncounter(body.transcript || "", body.patient || {});
        const saved = await saveClinicalWorkflow(analysis, body.transcript || "", body.context || {});
        return sendJson(response, { ...analysis, ...saved });
      }

      if (request.method === "GET" && url.pathname === "/api/queues") {
        return sendJson(response, buildQueues());
      }

      if (request.method === "GET") {
        return serveStatic(url.pathname, response);
      }

      sendJson(response, { error: "Unsupported route" }, 404);
    } catch (error) {
      console.error(error);
      sendJson(response, { error: "Prototype server error", detail: error.message }, 500);
    }
  });

  listenOnAvailablePort(server, PORT);
}

function listenOnAvailablePort(server, port, attemptsLeft = MAX_PORT_ATTEMPTS) {
  server.once("error", error => {
    if (error.code === "EADDRINUSE" && attemptsLeft > 1) {
      console.log(`Port ${port} is busy. Trying http://localhost:${port + 1}`);
      listenOnAvailablePort(server, port + 1, attemptsLeft - 1);
      return;
    }

    console.error(error);
    process.exitCode = 1;
  });

  server.listen(port, () => {
    console.log(`Technoverse clinical AI prototype running at http://localhost:${port}`);
  });
}

async function ensureDataFiles() {
  await Promise.all([
    ensureJsonFile(ENCOUNTERS_FILE, []),
    ensureJsonFile(PATIENTS_FILE, seedPatients()),
    ensureJsonFile(EHR_FILE, []),
    ensureJsonFile(CLAIMS_FILE, [])
  ]);
}

async function ensureJsonFile(filePath, defaultValue) {
  try {
    await fs.access(filePath);
  } catch {
    await writeJson(filePath, defaultValue);
  }
}

async function readEncounters() {
  return readJson(ENCOUNTERS_FILE);
}

async function readJson(filePath) {
  const raw = await fs.readFile(filePath, "utf8");
  return JSON.parse(raw.replace(/^\uFEFF/, ""));
}

async function writeJson(filePath, value) {
  await fs.writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`);
}

async function saveClinicalWorkflow(analysis, transcript, context) {
  const savedEncounter = await saveEncounter(analysis, transcript, context);
  const ehrRecord = await updateEhrRecord(analysis, savedEncounter, context);
  const insuranceClaim = await upsertInsuranceClaim(analysis, savedEncounter, context);
  const patientRecord = await upsertPatient(analysis, context);

  return { savedEncounter, ehrRecord, insuranceClaim, patientRecord };
}

async function saveEncounter(analysis, transcript, context) {
  const encounters = await readEncounters();
  const encounter = {
    id: `ENC-${Date.now()}`,
    createdAt: new Date().toISOString(),
    hospital: normalizeHospital(context.hospital),
    patientName: analysis.patient.name,
    patientId: analysis.patient.id,
    insurance: normalizeInsurance(context.insurance),
    risk: analysis.documentation.risk,
    suggestedCodes: analysis.codes.map(item => `${item.system} ${item.code}`),
    transcript,
    documentation: analysis.documentation,
    categories: analysis.categories,
    entities: analysis.entities
  };

  encounters.unshift(encounter);
  await writeJson(ENCOUNTERS_FILE, encounters.slice(0, 25));
  return encounter;
}

function analyzeEncounter(transcript, patient) {
  const sentences = transcript.split(/(?<=[.!?])\s+/).filter(Boolean);
  const vitals = extractVitals(transcript);
  const codes = codeCatalog
    .filter(item => item.pattern.test(transcript))
    .map(({ system, code, label, confidence }) => ({ system, code, label, confidence }));
  const entities = extractEntities(transcript);
  const warnings = buildSafetyWarnings(transcript);
  const assessment = extractNamedSection(transcript, "Assessment")
    || findSentence(sentences, /diagnosis|impression|diabetes|infection|asthma|hypertension/i)
    || "Diagnosis not clearly dictated. Physician review required.";
  const plan = extractNamedSection(transcript, "Plan")
    || findSentence(sentences, /order|continue|start|schedule|counsel|refer/i)
    || "Plan is incomplete. Add tests, medication, advice, referrals, and follow-up.";

  return {
    patient: {
      id: patient.id || "PAT-1001",
      name: patient.name || extractPatientName(transcript) || "Asha Raman",
      meta: patient.meta || "42F | OPD | AI documented encounter"
    },
    vitals,
    documentation: {
      subjective: findSentence(sentences, /reports|complains|came|visit|follow|pain|fatigue|thirst/i)
        || "Patient narrative captured from dictation.",
      objective: formatVitals(vitals) || "Vitals not detected. Ask clinical staff to verify.",
      assessment,
      plan,
      safety: warnings,
      risk: warnings.some(item => item.severity === "high") ? "High review" : warnings.length ? "Review" : "Low risk"
    },
    entities,
    categories: categorizeTranscript(transcript, entities),
    codes,
    queues: buildQueues(codes.length)
  };
}

function extractVitals(text) {
  const bp = text.match(/\b(\d{2,3})\s*(?:\/|over)\s*(\d{2,3})\b/i);
  const pulse = text.match(/\bpulse\s*(?:is)?\s*(\d{2,3})/i);
  const spo2 = text.match(/(?:spo2|oxygen saturation)\s*(?:is)?\s*(\d{2,3})\s*(?:percent|%)/i);
  const glucose = text.match(/glucose\s*(?:is)?\s*(\d{2,3})/i);

  return {
    bp: bp ? `${bp[1]}/${bp[2]}` : "",
    pulse: pulse ? pulse[1] : "",
    spo2: spo2 ? `${spo2[1]}%` : "",
    glucose: glucose ? glucose[1] : ""
  };
}

function extractNamedSection(text, label) {
  const pattern = new RegExp(`${label}:\\s*([^\\n.]+(?:\\.[^\\n.]*)?)`, "i");
  const match = text.match(pattern);
  return match ? match[1].trim() : "";
}

function formatVitals(vitals) {
  return [
    vitals.bp && `BP ${vitals.bp}`,
    vitals.pulse && `Pulse ${vitals.pulse}`,
    vitals.spo2 && `SpO2 ${vitals.spo2}`,
    vitals.glucose && `Glucose ${vitals.glucose} mg/dL`
  ].filter(Boolean).join(" | ");
}

function buildSafetyWarnings(text) {
  const warnings = [];

  if (/chest pain|shortness of breath|severe bleeding|unconscious/i.test(text)) {
    warnings.push({ severity: "high", message: "Urgent symptom detected. Escalate for immediate physician review." });
  }
  if (/blurred vision|tingling|numbness/i.test(text)) {
    warnings.push({ severity: "medium", message: "Complication symptom detected. Add focused examination and follow-up plan." });
  }
  if (/non-adherence|not taking|missed/i.test(text)) {
    warnings.push({ severity: "medium", message: "Medication adherence concern detected. Add counseling or barrier assessment." });
  }
  if (!/allerg/i.test(text)) {
    warnings.push({ severity: "low", message: "Allergy status is missing from dictation." });
  }

  return warnings;
}

function extractEntities(text) {
  const meds = matchAll(text, /\b(metformin|insulin|amlodipine|atorvastatin|paracetamol|aspirin|azithromycin|salbutamol|losartan|pantoprazole)\b/gi);
  const tests = matchAll(text, /\b(HbA1c|basic metabolic panel|CBC|x-ray|ECG|MRI|CT)\b/gi);
  const symptoms = matchAll(text, /\b(fatigue|thirst|blurred vision|tingling|pain|fever|cough|dizziness|headache|nausea|breathlessness)\b/gi);
  const treatments = matchAll(text, /\b(diet counseling|foot care|physiotherapy|nebulization|dressing|suture removal|follow-up)\b/gi);

  return { medications: meds, tests, symptoms, treatments };
}

function categorizeTranscript(text, entities) {
  return {
    medication: entities.medications,
    laboratory: entities.tests,
    symptom: entities.symptoms,
    treatmentPlan: entities.treatments,
    diagnosis: matchAll(text, /\b(diabetes mellitus|hypertension|asthma|pneumonia|migraine|gastritis|hyperglycemia)\b/gi),
    insuranceEvidence: [
      ...entities.tests.map(value => `Ordered test: ${value}`),
      ...entities.medications.map(value => `Prescribed medicine: ${value}`)
    ]
  };
}

async function upsertPatient(analysis, context) {
  const patients = await readJson(PATIENTS_FILE);
  const patientId = analysis.patient.id;
  const existingIndex = patients.findIndex(patient => patient.id === patientId);
  const patientRecord = {
    id: patientId,
    name: analysis.patient.name,
    meta: analysis.patient.meta,
    hospital: normalizeHospital(context.hospital),
    insurance: normalizeInsurance(context.insurance),
    lastVisitAt: new Date().toISOString(),
    activeTreatment: analysis.documentation.plan,
    activeMedicines: analysis.entities.medications
  };

  if (existingIndex >= 0) {
    patients[existingIndex] = { ...patients[existingIndex], ...patientRecord };
  } else {
    patients.unshift(patientRecord);
  }

  await writeJson(PATIENTS_FILE, patients);
  return patientRecord;
}

async function updateEhrRecord(analysis, encounter, context) {
  const records = await readJson(EHR_FILE);
  const record = {
    id: `EHR-${encounter.id}`,
    encounterId: encounter.id,
    patientId: analysis.patient.id,
    patientName: analysis.patient.name,
    hospital: normalizeHospital(context.hospital),
    updatedAt: new Date().toISOString(),
    soap: analysis.documentation,
    vitals: analysis.vitals,
    medicines: analysis.entities.medications,
    tests: analysis.entities.tests,
    mappedCodes: analysis.codes,
    status: "DOCTOR_REVIEW_REQUIRED"
  };

  records.unshift(record);
  await writeJson(EHR_FILE, records.slice(0, 50));
  return record;
}

async function upsertInsuranceClaim(analysis, encounter, context) {
  const claims = await readJson(CLAIMS_FILE);
  const claim = {
    id: `CLM-${encounter.id}`,
    encounterId: encounter.id,
    patientId: analysis.patient.id,
    payer: normalizeInsurance(context.insurance).payer,
    policyNumber: normalizeInsurance(context.insurance).policyNumber,
    hospital: normalizeHospital(context.hospital),
    updatedAt: new Date().toISOString(),
    status: "DRAFT_CODED",
    codes: analysis.codes.filter(item => item.system === "ICD-10" || item.system === "CPT"),
    medicines: analysis.codes.filter(item => item.system === "RxNorm"),
    evidence: analysis.categories.insuranceEvidence,
    estimatedAmount: estimateClaimAmount(analysis.codes)
  };

  claims.unshift(claim);
  await writeJson(CLAIMS_FILE, claims.slice(0, 50));
  return claim;
}

function estimateClaimAmount(codes) {
  return codes.reduce((amount, item) => amount + (item.system === "CPT" ? 1200 : 450), 500);
}

function normalizeHospital(hospital = {}) {
  return {
    id: hospital.id || "HOSP-CHENNAI-01",
    name: hospital.name || "Technoverse Partner Hospital",
    department: hospital.department || "General Medicine"
  };
}

function normalizeInsurance(insurance = {}) {
  return {
    payer: insurance.payer || "CareSure Insurance",
    policyNumber: insurance.policyNumber || "POL-2026-8842",
    memberId: insurance.memberId || "MEM-ASH-1001"
  };
}

function seedPatients() {
  return [
    {
      id: "PAT-1001",
      name: "Asha Raman",
      meta: "42F | OPD | Diabetes follow-up",
      hospital: normalizeHospital(),
      insurance: normalizeInsurance(),
      activeMedicines: ["metformin"],
      activeTreatment: "Diabetes follow-up and lifestyle counseling"
    }
  ];
}

function matchAll(text, pattern) {
  return [...new Set(Array.from(text.matchAll(pattern), match => match[1]))];
}

function extractPatientName(text) {
  const match = text.match(/patient\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)/);
  return match ? match[1] : "";
}

function findSentence(sentences, pattern) {
  return sentences.find(sentence => pattern.test(sentence)) || "";
}

function buildQueues(codeCount = 4) {
  return queueTemplate.map(([id, title, description, progress], index) => ({
    id,
    title,
    description,
    progress: index === 3 ? Math.min(95, progress + codeCount * 6) : progress
  }));
}

async function serveStatic(urlPath, response) {
  const requested = urlPath === "/" ? "/home.html" : decodeURIComponent(urlPath);
  const filePath = path.normalize(path.join(ROOT, requested));

  if (!filePath.startsWith(ROOT)) {
    return sendText(response, "Forbidden", 403);
  }

  try {
    const file = await fs.readFile(filePath);
    const type = staticTypes[path.extname(filePath).toLowerCase()] || "application/octet-stream";
    response.writeHead(200, { "Content-Type": type });
    response.end(file);
  } catch {
    sendText(response, "Not found", 404);
  }
}

function readBody(request) {
  return new Promise((resolve, reject) => {
    let body = "";
    request.on("data", chunk => {
      body += chunk;
      if (body.length > 1_000_000) {
        request.destroy();
        reject(new Error("Request body is too large"));
      }
    });
    request.on("end", () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch {
        reject(new Error("Invalid JSON request body"));
      }
    });
    request.on("error", reject);
  });
}

function sendJson(response, payload, status = 200) {
  response.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  response.end(JSON.stringify(payload));
}

function sendText(response, text, status = 200) {
  response.writeHead(status, { "Content-Type": "text/plain; charset=utf-8" });
  response.end(text);
}

main();
