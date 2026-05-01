const MODEL = 'claude-sonnet-4-6';
const ANTHROPIC_URL = 'https://api.anthropic.com/v1/messages';
const SF_API_VERSION = '60.0';
const MAX_KEY_FIELDS = 5;

const apiKeyInput = document.getElementById('apiKey');
const fileInput = document.getElementById('fileInput');
const dropZone = document.getElementById('dropZone');
const objectTypeSelect = document.getElementById('objectType');
const recordTypeInput = document.getElementById('recordType');
const recordTypeWrap = document.getElementById('recordTypeWrap');
const customObjectNameInput = document.getElementById('customObjectName');
const customObjectNameWrap = document.getElementById('customObjectNameWrap');
const customStageFieldInput = document.getElementById('customStageField');
const customStageFieldWrap = document.getElementById('customStageFieldWrap');
const lostReasonInput = document.getElementById('lostReasonField');
const lostReasonLabel = document.getElementById('lostReasonLabel');
const lostStageNameInput = document.getElementById('lostStageName');
const lostStageLabel = document.getElementById('lostStageLabel');
const stagesContainer = document.getElementById('stagesContainer');
const stageTemplate = document.getElementById('stageTemplate');
const fieldRowTemplate = document.getElementById('fieldRowTemplate');
const picklistValuesWrap = document.getElementById('picklistValuesWrap');
const picklistValuesList = document.getElementById('picklistValuesList');

apiKeyInput.value = localStorage.getItem('anthropic_api_key') || '';
apiKeyInput.addEventListener('input', () => {
  localStorage.setItem('anthropic_api_key', apiKeyInput.value);
});

let uploadedImage = null;
let lastRules = [];
let lastPackageBlob = null;
let lastPackageName = 'cremanski-superbuilder.zip';
const picklistValuesStore = {};

// === Tools navigation ===
document.getElementById('tool-cj').addEventListener('click', () => {
  document.getElementById('cj-tool').classList.remove('hidden');
  document.getElementById('cj-tool').scrollIntoView({ behavior: 'smooth', block: 'start' });
});
document.getElementById('closeTool').addEventListener('click', () => {
  document.getElementById('cj-tool').classList.add('hidden');
  window.scrollTo({ top: 0, behavior: 'smooth' });
});

// === File upload ===
dropZone.addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', (e) => handleFile(e.target.files[0]));
dropZone.addEventListener('dragover', (e) => {
  e.preventDefault();
  dropZone.classList.add('bg-amber-50/30', 'border-[#C9A227]');
});
dropZone.addEventListener('dragleave', () => {
  dropZone.classList.remove('bg-amber-50/30', 'border-[#C9A227]');
});
dropZone.addEventListener('drop', (e) => {
  e.preventDefault();
  dropZone.classList.remove('bg-amber-50/30', 'border-[#C9A227]');
  if (e.dataTransfer.files.length) handleFile(e.dataTransfer.files[0]);
});
document.addEventListener('paste', (e) => {
  if (!e.clipboardData) return;
  for (const item of e.clipboardData.items) {
    if (item.type.startsWith('image/')) {
      handleFile(item.getAsFile());
      e.preventDefault();
      return;
    }
  }
});

// === Object type UI ===
objectTypeSelect.addEventListener('change', () => {
  applyObjectTypeUI(objectTypeSelect.value);
  refreshPicklistValuesUI();
});

function applyObjectTypeUI(objectType) {
  const isLead = objectType === 'Lead';
  const isCustom = objectType === 'CustomObject';
  customObjectNameWrap.classList.toggle('hidden', !isCustom);
  customStageFieldWrap.classList.toggle('hidden', !isCustom);
  if (isCustom && !customObjectNameInput.value) customObjectNameInput.value = 'Implementation__c';
  if (isCustom && !customStageFieldInput.value) customStageFieldInput.value = 'Status__c';

  lostReasonLabel.innerHTML = isLead
    ? 'Disqualified Reason Field API Name <span class="text-slate-400 normal-case font-normal">(picklist)</span>'
    : 'Lost Reason Field API Name <span class="text-slate-400 normal-case font-normal">(picklist)</span>';
  lostStageLabel.textContent = isLead ? 'Disqualified Stage Name' : 'Lost Stage Name';
  if (!lostReasonInput.value || lostReasonInput.dataset.auto === 'true') {
    lostReasonInput.value = isLead ? 'Disqualified_Reason__c' : 'Lost_Reason__c';
    lostReasonInput.dataset.auto = 'true';
  }
  if (!lostStageNameInput.value || lostStageNameInput.dataset.auto === 'true') {
    lostStageNameInput.value = isLead ? 'Disqualified' : 'Closed Lost';
    lostStageNameInput.dataset.auto = 'true';
  }
}
lostReasonInput.addEventListener('input', () => {
  lostReasonInput.dataset.auto = 'false';
  refreshPicklistValuesUI();
});
lostStageNameInput.addEventListener('input', () => { lostStageNameInput.dataset.auto = 'false'; });

// === Image handling ===
function handleFile(file) {
  if (!file || !file.type.startsWith('image/')) return;
  const reader = new FileReader();
  reader.onload = (e) => {
    const dataUrl = e.target.result;
    uploadedImage = { base64: dataUrl.split(',')[1], mediaType: file.type };
    document.getElementById('preview').innerHTML =
      `<img src="${dataUrl}" class="max-w-full max-h-96 border border-slate-200 rounded shadow-sm">`;
    analyzeImage();
  };
  reader.readAsDataURL(file);
}

async function callClaude(messages, maxTokens = 8192) {
  const apiKey = apiKeyInput.value.trim();
  if (!apiKey) throw new Error('Anthropic API key is missing.');
  const response = await fetch(ANTHROPIC_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': apiKey,
      'anthropic-version': '2023-06-01',
      'anthropic-dangerous-direct-browser-access': 'true'
    },
    body: JSON.stringify({ model: MODEL, max_tokens: maxTokens, messages })
  });
  if (!response.ok) {
    const err = await response.json().catch(() => ({}));
    throw new Error(err.error?.message || `HTTP ${response.status}`);
  }
  const data = await response.json();
  return data.content[0].text;
}

