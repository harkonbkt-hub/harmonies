import React from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileEdit,
  X,
  XCircle,
} from 'lucide-react';
import type { WorkOrderStatus } from '../types/sipeka.ts';

export function HarkonLogo({
  light = false,
  compact = false,
}: {
  light?: boolean;
  compact?: boolean;
}) {
  return (
    <div className="flex items-center gap-2.5 shrink-0">
      <div
        className={`flex items-center justify-center rounded-lg font-bold tracking-tight ${
          compact ? 'w-8 h-8 text-sm' : 'w-9 h-9 text-base'
        } ${
          light
            ? 'bg-blue-600 text-white'
            : 'bg-[#0B1F3A] text-white'
        }`}
      >
        HK
      </div>
      <div className="leading-tight">
        <div
          className={`font-bold tracking-wide whitespace-nowrap ${
            compact ? 'text-sm' : 'text-base'
          } ${light ? 'text-white' : 'text-[#0B1F3A]'}`}
        >
          HAR<span className={light ? 'text-blue-300' : 'text-blue-700'}>MONI</span>
        </div>
        {!compact && (
          <div
            className={`text-[11px] font-medium whitespace-nowrap ${
              light ? 'text-slate-300' : 'text-slate-500'
            }`}
          >
            HARKON Monitoring &amp; Informasi
          </div>
        )}
      </div>
    </div>
  );
}

export function StatusLabel({ status }: { status: WorkOrderStatus }) {
  if (status === 'Selesai') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded px-2 py-0.5 whitespace-nowrap">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        Selesai
      </span>
    );
  }
  if (status === 'Dalam Proses') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded px-2 py-0.5 whitespace-nowrap">
        <Clock className="w-3.5 h-3.5 shrink-0" />
        Dalam Proses
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded px-2 py-0.5 whitespace-nowrap">
      <FileEdit className="w-3.5 h-3.5 shrink-0" />
      Draft
    </span>
  );
}

export function ConfirmModal({
  open,
  title,
  message,
  confirmLabel = 'Ya, Lanjutkan',
  danger = false,
  loading = false,
  onConfirm,
  onCancel,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-5 shadow-xl">
        <div className="flex items-start gap-3">
          <div
            className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${
              danger ? 'bg-red-50 text-red-600' : 'bg-blue-50 text-blue-700'
            }`}
          >
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h3 className="text-base font-bold text-[#0B1F3A]">{title}</h3>
            <p className="text-sm text-slate-600 mt-1 leading-relaxed">{message}</p>
          </div>
        </div>
        <div className="flex items-center justify-end gap-2.5 mt-5">
          <button
            type="button"
            disabled={loading}
            onClick={onCancel}
            className="px-4 py-2.5 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg min-h-[44px]"
          >
            Batal
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={onConfirm}
            className={`px-4 py-2.5 text-sm font-semibold text-white rounded-lg min-h-[44px] disabled:opacity-60 ${
              danger
                ? 'bg-red-600 hover:bg-red-700'
                : 'bg-blue-700 hover:bg-blue-800'
            }`}
          >
            {loading ? 'Memproses...' : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export function ToastBanner({
  toast,
  onDismiss,
}: {
  toast: { type: 'success' | 'error'; message: string } | null;
  onDismiss: () => void;
}) {
  if (!toast) return null;
  const isSuccess = toast.type === 'success';
  return (
    <div className="fixed top-4 right-4 left-4 sm:left-auto sm:w-96 z-50">
      <div
        className={`flex items-start gap-3 p-3.5 rounded-xl border shadow-lg ${
          isSuccess
            ? 'bg-white border-emerald-200 text-slate-900'
            : 'bg-white border-red-200 text-slate-900'
        }`}
      >
        {isSuccess ? (
          <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
        ) : (
          <XCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
        )}
        <div className="text-sm font-medium flex-1 leading-snug">{toast.message}</div>
        <button
          type="button"
          onClick={onDismiss}
          className="text-slate-400 hover:text-slate-600 p-1"
          aria-label="Tutup notifikasi"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
