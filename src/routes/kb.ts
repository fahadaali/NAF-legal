// إدارة قاعدة المعرفة (للمسؤول) — §6
import { Hono } from 'hono';
import { FRAMED_FILE_HEADER } from '../lib/framedFile';
import { requireAuth, requireAdmin, audit } from '../lib/auth';
import { uuid } from '../lib/crypto';
import { extractText } from '../lib/extract';
import { callClaude } from '../lib/claude';
import { ingestDocument } from '../ingest';
import { deleteVectors } from '../lib/legal';
import type { Env, Variables } from '../types';
import { riyadhToday } from '../lib/today';

const app = new Hono<{ Bindings: Env; Variables: Variables }>();
app.use('*', requireAuth, requireAdmin);

/* حدود الرفع — كما في `routes/files.ts` وبالقيم نفسها.
   وكان هذا المسار بلا حارسٍ واحد: البايتات تمضي إلى `extractText` ثم إلى
   `base64` في ذاكرة العامل، وحدُّها مئةٌ وثمانيةٌ وعشرون ميغابايت. ومسؤولٌ
   يرفع ملفاً كبيراً سهواً يُسقط الطلب بلا رسالة تقول ما وقع.

   والقائمة أضيق من قائمة المرفقات: قاعدة المعرفة نصوصٌ نظامية، فلا صور. */
const MAX_SIZE = 15 * 1024 * 1024; // 15MB
const ALLOWED_EXT = ['pdf', 'txt', 'md', 'docx'];

// قائمة وثائق قاعدة المعرفة
//
// و`vectorize` معها في الردّ نفسه: حالُ الوثيقة في الفهرس لا تُقرأ إلا
// بمعرفة أن الفهرس قائم أصلاً — `pending` مع فهرسٍ مهيّأ عملٌ يجري، ومعه
// غيرَ مهيّأ انتظارٌ لا ينتهي بلا تدخّل. وردُّها هنا يجنّب الشاشة نداءً
// ثانياً لتعرف أي الحالين تعرض.
app.get('/documents', async (c) => {
  const rows = await c.env.DB.prepare(
    `SELECT id, title, source_authority, decree_number, issue_date, status, category,
            version, last_verified, needs_update, chunk_count, ingest_status, r2_key, created_at
     FROM kb_documents ORDER BY created_at DESC LIMIT 200`
  ).all();
  /* `pending` وحدها لا معها `processing` — العدد المعروض هو ما يصرّفه الزرّ.
     `/documents/embed-pending` يختار `pending` فقط، فوثيقةٌ في `processing`
     تُعدّ ولا تُصرَّف: يضغط المسؤول «تضمين الآن» فلا ينقص العدد. و`processing`
     حالٌ عابرة بثوانٍ — `ingestDocument` يضمن ألّا تبقى — فغيابُها عن العدّ
     لحظةٌ لا تُلحَظ، ووجودُها فيه لغزٌ يبقى. */
  const pending = await c.env.DB.prepare(
    "SELECT COUNT(*) AS n FROM kb_documents WHERE ingest_status = 'pending'"
  ).first<{ n: number }>();
  return c.json({
    documents: rows.results,
    vectorize: !!c.env.VECTORIZE,
    pending_embeddings: pending?.n ?? 0,
  });
});

/**
 * يصرّف الوثائق المنتظرة للتضمين — بعد تهيئة الفهرس المتجهي مثلاً.
 *
 * نظيرُ `/legal/embed-pending`، ومسارُه غيرُ مساره: المستورَد مقاطعُ في جدول
 * واحد تُضمَّن دفعةً، والوثيقة المرفوعة تُقطَّع وحدها ثم تُضمَّن. فزرٌّ واحد
 * في الشاشة يصرّف الطابورين، ولكلٍّ نداؤه.
 *
 * **والسقف على الوثائق لا على المقاطع.** لكل وثيقة تقطيعٌ ونداءٌ إلى نموذج
 * التضمين وآخر إلى الفهرس، وللنداء الواحد حدُّه — فتُصرَّف قلّةٌ ويُقال كم
 * بقي، وتُعاد الكرّة.
 */