function parseJsonFromText(text) {
  const cleaned = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```\s*$/i, '').trim();
  return JSON.parse(cleaned);
}

// === Image analysis ===
async function analyzeImage() {
  document.getElementById('configSection').classList.remove('hidden');
  document.getElementById('configFields').classList.add('hidden');
  document.getElementById('status').innerHTML =
    '<span class="inline-flex items-center gap-2 text-[#C9A227]"><span class="w-2.5 h-2.5 gold-bg rounded-full animate-pulse"></span>Analyzing image...</span>';

  const prompt = `You are analyzing a Salesforce business process / pipeline diagram (a swimlane / blueprint with stage columns).

Extract the following:

1. **Object type** — choose ONE:
   - **Lead** — sales lead pipeline (stages like New, Working, Qualified, Disqualified). Stage field is \`Status\`.
   - **Opportunity** — sales deal pipeline (stages like Prospecting, Negotiation, Closed Won, Closed Lost). Stage field is \`StageName\`.
   - **CustomObject** — non-sales process: Implementation, Onboarding, Customer Journey, Project, Application Review, Renewal, etc. Look at the diagram title, header text, or context.

   If CustomObject:
   - "customObjectName": suggest a sensible API name with __c suffix (e.g. "Implementation__c", "Onboarding__c", "Customer_Journey__c").
   - "stageFieldApiName": suggest a sensible stage/status field API name with __c suffix (e.g. "Status__c", "Stage__c").

2. **Stages** — list ALL stage names in order from left to right (column headers at the top). Use the EXACT name as written.

3. **Per-stage guidance** — under each stage header in the diagram there is usually a short description / guidance text. Capture it as "guidance" (1-2 sentences max, paraphrase if too long, max 250 chars). This is shown on Salesforce Path as coaching text.

4. **Required fields per stage** — look at the "DATA REQUIREMENTS" section under each column. Include EVERY field listed.

   For each field, return:
   - "label": the user-visible field name, WITHOUT any type indicator in parentheses.
   - "apiName":
     - If it maps to a STANDARD Salesforce field on the chosen object, use the STANDARD API name (no __c suffix).
       Examples for **Opportunity**: Amount, CloseDate, Description, ExpectedRevenue, ForecastCategoryName, LeadSource, Name, NextStep, Probability, Type, AccountId, OwnerId, ContactId.
       Examples for **Lead**: AnnualRevenue, City, Company, Country, Description, Email, FirstName, Industry, LastName, LeadSource, NumberOfEmployees, OwnerId, Phone, Rating, Salutation, Title, Website.
       For CustomObject all fields are typically custom (__c suffix), unless they're system fields like Name, OwnerId.
     - Otherwise use a CUSTOM API name with __c suffix (replace spaces with _, strip special chars).
   - "type": text, picklist, multipicklist, checkbox, number, currency, percent, date, datetime, lookup, url, email, phone. Infer from parenthetical hints.
   - "values": ARRAY of strings. Populate ONLY if the diagram shows inline picklist values for this field. Examples that should populate values:
     - "Renewal Risk (Dropdown: Green / Yellow / Red)" → values: ["Green", "Yellow", "Red"]
     - "Status (picklist: Open, In Progress, Done)" → values: ["Open", "In Progress", "Done"]
     - "Priority [High|Medium|Low]" → values: ["High", "Medium", "Low"]
     Otherwise use [].

5. **lostStageName** — the exact name of the "lost" / "disqualified" stage.

IMPORTANT:
- Include every stage from the diagram, even if its DATA REQUIREMENTS section is empty (return an empty fields array).
- Do not skip stages.
- Always include "guidance" (use empty string only if absolutely no description text exists).

Return ONLY valid JSON, no markdown wrapping:
{
  "object": "Lead" | "Opportunity" | "CustomObject",
  "customObjectName": "...",
  "stageFieldApiName": "...",
  "stages": [
    {
      "name": "Stage Name",
      "guidance": "Short coaching text...",
      "fields": [
        { "label": "...", "apiName": "...", "type": "text", "values": [] }
      ]
    }
  ],
  "lostStageName": "Closed Lost"
}`;

  try {
    const text = await callClaude([{
      role: 'user',
      content: [
        { type: 'image', source: { type: 'base64', media_type: uploadedImage.mediaType, data: uploadedImage.base64 } },
        { type: 'text', text: prompt }
      ]
    }]);
    const result = parseJsonFromText(text);
    populateConfig(result);
  } catch (e) {
    document.getElementById('status').innerHTML =
      `<span class="text-red-700">Error: ${escapeHtml(e.message)}</span>`;
    console.error(e);
  }
}

function populateConfig(result) {
  document.getElementById('status').innerHTML =
    '<span class="inline-flex items-center gap-2 text-emerald-700"><span class="w-2.5 h-2.5 bg-emerald-600 rounded-full"></span>Analysis complete. Edit below as needed.</span>';
  document.getElementById('configFields').classList.remove('hidden');

  objectTypeSelect.value = result.object;
  applyObjectTypeUI(result.object);

  if (result.object === 'CustomObject') {
    if (result.customObjectName) customObjectNameInput.value = result.customObjectName;
    if (result.stageFieldApiName) customStageFieldInput.value = result.stageFieldApiName;
  }

  if (result.lostStageName) {
    lostStageNameInput.value = result.lostStageName;
    lostStageNameInput.dataset.auto = 'false';
  }

  // Seed picklist values from extraction
  for (const stage of (result.stages || [])) {
    for (const f of (stage.fields || [])) {
      if (Array.isArray(f.values) && f.values.length > 0 && f.apiName) {
        picklistValuesStore[f.apiName] = f.values.join('\n');
      }
    }
  }

  stagesContainer.innerHTML = '';
  for (const stage of (result.stages || [])) {
    addStage(stage);
  }
  refreshPicklistValuesUI();
}

