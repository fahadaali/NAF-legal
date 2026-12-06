// تتبّع الأنظمة عبر Cron — §7
// يفحص المصادر الرسمية بحثًا عن تعديلات/أنظمة جديدة ويضع علامة «يحتاج مراجعة».
import { callClaude, webSearchTool, TRACKING_DOMAINS } from './lib/claude';
import { notify } from './lib/notify';
import { dualDate } from './lib/hijri';
import {
  embedPending, vectorHealth, vectorCheck, recoverStaleBatches,
  drainVectorDeletes, startVectorSweep, stepVectorSweep,
} from './lib/legal';
import { extractPendingLinks } from './lib/research/links';
import { stemPending } from './lib/research/stem';
import { reindexDocuments } from './lib/research/documents';
import { tagPendingArticles } from './lib/research/issues';
import { ingestDocument } from './ingest';
import { markStalled } from './lib/attachmentExtraction';
import type { Env } from './types';
import { COUNT_FORMS, formatCount } from './lib/count';
import { daysUntil, riyadhDayPlus } from './lib/today';

/**
 * مراحل التنبيه عن موعد — والتنبيه يقع عند تبدّلها وحده.
 *
 * والحدود `<=` لا `===`: موعدٌ يُنشأ قبل استحقاقه بخمسة أيام يأخذ تنبيه
 * `d7` في أوّل ليلة، ولو كانت المقارنة تامّةً لسقط عنه ذلك التنبيه ثم `d3`
 * لأن الرقم سبعة لم يمرّ عليه أصلاً. وكذلك ليلةٌ يتعطّل فيها المؤقّت: ما
 * فات من مراحل لا يُبعث دفعةً، ويأخذ الموعد مرحلته الحالية وحدها.
 */
type NoticeStage = 'd7' | 'd3' | 'd1' | 'due' | 'overdue';

export function stageFor(daysLeft: number): NoticeStage | null {
  if (daysLeft < 0) return 'overdue';
  if (daysLeft === 0) return 'due';
  if (daysLeft <= 1) return 'd1';
  if (daysLeft <= 3) return 'd3';
  if (daysLeft <= 7) return 'd7';
  return null;
}

/**
 * تنبيهات المواعيد النظامية — عند تبدّل المرحلة لا كلَّ ليلة.
 *
 * كان الشرط `due_date <= today+7` مع حاجزٍ عشرين ساعة، أي تنبيهٌ يوميّ طوال
 * الأسبوع **ثم يوميّاً إلى الأبد** ما دام الموعد `open`. والتعليق يقول
 * «قبل 7 و3 و1 يوم ومتأخّرة»، وهو ما صار يقع فعلاً: خمسةُ إشعاراتٍ على
 * الأكثر عن موعدٍ واحد، والفائتُ يُنبَّه عنه مرّةً ثم يسكن.
 *
 * ويبتلع خطأه كأخواته: المهامّ تُشغَّل معاً، ورميةٌ من واحدة كانت تُسقط
 * البقية — وهذه وحدها كانت بلا `try` أصلاً.
 */
