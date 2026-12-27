export const DEVELOPER_INFO = {
  name: 'Abdullah Abdulhamid',
  role: 'مطور ومصمم منصة مكتبة الأثر',
  phoneDisplay: '0575161350',
  phoneHref: 'tel:0575161350',
  whatsappNumber: '966575161350',
  whatsappHref: 'https://wa.me/966575161350',
  email: 'goblin00078@gmail.com',
  emailHref: 'mailto:goblin00078@gmail.com',
} as const;

export type FeedbackKind = 'issue' | 'suggestion';

export function buildFeedbackMessage(params: {
  kind: FeedbackKind;
  subject: string;
  section?: string;
  details: string;
  senderEmail?: string;
}): string {
  const kindLabel = params.kind === 'issue' ? 'إبلاغ عن مشكلة' : 'اقتراح تطوير';
  const lines = [
    `[${kindLabel} — مكتبة الأثر]`,
    `العنوان: ${params.subject.trim()}`,
  ];
  if (params.section?.trim()) {
    lines.push(`القسم / الصفحة: ${params.section.trim()}`);
  }
  if (params.senderEmail?.trim()) {
    lines.push(`المرسل: ${params.senderEmail.trim()}`);
  }
  lines.push('', 'التفاصيل:', params.details.trim());
  return lines.join('\n');
}

export function buildFeedbackWhatsappUrl(message: string): string {
  return `${DEVELOPER_INFO.whatsappHref}?text=${encodeURIComponent(message)}`;
}

export function buildFeedbackMailtoUrl(params: {
  kind: FeedbackKind;
  subject: string;
  message: string;
}): string {
  const prefix = params.kind === 'issue' ? 'مشكلة في مكتبة الأثر' : 'اقتراح لمكتبة الأثر';
  const subject = `${prefix}: ${params.subject.trim()}`;
  return `mailto:${DEVELOPER_INFO.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(params.message)}`;
}