app.post('/documents/embed-pending', async (c) => {
  if (!c.env.VECTORIZE) {
    return c.json({ embedded: 0, remaining: 0, skipped: 'الفهرس المتجهي غير مهيّأ' });
  }
  const limit = Math.min(Math.max(Number(c.req.query('limit') ?? 5), 1), 20);
  const rows = await c.env.DB.prepare(
    "SELECT id FROM kb_documents WHERE ingest_status = 'pending' ORDER BY created_at LIMIT ?"
  )
    .bind(limit)
    .all<{ id: string }>();

  let embedded = 0;
  let failed = 0;
  for (const row of rows.results ?? []) {
    // وثيقةٌ تتعثّر لا توقف أخواتها: `ingestDocument` يَسِمها `error` بنفسه،
    // وهو ما يظهر في عمودها. والرمي هنا يُسقط ما بقي من الدفعة بلا سبب.
    //
    // ويُقرأ ما ردّه لا يُفترض النجاح: كان كلُّ نداءٍ يُعدّ مضمَّناً — وفيه
    // ما انتهى إلى `error` — فتقول الشاشة «ضُمِّنت خمس» وعمودُها يقول
    // «تعذّر التضمين» في اثنتين منها.
    try {
      if ((await ingestDocument(c.env, row.id)) === 'ready') embedded += 1;
      else failed += 1;
    } catch {
      failed += 1;
    }
  }

  const left = await c.env.DB.prepare(
    "SELECT COUNT(*) AS n FROM kb_documents WHERE ingest_status = 'pending'"
  ).first<{ n: number }>();
  await audit(c, 'kb.embed_pending', 'kb', { embedded, failed, remaining: left?.n ?? 0 });
  return c.json({ embedded, failed, remaining: left?.n ?? 0 });
});

// رفع وثيقة نظام: ملف أو نص → تخزين + استخراج + تصنيف تلقائي + جدولة التضمين
app.post('/documents', async (c) => {
  const form = await c.req.formData();
  const file = form.get('file');
  const pastedText = (form.get('text')?.toString() ?? '').trim();
  const providedTitle = (form.get('title')?.toString() ?? '').trim();

  const id = uuid();
  let r2Key: string;
  let text = '';
  let sampleName: string;

  if (file instanceof File) {
    // ── وضع الملف ──
    if (file.size > MAX_SIZE) return c.json({ error: 'حجم الملف يتجاوز الحد (15MB)' }, 413);
    const ext = (file.name.split('.').pop() ?? '').toLowerCase();
    const isDocx = ext === 'docx' || file.type.includes('officedocument.wordprocessingml');
    if (!ALLOWED_EXT.includes(ext) && !isDocx) {
      return c.json({ error: 'يُقبل هنا PDF و Word والنصّ و Markdown' }, 415);
    }
    const buf = await file.arrayBuffer();
    r2Key = `kb/${id}-${file.name.replace(/[^\w.\-؀-ۿ]/g, '_')}`;
    await c.env.R2.put(r2Key, buf, { httpMetadata: { contentType: file.type || 'application/octet-stream' } });
    try {
      text = await extractText(c.env, buf, file.type, file.name);
    } catch {}
    sampleName = file.name;
  } else if (pastedText) {
    // ── وضع النص الملصوق ──
    text = pastedText;
    const safeTitle = (providedTitle || 'نص').replace(/[^\w.\-؀-ۿ]/g, '_').slice(0, 60);
    r2Key = `kb/${id}-${safeTitle}.txt`;
    await c.env.R2.put(r2Key, text, { httpMetadata: { contentType: 'text/plain; charset=utf-8' } });
    sampleName = providedTitle || 'نص ملصوق';
  } else {
    return c.json({ error: 'أرفِق ملفًا أو الصق نصًّا' }, 400);
  }

  // تصنيف تلقائي عبر Claude
  const meta = await classifyDocument(c.env, sampleName, text.slice(0, 6000));

  await c.env.DB.prepare(
    `INSERT INTO kb_documents
     (id, title, source_authority, decree_number, issue_date, status, category, version, r2_key, last_verified, needs_update, ingest_status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, 0, 'pending', ?)`
  )
    .bind(
      id,
      providedTitle || meta.title || sampleName,
      meta.source_authority ?? null,
      meta.decree_number ?? null,
      meta.issue_date ?? null,
      meta.status ?? 'active',
      meta.category ?? null,
      r2Key,
      Date.now(),
      Date.now()
    )
    .run();

  // خزّن النص المستخرَج للتضمين
  await c.env.R2.put(`kb-text/${id}.txt`, text);

  c.executionCtx.waitUntil(ingestDocument(c.env, id));
  await audit(c, 'kb.upload', id, { title: providedTitle || meta.title, category: meta.category, mode: file instanceof File ? 'file' : 'text' });
  return c.json({ id, metadata: meta, ingest_status: 'pending' });
});

