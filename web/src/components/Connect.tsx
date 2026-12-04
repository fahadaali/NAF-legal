/* ============================================================
   ربط أداة ذكاءٍ اصطناعي — بابا الدخول وشاشة الإذن.

   تفتح الأداةُ `/oauth/authorize` فيُحوَّل صاحبها إلى `/connect/{الطلب}`:
   بابان، والعضو لا يمرّ بالثاني أبداً (naf-terms.md §١٥ «الدخول إلى الربط»).

   - **الباب** (`ConnectDoor`) عامٌّ بلا جلسة: يفتحه الضيف ولا حساب له.
     ومنه يذهب العضو إلى `/connect-member/{الطلب}` — خارج المسارات العامة،
     فيمرّ بوسيط الدخول ويدخل من المركز قبل أن يرى الإذن.
   - **الإذن** (`ConnectConsent`) للعضو بعد دخوله.

   والشاشتان تقولان الحدود قبل «سماح» لا بعده. والقارئ في الأداة قدرتُه
   قدرةُ الضيف بالضبط (`src/mcp/conversations.ts`)، فتُعرض له جملتا الضيف
   المسجّلتان لا جملةٌ ثالثة.

   ولا ترويسة ولا شريط: هي صفحةُ بابٍ في `auth-wrap` كصفحة الرفض.
   ============================================================ */

import { useEffect, useState } from 'react';
import { api } from '../lib/api';
import { Icon, ICON_SM, ICON_LG } from '../lib/icons';
import { NafLogo } from '../naf/ui/naf-logo';
import ErrorBox from './ErrorBox';
import { Spinner } from '../naf/ui/spinner';
import { Button, buttonVariants } from '../naf/ui/button';
import { cn } from '../naf/lib/utils';
import { Field, Label } from '../naf/ui/field';
import { Input } from '../naf/ui/input';

const T = {
  memberCan:
    'ستبحث الأداة في الأنظمة واللوائح وتصنيفاتها ومكتبة البنود وكتب الفقه في المصادر الخارجية، وتقرأ محادثاتك على المنصة وتحفظ فيها ما تنتجه من إجابات.',
  guestCan: 'ستبحث الأداة في الأنظمة واللوائح وتصنيفاتها ومكتبة البنود. لا يُحفظ شيءٌ في المنصة.',
  memberCannot: 'لا تصل الأداة إلى القضايا ولا محادثاتها ولا الملفات ولا قاعدة المعرفة الداخلية، ولا تعدّل شيئاً سوى محادثاتك.',
  guestCannot: 'لا تصل الأداة إلى شيءٍ سوى الأنظمة واللوائح ومكتبة البنود.',
  revokeLater: 'تستطيع إلغاء الربط في أي وقت من «أدوات الذكاء الاصطناعي» في إعداداتك.',
  expired: 'انتهت مهلة طلب الربط. ابدأ الربط من أداتك من جديد.',
  serverError: 'حدث خطأ في النظام. أعد المحاولة بعد قليل',
};

/** «ربط ‹الأداة› بمستشار ناف» — والاسم المجهول يسقط إلى «أداتك» (§١٥). */
function Title({ name }: { name: string | null }) {
  return (
    <h1 className="connect-title">
      ربط {name ? <bdi>{name}</bdi> : 'أداتك'} بمستشار ناف
    </h1>
  );
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div className="auth-wrap">
      <div className="auth-card connect-card">
        <div className="auth-brand">
          <NafLogo variant="mark" alt="ناف" className="h-auto shrink-0" imageClassName="brand-logo-img" />
        </div>
        {children}
      </div>
    </div>
  );
}

/**
 * ما تستطيعه الأداة وما لا تستطيعه، ووجهةُ الرجوع — قبل «سماح».
 *
 * والوجهة آخرُها لأنها ما يُتحقَّق به: الاسمُ فوقها تكتبه الأداة عن نفسها،
 * والنطاقُ هنا هو حيث يذهب الإذن فعلاً (`naf-terms.md` §١٥ — «وجهة الرجوع»).
 */
function Scope({ can, cannot, extra, host }: { can: string; cannot: string; extra?: string; host: string | null }) {
  return (
    <div className="connect-scope">
      <p>{can}</p>
      <p className="connect-muted">{cannot}</p>
      {extra && <p className="connect-muted">{extra}</p>}
      {host && (
        <p className="connect-muted">
          بعد السماح يعود الربط إلى <bdi>{host}</bdi>. تأكّد أنه عنوان أداتك.
        </p>
      )}
    </div>
  );
}

