// نقطة دخول Worker — التوجيه، المصادقة، الأمان، Cron، Queue
import { Hono } from 'hono';
import { secureHeaders } from 'hono/secure-headers';
import authRoutes from './routes/auth';
import ssoRoutes from './routes/ssoCallback';
import mcpOAuthRoutes from './routes/mcpOAuth';
import mcpServerRoutes from './routes/mcpServer';
import mcpAuthServerRoutes from './routes/mcpAuthServer';
import mcpConnectionRoutes from './routes/mcpConnections';
import memberRoutes from './routes/members';
import evalRoutes from './routes/eval';
import researchRoutes from './routes/research';
import conversationRoutes from './routes/conversations';
import chatRoutes from './routes/chat';
import fileRoutes from './routes/files';
import kbRoutes from './routes/kb';
import adminRoutes from './routes/admin';
import toolsRoutes from './routes/tools';
import feedbackRoutes from './routes/feedback';
import highlightRoutes from './routes/highlights';
import foldersRoutes from './routes/folders';
import sharesRoutes from './routes/shares';
import searchRoutes from './routes/search';
import consultationRoutes from './routes/consultations';
import draftRoutes from './routes/drafts';
import deadlineRoutes from './routes/deadlines';
import notificationRoutes from './routes/notifications';
import clauseRoutes from './routes/clauses';
import caseRoutes from './routes/cases';
import regulationRequestRoutes from './routes/regulationRequests';
import legalRoutes from './routes/legal';
import principleRoutes from './routes/principles';
import hubRoutes from './routes/hub';
import { purgeExpired as purgeMcpExpired } from './mcp/oauth';
import { runTrackingScan, runNewsDigest, runDeadlineReminders, runLegalEmbedding, runImportRecovery, runVectorMaintenance, runLinkExtraction, runAttachmentRecovery } from './cron';
import { ssoMiddleware } from './lib/sso';
import { requireWriter } from './lib/auth';
import { allowRequest, RATE_LIMIT_MESSAGE } from './lib/rateLimit';
import { framedFileMiddleware } from './lib/framedFile';
import type { Env, Variables } from './types';

// مهامّ البحث في الخلفية — يُصدَّر من المدخل ليجده الربط `RESEARCH`.
export { ResearchRunner } from './research-runner';
// واستخراجُ نصوص المرفقات في الخلفية — ويجده الربط `EXTRACT`.
export { ExtractRunner } from './extract-runner';

const app = new Hono<{ Bindings: Env; Variables: Variables }>();