// تعديل بيانات وصفية يدويًا
app.patch('/documents/:id', async (c) => {
  const id = c.req.param('id');
  const body = await c.req.json().catch(() => ({}));
  const fields = ['title', 'source_authority', 'decree_number', 'issue_date', 'status', 'category'];
  const updates = fields.filter((f) => body[f] !== undefined);
  if (!updates.length) return c.json({ error: 'لا تحديثات' }, 400);
  const sql = `UPDATE kb_documents SET ${updates.map((f) => `${f} = ?`).join(', ')} WHERE id = ?`;
  await c.env.DB.prepare(sql).bind(...updates.map((f) => body[f]), id).run();
  await audit(c, 'kb.update', id, body);
  return c.json({ ok: true });
});

// حذف وثيقة + متجهاتها
app.delete('/documents/:id', async (c) => {
  const id = c.req.param('id');
  const doc = await c.env.DB.prepare('SELECT r2_key, chunk_count FROM kb_documents WHERE id = ?')
    .bind(id)
    .first<{ r2_key: string; chunk_count: number }>();
  if (!doc) return c.json({ error: 'غير موجودة' }, 404);

  // حذف المتجهات: بمعرّفاتها في مساحة الوثائق، وبالقديمة قبل الهجرة 0040.
  const fresh = await c.env.DB.prepare('SELECT id FROM kb_doc_chunks WHERE document_id = ?')
    .bind(id)
    .all<{ id: string }>();
  const ids = [
    ...(fresh.results ?? []).map((r) => r.id),
    ...Array.from({ length: doc.chunk_count ?? 0 }, (_, i) => `${id}:${i}`),
  ];
  if (ids.length) await deleteVectors(c.env, ids, 'kb-document');
  if (doc.r2_key) await c.env.R2.delete(doc.r2_key).catch(() => {});
  await c.env.R2.delete(`kb-text/${id}.txt`).catch(() => {});
  await c.env.DB.prepare('DELETE FROM kb_documents WHERE id = ?').bind(id).run();

  await audit(c, 'kb.delete', id, {});
  return c.json({ ok: true });
});

// ── الاطلاع على المحتوى: النص المستخرَج والملف الأصلي (PDF/DOCX) ──
// GET حتى تعمل مع فتح المتصفّح مباشرةً (الجلسة عبر الكوكي).
app.get('/documents/:id/text', async (c) => {
  const id = c.req.param('id');
  const obj = await c.env.R2.get(`kb-text/${id}.txt`);
  if (!obj) return c.text('لا يوجد نص مستخرَج لهذه الوثيقة.', 404);
  return new Response(obj.body, { headers: { 'content-type': 'text/plain; charset=utf-8', 'content-disposition': 'inline' } });
});

app.get('/documents/:id/file', async (c) => {
  const id = c.req.param('id');
  const doc = await c.env.DB.prepare('SELECT r2_key, title FROM kb_documents WHERE id = ?')
    .bind(id)
    .first<{ r2_key: string | null; title: string }>();
  if (!doc?.r2_key) return c.text('لا يوجد ملف أصلي لهذه الوثيقة.', 404);
  return serveR2File(c, doc.r2_key, doc.title);
});