export async function runDeadlineReminders(env: Env): Promise<{ notified: number }> {
  try {
    // اليوم بتوقيت الرياض لا غرينتش: الـWorker يعمل بغرينتش، فكان التذكير
    // بين منتصف الليل والثالثة فجراً يحسب الموعد بيومٍ زائد (§8).
    const now = new Date();
    const in7 = riyadhDayPlus(7, now);

    const rows = await env.DB.prepare(
      `SELECT d.id, d.user_id, d.title, d.due_date, d.due_hijri, d.notified_stage, u.email
       FROM deadlines d LEFT JOIN users u ON u.id = d.user_id
       WHERE d.status = 'open' AND d.due_date <= ?`
    )
      .bind(in7)
      .all<{
        id: string;
        user_id: string;
        title: string;
        due_date: string;
        due_hijri: string | null;
        notified_stage: string | null;
        email: string | null;
      }>();

    let notified = 0;
    for (const d of rows.results ?? []) {
      const daysLeft = daysUntil(d.due_date, now);
      const stage = stageFor(daysLeft);
      // مرحلةٌ أُرسلت من قبل لا تُعاد. و`null` موعدٌ أبعد من الأسبوع.
      if (!stage || stage === d.notified_stage) continue;

      const when = d.due_hijri ? `${d.due_date} (${d.due_hijri})` : dualDate(d.due_date);
      /* والعنوان بلا رمزٍ تصويريّ: يُعرض في شارة الإشعارات داخل المنصة —
         واجهةً لا رسالةَ قناةٍ خارجية — وحظرُ الإيموجي في الواجهات (§3) لا
         استثناء له هنا. والسلسلة واحدة تخدم الشارة والبريد معاً، فلا يُفرَّق
         بينهما برمزٍ يسقط في أحدهما. والحالُ يُقرأ من الكلمة نفسها. */
      const title =
        stage === 'overdue'
          ? `فات الميعاد: ${d.title}`
          : stage === 'due'
            ? `ينتهي اليوم: ${d.title}`
            : `بقي ${formatCount(daysLeft, COUNT_FORMS.day)}: ${d.title}`;

      await notify(env, {
        userId: d.user_id,
        kind: 'deadline',
        title,
        body: `تاريخ الاستحقاق: ${when}`,
        email: d.email ?? undefined,
      });
      await env.DB.prepare('UPDATE deadlines SET notified_at = ?, notified_stage = ? WHERE id = ?')
        .bind(Date.now(), stage, d.id)
        .run();
      notified++;
    }
    return { notified };
  } catch (e: any) {
    console.error('deadline reminders failed:', e?.message ?? e);
    return { notified: 0 };
  }
}

export interface ScanResult {
  checked: number;
  flagged: number;
}

export async function runTrackingScan(env: Env): Promise<ScanResult> {
  const docs = await env.DB.prepare(
    "SELECT id, title, category FROM kb_documents WHERE status != 'repealed' ORDER BY last_verified ASC LIMIT 10"
  ).all<{ id: string; title: string; category: string | null }>();

  let flagged = 0;
  const now = Date.now();

  for (const doc of docs.results ?? []) {
    try {
      const finding = await checkRegulation(env, doc.title);

      /* صفٌّ واحد للوثيقة يُحدَّث، لا صفٌّ في كل ليلة.
         كان الإدراج بمعرّفٍ جديد في كل تشغيل، فتُعرض الوثيقة في اللوحة
         مكرَّرةً بعدد الليالي — و«اعتماد المراجعة» يمحو واحداً فيعود غيره.
         والفريد على `kb_document_id` من هجرة `0022` هو ما يجعل هذا ممكناً.

         والحالُ لا يُرفع على مراجعةٍ اعتُمدت ما دام الرصد هو الرصد نفسه:
         المراجع قرأ هذا التعديل بعينه وأقرّه، وإعادةُ رفعه كل ليلةٍ تُلغي
         معنى الاعتماد. فإن تبدّل النصّ — تعديلٌ آخر صدر — عاد إلى الطابور. */
      const status = finding.changed ? 'needs_review' : 'ok';
      await env.DB.prepare(
        `INSERT INTO regulation_tracking
           (id, kb_document_id, last_checked, change_detected, change_summary, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(kb_document_id) DO UPDATE SET
           last_checked    = excluded.last_checked,
           change_detected = excluded.change_detected,
           change_summary  = excluded.change_summary,
           status = CASE
             WHEN excluded.change_detected = 0 THEN 'ok'
             WHEN regulation_tracking.status = 'ok'
              AND regulation_tracking.change_summary IS excluded.change_summary THEN 'ok'
             ELSE 'needs_review'
           END`
      )
        .bind(crypto.randomUUID(), doc.id, now, finding.changed ? 1 : 0, finding.summary, status, now)
        .run();

      if (finding.changed) {
        // والراية على الوثيقة تتبع حالَ صفّها بعد الدمج، لا نتيجةَ الرصد
        // وحدها: رصدٌ اعتُمد من قبل لا يُعيد إشعال «يحتاج تحديثاً».
        const row = await env.DB.prepare('SELECT status FROM regulation_tracking WHERE kb_document_id = ?')
          .bind(doc.id)
          .first<{ status: string }>();
        if (row?.status === 'needs_review') {
          await env.DB.prepare('UPDATE kb_documents SET needs_update = 1 WHERE id = ?').bind(doc.id).run();
          flagged++;
        }
      } else {
        await env.DB.prepare('UPDATE kb_documents SET last_verified = ? WHERE id = ?').bind(now, doc.id).run();
      }
    } catch (e) {
      console.error('فشل فحص التتبّع:', doc.title, e);
    }
  }

  return { checked: docs.results?.length ?? 0, flagged };
}

