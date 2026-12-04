/* شريطُ انتهاء الجلسة — بديلُ التحويل لا إشعارٌ فوقه.
 *
 * الرمز يعيش خمس عشرة دقيقة، ويكتشف انتهاءَه جَسٌّ دوريّ لا فعلٌ من القارئ.
 * وكان ذلك يحوّل الصفحة في الحال: يقرأ المحامي مذكّرةً فيجد نفسه في الرئيسية
 * بلا سبب يراه. فصار الجسُّ يرفع هذا الشريط ويترك الشاشة كما هي — والتحويل
 * بيد القارئ، أو عند أوّل فعلٍ يبدأه بنفسه.
 */
import { useEffect, useState } from 'react';
import { ICON_SM, Icon } from '../lib/icons';
import { isSessionLost, resumeSession, subscribeSessionLost } from '../lib/session';
import { Button } from '../naf/ui/button';

export default function SessionBar() {
  const [lost, setLost] = useState(isSessionLost);

  // الشريط ينزل إن عادت الجلسة بتجديدٍ في نافذةٍ جانبية — انظر `renewSessionInWindow`.
  useEffect(() => subscribeSessionLost(() => setLost(isSessionLost())), []);

  if (!lost) return null;

  return (
    /* `alert` لا `status`: الجلسة انتهت وما يليه من عملٍ يحتاج دخولاً، فيُقرأ
       في حينه لا عند أوّل هدوء. */
    <div className="session-bar" role="alert">
      <Icon.failed size={ICON_SM} aria-hidden />
      <span>انتهت جلسة دخولك. ما كتبته محفوظ، وتعود إلى مكانك بعد الدخول.</span>
      <Button variant="outline" size="sm" onClick={resumeSession}>
        تسجيل الدخول
      </Button>
    </div>
  );
}