/**
 * سياسة المحتوى — الطبقة الثانية تحت تهريب `renderMarkdown`.
 *
 * `secureHeaders()` بلا خيارات **لا تكتب `Content-Security-Policy` إطلاقاً**؛
 * تكتب إحدى عشرة ترويسة أخرى ولا تكتبها. فبقيت المنصة بلا سياسة، وحين ظهر
 * حقنُ سمةٍ في عارض Markdown لم يكن دونه شيء. والتهريب أُصلح في موضعه، وهذه
 * تقول: ولو عاد، فلا ينفَّذ.
 *
 * وكلُّ مصدرٍ أدناه مقيسٌ على ما تحتاجه المنصة فعلاً، لا منقولٌ من قالب:
 *
 *   `'wasm-unsafe-eval'`  MuPDF تُنشأ من WebAssembly في المتصفّح
 *                         (`web/src/lib/extractText.ts`). وبدونه يسقط
 *                         استخراج نصّ PDF ويعود كلُّ ملفٍّ إلى نداء النموذج.
 *   `style-src` مضمَّن    الواجهة تكتب `style={{…}}` في عشرات المواضع،
 *                         ومستند الطباعة كتلةُ `<style>` واحدة. ولا سبيل
 *                         إلى تجزئةٍ (`hash`) مع أنماطٍ تُبنى في التشغيل.
 *   `img-src data: blob:` رأسيةُ الطباعة تُقرأ `data:` (`lib/print.ts`)،
 *                         و`rasterizeSvg` تُنشئ `blob:` لترسم المتجهة.
 *   `frame-src 'self'`    النافذة العائمة تعرض المرفق في إطارٍ من `/api/`.
 *   `form-action 'self'`  زرّ الخروج نموذجٌ يُرسَل إلى `/auth/logout`.
 *
 * ولا `'unsafe-inline'` في `script-src`: النصّان المضمَّنان اللذان كانا
 * يمنعانه أُخرجا — نصُّ المظهر إلى `web/public/theme-init.js`، ونصُّ
 * الطباعة إلى `printDocument` نفسها. **فمن أضاف `<script>` مضمَّناً بعد
 * اليوم يجده لا يعمل، وذلك هو المقصود.**
 *
 * وإحصاءاتُ Cloudflare (Web Analytics) مسموحةٌ بقرار صاحب المنصة: يحقنها
 * Cloudflare نفسه في الصفحة، وكانت السياسةُ تحجبها فلا تُعدّ زيارةٌ واحدة —
 * والخطأ يظهر في وحدة تحكّم كل صفحة. مضيفان بأعيانهما لا نطاقٌ بنجمة: النصُّ
 * من `static.cloudflareinsights.com`، والإرسالُ إلى `cloudflareinsights.com`.
 *
 * ونافذة الطباعة تُفتح على `about:blank` فترث هذه السياسة عن فاتحها — وهو
 * سببُ إخراج نصّها، ولزومِ `style-src` و`font-src` و`img-src` لها.
 */
/** إحصاءات Cloudflare — النصُّ ومستقبِلُ إرساله، كما يوثّقهما Cloudflare. */
const CF_ANALYTICS_SCRIPT = 'https://static.cloudflareinsights.com';
const CF_ANALYTICS_BEACON = 'https://cloudflareinsights.com';

/* الملفُّ المعروض في إطار المنصة يأخذ سياسته هو لا سياسة الصفحة — والتفصيل في
   `lib/framedFile.ts`. وهذا الوسيط مُسجَّلٌ قبل `secureHeaders` عمداً: الأبعدُ
   يعمل آخِراً بعد `next()`، فيكتب فوق ما كتبه ذاك لا العكس. */
app.use('*', framedFileMiddleware);

app.use('*', (c, next) =>
  secureHeaders({
    contentSecurityPolicy: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'wasm-unsafe-eval'", CF_ANALYTICS_SCRIPT],
      styleSrc: ["'self'", "'unsafe-inline'"],
      /* والمركز لصورة العضو في قائمة الحساب: رابطُها مطلقٌ على أصل المركز
         (مطالبة `picture`). يُقرأ من الإعداد كـ`form-action` أدناه. */
      imgSrc: ["'self'", 'data:', 'blob:', c.env.AUTH_ISSUER].filter(Boolean),
      /* `data:` لازمة لا تساهُل: حزمة `@fontsource` تُضمّن الملفّات الصغيرة
         من الخطّ العربي في CSS المبني بصيغة `data:`. وبدونها يرفض المتصفّح
         كلَّ وجهٍ من أوجه الخطّ ويعود النصّ إلى خطّ النظام — قِيس بتشغيل
         البناء تحت هذه السياسة نفسها. */
      fontSrc: ["'self'", 'data:'],
      connectSrc: ["'self'", CF_ANALYTICS_BEACON],
      frameSrc: ["'self'"],
      workerSrc: ["'self'", 'blob:'],
      manifestSrc: ["'self'"],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      /* نموذج الخروج يُرسَل إلى `/auth/logout` ثم يُحوَّل إلى المركز.
         و`form-action` تُفحص على التحويلة أيضاً في المتصفّحات الحديثة، فلو
         اقتُصر على `'self'` لسقط الخروج صامتاً — يضغط المستخدم فلا يقع شيء.
         والمركز يُقرأ من الإعداد ولا يُكتب هنا: منصةٌ بمركزٍ آخر تأخذ مركزها. */
      formAction: ["'self'", c.env.AUTH_ISSUER].filter(Boolean),
      frameAncestors: ["'none'"],
    },
  })(c, next)
);