// ── خلاصة أخبار جريدة أم القرى عبر خلاصة RSS الرسمية (§5) ──
const UQN_RSS_URL = 'https://www.uqn.gov.sa/rssFeed/21';

export async function runNewsDigest(env: Env): Promise<{ found: number }> {
  let found = 0;
  // (1) جريدة أم القرى — عبر خلاصة RSS الرسمية (لا تحتاج مفتاح Claude)
  try {
    const res = await fetch(UQN_RSS_URL, {
      headers: { 'user-agent': 'Mozilla/5.0 (compatible; NafAdvisorBot/1.0)', accept: 'application/rss+xml, application/xml, text/xml' },
    });
    if (res.ok) {
      const items = parseRss(await res.text());
      for (const it of items.slice(0, 25)) {
        if (it.title && (await addNewsItem(env, it.title, it.summary ?? null, it.url ?? null, it.published ?? null))) found++;
      }
    } else {
      console.error('فشل جلب خلاصة أم القرى:', res.status);
    }
  } catch (e) {
    console.error('فشل خلاصة أم القرى:', e);
  }

  // (2) هيئة الخبراء بمجلس الوزراء + المركز الوطني للوثائق — عبر بحث Claude المقيّد
  if (env.ANTHROPIC_API_KEY) {
    found += await scanOfficialNewRegulations(env);
  }

  return { found };
}

// يُدرج عنصر خلاصة إن لم يكن مكرَّرًا؛ يعيد true عند الإضافة
async function addNewsItem(env: Env, title: string, summary: string | null, url: string | null, published: string | null): Promise<boolean> {
  const exists = await env.DB.prepare('SELECT id FROM news_digest WHERE title = ?').bind(title).first();
  if (exists) return false;
  await env.DB.prepare(
    'INSERT INTO news_digest (id, title, summary, url, published, kind, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)'
  )
    .bind(crypto.randomUUID(), title, summary, url, published, classifyKind(title + ' ' + (summary ?? '')), Date.now())
    .run();
  return true;
}

// يسأل Claude عن أحدث الأنظمة/اللوائح من هيئة الخبراء والمركز الوطني (بحث مقيّد بنطاقاتهما)
async function scanOfficialNewRegulations(env: Env): Promise<number> {
  const system = `أنت راصد تشريعي. ابحث في المصدرين الرسميين حصريًا:
هيئة الخبراء بمجلس الوزراء (boe.gov.sa) والمركز الوطني للوثائق والمحفوظات (ncar.gov.sa)،
عن أحدث ما صدر من أنظمة أو لوائح **جديدة أو محدَّثة** خلال الفترة الأخيرة.
أعِد JSON فقط: {"items":[{"title":"...","summary":"رقم المرسوم/القرار وتاريخه","url":"...","published":"..."}]} بحدّ أقصى 10 عناصر.`;
  try {
    const { text } = await callClaude(env, {
      model: env.ANALYSIS_MODEL,
      system,
      messages: [{ role: 'user', content: 'ما أحدث الأنظمة واللوائح الجديدة أو المحدَّثة من هيئة الخبراء والمركز الوطني للوثائق؟' }],
      tools: [webSearchTool(['boe.gov.sa', 'laws.boe.gov.sa', 'ncar.gov.sa'])],
      // مسحٌ ليليّ يجمع عناوين ما صدر — الحكم على كل نظام يأتي بعده.
      effort: 'medium',
      max_tokens: 4096,
    });
    const m = text.match(/\{[\s\S]*\}/);
    if (!m) return 0;
    const items: any[] = JSON.parse(m[0]).items ?? [];
    let n = 0;
    for (const it of items.slice(0, 10)) {
      if (it.title && (await addNewsItem(env, it.title, it.summary ?? null, it.url ?? null, it.published ?? null))) n++;
    }
    return n;
  } catch (e) {
    console.error('فشل رصد هيئة الخبراء/المركز الوطني:', e);
    return 0;
  }
}

interface RssItem {
  title: string;
  url?: string;
  summary?: string;
  published?: string;
}