function addStage(stage = { name: '', guidance: '', fields: [] }) {
  const node = stageTemplate.content.firstElementChild.cloneNode(true);
  node.querySelector('.stage-name').value = stage.name || '';
  node.querySelector('.stage-guidance').value = stage.guidance || '';
  node.querySelector('.remove-stage').addEventListener('click', () => {
    node.remove();
    refreshPicklistValuesUI();
  });
  const tbody = node.querySelector('.fields-tbody');
  for (const f of (stage.fields || [])) {
    addField(tbody, f);
  }
  node.querySelector('.add-field').addEventListener('click', () => {
    addField(tbody, { label: '', apiName: '', type: 'text' });
    refreshPicklistValuesUI();
  });
  stagesContainer.appendChild(node);
}

function addField(tbody, field) {
  const row = fieldRowTemplate.content.firstElementChild.cloneNode(true);
  const labelInput = row.querySelector('.field-label');
  const apiInput = row.querySelector('.field-api');
  const typeSelect = row.querySelector('.field-type');

  labelInput.value = field.label || '';
  apiInput.value = field.apiName || (field.label ? toApiName(field.label) : '');
  typeSelect.value = field.type || 'text';

  apiInput.dataset.auto = field.apiName ? 'false' : 'true';
  apiInput.addEventListener('input', () => {
    apiInput.dataset.auto = 'false';
    refreshPicklistValuesUI();
  });
  labelInput.addEventListener('input', () => {
    if (apiInput.dataset.auto === 'true') {
      apiInput.value = labelInput.value ? toApiName(labelInput.value) : '';
    }
    refreshPicklistValuesUI();
  });
  typeSelect.addEventListener('change', refreshPicklistValuesUI);

  row.querySelector('.remove-field').addEventListener('click', () => {
    row.remove();
    refreshPicklistValuesUI();
  });
  tbody.appendChild(row);
}

document.getElementById('addStageBtn').addEventListener('click', () => {
  addStage({ name: '', guidance: '', fields: [{ label: '', apiName: '', type: 'text' }] });
});

// === Picklist values UI ===
function collectPicklistFields() {
  const out = [];
  const seen = new Set();
  for (const block of stagesContainer.querySelectorAll('.stage-block')) {
    for (const row of block.querySelectorAll('.field-row')) {
      const type = row.querySelector('.field-type').value;
      const apiName = row.querySelector('.field-api').value.trim();
      const label = row.querySelector('.field-label').value.trim() || apiName;
      if (!apiName) continue;
      if (type !== 'picklist' && type !== 'multipicklist') continue;
      if (!apiName.endsWith('__c')) continue; // standard picklists left alone
      if (seen.has(apiName)) continue;
      seen.add(apiName);
      out.push({ apiName, label, type });
    }
  }
  const lostReason = lostReasonInput.value.trim();
  if (lostReason && lostReason.endsWith('__c') && !seen.has(lostReason)) {
    seen.add(lostReason);
    const isLead = objectTypeSelect.value === 'Lead';
    out.push({ apiName: lostReason, label: isLead ? 'Disqualified Reason' : 'Lost Reason', type: 'picklist' });
  }
  return out;
}

function refreshPicklistValuesUI() {
  // Save existing textarea values into store
  picklistValuesList.querySelectorAll('textarea').forEach(t => {
    picklistValuesStore[t.dataset.api] = t.value;
  });

  const picklists = collectPicklistFields();
  picklistValuesList.innerHTML = '';

  if (picklists.length === 0) {
    picklistValuesWrap.classList.add('hidden');
    return;
  }
  picklistValuesWrap.classList.remove('hidden');

  for (const f of picklists) {
    const wrap = document.createElement('div');
    wrap.className = 'border border-slate-200 rounded p-3 bg-slate-50/50';
    wrap.innerHTML = `
      <div class="flex items-center justify-between mb-1.5">
        <span class="text-sm font-medium navy-text"></span>
        <span class="text-xs font-mono text-slate-500"></span>
      </div>
      <textarea rows="3" class="w-full border border-slate-300 rounded px-2 py-1.5 text-sm bg-white focus:outline-none focus:ring-1 focus:ring-[#C9A227]" placeholder="Option 1&#10;Option 2&#10;Option 3"></textarea>
    `;
    wrap.querySelector('span:first-child').textContent = f.label;
    wrap.querySelector('span:last-child').textContent = f.apiName;
    const ta = wrap.querySelector('textarea');
    ta.dataset.api = f.apiName;
    ta.value = picklistValuesStore[f.apiName] || '';
    ta.addEventListener('input', () => {
      picklistValuesStore[f.apiName] = ta.value;
    });
    picklistValuesList.appendChild(wrap);
  }
}

// === Helpers ===
function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}
function escapeXml(s) {
  return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]);
}
function toApiName(label) {
  return label
    .replace(/\([^)]*\)/g, '')
    .replace(/[^a-zA-Z0-9 ]/g, '')
    .trim()
    .replace(/\s+/g, '_') + '__c';
}
function sanitizeMember(s) {
  return s.replace(/[^a-zA-Z0-9]+/g, '_').replace(/^_+|_+$/g, '');
}
function parseValueLines(s) {
  return (s || '').split('\n').map(v => v.trim()).filter(Boolean);
}
function abbreviateRecordType(name) {
  if (!name) return '';
  const parts = name.split(/[_\s-]+/).filter(Boolean);
  if (parts.length > 1) return parts.map(p => p[0]).join('').toUpperCase();
  return name.slice(0, 3).toUpperCase();
}
function recordTypeLabel(developerName) {
  return (developerName || '').replace(/_/g, ' ').trim() || developerName || '';
}
function urlEncodePicklistValue(s) {
  return encodeURIComponent(String(s)).replace(/%20/g, '+');
}