// مسار الاستقبال والخروج قبل الوسيط: الأول عام بطبيعته — إليه يعود القادم
// من المركز بلا جلسة بعد — والثاني لا معنى لحمايته بجلسةٍ هو يُسقطها.
app.route('/auth', ssoRoutes);

/* واستقبالُ تفويض المصادر الخارجية معه وللعلّة نفسها — وحارسُه حالتُه
   وكوكي ربطه لا الجلسة (انظر `routes/mcpOAuth.ts`). */
app.route('/auth/mcp', mcpOAuthRoutes);

/* وخادمُ MCP الذي تقرأ منه أدواتُ الذكاء الاصطناعي أنظمةَ المنصة — قبل الوسيط
   لأن طالبه أداةٌ برمز `Bearer` لا متصفّحٌ بكوكي جلسة، والوسيط كان سيحوّله إلى
   صفحة الدخول. وحارسُه الرمز (انظر `routes/mcpServer.ts`). وخارج `/api/*`
   فلا يمسّه حدُّ المعدّل أدناه: السقف مفتوح بقرار صاحب المنصة. */
app.route('/', mcpServerRoutes);

/* أيقونةُ الموقع في موضعَيها المتعارفين — قبل الوسيط.
   أدواتُ الذكاء الاصطناعي ومحرّكاتُ الأيقونات تطلب `/favicon.ico` و
   `/apple-touch-icon.png` من أصل الموصّل لتعرض شعاره، وكانا خلف الدخول فيُردّ
   عليهما ٤٠١ — فيظهر موصّلُ ناف في Claude بلا شعار. ولا ملفّ بهذين الاسمين في
   `web/public`: يُقدَّم لهما أيقونتا التطبيق المبنيّتان من العلامة المسجّلة. */
const SITE_ICONS: Record<string, string> = {
  '/favicon.ico': '/icons/icon-192.png',
  '/apple-touch-icon.png': '/icons/apple-touch-icon.png',
};
for (const [path, file] of Object.entries(SITE_ICONS)) {
  app.get(path, async (c) => {
    const res = await c.env.ASSETS.fetch(new Request(new URL(file, c.req.url)));
    return new Response(res.body, {
      status: res.status,
      headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=86400' },
    });
  });
}

/* وخادمُ تفويضه: الاكتشاف والتسجيل والرموز وبابُ الضيف — كلُّها بلا جلسة
   بطبيعتها (`routes/mcpAuthServer.ts`). وسماحُ العضو ليس هنا بل خلف الوسيط. */
app.route('/', mcpAuthServerRoutes);

// الدخول الموحّد — يحمي كل ما بعده. وأي مسار جديد محمي افتراضياً ما لم
// يُضَف صراحةً إلى القائمة العامة في `lib/sso.ts`.
app.use('*', ssoMiddleware);

// القارئ يقرأ ولا يكتب — بعد الوسيط لأنه يقرأ الدور الذي يحقنه، وقبل كل
// مسار لأن الحكم بالطريقة لا بالمسار. تفصيله في `lib/auth.ts`.
app.use('*', requireWriter);