// محلّل RSS مبسّط (بلا اعتماديات): يستخرج عناصر <item>
function parseRss(xml: string): RssItem[] {
  const items: RssItem[] = [];
  const blocks = xml.match(/<item[\s\S]*?<\/item>/gi) ?? [];
  for (const b of blocks) {
    items.push({
      title: clean(pick(b, 'title')),
      url: clean(pick(b, 'link')),
      summary: clean(pick(b, 'description')),
      published: clean(pick(b, 'pubDate')),
    });
  }
  return items;
}

function pick(block: string, tag: string): string {
  const re = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, 'i');
  const m = block.match(re);
  return m ? m[1] : '';
}

function clean(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
    .replace(/\s+/g, ' ')
    .trim();
}

function classifyKind(text: string): string {
  if (/نظام جديد|إصدار نظام|الموافقة على نظام/.test(text)) return 'new_regulation';
  if (/تعديل|تعدیل|استبدال المادة|إلغاء المادة/.test(text)) return 'amendment';
  return 'other';
}

// يسأل Claude مع بحث مقيّد بالمصادر الرسمية
async function checkRegulation(env: Env, title: string): Promise<{ changed: boolean; summary: string }> {
  const system = `أنت مراقب تشريعات سعودي. باستخدام البحث في المصادر الرسمية الثلاثة حصريًا:
جريدة أم القرى (uqn.gov.sa) · المركز الوطني للوثائق والمحفوظات (ncar.gov.sa) · هيئة الخبراء بمجلس الوزراء (boe.gov.sa)،
تحقّق مما إذا صدر تعديل أو تحديث حديث على النظام/اللائحة المذكورة.
أعِد JSON فقط: {"changed": true|false, "summary": "ملخّص التغيير مع رقم المرسوم/القرار وتاريخه ورابط المصدر إن وُجد، أو 'لا تغييرات مرصودة'"}`;

  const { text } = await callClaude(env, {
    model: env.ANALYSIS_MODEL,
    system,
    messages: [{ role: 'user', content: `النظام: ${title}\nهل صدر تعديل أو تحديث رسمي حديث عليه؟` }],
    tools: [webSearchTool(TRACKING_DOMAINS)],
    // «هل عُدِّل هذا النظام؟» حكمٌ يُبنى عليه تنبيهُ مراجعةٍ لمحامٍ.
    effort: 'medium',
    max_tokens: 4096,
  });

  const m = text.match(/\{[\s\S]*\}/);
  if (m) {
    try {
      const parsed = JSON.parse(m[0]);
      return { changed: !!parsed.changed, summary: parsed.summary ?? '' };
    } catch {}
  }
  return { changed: false, summary: 'تعذّر تحليل نتيجة الفحص' };
}