// === Read config ===
function readConfigFromUI() {
  const objectType = objectTypeSelect.value;
  const recordType = recordTypeInput.value.trim();
  const lostStage = lostStageNameInput.value.trim() ||
    (objectType === 'Lead' ? 'Disqualified' : 'Closed Lost');
  const lostReasonField = lostReasonInput.value.trim() ||
    (objectType === 'Lead' ? 'Disqualified_Reason__c' : 'Lost_Reason__c');

  let objectApiName, stageField;
  if (objectType === 'CustomObject') {
    objectApiName = customObjectNameInput.value.trim() || 'Implementation__c';
    stageField = customStageFieldInput.value.trim() || 'Status__c';
  } else if (objectType === 'Lead') {
    objectApiName = 'Lead';
    stageField = 'Status';
  } else {
    objectApiName = 'Opportunity';
    stageField = 'StageName';
  }

  const stages = [];
  for (const block of stagesContainer.querySelectorAll('.stage-block')) {
    const name = block.querySelector('.stage-name').value.trim();
    if (!name) continue;
    const guidance = block.querySelector('.stage-guidance').value.trim();
    const fields = [];
    for (const row of block.querySelectorAll('.field-row')) {
      const label = row.querySelector('.field-label').value.trim();
      const apiName = row.querySelector('.field-api').value.trim();
      const type = row.querySelector('.field-type').value;
      if (!label || !apiName) continue;
      fields.push({ label, apiName, type });
    }
    stages.push({ name, guidance, fields });
  }

  // Snapshot picklist values from current UI
  picklistValuesList.querySelectorAll('textarea').forEach(t => {
    picklistValuesStore[t.dataset.api] = t.value;
  });

  return { objectType, objectApiName, stageField, recordType, lostStage, lostReasonField, stages };
}

// === Build rules via AI ===
async function buildRulesViaAI(config) {
  const { objectApiName, stageField, recordType, lostStage, lostReasonField, stages } = config;
  const recordTypePrefix = recordType
    ? `\n  RecordType.DeveloperName = "${recordType}",`
    : '';

  const prompt = `You are a Salesforce expert generating validation rules. Output exact, syntactically valid Salesforce formulas — no explanation, no markdown.

CONTEXT:
- Object: **${objectApiName}**
- Stage/Status field: \`${stageField}\` (a picklist)
${recordType ? `- Record Type filter: every formula must start its AND with \`RecordType.DeveloperName = "${recordType}"\`` : '- No record type filter'}
- Lost stage name: "${lostStage}"
- Lost reason field: \`${lostReasonField}\` (always a picklist — check with \`ISBLANK(TEXT(${lostReasonField}))\`)

PIPELINE STAGES (in order, index 1-based):
${stages.map((s, i) => `${i + 1}. "${s.name}"${s.fields.length ? `\n   Required fields when exiting:\n${s.fields.map(f => `   - "${f.label}" (api: ${f.apiName}, type: ${f.type})`).join('\n')}` : '   (no required fields)'}`).join('\n\n')}

GENERATION RULES:

A) For each stage with at least one required field (excluding the lost stage and any "Closed Won" / "Qualified" success stage), produce ONE validation rule.

   - Rule name: \`{StageName}_Fields\` — sanitize: replace any non-alphanumeric character with \`_\`, collapse repeats, trim leading/trailing \`_\`.

   - Error message: \`You have to set the field X, Y, Z in order to move to the next stage\` (use "field" if 1, "fields" if more, comma-separated labels in the same order).

   - Formula structure (CUMULATIVE EXCLUSION — fires only when the user is in a stage AFTER this one).
     For stage at index N, the AND must contain (in this order):
     1. \`RecordType.DeveloperName = "..."\` (only if record type is set)
     2. \`ISCHANGED(${stageField})\`
     3. \`NOT(ISPICKVAL(${stageField}, "Stage 1 name"))\`
     4. \`NOT(ISPICKVAL(${stageField}, "Stage 2 name"))\`
     ... one NOT line per stage from index 1 up to AND including index N
     5. \`NOT(ISPICKVAL(${stageField}, "${lostStage}"))\` (so moving to lost stage bypasses this rule)
     6. The blank check:
        - If 1 field: that single check
        - If multiple fields: \`OR(check1, check2, ...)\` indented
     Blank check per field type:
        - checkbox → \`NOT(field_api)\`
        - picklist → \`ISBLANK(TEXT(field_api))\`
        - multipicklist → \`ISBLANK(field_api)\`
        - all others → \`ISBLANK(field_api)\`

   - Format the formula readably with newlines and 2-space indentation inside the AND.

B) Also produce ONE rule for the lost stage:
   - Name: \`{LostStageSanitized}_Reason_Required\`
   - Error: \`You have to set the field Lost Reason in order to mark this as ${lostStage}\`
   - Formula:
     \`\`\`
     AND(${recordTypePrefix}
       ISCHANGED(${stageField}),
       ISPICKVAL(${stageField}, "${lostStage}"),
       ISBLANK(TEXT(${lostReasonField}))
     )
     \`\`\`

OUTPUT — return ONLY this JSON, no markdown wrapping, no commentary:
{
  "rules": [
    { "name": "Rule_Name", "errorMessage": "...", "formula": "AND(\\n  ...\\n)" }
  ]
}`;

  const text = await callClaude([{ role: 'user', content: prompt }], 8192);
  const parsed = parseJsonFromText(text);
  return parsed.rules || [];
}

