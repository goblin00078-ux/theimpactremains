import { useState, useEffect } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { WifiOff, Wifi } from 'lucide-react';

export function OfflineIndicator() {
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [showReconnected, setShowReconnected] = useState(false);

  useEffect(() => {
    let reconnectTimer: number | null = null;

    const handleOffline = () => {
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      setShowReconnected(false);
      setIsOnline(false);
    };

    const handleOnline = () => {
      setIsOnline(true);
      setShowReconnected(true);
      reconnectTimer = window.setTimeout(() => {
        setShowReconnected(false);
      }, 2800);
    };

    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
    };
  }, []);

  return (
    <AnimatePresence>
      {!isOnline && (
        <motion.div
          key="offline-pill"
          role="status"
          aria-live="polite"
          initial={{ opacity: 0, y: -12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -12 }}
          transition={{ duration: 0.2 }}
          className="pointer-events-none fixed top-[max(0.75rem,env(safe-area-inset-top))] left-1/2 z-[70] flex -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-full border border-amber-500/40 bg-[#1c1a17]/92 px-3.5 py-1.5 text-[11px] font-medium text-amber-100 shadow-lg backdrop-blur-md"
        >
          <WifiOff className="h-3.5 w-3.5 shrink-0 text-amber-400" />
          <span>وضع عدم الاتصال — الصفحات المحفوظة متاحة</span>
        </motion.div>
      )}
      {isOnline && showReconnected && (
        <motion.div
          key="online-pill"
          role="status"
          aria-live="polite"
          initial={{ opacity: 0, y: -12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -12 }}
          transition={{ duration: 0.2 }}
          className="pointer-events-none fixed top-[max(0.75rem,env(safe-area-inset-top))] left-1/2 z-[70] flex -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-full border border-emerald-500/40 bg-[#142019]/92 px-3.5 py-1.5 text-[11px] font-medium text-emerald-100 shadow-lg backdrop-blur-md"
        >
          <Wifi className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
          <span>تمت استعادة الاتصال</span>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