/** خطأُ ردٍّ من الخادم: نصُّه المسجّل إن جاء، وإلا جملة خطأ النظام. */
async function readError(res: Response): Promise<{ message: string; expired: boolean; member: boolean }> {
  const body = (await res.json().catch(() => ({}))) as { error?: string; expired?: boolean; member?: boolean };
  return { message: body.error || T.serverError, expired: !!body.expired, member: !!body.member };
}

/** يعيد صاحبه إلى أداته — والردّ يكتب «تم الربط» لمن بقي على الصفحة. */
function Done({ name, redirect }: { name: string | null; redirect: string }) {
  useEffect(() => {
    window.location.assign(redirect);
  }, [redirect]);
  return (
    <p className="connect-done" role="status">
      <Icon.connected size={ICON_SM} aria-hidden /> تم الربط. عُد إلى {name ? <bdi>{name}</bdi> : 'أداتك'} لتبدأ.
    </p>
  );
}

/** «إلغاء» — يعيد الأداة برفضٍ صريح (`access_denied`) فلا تبقى تنتظر. */
async function deny(requestId: string): Promise<void> {
  const res = await fetch(`/oauth/connect/${encodeURIComponent(requestId)}/deny`, { method: 'POST' });
  const body = (await res.json().catch(() => ({}))) as { redirect?: string };
  if (body.redirect) window.location.assign(body.redirect);
  else window.location.assign('/');
}