// === Field metadata XML ===
function fieldXml(field) {
  const t = (field.type || 'text').toLowerCase();
  const head = `        <fullName>${escapeXml(field.apiName)}</fullName>
        <externalId>false</externalId>
        <label>${escapeXml(field.label)}</label>
        <required>false</required>
        <trackTrending>false</trackTrending>`;

  const buildPicklistValueSet = (values) => {
    const safe = values.length ? values : ['Option 1', 'Option 2'];
    const items = safe.map((v, i) =>
      `                <value><fullName>${escapeXml(v)}</fullName><default>${i === 0 ? 'true' : 'false'}</default><label>${escapeXml(v)}</label></value>`
    ).join('\n');
    return `        <valueSet>
            <restricted>false</restricted>
            <valueSetDefinition>
                <sorted>false</sorted>
${items}
            </valueSetDefinition>
        </valueSet>`;
  };

  switch (t) {
    case 'checkbox':
      return `    <fields>
        <fullName>${escapeXml(field.apiName)}</fullName>
        <defaultValue>false</defaultValue>
        <externalId>false</externalId>
        <label>${escapeXml(field.label)}</label>
        <trackTrending>false</trackTrending>
        <type>Checkbox</type>
    </fields>`;
    case 'picklist': {
      const values = field.values || parseValueLines(picklistValuesStore[field.apiName]);
      return `    <fields>
${head}
        <type>Picklist</type>
${buildPicklistValueSet(values)}
    </fields>`;
    }
    case 'multipicklist': {
      const values = field.values || parseValueLines(picklistValuesStore[field.apiName]);
      return `    <fields>
${head}
        <type>MultiselectPicklist</type>
        <visibleLines>4</visibleLines>
${buildPicklistValueSet(values)}
    </fields>`;
    }
    case 'number':
      return `    <fields>
${head}
        <precision>18</precision>
        <scale>0</scale>
        <type>Number</type>
        <unique>false</unique>
    </fields>`;
    case 'currency':
      return `    <fields>
${head}
        <precision>18</precision>
        <scale>2</scale>
        <type>Currency</type>
    </fields>`;
    case 'percent':
      return `    <fields>
${head}
        <precision>5</precision>
        <scale>2</scale>
        <type>Percent</type>
    </fields>`;
    case 'date':
      return `    <fields>\n${head}\n        <type>Date</type>\n    </fields>`;
    case 'datetime':
      return `    <fields>\n${head}\n        <type>DateTime</type>\n    </fields>`;
    case 'url':
      return `    <fields>\n${head}\n        <type>Url</type>\n    </fields>`;
    case 'email':
      return `    <fields>\n${head}\n        <type>Email</type>\n        <unique>false</unique>\n    </fields>`;
    case 'phone':
      return `    <fields>\n${head}\n        <type>Phone</type>\n    </fields>`;
    case 'lookup': {
      const relName = field.apiName.replace(/__c$/, '');
      return `    <fields>
        <fullName>${escapeXml(field.apiName)}</fullName>
        <deleteConstraint>SetNull</deleteConstraint>
        <externalId>false</externalId>
        <label>${escapeXml(field.label)}</label>
        <referenceTo>Account</referenceTo>
        <relationshipLabel>${escapeXml(field.label)}</relationshipLabel>
        <relationshipName>${escapeXml(relName)}</relationshipName>
        <required>false</required>
        <trackTrending>false</trackTrending>
        <type>Lookup</type>
    </fields>`;
    }
    default:
      return `    <fields>
${head}
        <length>255</length>
        <type>Text</type>
        <unique>false</unique>
    </fields>`;
  }
}

function validationRuleXml(rule) {
  return `    <validationRules>
        <fullName>${escapeXml(rule.name)}</fullName>
        <active>true</active>
        <errorConditionFormula>${escapeXml(rule.formula)}</errorConditionFormula>
        <errorMessage>${escapeXml(rule.errorMessage)}</errorMessage>
    </validationRules>`;
}

function buildBusinessProcessXml(processName, stages, lostStage, includeDefault) {
  const allValues = stages.map(s => s.name);
  if (!allValues.includes(lostStage)) allValues.push(lostStage);
  const valuesXml = allValues.map((v, i) => {
    const defaultLine = includeDefault
      ? `\n            <default>${i === 0 ? 'true' : 'false'}</default>`
      : '';
    return `        <values>
            <fullName>${escapeXml(urlEncodePicklistValue(v))}</fullName>${defaultLine}
        </values>`;
  }).join('\n');
  return `    <businessProcesses>
        <fullName>${escapeXml(processName)}</fullName>
        <description>Generated by Cremanski Superbuilder</description>
        <isActive>true</isActive>
${valuesXml}
    </businessProcesses>`;
}

function buildRecordTypeXml(developerName, label, businessProcessName, stageField, stages, lostStage, includeStagePicklist) {
  let body = `        <fullName>${escapeXml(developerName)}</fullName>
        <active>true</active>`;
  if (businessProcessName) {
    body += `\n        <businessProcess>${escapeXml(businessProcessName)}</businessProcess>`;
  }
  body += `\n        <label>${escapeXml(label)}</label>`;

  if (includeStagePicklist) {
    const allValues = stages.map(s => s.name);
    if (!allValues.includes(lostStage)) allValues.push(lostStage);
    const valuesXml = allValues.map((v, i) =>
      `            <values>
                <fullName>${escapeXml(urlEncodePicklistValue(v))}</fullName>
                <default>${i === 0 ? 'true' : 'false'}</default>
            </values>`
    ).join('\n');
    body += `
        <picklistValues>
            <picklist>${escapeXml(stageField)}</picklist>
${valuesXml}
        </picklistValues>`;
  }

  return `    <recordTypes>
${body}
    </recordTypes>`;
}

