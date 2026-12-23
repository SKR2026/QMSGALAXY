/**
 * Automatic exam translation. Questions are written once, in English; the first trainee who picks a language has them
 * translated by Google Cloud Translation (same Google project, no API key) and the text is cached in
 * examTranslations/{assessmentId}_{lang} (Cloud Functions only). Only edited/new sentences are translated again.
 * A translation typed by the administrator in the question editor always wins over the automatic one.
 */
const crypto = require('crypto');

const LANGS = ['hi', 'gu', 'mr', 'ta', 'te', 'kn'];
const hash = s => crypto.createHash('sha1').update(s).digest('hex');

async function googleTranslate(admin, texts, lang) {
  const project = process.env.GCLOUD_PROJECT || process.env.GOOGLE_CLOUD_PROJECT;
  const { access_token: token } = await admin.credential.applicationDefault().getAccessToken();
  const out = [];
  for (let i = 0; i < texts.length;) {                               // request limit: keep each call small
    const batch = []; let size = 0;
    while (i < texts.length && batch.length < 100 && (!batch.length || size + texts[i].length <= 5000)) { size += texts[i].length; batch.push(texts[i++]); }
    const res = await fetch(`https://translation.googleapis.com/v3/projects/${project}:translateText`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ contents: batch, sourceLanguageCode: 'en', targetLanguageCode: lang, mimeType: 'text/plain' }), signal: AbortSignal.timeout(20000)
    });
    if (!res.ok) throw new Error(`Translation API ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const { translations } = await res.json();
    if (translations?.length !== batch.length) throw new Error('Translation API returned an incomplete answer');
    out.push(...translations.map(t => t.translatedText));
  }
  return out;
}

/** → { questionId: { text, options } } in `lang`, for every question of the assessment */
async function translateQuestions({ admin, db, assessmentId, questions, lang }) {
  const manual = q => q.tr?.[lang] || {};
  const need = new Map();                                            // hash → English sentence with no typed translation
  for (const q of questions) {
    const m = manual(q);
    if (!m.text && q.text) need.set(hash(q.text), q.text);
    q.options.forEach((o, j) => { if (!m.options?.[j] && o) need.set(hash(o), o); });
  }
  const ref = db.doc(`examTranslations/${assessmentId}_${lang}`), cached = (await ref.get()).data()?.strings || {};
  const strings = {}, missing = [];
  for (const [h, s] of need) if (cached[h]) strings[h] = cached[h]; else missing.push([h, s]);
  if (missing.length) {
    const done = await googleTranslate(admin, missing.map(x => x[1]), lang);
    missing.forEach(([h], i) => { strings[h] = done[i]; });
    await ref.set({ assessmentId, lang, strings, updatedAt: Date.now() });
  }
  const pick = (typed, en) => typed || strings[hash(en)] || en;
  return Object.fromEntries(questions.map(q => [q.id, { text: pick(manual(q).text, q.text), options: q.options.map((o, j) => pick(manual(q).options?.[j], o)) }]));
}

module.exports = { LANGS, translateQuestions };
