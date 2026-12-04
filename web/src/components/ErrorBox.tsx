/* رسالةُ خطأ: Alert من السجلّ بمتغيّر destructive، وأيقونةُ «فشل» المسجّلة ونصٌّ
   يقول ما حدث وما العمل. غلافٌ رقيق لا منطق فيه إلا أن لا يُرسَم شيء بلا نصّ.
   والمسافة حوله من الموضع الذي يضعه (`className`)، لا منه. */

import { Icon, ICON_SM } from '../lib/icons';
import { Alert } from '../naf/ui/alert';

export default function ErrorBox({ message, className }: { message: string | null | undefined; className?: string }) {
  if (!message) return null;
  return (
    <Alert variant="destructive" className={className}>
      <Icon.failed size={ICON_SM} aria-hidden />
      <span>{message}</span>
    </Alert>
  );
}