// نص/ملف نسخة محدّدة
app.get('/documents/:id/versions/:vid/text', async (c) => {
  const v = await c.env.DB.prepare('SELECT text_r2_key FROM kb_document_versions WHERE id = ? AND kb_document_id = ?')
    .bind(c.req.param('vid'), c.req.param('id'))
    .first<{ text_r2_key: string | null }>();
  if (!v?.text_r2_key) return c.text('لا يوجد نص لهذه النسخة.', 404);
  const obj = await c.env.R2.get(v.text_r2_key);
  if (!obj) return c.text('النص غير متوفّر.', 404);
  return new Response(obj.body, { headers: { 'content-type': 'text/plain; charset=utf-8', 'content-disposition': 'inline' } });
});

app.get('/documents/:id/versions/:vid/file', async (c) => {
  const v = await c.env.DB.prepare('SELECT file_r2_key FROM kb_document_versions WHERE id = ? AND kb_document_id = ?')
    .bind(c.req.param('vid'), c.req.param('id'))
    .first<{ file_r2_key: string | null }>();
  if (!v?.file_r2_key) return c.text('لا يوجد ملف أصلي لهذه النسخة.', 404);
  return serveR2File(c, v.file_r2_key, 'version');
});

// يخدم كائن R2 بنوع المحتوى المخزَّن (عرض داخلي للـ PDF/الصور)
async function serveR2File(c: any, key: string, name: string): Promise<Response> {
  const obj = await c.env.R2.get(key);
  if (!obj) return c.text('الملف غير متوفّر.', 404);
  const ct = obj.httpMetadata?.contentType || guessType(key);
  return new Response(obj.body, {
    headers: {
      'content-type': ct,
      'content-disposition': `inline; filename="${encodeURIComponent(name)}"`,
      /* يُعرض في إطار المنصة (`KbViewer`). ونوعُه كما رُفع لا من جدولٍ مضبوط، فما
         ليس PDF معزولٌ: صفحةٌ أو SVG رُفع بنوعه لا يعمل فيه نصٌّ بصلاحيات المنصة. */
      [FRAMED_FILE_HEADER]: ct.startsWith('application/pdf') ? 'pdf' : 'sandbox',
    },
  });
}

function guessType(key: string): string {
  const ext = (key.split('.').pop() ?? '').toLowerCase();
  const map: Record<string, string> = {
    pdf: 'application/pdf',
    docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    txt: 'text/plain; charset=utf-8',
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    webp: 'image/webp',
  };
  return map[ext] ?? 'application/octet-stream';
}

// ── إصدارات الأنظمة (§5): رفع نسخة جديدة مع حفظ القديمة ──
app.get('/documents/:id/versions', async (c) => {
  const id = c.req.param('id');
  const rows = await c.env.DB.prepare(
    'SELECT id, version, effective_from, effective_to, note, file_r2_key, created_at FROM kb_document_versions WHERE kb_document_id = ? ORDER BY version DESC'
  )
    .bind(id)
    .all();
  return c.json({ versions: rows.results });
});

