import { Icon, ICON_SM } from '../lib/icons';
import { Badge } from '../naf/ui/badge';

/**
 * حال مراجعة الزميل للمسوّدة — في «مشاركاتي للمراجعة» وفي صفحة المراجعة
 * العامة، بلفظٍ واحد. مسجّلةٌ في naf-terms.md وnaf-icons.md «الحالات»، و
 * مثبّتةٌ لهذا الموضع في «المواعيد والمسوّدات والاستيراد ورصد الأنظمة»
 * (fahadaali/naf-ui#79): «بانتظار المراجعة» تحذيرٌ في كل موضع، و«معتمدة»
 * بالتأنيث لأنها حال المسوّدة.
 */
export default function PeerReviewStatus({ status }: { status: string }) {
  if (status === 'approved') {
    return <Badge variant="success"><Icon.approved size={ICON_SM} aria-hidden /> معتمدة</Badge>;
  }
  if (status === 'changes_requested') {
    return <Badge variant="warning"><Icon.changesRequested size={ICON_SM} aria-hidden /> مطلوب تعديلات</Badge>;
  }
  return <Badge variant="warning"><Icon.pendingReview size={ICON_SM} aria-hidden /> بانتظار المراجعة</Badge>;
}
