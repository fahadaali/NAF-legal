import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api';
import {
  applyAppearance,
  parseAppearance,
  readCachedAppearance,
  type AppearancePrefs,
} from '../naf/ui/appearance-settings';
import type { ThemeChoice } from '../naf/ui/theme-toggle';

/* ═══ المظهر من حساب القارئ — عقد المظهر، fahadaali/naf-ui#v2.10.0 ═══

   المصدر حسابه في المركز لا هذه المنصة: الوضع والزجاج وألوان الخلفية سجلٌّ
   واحد يسري في المنصات كلها. المنصة تقرؤه وتطبّقه، وتكتب الوضع وحده، ولا
   تحفظ نسخةً خاصة بها — ما يكتبه applyAppearance في المتصفّح ذاكرةٌ مؤقتة
   لمنع الوميض، لا مصدر.

   - عند الدخول: `appearance` من رمز المركز (`/api/auth/me`)، أو قراءة الحساب
     إن لم يحمله الرمز.
   - عند العودة إلى الصفحة: قراءة الحساب ثانيةً، فقارئٌ غيّر الوضع في منصةٍ
     أخرى يجد هذه على اختياره الجديد.
   - عند الاختيار من قائمة الحساب: يُطبَّق فوراً ثم يُكتب. وفشلُ الكتابة لا
     يُعوَّض بنسخةٍ هنا: القراءة التالية تعيد ما في الحساب.

   وهذا الملف يحلّ محلّ `lib/theme.ts` في الواجهة. */

export function useAccountAppearance(signedIn: boolean): {
  theme: ThemeChoice;
  setTheme: (theme: ThemeChoice) => void;
  /** يطبّق سجلّ المظهر الذي حمله رمز المركز، أو يقرأ الحساب إن لم يحمله. */
  applyFromSession: (value: unknown) => void;
} {
  // يبدأ بما طبّقه سطر الإقلاع من نسخة المتصفّح، ثم يغلبه ما في الحساب.
  const [prefs, setPrefs] = useState<AppearancePrefs>(() => readCachedAppearance());
  const prefsRef = useRef(prefs);
  prefsRef.current = prefs;

  const applyAccount = useCallback((value: unknown) => {
    const next = parseAppearance(value);
    applyAppearance(next);
    setPrefs(next);
  }, []);

  const readAccount = useCallback(async () => {
    try {
      const r = await api.accountAppearance();
      if (r?.appearance) applyAccount(r.appearance);
    } catch {
      // المركز غير متاح — يبقى المطبَّق، والقراءة التالية تعيد ما في الحساب.
    }
  }, [applyAccount]);

  const applyFromSession = useCallback(
    (value: unknown) => {
      if (value) applyAccount(value);
      else void readAccount();
    },
    [applyAccount, readAccount]
  );

  const setTheme = useCallback((theme: ThemeChoice) => {
    // يُطبَّق أولاً: لا ينتظر القارئ الشبكة ليرى ما اختاره.
    const next = { ...prefsRef.current, theme };
    applyAppearance(next);
    setPrefs(next);
    api.saveAccountTheme(theme).catch(() => {});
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
