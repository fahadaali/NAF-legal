// منصات الشريط ومظهر القارئ من مركز الهوية (naf-id)
import { Hono } from 'hono';
import { requireAuth } from '../lib/auth';
import type { Env, Variables } from '../types';

/* ═══ عقدا الشريط والمظهر — fahadaali/naf-ui، registry/naf/ui/naf-rail.md
   وregistry/naf/ui/naf-appearance.md ═══

   من خادمٍ لخادم: متصفّح المنصة يطلب خادمها هنا، وخادمها يطلب المركز.
   المنصات على أصولٍ مختلفة وسفاري يحجب الكوكيز بين المواقع، فطلبٌ مباشر من
   المتصفّح ينجح في متصفّح ويفشل بصمتٍ في آخر. والسرّ لا يصل المتصفّح أبداً.

   التوثيق `Authorization: Basic base64(platformId:secret)` — `PLATFORM_ID`
   و`AUTH_CLIENT_SECRET`، السرّ نفسه الذي تُبادَل به رموز العبور. لا سرّ ثانٍ،
   ولا يُسجَّل السرّ ولا نصّ ردّ المركز.

   والقارئ يُعرَّف بمعرّفه المركزي الذي تحقّق منه الحارس في هذا الطلب نفسه
   (`memberId`، وهو `sub`) — لا بما يرسله المتصفّح، فلا يقرأ أحدٌ مظهر غيره
   ولا يكتبه. والمنصة لا تحفظ الوضع عندها: لا عمود ولا جدول. */

const app = new Hono<{ Bindings: Env; Variables: Variables }>();
app.use('*', requireAuth);

/** الأوضاع الثلاثة المسجّلة في naf-theme-toggle. */
const THEMES = new Set(['system', 'light', 'dark']);

/** ترويسة التوثيق — أو null حين لا مركز مضبوطاً (خادم محلي). */
function hubAuth(env: Env): { base: string; header: string } | null {
  if (!env.AUTH_ISSUER || !env.PLATFORM_ID || !env.AUTH_CLIENT_SECRET) return null;
  const credentials = new TextEncoder().encode(`${env.PLATFORM_ID}:${env.AUTH_CLIENT_SECRET}`);
  let binary = '';
  for (const byte of credentials) binary += String.fromCharCode(byte);
  return { base: env.AUTH_ISSUER.replace(/\/+$/, ''), header: `Basic ${btoa(binary)}` };
}

async function hubFetch(env: Env, path: string, init: RequestInit = {}): Promise<Response | null> {
  const auth = hubAuth(env);
  if (!auth) return null;
  try {
    return await fetch(`${auth.base}${path}`, {
      ...init,
      headers: { ...(init.headers || {}), Authorization: auth.header, Accept: 'application/json' },
    });
  } catch (err) {
    console.error(`naf-hub: ${path.split('?')[0]} — ${err instanceof Error ? err.message : ''}`);
    return null;
  }
}

/**
 * منصات الشريط كما يعيدها المركز، بترتيبه — عقد الشريط في السجلّ
 * (registry/naf/ui/naf-rail.md). والفشل لا يُعوَّض بقائمةٍ من عندنا ولا بنسخةٍ
 * محفوظة: يُرسم الشريط بأوّله وآخره وحدهما.
 */
app.get('/rail', async (c) => {
  const sub = c.get('user')?.memberId;
  const res = sub ? await hubFetch(c.env, `/api/rail?sub=${encodeURIComponent(sub)}`) : null;
  if (!res?.ok) {
    if (res) console.error(`naf-hub: rail ${res.status}`);
    return c.json({ platforms: [] });
  }
  const body = (await res.json().catch(() => null)) as { platforms?: unknown } | null;
  return c.json({ platforms: Array.isArray(body?.platforms) ? body.platforms : [] });
});

/** سجلّ المظهر من الحساب — يمرّ عبر parseAppearance في المتصفّح. */
app.get('/appearance', async (c) => {
  const sub = c.get('user')?.memberId;
  const res = sub ? await hubFetch(c.env, `/api/appearance?sub=${encodeURIComponent(sub)}`) : null;
  if (!res?.ok) {
    if (res) console.error(`naf-hub: appearance ${res.status}`);
    return c.json({ appearance: null }, 502);
  }
  // الردّ في غلاف { appearance } — السجلّ داخله (naf-appearance.md).
  const body = (await res.json().catch(() => null)) as { appearance?: unknown } | null;
  return c.json({ appearance: body?.appearance ?? null });
});

/**
 * كتابة الوضع وحده — المنصة لا تكتب غير `theme`، والمركز يرفض ما سواه.
 * فشلها لا يُعوَّض بنسخةٍ عندنا: الوضع مطبَّق في الصفحة، والقراءة التالية
 * من الحساب تعيد ما فيه.
 */
app.put('/appearance', async (c) => {
  const sub = c.get('user')?.memberId;
  const body = (await c.req.json().catch(() => null)) as { theme?: unknown } | null;
  const theme = body?.theme;
  if (typeof theme !== 'string' || !THEMES.has(theme)) {
    return c.json({ error: 'invalid_body' }, 400);
  }
  const res = sub
    ? await hubFetch(c.env, '/api/appearance', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sub, theme }),
      })
    : null;
  if (!res?.ok) {
    if (res) console.error(`naf-hub: appearance write ${res.status}`);
    return c.json({ ok: false }, 502);
  }
  return c.json({ ok: true });
});

export default app;
