"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import BarcodeScannerComponent from "react-qr-barcode-scanner";
import { Loader2, Hash, Calendar, Train, MapPin, Eye, Shell, FileText, QrCode, X, AlertCircle } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { parseTicketQrPayload } from "@/lib/qr";

function statusBadgeClasses(status: string) {
  if (status === "VERIFIED") return "bg-emerald-50 text-emerald-700 border-emerald-200";
  if (status === "REJECTED") return "bg-rose-50 text-rose-700 border-rose-200";
  if (status === "MANUAL_REQUIRED" || status === "PARTIALLY_VERIFIED") {
    return "bg-blue-50 text-blue-700 border-blue-200";
  }
  return "bg-amber-50 text-amber-700 border-amber-200";
}

function formatStatusLabel(status: string) {
  if (!status) return "Pending";
  return status.replace(/_/g, " ");
}

export default function BookingHistory() {
  const [bookings, setBookings] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [isScanningQR, setIsScanningQR] = useState(false);
  const [qrInput, setQrInput] = useState("");
  const [qrError, setQrError] = useState("");
  const router = useRouter();

  useEffect(() => {
    fetch("/api/bookings")
      .then(res => res.json())
      .then(data => {
        if (!data.error && Array.isArray(data)) setBookings(data);
        setLoading(false);
      })
      .catch(() => setLoading(false));
  }, []);

  const handleQrNavigate = (rawValue: string) => {
    const pnr = parseTicketQrPayload(rawValue);
    if (!pnr) {
      setQrError("Could not extract a valid PNR from QR payload.");
      return;
    }
    setQrError("");
    setIsScanningQR(false);
    router.push(`/ticket/${pnr}`);
  };

  if (loading) {
      return (
        <div className="flex flex-col items-center justify-center p-12 bg-white border border-gray-200 rounded-[32px] shadow-sm h-64 text-gray-500 font-sans mt-6">
          <Loader2 className="animate-spin mb-4 text-blue-500" size={32} />
          <p className="font-semibold text-[14px]">Syncing secure records...</p>
        </div>
      );
  }

  return (
    <motion.div 
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        className="glass-card-light rounded-[32px] p-6 md:p-10 overflow-hidden relative mt-6"
    >
      <div className="absolute top-0 left-0 w-1.5 h-full bg-emerald-500 rounded-l-2xl" />

      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-8">
        <h3 className="text-xl font-bold text-gray-900 flex items-center gap-3">
          <div className="p-2 bg-emerald-50 text-emerald-600 rounded-lg">
             <FileText size={24} />
          </div>
          Ticketing Archive
        </h3>

        <button
          type="button"
          onClick={() => { setQrError(""); setIsScanningQR(true); }}
          className="inline-flex items-center gap-2 bg-gray-900 text-white hover:bg-gray-800 px-4 py-2.5 rounded-xl text-[13px] font-bold transition-all shadow-sm active:scale-95"
        >
          <QrCode size={16} /> Scan Ticket QR
        </button>
      </div>

      {bookings.length === 0 ? (
        <div className="flex flex-col items-center justify-center p-12 bg-gray-50/70 border border-gray-200 rounded-[24px] h-64">
          <div className="w-16 h-16 bg-white rounded-full flex items-center justify-center mb-4 border border-gray-200">
             <FileText size={28} className="text-gray-300" />
          </div>
          <h4 className="text-lg font-bold text-gray-900 mb-1">No Bookings Found</h4>
          <p className="text-gray-500 font-medium text-[13px]">You have no active transit records matching your profile.</p>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse lg:min-w-0 min-w-[680px]">
            <thead>
              <tr className="border-b border-gray-200 text-[10px] font-bold text-gray-400 uppercase tracking-wider bg-gray-50/50">
                <th className="py-3.5 px-3 font-semibold rounded-tl-xl whitespace-nowrap"><div className="flex items-center gap-1"><Hash size={13}/> PNR</div></th>
                <th className="py-3.5 px-3 font-semibold whitespace-nowrap"><div className="flex items-center gap-1"><Train size={13}/> Train</div></th>
                <th className="py-3.5 px-3 font-semibold whitespace-nowrap"><div className="flex items-center gap-1"><MapPin size={13}/> Route</div></th>
                <th className="py-3.5 px-3 font-semibold whitespace-nowrap"><div className="flex items-center gap-1"><Calendar size={13}/> Date</div></th>
                <th className="py-3.5 px-3 font-semibold whitespace-nowrap"><div className="flex items-center gap-1"><Shell size={13}/> Status</div></th>
                <th className="py-3.5 px-3 font-semibold text-right rounded-tr-xl whitespace-nowrap">Ticket</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100/80 text-[13px]">
              {bookings.map((b) => (
                <tr key={b.pnr_number} className="hover:bg-gray-50 transition-colors group">
                  <td className="py-4 px-3 whitespace-nowrap">
                    <strong className="text-gray-900 font-bold tracking-tight font-mono">{b.pnr_number}</strong>
                  </td>
                  <td className="py-4 px-3">
                    <div className="flex flex-col">
                      <span className="text-gray-900 font-bold leading-snug">{b.train_name}</span>
                      <span className="text-[11px] text-gray-500 font-medium">N° {b.train_number}</span>
                    </div>
                  </td>
                  <td className="py-4 px-3">
                    <div className="flex items-center gap-1.5 font-semibold text-gray-700 leading-snug">
                      <span>{b.from_station}</span>
                      <span className="text-gray-300 font-mono shrink-0">&rarr;</span>
                      <span>{b.to_station}</span>
                    </div>
                  </td>
                  <td className="py-4 px-3 font-semibold text-gray-600 whitespace-nowrap">{b.journey_date}</td>
                  <td className="py-4 px-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="bg-emerald-50 text-emerald-700 px-2 py-0.5 rounded-md text-[11px] font-bold">{b.class_type}</span>
                      <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold border whitespace-nowrap ${statusBadgeClasses(b.status || 'PENDING')}`}>
                        {formatStatusLabel(b.status || 'PENDING')}
                      </span>
                    </div>
                  </td>
                  <td className="py-4 px-3 text-right whitespace-nowrap">
                    <Link href={`/ticket/${b.pnr_number}`} className="inline-flex items-center justify-center gap-1.5 bg-white text-[#007AFF] border border-gray-200 hover:bg-[#007AFF] hover:text-white hover:border-[#007AFF] transition-all px-3 py-2 rounded-xl font-bold text-xs shadow-sm whitespace-nowrap">
                      <Eye size={14} /> View Pass
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* QR Scanner Modal */}
      <AnimatePresence>
        {isScanningQR && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[100] flex items-center justify-center bg-gray-900/50 backdrop-blur-md p-4"
          >
            <motion.div
              initial={{ scale: 0.95, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              exit={{ scale: 0.95, opacity: 0 }}
              className="w-full max-w-md bg-white rounded-[28px] border border-gray-100 shadow-2xl p-6 relative"
            >
              <button
                type="button"
                onClick={() => setIsScanningQR(false)}
                className="absolute top-5 right-5 p-2 rounded-full bg-gray-100 text-gray-500 hover:bg-gray-200"
              >
                <X size={18} />
              </button>

              <h4 className="text-lg font-bold text-gray-900 mb-1 flex items-center gap-2">
                <QrCode size={20} className="text-blue-600" /> Scan E-Ticket QR
              </h4>
              <p className="text-xs text-gray-500 mb-4">Point your camera at a ticket QR code or paste a QR payload / PNR below.</p>

              <div className="rounded-2xl overflow-hidden border border-gray-200 bg-black aspect-square mb-4">
                <BarcodeScannerComponent
                  width="100%"
                  height="100%"
                  onUpdate={(_err, result) => {
                    if (result) {
                      handleQrNavigate(result.getText());
                    }
                  }}
                />
              </div>

              {qrError && (
                <div className="mb-3 flex items-center gap-2 p-2.5 bg-rose-50 border border-rose-200 rounded-xl text-rose-600 text-xs font-semibold">
                  <AlertCircle size={15} /> {qrError}
                </div>
              )}

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleQrNavigate(qrInput);
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  value={qrInput}
                  onChange={(e) => setQrInput(e.target.value)}
                  placeholder="Paste QR JSON or 10-digit PNR..."
                  className="flex-1 bg-gray-50 border border-gray-200 rounded-xl px-3 py-2 text-xs font-medium focus:outline-none focus:border-blue-500"
                />
                <button
                  type="submit"
                  className="bg-[#007AFF] text-white px-4 py-2 rounded-xl text-xs font-bold hover:bg-[#0066CC]"
                >
                  Open
                </button>
              </form>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