/** البابان — عامّة بلا جلسة. */
export function ConnectDoor({ requestId }: { requestId: string }) {
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState<string | null>(null);
  const [host, setHost] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);
  const [path, setPath] = useState<'choose' | 'guest'>('choose');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sent, setSent] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [redirect, setRedirect] = useState<string | null>(null);

  useEffect(() => {
    fetch(`/oauth/connect/${encodeURIComponent(requestId)}`)
      .then(async (res) => {
        if (!res.ok) {
          const e = await readError(res);
          if (e.expired) setExpired(true);
          else setError(e.message);
          return;
        }
        const body = (await res.json()) as { client_name: string | null; redirect_host: string };
        setName(body.client_name);
        setHost(body.redirect_host);
      })
      .catch(() => setError(T.serverError))
      .finally(() => setLoading(false));
  }, [requestId]);

  /** «رجوع» إلى البابين — والطلب باقٍ. «إلغاء» وحده يرفض الطلب. */
  const back = () => {
    setPath('choose');
    setSent('');
    setCode('');
    setError('');
  };

  const post = (step: 'code' | 'verify', payload: Record<string, string>) =>
    fetch(`/oauth/connect/${encodeURIComponent(requestId)}/guest/${step}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });

  const sendCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res = await post('code', { email });
      if (!res.ok) {
        const err = await readError(res);
        if (err.expired) setExpired(true);
        // بريدُ عضو: يُعاد إلى البابين والرسالة فوقهما — «ادخل من باب الأعضاء»
        // تُقال وبابُ الأعضاء أمامه، لا في نموذجٍ لا طريق منه إلا «إلغاء».
        if (err.member) setPath('choose');
        setError(err.message);
        return;
      }
      const body = (await res.json()) as { message: string };
      setSent(body.message);
    } catch {
      setError(T.serverError);
    } finally {
      setBusy(false);
    }
  };

  const verify = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res = await post('verify', { email, code });
      if (!res.ok) {
        const err = await readError(res);
        if (err.expired) setExpired(true);
        setError(err.message);
        return;
      }
      const body = (await res.json()) as { redirect: string };
      setRedirect(body.redirect);
    } catch {
      setError(T.serverError);
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="center-load">
        <Spinner label="جارٍ التحميل" />
      </div>
    );
  }

  if (expired) {
    return (
      <Shell>
        <Icon.failed size={ICON_LG} className="denied-icon" aria-hidden />
        <p className="denied-reason" role="status">
          {T.expired}
        </p>
      </Shell>
    );
  }

  if (redirect) {
    return (
      <Shell>
        <Title name={name} />
        <Done name={name} redirect={redirect} />
      </Shell>
    );
  }

  return (
    <Shell>
      <Title name={name} />
      <ErrorBox message={error} className="mb-4" />

      {path === 'choose' ? (
        <div className="connect-doors">
          {/* تنقّلٌ كامل لا نداء: الوسيط يحوّله إلى المركز ثم يعيده إلى الإذن. */}
          <a className={cn(buttonVariants({ variant: 'default', size: 'lg' }), 'w-full connect-door')} href={`/connect-member/${encodeURIComponent(requestId)}`}>
            عضو في ناف — تسجيل الدخول
          </a>
          <Button variant="outline" size="sm" className="connect-door" onClick={() => setPath('guest')}>
            <Icon.guest size={ICON_SM} aria-hidden /> ضيف — الدخول برمز التحقق
          </Button>
          <Button variant="outline" size="sm" className="connect-cancel" onClick={() => deny(requestId)}>
            إلغاء
          </Button>
        </div>
      ) : (
        <>
          <Scope can={T.guestCan} cannot={T.guestCannot} host={host} />
          {!sent ? (
            <form onSubmit={sendCode}>
              <Field className="mb-4">
                <Label htmlFor="connect-email">البريد الإلكتروني</Label>
                <Input
                  id="connect-email"
                  type="email"
                  dir="ltr"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  autoFocus
                />
              </Field>
              <div className="connect-actions">
                <Button variant="outline" size="sm" type="button" onClick={back}>
                  رجوع
                </Button>
                <Button variant="outline" size="sm" type="button" onClick={() => deny(requestId)}>
                  إلغاء
                </Button>
                <Button size="sm" type="submit" disabled={busy || !email.trim()}>
                  إرسال الرمز
                </Button>
              </div>
            </form>
          ) : (
            <form onSubmit={verify}>
              <p className="connect-muted" role="status">
                {sent}
              </p>
              {/* الرمز ستّة أرقام تُقرأ وتُقارن بالبريد: الحقل الكبير في وسطه
                  وأرقامه بعرضٍ واحد. */}
              <Field className="mb-4">
                <Label htmlFor="connect-code">رمز التحقق</Label>
                <Input
                  id="connect-code"
                  size="lg"
                  className="text-center tabular-nums"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  dir="ltr"
                  maxLength={6}
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
                  required
                  autoFocus
                />
              </Field>
              <div className="connect-actions">
                <Button variant="outline" size="sm" type="button" onClick={back}>
                  رجوع
                </Button>
                <Button variant="outline" size="sm" type="button" onClick={() => deny(requestId)}>
                  إلغاء
                </Button>
                <Button variant="outline" size="sm" type="button" disabled={busy} onClick={(e) => sendCode(e as unknown as React.FormEvent)}>
                  إرسال الرمز
                </Button>
                <Button size="sm" type="submit" disabled={busy || code.length !== 6}>
                  سماح
                </Button>
              </div>
            </form>
          )}
        </>
      )}
    </Shell>
  );
}

/** الإذن للعضو — بعد دخوله من المركز. */
export function ConnectConsent({ requestId }: { requestId: string }) {
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState<string | null>(null);
  const [host, setHost] = useState<string | null>(null);
  const [canSave, setCanSave] = useState(false);
  const [expired, setExpired] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [redirect, setRedirect] = useState<string | null>(null);

  useEffect(() => {
    api
      .mcpConnectInfo(requestId)
      .then((r) => {
        setName(r.client_name);
        setHost(r.redirect_host);
        setCanSave(r.can_save);
      })
      .catch((e: Error & { status?: number }) => {
        if (e.message === T.expired) setExpired(true);
        else setError(e.message || T.serverError);
      })
      .finally(() => setLoading(false));
  }, [requestId]);

  const allow = async () => {
    setError('');
    setBusy(true);
    try {
      const r = await api.mcpApprove(requestId);
      setRedirect(r.redirect);
    } catch (e) {
      const message = (e as Error).message;
      if (message === T.expired) setExpired(true);
      else setError(message || T.serverError);
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="center-load">
        <Spinner label="جارٍ التحميل" />
      </div>
    );
  }

  if (expired) {
    return (
      <Shell>
        <Icon.failed size={ICON_LG} className="denied-icon" aria-hidden />
        <p className="denied-reason" role="status">
          {T.expired}
        </p>
      </Shell>
    );
  }

  return (
    <Shell>
      <Title name={name} />
      {redirect ? (
        <Done name={name} redirect={redirect} />
      ) : (
        <>
          <ErrorBox message={error} className="mb-4" />
          <Scope
            can={canSave ? T.memberCan : T.guestCan}
            cannot={canSave ? T.memberCannot : T.guestCannot}
            extra={T.revokeLater}
            host={host}
          />
          <div className="connect-actions">
            <Button variant="outline" size="sm" onClick={() => deny(requestId)}>
              إلغاء
            </Button>
            <Button size="sm" disabled={busy} onClick={allow}>
              سماح
            </Button>
          </div>
        </>
      )}
    </Shell>
  );
}