app.post('/documents/:id/versions', async (c) => {
  const id = c.req.param('id');
  const doc = await c.env.DB.prepare('SELECT title, version, r2_key FROM kb_documents WHERE id = ?')
    .bind(id)
    .first<{ title: string; version: number; r2_key: string | null }>();
  if (!doc) return c.json({ error: 'غير موجودة' }, 404);

  const form = await c.req.formData();
  const file = form.get('file');
  const effectiveFrom = form.get('effective_from')?.toString() ?? null;
  const note = form.get('note')?.toString() ?? null;
  if (!(file instanceof File)) return c.json({ error: 'لم يُرفَق ملف النسخة الجديدة' }, 400);
  // حدّا رفع الوثيقة نفسهما: كان هذا المسار وحده بلا حدٍّ للحجم ولا للنوع، فيبلغ
  // ملفٌّ ضخمٌ أو غيرُ مقروءٍ R2 والاستخراجَ باسم «نسخة أحدث».
  if (file.size > MAX_SIZE) return c.json({ error: 'حجم الملف يتجاوز الحد (15MB)' }, 413);
  {
    const ext = (file.name.split('.').pop() ?? '').toLowerCase();
    const isDocx = ext === 'docx' || file.type.includes('officedocument.wordprocessingml');
    if (!ALLOWED_EXT.includes(ext) && !isDocx) return c.json({ error: 'يُقبل هنا PDF و Word والنصّ و Markdown' }, 415);
  }

  // 1) احفظ النص والملف الحاليين كنسخة سابقة (effective_to = الآن)
  const oldText = await c.env.R2.get(`kb-text/${id}.txt`);
  const now = Date.now();
  const oldVersion = doc.version ?? 1;
  if (oldText) {
    const oldKey = `kb-text/${id}.v${oldVersion}.txt`;
    await c.env.R2.put(oldKey, await oldText.text());
    await c.env.DB.prepare(
      `INSERT INTO kb_document_versions (id, kb_document_id, version, text_r2_key, file_r2_key, effective_to, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
      .bind(uuid(), id, oldVersion, oldKey, doc.r2_key, riyadhToday(new Date(now)), 'أُرشِفت عند رفع نسخة أحدث', now)
      .run();
  }

  // 2) استخرج نص النسخة الجديدة وخزّنه، وبمّط رقم الإصدار
  const buf = await file.arrayBuffer();
  const r2Key = `kb/${id}-v${oldVersion + 1}-${file.name.replace(/[^\w.\-؀-ۿ]/g, '_')}`;
  await c.env.R2.put(r2Key, buf, { httpMetadata: { contentType: file.type } });
  let text = '';
  try {
    text = await extractText(c.env, buf, file.type, file.name);
  } catch {}
  await c.env.R2.put(`kb-text/${id}.txt`, text);

  await c.env.DB.prepare(
    "UPDATE kb_documents SET version = ?, r2_key = ?, ingest_status = 'pending', needs_update = 0, last_verified = ? WHERE id = ?"
  )
    .bind(oldVersion + 1, r2Key, now, id)
    .run();
  await c.env.DB.prepare(
    `INSERT INTO kb_document_versions (id, kb_document_id, version, text_r2_key, file_r2_key, effective_from, note, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(uuid(), id, oldVersion + 1, `kb-text/${id}.txt`, r2Key, effectiveFrom, note ?? 'النسخة السارية', now)
    .run();

  c.executionCtx.waitUntil(ingestDocument(c.env, id));
  await audit(c, 'kb.new_version', id, { version: oldVersion + 1 });
  return c.json({ ok: true, version: oldVersion + 1 });
});

// إعادة تصنيف/إعادة تضمين
app.post('/documents/:id/reingest', async (c) => {
  const id = c.req.param('id');
  await c.env.DB.prepare("UPDATE kb_documents SET ingest_status = 'pending' WHERE id = ?").bind(id).run();
  c.executionCtx.waitUntil(ingestDocument(c.env, id));
  await audit(c, 'kb.reingest', id, {});
  return c.json({ ok: true });
});

// تصنيف وثيقة نظامية عبر Claude
async function classifyDocument(env: Env, filename: string, sample: string) {
  const system = `أنت مصنّف وثائق نظامية سعودية. استخرج البيانات الوصفية من الوثيقة وأعِدها بصيغة JSON فقط:
{
  "title": "اسم النظام/اللائحة الرسمي",
  "source_authority": "الجهة المُصدِرة",
  "decree_number": "رقم المرسوم الملكي أو القرار إن وُجد وإلا null",
  "issue_date": "تاريخ الإصدار إن وُجد (YYYY-MM-DD أو الهجري كما ورد) وإلا null",
  "status": "active | amended | repealed",
  "category": "أحد: مرافعات | معاملات مدنية | عمل | شركات | جزائي | إثبات | جمعيات | تجاري | ملكية فكرية | أخرى"
}`;
  try {
    const { text } = await callClaude(env, {
      model: env.ANALYSIS_MODEL,
      system,
      messages: [{ role: 'user', content: `اسم الملف: ${filename}\n\nعيّنة من المحتوى:\n${sample}` }],
      effort: 'low', // تصنيفُ وثيقةٍ من عيّنتها — خرجُه JSON قصير
      max_tokens: 4096,
    });
    const m = text.match(/\{[\s\S]*\}/);
    return m ? JSON.parse(m[0]) : { title: filename };
  } catch {
    return { title: filename };
  }
}

export default app;