// ── تصريف تضمين المقاطع النظامية المستوردة ──
//
// الاستيراد يكتب إلى D1 ثم يضمّن ما يسعه في الطلب نفسه، وما زاد يبقى
// معلَّقاً. هذه المهمة تُكمل الباقي: ملفٌّ كبير يُستورَد في ثوانٍ ويكتمل
// تضمينه في الليلة نفسها، والبحث اللفظي يعمل عليه من لحظة الاستيراد.
// وتبتلع خطأها: المهام الأربع تُشغَّل معاً، فرميُ واحدةٍ يُسقط البقية —
// وجدولٌ لم تُطبَّق هجرته يوقف تنبيهات المواعيد وتتبّع الأنظمة معه.
export async function runLegalEmbedding(env: Env): Promise<{
  embedded: number;
  remaining: number;
  /** متجهاتٌ حُذفت لأن مادتها صارت ملغاة. */
  purged: number;
  /** يستحقّ متجهاً ولم يُضمَّن — يُصرَّف في الدورة التالية. */
  missing_vector: number;
  /** ضُمِّن ولم يعد يستحقّ — يجب أن يبقى صفراً بعد التنظيف. */
  stale_vector: number;
  /** في الفهرس المتجهي بلا سجلّ — `null` إن لم يُسأل الفهرس. */
  orphan_vectors: number | null;
}> {
  try {
    // دفعاتٌ متتابعة حتى ينتهي المعلَّق أو يبلغ السقف. دفعةٌ واحدة في الليلة
    // تجعل ستّة آلاف مادة تحتاج أسبوعاً، ونصفُ البحث معطَّل طوالَه.
    let embedded = 0;
    let remaining = 0;
    let purged = 0;
    // ٥٠٠ في الدورة وثمانُ دورات: كل مقطع يكلّف ثلاثة طلبات فرعية (تضمين
    // ودفع إلى الفهرس وكتابة في D1)، وسقفُ الطلبات الفرعية في نداءٍ واحد
    // ألف. فأربعة آلاف مقطع في الليلة تحت السقف بمريح.
    for (let round = 0; round < 8; round++) {
      const result = await embedPending(env, 500);
      embedded += result.embedded;
      remaining = result.remaining;
      purged += result.purged ?? 0;
      if (!result.embedded || !remaining) break;
    }

    /* ── فحصُ المتجه اليتيم ──
     *
     * المتجه بلا صفٍّ لا يُفسد نتيجة — الاسترجاع يقرأ الصفّ من SQL بعد
     * المطابقة، فما لا صفّ له يسقط — لكنه يشغل خانةً من `topK`، فكلَّما كثر
     * ضعف البحث بلا سبب ظاهر. والصفُّ بلا متجه أسوأ: مادةٌ قائمة لا يجدها
     * البحث الدلاليّ أصلاً.
     *
     * والفحص لا يُصلح بنفسه غير ما يملك إصلاحه: ما ينقصه متجه يُصرَّف في
     * الدورة التالية، وما زاد متجهُه يُحذف أعلاه. وما بقي بعدهما يُقال في
     * تقرير الدورة ليُرى — إصلاحٌ صامت لعطبٍ متكرّر يُخفي سببه. */
    // الشرط من `lib/legal.ts` لا مكتوبٌ هنا: كان يُكتب باليد فأغفل الإلغاء
    // المجدول الذي حلّ يومه — ومقياسٌ بشرطٍ غير شرط التضمين يعدّ ما لا يُصلَح.
    const health = await vectorHealth(env);
    // والمتجه بلا سجلّ لا يُرى من القاعدة: يُسأل الفهرس عن عدده ويُقابَل بما
    // وُسم مضمَّناً (§6-7). وعدُّ الفهرس يتأخّر ثوانيَ عن آخر كتابة، والدورة
    // الليلية بعيدةٌ عن أيّ استيراد فقراءتُها أصدق ما يكون.
    const check = await vectorCheck(env);

    // ويُقال في سجلّ الدورة: إصلاحٌ صامت لعطبٍ متكرّر يُخفي سببه.
    // والمتجه اليتيم يبدأ له كنسٌ يمضي في النبضات بعدها (`runVectorMaintenance`)،
    // ويُقال ما بدأ وما انتهى إليه — والفحص في الليلة التالية يقيس أثره.
    let sweep = false;
    // ولا يُسقط فشلُه تقريرَ التضمين قبله: هجرةٌ لم تُطبَّق تمنع الكنس وحده.
    if (check.orphans) {
      try {
        sweep = await startVectorSweep(env);
      } catch (e: any) {
        console.error('vector sweep start failed:', e?.message ?? e);
      }
    }
    if (health.stale || check.orphans) {
      console.warn(
        'legal vector health:',
        JSON.stringify({ stale_vector: health.stale, orphan_vectors: check.orphans, actual: check.actual, expected: check.expected, sweep_started: sweep })
      );
    }

    return {
      embedded,
      remaining,
      purged,
      missing_vector: health.missing,
      stale_vector: health.stale,
      orphan_vectors: check.orphans,
    };
  } catch {
    return { embedded: 0, remaining: 0, purged: 0, missing_vector: 0, stale_vector: 0, orphan_vectors: null };
  }
}

// ── صيانة الفهرس المتجهي في كل نبضة ──
//
// حذفٌ فشل يُعاد (`legal_vector_deletes`)، وكنسٌ بدأه الفحص الليلي يمضي جزءاً
// (`legal_vector_sweep`). كلاهما محدود في النبضة، ويبتلع خطأه كأخواته.
export async function runVectorMaintenance(env: Env): Promise<{ retried: number; swept: number }> {
  try {
    const retried = await drainVectorDeletes(env);
    const step = await stepVectorSweep(env);
    return { retried, swept: step.sent };
  } catch (e: any) {
    console.error('vector maintenance failed:', e?.message ?? e);
    return { retried: 0, swept: 0 };
  }
}