// حدّ معدّل بسيط عبر KV على مسارات الـ API (§12) — منطقه في `lib/rateLimit.ts`.
app.use('/api/*', async (c, next) => {
  // المفتاح يأتي من المستخدم الذي حقنه وسيط الدخول الموحّد. وبقاؤه على
  // الكوكي المحلي بعد الربط كان يهبط بكل مستخدم إلى حدّ العنوان المشترك.
  const user = c.get('user');
  const key = user ? user.id : `ip:${c.req.header('cf-connecting-ip') ?? 'x'}`;
  /* شبكةُ أمانٍ لا سقفُ عمل: ستمئة في الدقيقة — عشرةٌ في الثانية لكل مستخدم — لا
     يبلغها إنسانٌ يعمل بيده، ويبلغها خللٌ يدور بلا توقّف أو سكربتٌ بجلسةٍ مسروقة.
     وكانت ستّين، فكان التنقّل السريع والاستيراد يبلغانها ويتعطّلان. وتكلفةُ الذكاء
     الاصطناعي لا تُضبط بهذا الحدّ: ذاك حدٌّ خاصٌّ بمساراته.
     والرقم في `wrangler.toml` (`API_RATE_LIMITER`)، وهنا لعدّاد KV البديل. */
  const allowed = await allowRequest(c.env.API_RATE_LIMITER, c.env, key, {
    limit: 600,
    windowSec: 60,
    defer: (p) => c.executionCtx.waitUntil(p),
  });
  // `Retry-After`: الاستيراد يصبر بها ويعيد (`fetchHeld` في `web/src/lib/api.ts`).
  if (!allowed) return c.json({ error: RATE_LIMIT_MESSAGE }, 429, { 'retry-after': '10' });
  await next();
});

/**
 * أيُّ خطأٍ خرج من مسارٍ ولم يُمسَك.
 *
 * وبدونه يتولّاه معالجُ Hono الافتراضي: ٥٠٠ بجسم `text/plain` نصُّه
 * «Internal Server Error». و`req()` في الواجهة تحاول `res.json()` عليه فتفشل،
 * فترمي رسالتها العامّة «خطأ في الاتصال» — فيقرأ المستخدم عطلاً في شبكته
 * ويعيد الضغط، مهما كان السبب.
 *
 * وقد ظهر ذلك في حذف المستخدم: قيدُ مفتاحٍ أجنبيّ يرفض الحذف، فيُقرأ عطلاً
 * في الشبكة. ذاك أُصلح في موضعه، وهذا يمنع الصنف كلَّه.
 *
 * **والسبب يُسجَّل ولا يُعرض.** نصُّ الاستثناء من وقت التشغيل: قد يحمل اسم
 * جدولٍ أو شكلَ استعلام، ولا يقول لمن يقرؤه شيئاً يفعله. فالشاشة تأخذ جملةً
 * واحدة مسجَّلة، والسجلُّ يأخذ التفصيل.
 *
 * ومسارات `‎/api/*‎` وحدها تأخذ JSON: ما عداها أصولُ واجهة، وجسمُ JSON مكان
 * صفحةٍ لا يُقرأ.
 */
app.onError((err, c) => {
  console.error(`unhandled error on ${c.req.method} ${new URL(c.req.url).pathname}:`, err?.message ?? err);
  if (new URL(c.req.url).pathname.startsWith('/api/')) {
    return c.json({ error: 'تعذّر إتمام العملية. أعد المحاولة بعد قليل' }, 500);
  }
  return c.text('تعذّر تحميل الصفحة. أعد المحاولة بعد قليل', 500);
});

app.get('/api/health', (c) => c.json({ ok: true, app: c.env.APP_NAME }));

app.route('/api/auth', authRoutes);
app.route('/api/conversations', conversationRoutes);
app.route('/api/chat', chatRoutes);
app.route('/api/files', fileRoutes);
app.route('/api/kb', kbRoutes);
app.route('/api/admin', adminRoutes);
app.route('/api/tools', toolsRoutes);
app.route('/api/feedback', feedbackRoutes);
app.route('/api/highlights', highlightRoutes);
app.route('/api/folders', foldersRoutes);
app.route('/api/shares', sharesRoutes);
app.route('/api/search', searchRoutes);
app.route('/api/consultations', consultationRoutes);
app.route('/api/drafts', draftRoutes);
app.route('/api/deadlines', deadlineRoutes);
app.route('/api/notifications', notificationRoutes);
app.route('/api/clauses', clauseRoutes);
app.route('/api/cases', caseRoutes);
app.route('/api/regulation-requests', regulationRequestRoutes);
app.route('/api/legal', legalRoutes);
app.route('/api/principles', principleRoutes);
app.route('/api/hub', hubRoutes);
app.route('/api/members', memberRoutes);
app.route('/api/eval', evalRoutes);
app.route('/api/research', researchRoutes);
app.route('/api/mcp', mcpConnectionRoutes);