// === Standard value sets (Lead Status, Opportunity Stage) ===
function buildOpportunityStageStandardValueSet(stages, lostStage) {
  const allNames = [...stages.map(s => s.name)];
  if (!allNames.includes(lostStage)) allNames.push(lostStage);

  const closedWonRegex = /closed\s*won|^won$/i;
  const lowerLost = lostStage.toLowerCase();

  const nonClosed = allNames.filter(n => !closedWonRegex.test(n) && n.toLowerCase() !== lowerLost);
  const probabilityFor = (name, idx) => {
    if (closedWonRegex.test(name)) return 100;
    if (name.toLowerCase() === lowerLost) return 0;
    const total = nonClosed.length;
    const i = nonClosed.indexOf(name);
    return Math.round(10 + (i / Math.max(total - 1, 1)) * 80);
  };

  const items = allNames.map((name, idx) => {
    const isWon = closedWonRegex.test(name);
    const isLost = name.toLowerCase() === lowerLost;
    const closed = isWon || isLost;
    const forecast = isWon ? 'Closed' : isLost ? 'Omitted' : 'Pipeline';
    return `    <standardValue>
        <fullName>${escapeXml(name)}</fullName>
        <closed>${closed}</closed>
        <forecastCategory>${forecast}</forecastCategory>
        <probability>${probabilityFor(name, idx)}</probability>
        <won>${isWon}</won>
    </standardValue>`;
  }).join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<StandardValueSet xmlns="http://soap.sforce.com/2006/04/metadata">
    <sorted>false</sorted>
${items}
</StandardValueSet>
`;
}

function buildLeadStatusStandardValueSet(stages, lostStage) {
  const allNames = [...stages.map(s => s.name)];
  if (!allNames.includes(lostStage)) allNames.push(lostStage);
  const qualifiedRegex = /^qualified$/i;
  const lowerLost = lostStage.toLowerCase();

  const items = allNames.map(name => {
    const converted = qualifiedRegex.test(name);
    const reviewed = name.toLowerCase() === lowerLost;
    return `    <standardValue>
        <fullName>${escapeXml(name)}</fullName>
        <converted>${converted}</converted>
        <reviewed>${reviewed}</reviewed>
    </standardValue>`;
  }).join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<StandardValueSet xmlns="http://soap.sforce.com/2006/04/metadata">
    <sorted>false</sorted>
${items}
</StandardValueSet>
`;
}

// === Path Assistant XML ===
function buildPathAssistantXml(config) {
  const { objectApiName, stageField, recordType, stages } = config;
  const masterLabel = `${objectApiName.replace(/__c$/, '')} Path`;

  const steps = stages.map(stage => {
    const keyFields = stage.fields.slice(0, MAX_KEY_FIELDS);
    const fieldLines = keyFields.map(f => `        <fieldNames>${escapeXml(f.apiName)}</fieldNames>`).join('\n');
    const guidanceText = stage.guidance ? stage.guidance : '';
    return `    <pathAssistantSteps>
${fieldLines}
        <info>${escapeXml(guidanceText)}</info>
        <picklistValueName>${escapeXml(stage.name)}</picklistValueName>
    </pathAssistantSteps>`;
  }).join('\n');

  const rtLine = recordType
    ? `    <recordTypeName>${escapeXml(recordType)}</recordTypeName>\n`
    : '';

  return `<?xml version="1.0" encoding="UTF-8"?>
<PathAssistant xmlns="http://soap.sforce.com/2006/04/metadata">
    <active>true</active>
    <entityName>${escapeXml(objectApiName)}</entityName>
    <fieldName>${escapeXml(stageField)}</fieldName>
    <masterLabel>${escapeXml(masterLabel)}</masterLabel>
${rtLine}${steps}
</PathAssistant>
`;
}

