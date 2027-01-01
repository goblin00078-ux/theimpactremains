import { useMemo, useState } from 'react';
import {
  BookOpenCheck,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  KeyRound,
  Loader2,
  Lock,
  MessageCircle,
  PauseCircle,
  PlayCircle,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Unlock,
  UserPlus,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import type {
  BookEntitlementRecord,
  BookPurchaseRequestRecord,
  CmsBookRecord,
  CustomerRecord,
  PurchaseRequestStatus,
} from '../../types';
import {
  adminApprovePurchaseRequest,
  adminDeleteCustomer,
  adminDeleteEntitlement,
  adminDeletePurchaseRequest,
  adminGrantBookEntitlement,
  adminRejectPurchaseRequest,
  adminSaveCustomer,
  adminSetCustomerAllowDownload,
  adminSetEntitlementStatus,
  adminToggleCustomerStatus,
  canManageAdminActions,
  type AdminActor,
} from '../../lib/cmsService';
import { formatBookPrice } from '../../lib/bookPricing';

type CustomersSubTab = 'requests' | 'users';

interface AdminCustomersPanelProps {
  actor: AdminActor;
  customers: CustomerRecord[];
  purchaseRequests: BookPurchaseRequestRecord[];
  entitlements: BookEntitlementRecord[];
  books: CmsBookRecord[];
  errorMessage?: string;
  onRefresh: () => Promise<void>;
  onToast: (message: string, kind?: 'success' | 'error' | 'info') => void;
}

const REQUEST_STATUS_LABELS: Record<PurchaseRequestStatus, string> = {
  pending: 'بانتظار التأكيد',
  approved: 'تم الشراء والتفعيل',
  rejected: 'مرفوض',
};

const REQUEST_STATUS_BADGES: Record<PurchaseRequestStatus, string> = {
  pending: 'border-amber-500/35 bg-amber-500/12 text-amber-800 dark:text-amber-300',
  approved: 'border-emerald-500/35 bg-emerald-500/12 text-emerald-800 dark:text-emerald-300',
  rejected: 'border-red-500/30 bg-red-500/10 text-red-700 dark:text-red-300',
};

function normalizeWaPhone(raw: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  return digits.length >= 8 && digits.length <= 15 ? digits : '';
}

function formatDateAr(ms: number): string {
  if (!ms || !Number.isFinite(ms)) return '—';
  try {
    return new Date(ms).toLocaleDateString('ar-SA', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  } catch {
    return '—';
  }
}

export function AdminCustomersPanel({
  actor,
  customers,
  purchaseRequests,
  entitlements,
  books,
  errorMessage,
  onRefresh,
  onToast,
}: AdminCustomersPanelProps) {
  const [subTab, setSubTab] = useState<CustomersSubTab>('requests');
  const [searchQuery, setSearchQuery] = useState('');
  const [requestStatusFilter, setRequestStatusFilter] = useState<'all' | PurchaseRequestStatus>('all');
  const [userFilter, setUserFilter] = useState<
    'all' | 'unlocked' | 'suspended' | 'download-allowed' | 'download-blocked'
  >('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  // Add/Edit user modal
  const [showAddUser, setShowAddUser] = useState(false);
  const [newUid, setNewUid] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newNotes, setNewNotes] = useState('');
  const [newBookId, setNewBookId] = useState('');
  const [newAllowDownload, setNewAllowDownload] = useState(true);

  // Grant book modal
  const [grantTarget, setGrantTarget] = useState<CustomerRecord | null>(null);
  const [grantBookId, setGrantBookId] = useState('');
  const [grantExpiresDate, setGrantExpiresDate] = useState('');
  const [grantNote, setGrantNote] = useState('');

  // Approve request modal
  const [approveTarget, setApproveTarget] = useState<BookPurchaseRequestRecord | null>(null);
  const [approveExpiresDate, setApproveExpiresDate] = useState('');
  const [approveNote, setApproveNote] = useState('');

  const canManage = canManageAdminActions(actor.role);

  const bookOptions = useMemo(
    () =>
      [...books].sort((a, b) => {
        if (Boolean(a.isPaid) !== Boolean(b.isPaid)) return a.isPaid ? -1 : 1;
        return a.title.localeCompare(b.title, 'ar');
      }),
    [books]
  );

  // Build unified directory combining explicit customers + users seen in requests/entitlements
  const unifiedUsers = useMemo(() => {
    const byUid = new Map<string, CustomerRecord>();
    for (const c of customers) {
      byUid.set(c.uid, c);
    }
    for (const r of purchaseRequests) {
      if (!byUid.has(r.userId)) {
        byUid.set(r.userId, {
          uid: r.userId,
          email: r.userEmail,
          displayName: r.userName || r.userEmail,
          photoUrl: '',
          phone: r.userPhone || '',
          status: 'active',
          allowDownload: true,
          notes: '',
          lastPurchaseRequestAtMs: r.updatedAtMs,
          createdAtMs: r.createdAtMs,
          updatedAtMs: r.updatedAtMs,
        });
      }
    }
    for (const e of entitlements) {
      if (!byUid.has(e.userId)) {
        byUid.set(e.userId, {
          uid: e.userId,
          email: e.userEmail,
          displayName: e.userName || e.userEmail,
          photoUrl: '',
          phone: '',
          status: 'active',
          allowDownload: true,
          notes: '',
          createdAtMs: e.createdAtMs,
          updatedAtMs: e.updatedAtMs,
        });
      }
    }
    return Array.from(byUid.values()).sort((a, b) => b.updatedAtMs - a.updatedAtMs);
  }, [customers, purchaseRequests, entitlements]);

  const entitlementsByUid = useMemo(() => {
    const map = new Map<string, BookEntitlementRecord[]>();
    for (const e of entitlements) {
      const list = map.get(e.userId) ?? [];
      list.push(e);
      map.set(e.userId, list);
    }
    return map;
  }, [entitlements]);

  const requestsByUid = useMemo(() => {
    const map = new Map<string, BookPurchaseRequestRecord[]>();
    for (const r of purchaseRequests) {
      const list = map.get(r.userId) ?? [];
      list.push(r);
      map.set(r.userId, list);
    }
    return map;
  }, [purchaseRequests]);

  const stats = useMemo(() => {
    const pendingRequests = purchaseRequests.filter((r) => r.status === 'pending').length;
    const approvedRequests = purchaseRequests.filter((r) => r.status === 'approved').length;
    const activeEntitlements = entitlements.filter((e) => e.status === 'active').length;
    const suspendedUsers = unifiedUsers.filter((u) => u.status === 'suspended').length;
    const blockedDownloads = unifiedUsers.filter((u) => u.allowDownload === false).length;
    return {
      totalUsers: unifiedUsers.length,
      pendingRequests,
      approvedRequests,
      activeEntitlements,
      suspendedUsers,
      blockedDownloads,
    };
  }, [unifiedUsers, purchaseRequests, entitlements]);

  const filteredRequests = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return purchaseRequests.filter((r) => {
      if (requestStatusFilter !== 'all' && r.status !== requestStatusFilter) return false;
      if (!q) return true;
      return (
        r.userName.toLowerCase().includes(q) ||
        r.userEmail.toLowerCase().includes(q) ||
        r.userId.toLowerCase().includes(q) ||
        r.bookTitle.toLowerCase().includes(q) ||
        r.userPhone.toLowerCase().includes(q)
      );
    });
  }, [purchaseRequests, requestStatusFilter, searchQuery]);

  const filteredUsers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return unifiedUsers.filter((u) => {
      const userEnts = (entitlementsByUid.get(u.uid) ?? []).filter((e) => e.status === 'active');
      if (userFilter === 'unlocked' && userEnts.length === 0) return false;
      if (userFilter === 'suspended' && u.status !== 'suspended') return false;
      if (userFilter === 'download-allowed' && u.allowDownload === false) return false;
      if (userFilter === 'download-blocked' && u.allowDownload !== false) return false;
      if (!q) return true;
      return (
        u.displayName.toLowerCase().includes(q) ||
        u.email.toLowerCase().includes(q) ||
        u.uid.toLowerCase().includes(q) ||
        u.phone.toLowerCase().includes(q)
      );
    });
  }, [unifiedUsers, entitlementsByUid, userFilter, searchQuery]);

  const handleCopy = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1800);
      onToast('تم النسخ بنجاح.', 'success');
    } catch {
      onToast('تعذر النسخ.', 'error');
    }
  };

  const handleManualRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
    }
  };

  const handleConfirmApprove = async () => {
    if (!approveTarget || !canManage) return;
    setBusyId(approveTarget.id);
    try {
      const expiresAtMs = approveExpiresDate
        ? new Date(`${approveExpiresDate}T23:59:59`).getTime()
        : 0;
      await adminApprovePurchaseRequest(actor, approveTarget, {
        adminNote: approveNote,
        expiresAtMs: Number.isFinite(expiresAtMs) && expiresAtMs > 0 ? expiresAtMs : 0,
      });
      setApproveTarget(null);
      setApproveExpiresDate('');
      setApproveNote('');
      await onRefresh();
      onToast(`تم تأكيد الشراء وإتاحة «${approveTarget.bookTitle}» للمستخدم.`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'تعذر تأكيد الطلب.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleRejectRequest = async (req: BookPurchaseRequestRecord) => {
    if (!canManage) return;
    setBusyId(req.id);
    try {
      await adminRejectPurchaseRequest(actor, req);
      await onRefresh();
      onToast('تم رفض طلب الشراء.', 'info');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'تعذر رفض الطلب.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteRequest = async (req: BookPurchaseRequestRecord) => {
    if (!canManage) return;
    setBusyId(req.id);
    try {
      await adminDeletePurchaseRequest(actor, req);
      await onRefresh();
      onToast('تم حذف طلب الشراء.', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'تعذر حذف الطلب.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleAddUser = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage) return;
    const trimmedUid = newUid.trim();
    const trimmedEmail = newEmail.trim().toLowerCase();
    if (!trimmedUid || !trimmedEmail) {
      onToast('أدخل معرّف المستخدم (UID) والبريد الإلكتروني.', 'error');
      return;
    }
    setBusyId('add-user');
    try {
      const saved = await adminSaveCustomer(
        actor,
        {
          uid: trimmedUid,
          email: trimmedEmail,
          displayName: newName.trim() || trimmedEmail.split('@')[0],
          phone: newPhone.trim(),
          notes: newNotes.trim(),
          status: 'active',
          allowDownload: newAllowDownload,
        },
        true
      );
      if (newBookId) {
        const selectedBook = books.find((b) => b.id === newBookId);
        if (selectedBook) {
          await adminGrantBookEntitlement(actor, {
            userId: saved.uid,
            userEmail: saved.email,
            userName: saved.displayName,
            bookId: selectedBook.id,
            bookTitle: selectedBook.title,
            source: 'manual_grant',
            note: newNotes.trim(),
          });
        }
      }
      setShowAddUser(false);
      setNewUid('');
      setNewEmail('');
      setNewName('');
      setNewPhone('');
      setNewNotes('');
      setNewBookId('');
      setNewAllowDownload(true);
      await onRefresh();
      onToast('تم حفظ المستخدم بنجاح.', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'تعذر حفظ المستخدم.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleGrantBook = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!grantTarget || !grantBookId || !canManage) return;
    const selectedBook = books.find((b) => b.id === grantBookId);
    if (!selectedBook) {
      onToast('اختر كتاباً صالحاً.', 'error');
      return;
    }
    setBusyId(grantTarget.uid);
    try {
      const expiresAtMs = grantExpiresDate
        ? new Date(`${grantExpiresDate}T23:59:59`).getTime()
        : 0;
      await adminGrantBookEntitlement(actor, {
        userId: grantTarget.uid,
        userEmail: grantTarget.email,
        userName: grantTarget.displayName,
        bookId: selectedBook.id,
        bookTitle: selectedBook.title,
        expiresAtMs: Number.isFinite(expiresAtMs) && expiresAtMs > 0 ? expiresAtMs : 0,
        note: grantNote.trim(),
        source: 'manual_grant',
      });
      setGrantTarget(null);
      setGrantBookId('');
      setGrantExpiresDate('');
      setGrantNote('');
      await onRefresh();
      onToast(`تمت إتاحة «${selectedBook.title}» للمستخدم.`, 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'تعذر إتاحة الكتاب.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleEntitlement = async (ent: BookEntitlementRecord) => {
    if (!canManage) return;
    const nextStatus = ent.status === 'active' ? 'revoked' : 'active';
    setBusyId(ent.id);
    try {
      await adminSetEntitlementStatus(actor, ent, nextStatus);
      await onRefresh();
      onToast(
        nextStatus === 'active'
          ? `تمت إعادة إتاحة «${ent.bookTitle}».`
          : `تم سحب صلاحية «${ent.bookTitle}».`,
        'success'
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'تعذر تحديث صلاحية الكتاب.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteEntitlement = async (ent: BookEntitlementRecord) => {
    if (!canManage) return;
    setBusyId(ent.id);
    try {
      await adminDeleteEntitlement(actor, ent);
      await onRefresh();
      onToast('تم حذف صلاحية الكتاب.', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'تعذر حذف صلاحية الكتاب.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleCustomerStatus = async (customer: CustomerRecord) => {
    if (!canManage) return;
    const nextStatus = customer.status === 'active' ? 'suspended' : 'active';
    setBusyId(customer.uid);
    try {
      const existsInCustomers = customers.some((c) => c.uid === customer.uid);
      if (!existsInCustomers) {
        await adminSaveCustomer(
          actor,
          {
            uid: customer.uid,
            email: customer.email,
            displayName: customer.displayName,
            phone: customer.phone,
            status: nextStatus,
            notes: customer.notes,
          },
          true
        );
      } else {
        await adminToggleCustomerStatus(actor, customer, nextStatus);
      }
      await onRefresh();
      onToast(
        nextStatus === 'suspended'
          ? `تم إيقاف حساب «${customer.displayName}».`
          : `تم إعادة تفعيل حساب «${customer.displayName}».`,
        'success'
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'تعذر تحديث حالة الحساب.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleToggleDownloadPermission = async (customer: CustomerRecord) => {
    if (!canManage) return;
    const currentlyAllowed = customer.allowDownload !== false;
    const nextAllow = !currentlyAllowed;
    setBusyId(customer.uid);
    try {
      const existsInCustomers = customers.some((c) => c.uid === customer.uid);
      if (!existsInCustomers) {
        await adminSaveCustomer(
          actor,
          {
            uid: customer.uid,
            email: customer.email,
            displayName: customer.displayName,
            phone: customer.phone,
            status: customer.status,
            allowDownload: nextAllow,
            notes: customer.notes,
          },
          true
        );
      } else {
        await adminSetCustomerAllowDownload(actor, customer, nextAllow);
      }
      await onRefresh();
      onToast(
        nextAllow
          ? `تم السماح لـ «${customer.displayName}» بتحميل الكتاب.`
          : `تم منع «${customer.displayName}» من تحميل الكتاب.`,
        'success'
      );
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'تعذر تحديث صلاحية التحميل.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteCustomer = async (customer: CustomerRecord) => {
    if (!canManage) return;
    setBusyId(customer.uid);
    try {
      await adminDeleteCustomer(actor, customer);
      await onRefresh();
      onToast('تم حذف سجل المستخدم.', 'success');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'تعذر حذف المستخدم.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="min-w-0 space-y-5">
      {errorMessage && (
        <div
          role="alert"
          className="rounded-2xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-700 dark:text-red-300"
        >
          {errorMessage}
        </div>
      )}

      {/* Header */}
      <div className="luxury-panel brass-hairline-top flex flex-wrap items-center justify-between gap-3 rounded-2xl p-4 sm:p-5">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-base font-bold text-[var(--ink)]">
            <Users className="h-4 w-4 text-[var(--accent)]" />
            المستخدمون ومشتريات الكتب
          </h2>
          <p className="mt-1 text-xs text-[var(--ink-muted)]">
            إدارة المستخدمين وطلبات الشراء عبر واتساب، وتحديد صلاحيات فتح الكتب المدفوعة لكل حساب.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={refreshing}
            onClick={() => void handleManualRefresh()}
            className="admin-btn"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            تحديث
          </button>
          {canManage && (
            <button
              type="button"
              onClick={() => setShowAddUser(true)}
              className="admin-btn-primary"
            >
              <UserPlus className="h-3.5 w-3.5" />
              إضافة مستخدم
            </button>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-3 lg:grid-cols-5">
        <button
          type="button"
          onClick={() => {
            setSubTab('requests');
            setRequestStatusFilter('pending');
          }}
          className={`luxury-panel min-w-0 rounded-2xl p-3 text-right transition hover:border-amber-500/50 sm:p-4 ${
            stats.pendingRequests > 0 ? 'border-amber-500/35' : ''
          }`}
        >
          <div className="flex items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
            <span>طلبات معلّقة</span>
            <Clock className="h-4 w-4 text-amber-600 dark:text-amber-400" />
          </div>
          <div className="font-mono-num mt-2 text-2xl font-bold text-amber-700 dark:text-amber-400">
            {stats.pendingRequests}
          </div>
          <div className="mt-0.5 text-[11px] text-[var(--ink-muted)]">بانتظار تأكيد الشراء</div>
        </button>

        <button
          type="button"
          onClick={() => {
            setSubTab('users');
            setUserFilter('all');
          }}
          className="luxury-panel min-w-0 rounded-2xl p-3 text-right transition hover:border-[var(--accent)] sm:p-4"
        >
          <div className="flex items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
            <span>إجمالي المستخدمين</span>
            <Users className="h-4 w-4 text-[var(--accent)]" />
          </div>
          <div className="font-mono-num mt-2 text-2xl font-bold text-[var(--ink)]">
            {stats.totalUsers}
          </div>
          <div className="mt-0.5 text-[11px] text-[var(--ink-muted)]">
            موقوف: {stats.suspendedUsers}
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            setSubTab('users');
            setUserFilter('unlocked');
          }}
          className="luxury-panel min-w-0 rounded-2xl p-3 text-right transition hover:border-emerald-500/50 sm:p-4"
        >
          <div className="flex items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
            <span>صلاحيات كتب مفعّلة</span>
            <BookOpenCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div className="font-mono-num mt-2 text-2xl font-bold text-emerald-700 dark:text-emerald-400">
            {stats.activeEntitlements}
          </div>
          <div className="mt-0.5 text-[11px] text-[var(--ink-muted)]">كتب مدفوعة متاحة</div>
        </button>

        <button
          type="button"
          onClick={() => {
            setSubTab('requests');
            setRequestStatusFilter('approved');
          }}
          className="luxury-panel min-w-0 rounded-2xl p-3 text-right transition hover:border-emerald-500/50 sm:p-4"
        >
          <div className="flex items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
            <span>طلبات مكتملة</span>
            <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div className="font-mono-num mt-2 text-2xl font-bold text-[var(--ink)]">
            {stats.approvedRequests}
          </div>
          <div className="mt-0.5 text-[11px] text-[var(--ink-muted)]">تم تأكيدها وتفعيلها</div>
        </button>

        <button
          type="button"
          onClick={() => {
            setSubTab('users');
            setUserFilter('download-blocked');
          }}
          className={`luxury-panel col-span-2 min-w-0 rounded-2xl p-3 text-right transition hover:border-amber-500/50 sm:col-span-1 sm:p-4 ${
            stats.blockedDownloads > 0 ? 'border-amber-500/35' : ''
          }`}
        >
          <div className="flex items-center justify-between gap-2 text-xs text-[var(--ink-muted)]">
            <span>ممنوعون من التحميل</span>
            <Lock className="h-4 w-4 text-amber-600 dark:text-amber-400" />
          </div>
          <div className="font-mono-num mt-2 text-2xl font-bold text-amber-700 dark:text-amber-400">
            {stats.blockedDownloads}
          </div>
          <div className="mt-0.5 text-[11px] text-[var(--ink-muted)]">قراءة فقط داخل المنصة</div>
        </button>
      </div>

      {/* Sub-tabs + Search/Filter */}
      <div className="luxury-panel min-w-0 space-y-3 rounded-2xl p-3.5 sm:p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <div className="quiet-scroll flex w-full gap-1.5 overflow-x-auto rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] p-1 sm:w-auto">
            <button
              type="button"
              onClick={() => setSubTab('requests')}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                subTab === 'requests'
                  ? 'bg-[var(--accent)] text-white dark:text-[#111316]'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              <Clock className="h-3.5 w-3.5" />
              طلبات الشراء
              {stats.pendingRequests > 0 && (
                <span className="font-mono-num rounded-md bg-black/15 px-1.5 py-0.5 text-[10px] leading-none dark:bg-black/25">
                  {stats.pendingRequests}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setSubTab('users')}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
                subTab === 'users'
                  ? 'bg-[var(--accent)] text-white dark:text-[#111316]'
                  : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
              }`}
            >
              <KeyRound className="h-3.5 w-3.5" />
              المستخدمون وصلاحيات الكتب
            </button>
          </div>

          <div className="flex w-full min-w-0 flex-col gap-2 sm:w-auto sm:flex-1 sm:flex-row sm:flex-wrap sm:items-center sm:justify-end">
            <div className="relative w-full min-w-0 sm:max-w-sm sm:flex-1">
              <Search className="pointer-events-none absolute right-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[var(--ink-muted)]" />
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="ابحث بالاسم أو البريد أو الكتاب..."
                className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] py-2 pl-3 pr-9 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
              />
            </div>

            {subTab === 'requests' ? (
              <select
                value={requestStatusFilter}
                onChange={(e) =>
                  setRequestStatusFilter(e.target.value as 'all' | PurchaseRequestStatus)
                }
                className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)] sm:w-auto"
              >
                <option value="all">كل الحالات</option>
                <option value="pending">بانتظار التأكيد</option>
                <option value="approved">تم الشراء والتفعيل</option>
                <option value="rejected">مرفوض</option>
              </select>
            ) : (
              <select
                value={userFilter}
                onChange={(e) =>
                  setUserFilter(
                    e.target.value as
                      | 'all'
                      | 'unlocked'
                      | 'suspended'
                      | 'download-allowed'
                      | 'download-blocked'
                  )
                }
                className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)] sm:w-auto"
              >
                <option value="all">كل المستخدمين</option>
                <option value="unlocked">لديهم كتب مفعّلة</option>
                <option value="download-allowed">التحميل مسموح</option>
                <option value="download-blocked">التحميل ممنوع</option>
                <option value="suspended">موقوفون</option>
              </select>
            )}
          </div>
        </div>
      </div>

      {/* Tab 1: Purchase Requests */}
      {subTab === 'requests' ? (
        filteredRequests.length === 0 ? (
          <div className="luxury-panel rounded-2xl py-12 text-center text-xs text-[var(--ink-muted)]">
            لا توجد طلبات شراء مسجلة حالياً. عند ضغط أي قارئ على «طلب الشراء عبر واتساب» سيظهر طلبه هنا تلقائياً.
          </div>
        ) : (
          <div className="space-y-3">
            {filteredRequests.map((req) => {
              const busy = busyId === req.id;
              const waPhone = normalizeWaPhone(req.userPhone);
              return (
                <div
                  key={req.id}
                  className="luxury-panel flex flex-col gap-3 rounded-2xl p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-semibold ${REQUEST_STATUS_BADGES[req.status]}`}
                      >
                        {REQUEST_STATUS_LABELS[req.status]}
                      </span>
                      <span className="truncate text-sm font-bold text-[var(--ink)]">
                        {req.bookTitle}
                      </span>
                      <span className="font-mono-num rounded-md border border-[var(--accent)]/30 bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-bold text-[var(--accent)]">
                        {formatBookPrice(req.bookPrice, req.currency)}
                      </span>
                      {req.requestCount > 1 && (
                        <span className="text-[10px] text-[var(--ink-muted)]">
                          ({req.requestCount} طلبات)
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--ink-muted)]">
                      <span className="font-semibold text-[var(--ink)]">
                        {req.userName || 'مستخدم'}
                      </span>
                      <span dir="ltr" className="break-all">
                        {req.userEmail}
                      </span>
                      {req.userPhone && (
                        <span dir="ltr" className="font-mono-num">
                          {req.userPhone}
                        </span>
                      )}
                      <span>{formatDateAr(req.updatedAtMs)}</span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-[10px] text-[var(--ink-muted)]">
                      <span dir="ltr" className="break-all font-mono-num opacity-80">
                        UID: {req.userId}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleCopy(req.userId, `uid-${req.id}`)}
                        className="inline-flex items-center gap-0.5 text-[var(--accent)] hover:underline"
                      >
                        {copiedId === `uid-${req.id}` ? (
                          <Check className="h-3 w-3" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        نسخ
                      </button>
                      {req.adminNote && (
                        <span className="text-[var(--ink)]">• ملاحظة: {req.adminNote}</span>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border-hairline)] pt-3 sm:border-t-0 sm:pt-0">
                    {waPhone && (
                      <a
                        href={`https://wa.me/${waPhone}?text=${encodeURIComponent(
                          `مرحباً ${req.userName || ''}، بخصوص طلب شراء كتاب «${req.bookTitle}».`
                        )}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="admin-btn"
                      >
                        <MessageCircle className="h-3.5 w-3.5" />
                        واتساب
                      </a>
                    )}

                    {canManage && req.status !== 'approved' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => {
                          setApproveTarget(req);
                          setApproveExpiresDate('');
                          setApproveNote(req.adminNote || '');
                        }}
                        className="admin-btn-primary"
                      >
                        <Unlock className="h-3.5 w-3.5" />
                        تأكيد وإتاحة الكتاب
                      </button>
                    )}

                    {canManage && req.status === 'pending' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleRejectRequest(req)}
                        className="admin-btn text-red-700 hover:border-red-500/40 dark:text-red-400"
                      >
                        <XCircle className="h-3.5 w-3.5" />
                        رفض
                      </button>
                    )}

                    {canManage && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleDeleteRequest(req)}
                        className="admin-btn-icon text-red-600/80 hover:bg-red-500/12 hover:text-red-700 dark:text-red-400"
                        title="حذف الطلب"
                        aria-label="حذف الطلب"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : filteredUsers.length === 0 ? (
        <div className="luxury-panel rounded-2xl py-12 text-center text-xs text-[var(--ink-muted)]">
          لا يوجد مستخدمون مطابقون حالياً.
        </div>
      ) : (
        /* Tab 2: Users & Book Entitlements */
        <div className="space-y-3">
          {filteredUsers.map((u) => {
            const busy = busyId === u.uid;
            const userEnts = entitlementsByUid.get(u.uid) ?? [];
            const userReqs = requestsByUid.get(u.uid) ?? [];
            const activeCount = userEnts.filter((e) => e.status === 'active').length;
            const pendingCount = userReqs.filter((r) => r.status === 'pending').length;
            const waPhone = normalizeWaPhone(u.phone);
            const hasCustomerDoc = customers.some((c) => c.uid === u.uid);

            return (
              <div key={u.uid} className="luxury-panel space-y-3 rounded-2xl p-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-bold text-[var(--ink)]">
                        {u.displayName || 'مستخدم'}
                      </span>
                      <span
                        className={`rounded-md border px-2 py-0.5 text-[10px] font-semibold ${
                          u.status === 'suspended'
                            ? 'border-red-500/35 bg-red-500/12 text-red-700 dark:text-red-300'
                            : 'border-emerald-500/35 bg-emerald-500/12 text-emerald-700 dark:text-emerald-300'
                        }`}
                      >
                        {u.status === 'suspended' ? 'موقوف' : 'نشط'}
                      </span>
                      {activeCount > 0 && (
                        <span className="rounded-md bg-[var(--accent-soft)] px-2 py-0.5 text-[10px] font-semibold text-[var(--accent)]">
                          {activeCount} كتاب مفعّل
                        </span>
                      )}
                      {pendingCount > 0 && (
                        <span className="rounded-md bg-amber-500/12 px-2 py-0.5 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                          {pendingCount} طلب معلّق
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--ink-muted)]">
                      <span dir="ltr" className="break-all">
                        {u.email}
                      </span>
                      {u.phone && (
                        <span dir="ltr" className="font-mono-num">
                          {u.phone}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 text-[10px] text-[var(--ink-muted)]">
                      <span dir="ltr" className="break-all font-mono-num">
                        UID: {u.uid}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleCopy(u.uid, `cust-${u.uid}`)}
                        className="inline-flex items-center gap-0.5 text-[var(--accent)] hover:underline"
                      >
                        {copiedId === `cust-${u.uid}` ? (
                          <Check className="h-3 w-3" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        نسخ
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {waPhone && (
                      <a
                        href={`https://wa.me/${waPhone}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="admin-btn"
                      >
                        <MessageCircle className="h-3.5 w-3.5" />
                        واتساب
                      </a>
                    )}
                    {canManage && (
                      <>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            setGrantTarget(u);
                            setGrantBookId(bookOptions[0]?.id || '');
                            setGrantExpiresDate('');
                            setGrantNote('');
                          }}
                          className="admin-btn-primary"
                        >
                          <Plus className="h-3.5 w-3.5" />
                          إتاحة كتاب
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleToggleCustomerStatus(u)}
                          className="admin-btn"
                        >
                          {u.status === 'suspended' ? (
                            <>
                              <PlayCircle className="h-3.5 w-3.5" />
                              تفعيل
                            </>
                          ) : (
                            <>
                              <PauseCircle className="h-3.5 w-3.5" />
                              إيقاف
                            </>
                          )}
                        </button>
                        {hasCustomerDoc && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleDeleteCustomer(u)}
                            className="admin-btn-icon text-red-600/80 hover:bg-red-500/12 hover:text-red-700 dark:text-red-400"
                            title="حذف سجل المستخدم"
                            aria-label="حذف سجل المستخدم"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>

                {/* Dedicated Download Permission Toggle Control */}
                {(() => {
                  const allowDl = u.allowDownload !== false;
                  return (
                    <div
                      className={`flex items-center justify-between gap-2.5 rounded-xl border px-3 py-2.5 transition-colors sm:gap-3 sm:px-3.5 ${
                        allowDl
                          ? 'border-emerald-500/25 bg-emerald-500/[0.06]'
                          : 'border-amber-500/35 bg-amber-500/[0.08]'
                      }`}
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-2.5">
                        <div
                          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border sm:h-9 sm:w-9 ${
                            allowDl
                              ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              : 'border-amber-500/35 bg-amber-500/15 text-amber-800 dark:text-amber-300'
                          }`}
                        >
                          {allowDl ? <Download className="h-4 w-4" /> : <Lock className="h-4 w-4" />}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5 text-[11.5px] font-bold leading-snug text-[var(--ink)] sm:text-xs">
                            <span className="truncate">تحميل PDF</span>
                            <span
                              className={`shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-semibold leading-none ${
                                allowDl
                                  ? 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300'
                                  : 'bg-amber-500/20 text-amber-900 dark:text-amber-200'
                              }`}
                            >
                              {allowDl ? 'مسموح' : 'مقيد'}
                            </span>
                          </div>
                          <p className="mt-0.5 text-[10.5px] leading-snug text-[var(--ink-muted)] sm:text-[11px]">
                            {allowDl
                              ? 'يمكنه تحميل نسخ PDF المتاحة.'
                              : 'القراءة فقط داخل المنصة.'}
                          </p>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
                        {busy && (
                          <Loader2
                            className="h-3.5 w-3.5 animate-spin text-[var(--accent)] sm:h-4 sm:w-4"
                            aria-hidden="true"
                          />
                        )}
                        <button
                          type="button"
                          role="switch"
                          aria-checked={allowDl}
                          aria-busy={busy}
                          aria-label={
                            allowDl
                              ? `منع ${u.displayName || u.email} من تحميل الكتاب`
                              : `السماح لـ ${u.displayName || u.email} بتحميل الكتاب`
                          }
                          disabled={busy || !canManage}
                          onClick={() => void handleToggleDownloadPermission(u)}
                          className="group inline-flex min-h-[40px] min-w-[56px] cursor-pointer items-center justify-center rounded-full p-1 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-60"
                        >
                          <span
                            className={`relative inline-flex h-7 w-12 shrink-0 items-center rounded-full border transition-colors ${
                              allowDl
                                ? 'border-emerald-600/40 bg-emerald-600 dark:bg-emerald-500'
                                : 'border-amber-600/40 bg-amber-600/80 dark:bg-amber-500/70'
                            }`}
                          >
                            <span
                              className={`pointer-events-none block h-5 w-5 rounded-full bg-white shadow-sm transition-transform duration-200 ${
                                allowDl ? '-translate-x-[22px]' : '-translate-x-[3px]'
                              }`}
                            />
                          </span>
                        </button>
                      </div>
                    </div>
                  );
                })()}

                {/* User's book entitlements */}
                <div className="border-t border-[var(--border-hairline)] pt-3">
                  <div className="mb-2 text-[11px] font-semibold text-[var(--ink-muted)]">
                    صلاحيات الكتب لهذا المستخدم ({userEnts.length})
                  </div>
                  {userEnts.length === 0 ? (
                    <div className="text-[11px] text-[var(--ink-muted)]">
                      لا توجد كتب مدفوعة مفعّلة لهذا المستخدم بعد.
                    </div>
                  ) : (
                    <div className="grid gap-2 sm:grid-cols-2">
                      {userEnts.map((ent) => {
                        const entBusy = busyId === ent.id;
                        const isExpired =
                          ent.expiresAtMs > 0 && ent.expiresAtMs < Date.now();
                        return (
                          <div
                            key={ent.id}
                            className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2"
                          >
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                {ent.status === 'active' && !isExpired ? (
                                  <Unlock className="h-3 w-3 shrink-0 text-emerald-600 dark:text-emerald-400" />
                                ) : (
                                  <Lock className="h-3 w-3 shrink-0 text-[var(--ink-muted)]" />
                                )}
                                <span className="truncate text-xs font-semibold text-[var(--ink)]">
                                  {ent.bookTitle}
                                </span>
                              </div>
                              <div className="mt-0.5 text-[10px] text-[var(--ink-muted)]">
                                {ent.status === 'revoked'
                                  ? 'مسحوب'
                                  : isExpired
                                  ? 'منتهي الصلاحية'
                                  : ent.expiresAtMs > 0
                                  ? `مفعّل حتى ${formatDateAr(ent.expiresAtMs)}`
                                  : 'مفعّل دائماً'}
                                {ent.note ? ` • ${ent.note}` : ''}
                              </div>
                            </div>

                            {canManage && (
                              <div className="flex shrink-0 items-center gap-1">
                                <button
                                  type="button"
                                  disabled={entBusy}
                                  onClick={() => void handleToggleEntitlement(ent)}
                                  className="admin-btn !px-2 !py-1 !text-[10px]"
                                >
                                  {ent.status === 'active' ? 'سحب' : 'إعادة تفعيل'}
                                </button>
                                <button
                                  type="button"
                                  disabled={entBusy}
                                  onClick={() => void handleDeleteEntitlement(ent)}
                                  className="admin-btn-icon !h-7 !w-7 text-red-600/80 hover:bg-red-500/12 dark:text-red-400"
                                  title="حذف الصلاحية"
                                  aria-label="حذف الصلاحية"
                                >
                                  <Trash2 className="h-3 w-3" />
                                </button>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal: Approve Purchase Request */}
      {approveTarget && (
        <div
          dir="rtl"
          className="fixed inset-0 z-[110] flex items-center justify-center overflow-y-auto bg-black/55 p-3 backdrop-blur-sm sm:p-4"
        >
          <div className="luxury-panel quiet-scroll my-auto max-h-[90dvh] w-full max-w-md space-y-4 overflow-y-auto rounded-2xl p-4 shadow-2xl sm:p-5">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-[var(--ink)]">
                  تأكيد الشراء وإتاحة الكتاب
                </h3>
                <p className="mt-1 text-xs text-[var(--ink-muted)]">
                  سيتم تفعيل كتاب «{approveTarget.bookTitle}» لحساب{' '}
                  <span dir="ltr" className="font-semibold text-[var(--ink)]">
                    {approveTarget.userEmail}
                  </span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setApproveTarget(null)}
                className="admin-btn-icon"
                aria-label="إغلاق"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[var(--ink)]">
                  تاريخ انتهاء الصلاحية (اختياري — اتركه فارغاً لإتاحة دائمة)
                </label>
                <input
                  type="date"
                  value={approveExpiresDate}
                  onChange={(e) => setApproveExpiresDate(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[var(--ink)]">
                  ملاحظة إدارية (مثال: رقم الحوالة)
                </label>
                <input
                  value={approveNote}
                  onChange={(e) => setApproveNote(e.target.value)}
                  placeholder="تم تأكيد التحويل عبر واتساب"
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setApproveTarget(null)}
                className="admin-btn"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={busyId === approveTarget.id}
                onClick={() => void handleConfirmApprove()}
                className="admin-btn-primary"
              >
                <Unlock className="h-3.5 w-3.5" />
                {busyId === approveTarget.id ? 'جارٍ التفعيل...' : 'تأكيد وإتاحة الآن'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal: Grant Book to Existing User */}
      {grantTarget && (
        <div
          dir="rtl"
          className="fixed inset-0 z-[110] flex items-center justify-center overflow-y-auto bg-black/55 p-3 backdrop-blur-sm sm:p-4"
        >
          <form
            onSubmit={(e) => void handleGrantBook(e)}
            className="luxury-panel quiet-scroll my-auto max-h-[90dvh] w-full max-w-md space-y-4 overflow-y-auto rounded-2xl p-4 shadow-2xl sm:p-5"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-[var(--ink)]">إتاحة كتاب لمستخدم</h3>
                <p className="mt-1 text-xs text-[var(--ink-muted)]">
                  {grantTarget.displayName} • <span dir="ltr">{grantTarget.email}</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setGrantTarget(null)}
                className="admin-btn-icon"
                aria-label="إغلاق"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[var(--ink)]">
                  الكتاب
                </label>
                <select
                  required
                  value={grantBookId}
                  onChange={(e) => setGrantBookId(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                >
                  <option value="">اختر كتاباً...</option>
                  {bookOptions.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.title} {b.isPaid ? `(${formatBookPrice(b.price, b.currency)})` : '(مجاني)'}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[var(--ink)]">
                  تاريخ انتهاء الصلاحية (اختياري)
                </label>
                <input
                  type="date"
                  value={grantExpiresDate}
                  onChange={(e) => setGrantExpiresDate(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-semibold text-[var(--ink)]">
                  ملاحظة (اختياري)
                </label>
                <input
                  value={grantNote}
                  onChange={(e) => setGrantNote(e.target.value)}
                  placeholder="إتاحة يدوية / إهداء / شراء مباشر"
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
              <button type="button" onClick={() => setGrantTarget(null)} className="admin-btn">
                إلغاء
              </button>
              <button
                type="submit"
                disabled={busyId === grantTarget.uid}
                className="admin-btn-primary"
              >
                <Unlock className="h-3.5 w-3.5" />
                {busyId === grantTarget.uid ? 'جارٍ الإتاحة...' : 'إتاحة الكتاب'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Modal: Add User Manually */}
      {showAddUser && (
        <div
          dir="rtl"
          className="fixed inset-0 z-[110] flex items-center justify-center overflow-y-auto bg-black/55 p-3 backdrop-blur-sm sm:p-4"
        >
          <form
            onSubmit={(e) => void handleAddUser(e)}
            className="luxury-panel quiet-scroll my-auto max-h-[90dvh] w-full max-w-md space-y-4 overflow-y-auto rounded-2xl p-4 shadow-2xl sm:p-5"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-[var(--ink)]">إضافة مستخدم يدوياً</h3>
                <p className="mt-1 text-xs text-[var(--ink-muted)]">
                  يمكنك إضافة مستخدم عبر معرّف Firebase Auth (UID) وإتاحة كتاب له مباشرة.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddUser(false)}
                className="admin-btn-icon"
                aria-label="إغلاق"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="mb-1 block text-xs font-semibold text-[var(--ink)]">
                  معرّف المستخدم (UID) *
                </label>
                <input
                  required
                  dir="ltr"
                  value={newUid}
                  onChange={(e) => setNewUid(e.target.value)}
                  placeholder="Firebase Auth UID"
                  className="font-mono-num w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[var(--ink)]">
                  البريد الإلكتروني *
                </label>
                <input
                  required
                  type="email"
                  dir="ltr"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="reader@example.com"
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                />
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[var(--ink)]">
                    الاسم
                  </label>
                  <input
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="اسم القارئ"
                    className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-semibold text-[var(--ink)]">
                    رقم الجوال (اختياري)
                  </label>
                  <input
                    dir="ltr"
                    value={newPhone}
                    onChange={(e) => setNewPhone(e.target.value)}
                    placeholder="9665XXXXXXXX"
                    className="font-mono-num w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[var(--ink)]">
                  إتاحة كتاب فوراً (اختياري)
                </label>
                <select
                  value={newBookId}
                  onChange={(e) => setNewBookId(e.target.value)}
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                >
                  <option value="">بدون كتاب حالياً</option>
                  {bookOptions.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.title} {b.isPaid ? `(${formatBookPrice(b.price, b.currency)})` : '(مجاني)'}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-semibold text-[var(--ink)]">
                  ملاحظة (اختياري)
                </label>
                <input
                  value={newNotes}
                  onChange={(e) => setNewNotes(e.target.value)}
                  placeholder="تفاصيل إضافية"
                  className="w-full rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2 text-xs text-[var(--ink)] outline-none focus:border-[var(--accent)]"
                />
              </div>
              <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-elevated)] px-3 py-2.5 text-xs font-medium text-[var(--ink)]">
                <input
                  type="checkbox"
                  checked={newAllowDownload}
                  onChange={(e) => setNewAllowDownload(e.target.checked)}
                  className="h-4 w-4 accent-[var(--accent)]"
                />
                <span>السماح لهذا المستخدم بتحميل الكتب (PDF)</span>
              </label>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowAddUser(false)} className="admin-btn">
                إلغاء
              </button>
              <button type="submit" disabled={busyId === 'add-user'} className="admin-btn-primary">
                <UserPlus className="h-3.5 w-3.5" />
                {busyId === 'add-user' ? 'جارٍ الحفظ...' : 'حفظ المستخدم'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