// ── ردُّ دفعات الاستيراد المتروكة ──
//
// دفعةٌ سكتت وهي تُكتب — متصفّحٌ أُغلق في منتصف الإتمام — تُبقي أنظمتها مجمَّدةً
// غائبةً عن البحث. وهذه المهمّة تردّها من مؤقّتٍ قصير وحدها، فلا يطول غيابٌ لم
// يقصده أحد ولا تتكرّر معها مهامُّ الليل. وتبتلع خطأها كأخواتها.
export async function runImportRecovery(env: Env): Promise<{ rolledBack: number; abandoned: number }> {
  try {
    return await recoverStaleBatches(env);
  } catch (e: any) {
    console.error('import recovery failed:', e?.message ?? e);
    return { rolledBack: 0, abandoned: 0 };
  }
}

// ── مرفقاتٌ علِق استخراجها ──
//
// المنفّذ يَسِم كلَّ مرفقٍ بما انتهى إليه، ويَسِمه متعثّراً حين يستنفد محاولاته — أقصى
// ذلك محاولتان بخمس عشرة دقيقةً لكلٍّ. فما بقي `pending` بعد هذا الحدّ لم يبلغه منفّذٌ
// قطّ: رُفع قبل المنفّذ، أو تعذّر بدؤه فقُرئ في طلب الرفع وقُطع بعد ثلاثين ثانية. يُوسَم
// متعثّراً فتقول الشاشة «تعذّر استخراج النصّ» ويُعاد رفعه — بدل دائرةٍ لا تقف.
const ATTACHMENT_STALE_MS = 45 * 60_000;

export async function runAttachmentRecovery(env: Env): Promise<number> {
  try {
    const rows = await env.DB.prepare(
      "SELECT id FROM attachments WHERE parse_status = 'pending' AND created_at < ? LIMIT 50"
    )
      .bind(Date.now() - ATTACHMENT_STALE_MS)
      .all<{ id: string }>();
    const ids = (rows.results ?? []).map((r) => r.id);
    if (ids.length) {
      await markStalled(env, ids);
      console.log(`attachments: ${ids.length} stalled extractions marked`);
    }
    return ids.length;
  } catch (e: any) {
    console.error('attachment recovery failed:', e?.message ?? e);
    return 0;
  }
}

/**
 * استخراجُ الإحالات بين المواد (`lib/research/links.ts`) — في كل نبضة، بدفعةٍ محدودة.
 *
 * قواعدُ حتمية على القاعدة وحدها، بلا نموذجٍ ولا شبكة، فتجري كل عشر دقائق: نظامٌ
 * يُستورد تُستخرج إحالاتُه خلال دقائق، ومادةٌ يُحال إليها قبل وصولها تُوصَل حين تصل.
 */
export async function runLinkExtraction(env: Env): Promise<void> {
  try {
    const r = await extractPendingLinks(env, LINKS_PER_TICK);
    if (r.processed) console.log(`links: ${r.processed} chunks, ${r.links} refs, ${r.resolved} resolved, ${r.remaining} left`);
  } catch (e: any) {
    console.error('link extraction failed:', e?.message ?? e);
  }
  // وجذوعُ الفهرس اللفظي الثاني في النبضة نفسها — حسابٌ في الشيفرة بلا نموذج.
  try {
    const r = await stemPending(env, LINKS_PER_TICK);
    if (r.stemmed) console.log(`stems: ${r.stemmed} chunks, ${r.remaining} left`);
  } catch (e: any) {
    console.error('stem backfill failed:', e?.message ?? e);
  }
  // ووسمُ الموادّ بالمسائل المعتمدة — لا يقع شيءٌ منه قبل اعتماد القائمة.
  try {
    const r = await tagPendingArticles(env, 40);
    if (r.tagged) console.log(`issues: ${r.tagged} tagged, ${r.remaining} left`);
  } catch (e: any) {
    console.error('issue tagging failed:', e?.message ?? e);
  }
  // ووثائقُ فُهرست بالطريقة القديمة تُعاد فهرستُها، ثلاثٌ في كل نبضة.
  try {
    const n = await reindexDocuments(env, ingestDocument);
    if (n) console.log(`documents reindexed: ${n}`);
  } catch (e: any) {
    console.error('document reindex failed:', e?.message ?? e);
  }
}

/** مقاطعُ النبضة الواحدة — ستّة آلاف مادة في ساعةٍ ونصف تقريباً. */
const LINKS_PER_TICK = 600;