// === Build the package ===
function buildPackage(config, rules) {
  const { objectType, objectApiName, stageField, lostStage, lostReasonField, stages, recordType } = config;

  // Collect custom fields (those with __c). Standard fields are skipped.
  const customFields = [];
  const seen = new Set();
  for (const stage of stages) {
    for (const f of stage.fields) {
      if (!f.apiName.endsWith('__c')) continue;
      if (seen.has(f.apiName)) continue;
      seen.add(f.apiName);
      customFields.push({ ...f });
    }
  }
  if (lostReasonField.endsWith('__c') && !seen.has(lostReasonField)) {
    seen.add(lostReasonField);
    customFields.push({
      apiName: lostReasonField,
      label: objectType === 'Lead' ? 'Disqualified Reason' : 'Lost Reason',
      type: 'picklist'
    });
  }

  // For CustomObject, also include the stage field as a picklist with the stage values
  if (objectType === 'CustomObject' && stageField.endsWith('__c') && !seen.has(stageField)) {
    seen.add(stageField);
    const stageValues = stages.map(s => s.name);
    if (!stageValues.includes(lostStage)) stageValues.push(lostStage);
    customFields.push({
      apiName: stageField,
      label: 'Status',
      type: 'picklist',
      values: stageValues
    });
  }

  const fieldsXml = customFields.map(fieldXml).join('\n');
  const rulesXml = rules.map(validationRuleXml).join('\n');

  // Build BusinessProcess (Lead/Opportunity only) and RecordType
  let businessProcessName = null;
  let businessProcessXml = '';
  if (objectType === 'Opportunity' || objectType === 'Lead') {
    businessProcessName = `${recordType}_Process`;
    businessProcessXml = buildBusinessProcessXml(businessProcessName, stages, lostStage);
  }
  const recordTypeXmlStr = buildRecordTypeXml(
    recordType,
    recordTypeLabel(recordType),
    businessProcessName,
    stageField,
    stages,
    lostStage,
    objectType === 'CustomObject'
  );

  const innerParts = [fieldsXml, businessProcessXml, recordTypeXmlStr, rulesXml].filter(Boolean);

  // Object metadata
  let objectXml;
  if (objectType === 'CustomObject') {
    const niceLabel = objectApiName.replace(/__c$/, '').replace(/_/g, ' ');
    objectXml = `<?xml version="1.0" encoding="UTF-8"?>
<CustomObject xmlns="http://soap.sforce.com/2006/04/metadata">
    <deploymentStatus>Deployed</deploymentStatus>
    <description>Generated by Cremanski Superbuilder</description>
    <enableActivities>true</enableActivities>
    <enableHistory>true</enableHistory>
    <enableReports>true</enableReports>
    <enableSearch>true</enableSearch>
    <label>${escapeXml(niceLabel)}</label>
    <pluralLabel>${escapeXml(niceLabel)}s</pluralLabel>
    <nameField>
        <label>${escapeXml(niceLabel)} Name</label>
        <type>Text</type>
    </nameField>
    <sharingModel>ReadWrite</sharingModel>
${innerParts.join('\n')}
</CustomObject>
`;
  } else {
    objectXml = `<?xml version="1.0" encoding="UTF-8"?>
<CustomObject xmlns="http://soap.sforce.com/2006/04/metadata">
${innerParts.join('\n')}
</CustomObject>
`;
  }

  // Path Assistant
  const pathXml = buildPathAssistantXml(config);
  const pathName = `${sanitizeMember(objectApiName.replace(/__c$/, ''))}_Path`;

  // Standard value set (only for Lead/Opp)
  let standardValueSetXml = null;
  let standardValueSetName = null;
  if (objectType === 'Opportunity') {
    standardValueSetXml = buildOpportunityStageStandardValueSet(stages, lostStage);
    standardValueSetName = 'OpportunityStage';
  } else if (objectType === 'Lead') {
    standardValueSetXml = buildLeadStatusStandardValueSet(stages, lostStage);
    standardValueSetName = 'LeadStatus';
  }

  // package.xml
  const fieldMembers = customFields.map(f => `        <members>${objectApiName}.${escapeXml(f.apiName)}</members>`).join('\n');
  const ruleMembers = rules.map(r => `        <members>${objectApiName}.${escapeXml(r.name)}</members>`).join('\n');

  let typesBlocks = '';
  if (objectType === 'CustomObject') {
    typesBlocks += `    <types>
        <members>${objectApiName}</members>
        <name>CustomObject</name>
    </types>
`;
  }
  if (customFields.length) {
    typesBlocks += `    <types>
${fieldMembers}
        <name>CustomField</name>
    </types>
`;
  }
  if (rules.length) {
    typesBlocks += `    <types>
${ruleMembers}
        <name>ValidationRule</name>
    </types>
`;
  }
  typesBlocks += `    <types>
        <members>${objectApiName}.${recordType}</members>
        <name>RecordType</name>
    </types>
`;
  if (businessProcessName) {
    typesBlocks += `    <types>
        <members>${objectApiName}.${businessProcessName}</members>
        <name>BusinessProcess</name>
    </types>
`;
  }
  typesBlocks += `    <types>
        <members>${pathName}</members>
        <name>PathAssistant</name>
    </types>
`;
  if (standardValueSetName) {
    typesBlocks += `    <types>
        <members>${standardValueSetName}</members>
        <name>StandardValueSet</name>
    </types>
`;
  }

  const packageXml = `<?xml version="1.0" encoding="UTF-8"?>
<Package xmlns="http://soap.sforce.com/2006/04/metadata">
${typesBlocks}    <version>${SF_API_VERSION}</version>
</Package>
`;

  return {
    objectXml,
    objectFile: `objects/${objectApiName}.object`,
    packageXml,
    pathXml,
    pathFile: `pathAssistants/${pathName}.pathAssistant`,
    standardValueSetXml,
    standardValueSetFile: standardValueSetName ? `standardValueSets/${standardValueSetName}.standardValueSet` : null,
    fieldCount: customFields.length,
    ruleCount: rules.length,
    pathStepCount: stages.length
  };
}

async function buildPackageZip(config, rules) {
  const built = buildPackage(config, rules);
  const zip = new JSZip();
  zip.file('package.xml', built.packageXml);
  zip.file(built.objectFile, built.objectXml);
  zip.file(built.pathFile, built.pathXml);
  if (built.standardValueSetFile) {
    zip.file(built.standardValueSetFile, built.standardValueSetXml);
  }
  const blob = await zip.generateAsync({ type: 'blob' });
  return { blob, ...built };
}

// === Generate flow ===
async function generateRules() {
  const config = readConfigFromUI();
  if (config.stages.length === 0) {
    alert('Add at least one stage with fields before generating.');
    return;
  }
  if (!config.recordType) {
    alert('Record Type Developer Name is required.');
    recordTypeInput.focus();
    return;
  }

  const generateBtn = document.getElementById('generateBtn');
  const originalLabel = generateBtn.textContent;
  generateBtn.disabled = true;
  generateBtn.textContent = 'Generating with Claude...';
  generateBtn.classList.add('opacity-60', 'cursor-not-allowed');

  try {
    const rules = await buildRulesViaAI(config);
    if (!Array.isArray(rules) || rules.length === 0) {
      throw new Error('Claude returned no rules. Check the configuration.');
    }
    const abbr = abbreviateRecordType(config.recordType);
    if (abbr) {
      rules.forEach(r => {
        if (!r.name.startsWith(abbr + '_')) r.name = `${abbr}_${r.name}`;
      });
    }
    lastRules = rules;
    renderRules(rules);

    generateBtn.textContent = 'Building package...';
    const built = await buildPackageZip(config, rules);
    lastPackageBlob = built.blob;
    const fname = `cremanski-${config.objectApiName.toLowerCase().replace(/__c$/, '')}-package.zip`;
    lastPackageName = fname;
    showInstallSection({
      fieldCount: built.fieldCount,
      ruleCount: built.ruleCount,
      pathStepCount: built.pathStepCount,
      objectApiName: config.objectApiName,
      hasStandardValueSet: !!built.standardValueSetFile,
      hasBusinessProcess: config.objectType === 'Opportunity' || config.objectType === 'Lead'
    });
  } catch (e) {
    alert(`Generation failed: ${e.message}`);
    console.error(e);
  } finally {
    generateBtn.disabled = false;
    generateBtn.textContent = originalLabel;
    generateBtn.classList.remove('opacity-60', 'cursor-not-allowed');
  }
}