// أي مسار /api غير معروف
app.all('/api/*', (c) => c.json({ error: 'مسار غير موجود' }, 404));

// كل ما تبقّى → أصول الواجهة (SPA)
//
// الاستجابة تُنسخ ولا تُعاد كما هي: `ASSETS.fetch` يعيد ترويسات غير قابلة
// للتعديل، و`secureHeaders` أعلاه يكتب فيها فيرمي «Can't modify immutable
// headers» وتسقط كل أصول الواجهة بـ 500. ولم يظهر هذا قبل `run_worker_first`
// لأن الأصول كانت تُقدَّم دون أن يعمل Worker أصلاً.
app.get('*', async (c) => {
  const res = await c.env.ASSETS.fetch(c.req.raw);
  return new Response(res.body, res);
});

/**
 * نبضةُ مهامّ الليل: الثالثة فجراً بتوقيت غرينتش، كما كان مؤقّتُها وحده.
 *
 * المؤقّت الوحيد في `wrangler.toml` كل عشر دقائق، و`scheduledTime` وقتُ النبضة
 * المقصود لا وقتُ وصولها — فنبضةُ ٠٣:٠٠ تُعرف بدقيقتها بالضبط.
 */
function isNightlyTick(scheduledTime: number): boolean {
  const at = new Date(scheduledTime);
  return at.getUTCHours() === 3 && at.getUTCMinutes() === 0;
}

export default {
  fetch: app.fetch,

  /**
   * Cron لتتبّع الأنظمة — §7.
   *
   * `allSettled` لا `all`: المهامّ الأربع مستقلّة، ورميةٌ من واحدة كانت
   * تُسقط الوعدَ المجمَّع فيقطع وقتُ التشغيل ما بقي — فجدولٌ لم تُطبَّق
   * هجرته يوقف تنبيهات المواعيد وتتبّع الأنظمة والتضمين معاً.
   *
   * وكلُّ واحدةٍ تبتلع خطأها في موضعها أيضاً؛ وهذا حارسٌ ثانٍ على ما قد
   * يُكتب غداً: مهمّةٌ خامسة تُضاف بلا `try` لا تُسقط من قبلها.
   */
  async scheduled(event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    // ردُّ دفعات الاستيراد المتروكة في كل نبضة، ومهامُّ الليل في نبضتها وحدها.
    // الإحالات بين المواد في كل نبضة كذلك — قواعدُ على القاعدة وحدها بلا نموذج.
    // ومرفقاتٌ علِق استخراجها تُوسَم متعثّرةً في كل نبضة — فلا تدور شارتُها بلا نهاية.
    ctx.waitUntil(runLinkExtraction(env));
    // طلباتُ تفويض MCP ورموزه المنتهية — لا يُقرأ منها شيء بعد انتهائه.
    ctx.waitUntil(purgeMcpExpired(env).catch((e) => console.error('mcp purge failed', e)));
    ctx.waitUntil(runAttachmentRecovery(env).then(() => {}));
    // الفهرس المتجهي: حذفٌ فشل يُعاد، وكنسُ اليتيم يمضي جزءاً — في كل نبضة.
    ctx.waitUntil(runVectorMaintenance(env).then(() => {}));
    ctx.waitUntil(runImportRecovery(env).then(() => {}));
    if (!isNightlyTick(event.scheduledTime)) return;
    ctx.waitUntil(
      Promise.allSettled([
        runTrackingScan(env),
        runNewsDigest(env),
        runDeadlineReminders(env),
        runLegalEmbedding(env),
      ]).then((results) => {
        for (const r of results) {
          if (r.status === 'rejected') console.error('scheduled task failed:', r.reason);
        }
      })
    );
  },
};
