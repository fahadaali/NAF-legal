import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';
import {
  applySnapshotAppearance,
  commitTheme,
  flushPendingTheme,
  readCachedAppearance,
  syncAccountAppearance,
  type AppearancePrefs,
} from '../naf/lib/appearance';
import type { ThemeChoice } from '../naf/ui/theme-toggle';

/* ═══ المظهر من حساب القارئ — عقد المظهر، fahadaali/naf-ui#v2.10.0 ═══

   المصدر حسابه في المركز لا هذه المنصة: الوضع والزجاج وألوان الخلفية سجلٌّ
   واحد يسري في المنصات كلها. المنصة تقرؤه وتطبّقه، وتكتب الوضع وحده، ولا
   تحفظ نسخةً خاصة بها — ما يكتبه applyAppearance في المتصفّح ذاكرةٌ مؤقتة
   لمنع الوميض، لا مصدر.

   - عند الدخول: لقطة `appearance` في رمز المركز (`/api/auth/me`) قيمةٌ وقت
     الإصدار لا مصدر، فتُطبَّق لمتصفّحٍ لا نسخة فيه فقط
     (`applySnapshotAppearance`)؛ ثم يُقرأ الحساب نفسه دائماً.
   - عند العودة إلى الصفحة: قراءة الحساب ثانيةً، فقارئٌ غيّر الوضع في منصةٍ
     أخرى يجد هذه على اختياره الجديد. وكل قراءة تمرّ على `syncAccountAppearance`:
     ردٌّ ناقص يُهمل، واختيارٌ لم يقرّه الحساب بعد يبقى مطبّقاً ويُعاد إرساله.
   - عند الاختيار من قائمة الحساب: `commitTheme` يطبّقه فوراً ويعلّقه ثم يكتبه.
     وفشلُ الكتابة لا يُبلَع: يبقى معلّقاً حتى يقرّه الحساب.

   وهذا الملف حلّ محلّ `lib/theme.ts`، وقد حُذف. */

/** يكتب الوضع إلى الحساب عبر خادم المنصة؛ true فقط إن أقرّ المركز. */
const writeTheme = (theme: ThemeChoice): Promise<boolean> =>
  api.saveAccountTheme(theme).then(
    (r) => r?.ok === true,
    () => false,
  );

export function useAccountAppearance(signedIn: boolean): {
  theme: ThemeChoice;
  setTheme: (theme: ThemeChoice) => void;
  /** لقطة المظهر في رمز المركز — تُطبَّق لمتصفّحٍ لا نسخة فيه، ثم يُقرأ الحساب. */
  applyFromSession: (value: unknown) => void;
} {
  // يبدأ بما طبّقه سطر الإقلاع من نسخة المتصفّح، ثم يغلبه ما في الحساب.
  const [prefs, setPrefs] = useState<AppearancePrefs>(() => readCachedAppearance());
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;

  const readAccount = useCallback(async () => {
    try {
      const r = await api.accountAppearance();
      const next = syncAccountAppearance(r?.appearance, writeTheme);
      if (next) setPrefs(next);
      else void flushPendingTheme(writeTheme);
    } catch {
      // المركز غير متاح — يبقى المطبَّق، ويُعاد إرسال المعلّق.
      void flushPendingTheme(writeTheme);
    }
  }, []);

  const applyFromSession = useCallback(
    (value: unknown) => {
      const applied = applySnapshotAppearance(value);
      if (applied) setPrefs(applied);
      void readAccount();
    },
    [readAccount]
  );

  const setTheme = useCallback((theme: ThemeChoice) => {
    setPrefs(commitTheme(prefsRef.current, theme, writeTheme));
  }, []);

  useEffect(() => {
    if (!signedIn) return;
    const onVisible = () => {
      if (document.visibilityState === 'visible') void readAccount();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [signedIn, readAccount]);

  return { theme: prefs.theme, setTheme, applyFromSession };
}