function showInstallSection({ fieldCount, ruleCount, pathStepCount, objectApiName, hasStandardValueSet, hasBusinessProcess }) {
  const section = document.getElementById('installSection');
  section.classList.remove('hidden');
  document.getElementById('packageFilename').textContent = lastPackageName;
  const parts = [];
  if (fieldCount) parts.push(`${fieldCount} custom field${fieldCount !== 1 ? 's' : ''}`);
  if (ruleCount) parts.push(`${ruleCount} validation rule${ruleCount !== 1 ? 's' : ''}`);
  parts.push('1 record type');
  if (hasBusinessProcess) parts.push('1 business process');
  parts.push(`1 path (${pathStepCount} step${pathStepCount !== 1 ? 's' : ''})`);
  if (hasStandardValueSet) parts.push('1 standard value set');
  document.getElementById('packageSummary').textContent = `${parts.join(' + ')} on ${objectApiName}`;

  const dirName = lastPackageName.replace(/\.zip$/, '');
  document.getElementById('sfdxSandbox').textContent =
`# Authenticate to your sandbox (once)
sf org login web -r https://test.salesforce.com -a my-sandbox

# Unzip the downloaded file, then deploy:
sf project deploy start --metadata-dir ${dirName} -o my-sandbox`;

  document.getElementById('sfdxProd').textContent =
`# Authenticate to production (once)
sf org login web -r https://login.salesforce.com -a my-prod

# Always validate first:
sf project deploy validate --metadata-dir ${dirName} -o my-prod

# Then deploy:
sf project deploy start --metadata-dir ${dirName} -o my-prod`;

  section.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

document.getElementById('downloadPackageBtn').addEventListener('click', () => {
  if (!lastPackageBlob) return;
  const url = URL.createObjectURL(lastPackageBlob);
  const a = document.createElement('a');
  a.href = url;
  a.download = lastPackageName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
});

// === Render rules ===
function renderRules(rules) {
  const container = document.getElementById('rules');
  container.innerHTML = '';
  document.getElementById('outputSection').classList.remove('hidden');

  rules.forEach((rule) => {
    const card = document.createElement('div');
    card.className = 'bg-white rounded-lg border border-slate-200 p-5';
    card.innerHTML = `
      <div class="flex items-center justify-between mb-4 pb-3 border-b border-slate-200">
        <h3 class="font-mono font-semibold navy-text truncate"></h3>
        <button class="copyAllBtn navy-bg text-white text-xs font-medium px-3 py-1.5 rounded transition shrink-0 ml-3">
          Copy all
        </button>
      </div>
      <div class="space-y-4">
        <div data-field="name">
          <div class="flex items-center justify-between mb-1.5">
            <span class="text-xs uppercase font-semibold text-slate-500 tracking-wide">Rule Name</span>
            <button class="copyBtn text-xs gold-text hover:underline font-medium">Copy</button>
          </div>
          <div class="value bg-slate-50 border border-slate-200 px-3 py-2 rounded font-mono text-sm break-all"></div>
        </div>
        <div data-field="errorMessage">
          <div class="flex items-center justify-between mb-1.5">
            <span class="text-xs uppercase font-semibold text-slate-500 tracking-wide">Error Message</span>
            <button class="copyBtn text-xs gold-text hover:underline font-medium">Copy</button>
          </div>
          <div class="value bg-slate-50 border border-slate-200 px-3 py-2 rounded text-sm"></div>
        </div>
        <div data-field="formula">
          <div class="flex items-center justify-between mb-1.5">
            <span class="text-xs uppercase font-semibold text-slate-500 tracking-wide">Error Condition Formula</span>
            <button class="copyBtn text-xs gold-text hover:underline font-medium">Copy</button>
          </div>
          <pre class="value bg-slate-50 border border-slate-200 px-3 py-2 rounded text-sm font-mono whitespace-pre-wrap overflow-x-auto"></pre>
        </div>
      </div>
    `;
    card.querySelector('h3').textContent = rule.name;
    card.querySelector('[data-field="name"] .value').textContent = rule.name;
    card.querySelector('[data-field="errorMessage"] .value').textContent = rule.errorMessage;
    card.querySelector('[data-field="formula"] .value').textContent = rule.formula;

    card.querySelectorAll('[data-field]').forEach(section => {
      const field = section.dataset.field;
      const btn = section.querySelector('.copyBtn');
      btn.addEventListener('click', () => {
        navigator.clipboard.writeText(rule[field]);
        const orig = btn.textContent;
        btn.textContent = 'Copied!';
        setTimeout(() => btn.textContent = orig, 1500);
      });
    });
    card.querySelector('.copyAllBtn').addEventListener('click', () => {
      const text = `Rule Name:\n${rule.name}\n\nError Message:\n${rule.errorMessage}\n\nFormula:\n${rule.formula}`;
      navigator.clipboard.writeText(text);
      const btn = card.querySelector('.copyAllBtn');
      btn.textContent = 'Copied!';
      setTimeout(() => btn.textContent = 'Copy all', 1500);
    });
    container.appendChild(card);
  });
}

document.getElementById('generateBtn').addEventListener('click', generateRules);

document.getElementById('copyAllRulesBtn').addEventListener('click', () => {
  if (!lastRules.length) return;
  const text = lastRules.map(r =>
    `=== ${r.name} ===\n\nError Message:\n${r.errorMessage}\n\nFormula:\n${r.formula}`
  ).join('\n\n----------\n\n');
  navigator.clipboard.writeText(text);
  const btn = document.getElementById('copyAllRulesBtn');
  btn.textContent = 'Copied!';
  setTimeout(() => btn.textContent = 'Copy all', 1500);
});
