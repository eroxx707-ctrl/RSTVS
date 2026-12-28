"use client";

import { useEffect, useState } from "react";
import QRCode from "react-qr-code";
import { 
  ArrowLeft, Train, Calendar, MapPin, Hash, ShieldCheck, 
  Fingerprint, IndianRupee, Share2, Download, 
  CheckCircle2, UserCheck, Focus, QrCode, ArrowRight, Clock, XCircle
} from "lucide-react";
import Link from "next/link";
import { motion } from "framer-motion";
import { buildDeterministicTokenCode, buildTicketQrPayload } from "@/lib/qr";

function getPassengerStatusLabel(status?: string) {
  if (status === "AUTO_VERIFIED" || status === "MANUAL_ACCEPTED" || status === "Verified") {
    return { label: "Biometric Verified", tone: "emerald" };
  }
  if (status === "REJECTED" || status === "Rejected") {
    return { label: "Rejected", tone: "rose" };
  }
  if (status === "MANUAL_REQUIRED") {
    return { label: "Manual Review", tone: "blue" };
  }
  return { label: "Pending Verification", tone: "amber" };
}

export default function PremiumTicketPage({ params }: { params: { pnr: string } }) {
  const { pnr } = params;
  const [ticket, setTicket] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch(`/api/bookings/${pnr}`)
      .then(res => res.json())
      .then(data => {
        if (data.error) setError(data.error);
        else setTicket(data);
        setLoading(false);
      })
      .catch(() => {
        setError("Failed to fetch verified ticket data.");
        setLoading(false);
      });
  }, [pnr]);

  const handleShare = () => {
    if (navigator.share) {
      navigator.share({
        title: `Validation Token: ${pnr}`,
        text: `Secure Passenger E-Ticket for ${ticket?.train_name}`,
        url: window.location.href,
      }).catch(console.error);
    }
  };

  const handleDownloadPDF = () => {
    window.print();
  };

  if (loading) return (
    <div className="min-h-screen bg-[#F5F5F7] flex flex-col items-center justify-center font-sans tracking-tight text-gray-800">
      <motion.div 
        animate={{ rotate: 360 }} 
        transition={{ repeat: Infinity, duration: 2, ease: "linear" }}
        className="mb-6 w-16 h-16 rounded-full border-[3px] border-gray-200 border-t-blue-500 overflow-hidden shadow-sm"
      />
      <h2 className="text-[15px] font-bold text-gray-900 tracking-wide">Synchronizing Ledger</h2>
      <p className="text-[12px] font-medium text-gray-500 mt-2 tracking-wider uppercase">Authenticating Payload</p>
    </div>
  );

  if (error) return (
    <div className="min-h-screen bg-[#F5F5F7] flex flex-col items-center justify-center font-sans p-6 text-center">
      <div className="bg-white/70 backdrop-blur-2xl px-10 py-12 rounded-[32px] shadow-[0_20px_40px_rgba(0,0,0,0.04)] border border-gray-200/50 max-w-lg">
        <ShieldCheck size={48} className="text-rose-500 mx-auto mb-6" />
        <p className="text-gray-900 font-bold text-xl mb-4 tracking-tight">Authorization Failed</p>
        <p className="text-gray-500 font-medium text-sm mb-8 leading-relaxed max-w-sm mx-auto">{error}</p>
        <Link href="/dashboard/passenger" className="inline-flex items-center gap-2 bg-[#007AFF] text-white hover:bg-[#0066CC] transition-all px-8 py-3.5 rounded-2xl font-bold shadow-[0_8px_16px_rgba(0,122,255,0.25)] active:scale-95">
          <ArrowLeft size={16} /> Return to Operations Center
        </Link>
      </div>
    </div>
  );

  if (!ticket) return null;

  const pnrDisplay = ticket.pnr_number || ticket.pnr || pnr;
  const passengerList: any[] = Array.isArray(ticket.passengers) ? ticket.passengers : [];
  const isAllVerified = ticket.status === "VERIFIED";
  const isRejected = ticket.status === "REJECTED";
  const fareTotal = typeof ticket.fare?.total === "number" ? ticket.fare.total : 0;
  const qrPayload = buildTicketQrPayload({
    pnr: pnrDisplay,
    from: ticket.from_station || "ORG",
    to: ticket.to_station || "DST",
  });
  const tokenCode = buildDeterministicTokenCode(pnrDisplay);

  return (
    <div className="min-h-screen bg-[#F5F5F7] text-[#1d1d1f] p-4 md:p-8 lg:p-12 print:bg-white print:p-0 font-sans selection:bg-blue-100 relative overflow-hidden flex flex-col items-center">
      
      <div className="absolute top-0 left-0 w-full h-[350px] bg-gradient-to-b from-[#E5E5EA] to-[#F5F5F7] print:hidden opacity-60" />

      {/* Control Navigation (Non-printable) */}
      <motion.nav 
        initial={{ opacity: 0, y: -20 }} 
        animate={{ opacity: 1, y: 0 }} 
        className="w-full max-w-[850px] flex justify-between items-center mb-8 relative z-20 print:hidden"
      >
        <Link href="/dashboard/passenger" className="flex items-center gap-1.5 sm:gap-2 text-gray-600 hover:text-gray-900 transition-colors bg-white/60 backdrop-blur-lg px-3.5 sm:px-5 py-2.5 sm:py-3 rounded-full border border-white shadow-sm font-semibold text-xs sm:text-[13px] active:scale-95 whitespace-nowrap shrink-0">
          <ArrowLeft size={15} /> Dashboard
        </Link>
        
        <div className="flex gap-2 sm:gap-3">
            <button 
                onClick={handleShare}
                className="flex items-center gap-1.5 sm:gap-2 text-gray-600 hover:text-[#007AFF] bg-white/60 backdrop-blur-lg px-3.5 sm:px-5 py-2.5 sm:py-3 rounded-full border border-white shadow-sm font-semibold text-xs sm:text-[13px] transition-all hover:bg-white active:scale-95 whitespace-nowrap shrink-0"
            >
                <Share2 size={15} /> Share
            </button>
            <button 
                onClick={handleDownloadPDF}
                className="flex items-center gap-1.5 sm:gap-2 bg-[#007AFF] text-white hover:bg-[#0066CC] px-4 sm:px-6 py-2.5 sm:py-3 rounded-full font-semibold text-xs sm:text-[13px] transition-all shadow-[0_8px_16px_rgba(0,122,255,0.25)] hover:shadow-[0_12px_24px_rgba(0,122,255,0.35)] active:scale-95 whitespace-nowrap shrink-0"
            >
                <Download size={15} /> <span className="hidden sm:inline">PDF Archive</span><span className="sm:hidden">Save PDF</span>
            </button>
        </div>
      </motion.nav>

      {/* Primary Ticket Construct */}
      <motion.main 
        initial={{ opacity: 0, scale: 0.98, y: 20 }} 
        animate={{ opacity: 1, scale: 1, y: 0 }} 
        transition={{ type: "spring", stiffness: 280, damping: 25 }}
        className="w-full max-w-[850px] bg-white rounded-[32px] md:rounded-[40px] shadow-[0_30px_60px_rgba(0,0,0,0.06)] border border-gray-100 relative z-20 print:shadow-none print:border-gray-300 print:rounded-none overflow-hidden"
      >
        <div className="h-[6px] w-full bg-gradient-to-r from-blue-600 via-[#007AFF] to-blue-400 print:hidden" />

        <div className="p-6 md:p-12">
            
            {/* 1. Header & Persisted Validation Status */}
            <header className="flex flex-col md:flex-row justify-between items-start md:items-center gap-6 mb-12">
                <div className="flex items-center gap-5">
                    <div className="w-16 h-16 rounded-[20px] bg-blue-50/80 flex items-center justify-center shrink-0 border border-blue-100 shadow-sm print:bg-white print:border-gray-200">
                        <Train className="text-[#007AFF]" size={36} strokeWidth={1.5} />
                    </div>
                    <div>
                        <h1 className="text-3xl font-extrabold tracking-tight text-gray-900 leading-tight">Digital E-Ticket</h1>
                        <p className="text-[13px] font-semibold text-gray-400 tracking-wide uppercase mt-1 flex items-center gap-2">
                           <ShieldCheck size={14} /> Booked {ticket.booking_timestamp ? new Date(ticket.booking_timestamp).toLocaleString() : ''}
                        </p>
                    </div>
                </div>

                <div className="flex flex-col items-end gap-2">
                    <div className="flex items-center gap-2 bg-gray-50 border border-gray-200 px-4 py-2 rounded-xl">
                        <span className={`inline-flex rounded-full h-2.5 w-2.5 ${isAllVerified ? 'bg-emerald-500' : isRejected ? 'bg-rose-500' : 'bg-amber-500'}`}></span>
                        <span className="text-[11px] font-bold text-gray-900 tracking-widest uppercase whitespace-nowrap">
                            Status: {(ticket.status || 'PENDING').replace(/_/g, ' ')}
                        </span>
                    </div>

                    {isAllVerified && (
                        <div className="flex items-center gap-2 bg-blue-50 border border-blue-200 px-4 py-2 rounded-xl">
                            <UserCheck size={14} className="text-[#007AFF]" />
                            <span className="text-[11px] font-bold text-[#007AFF] tracking-widest uppercase">Biometric Verified</span>
                        </div>
                    )}
                </div>
            </header>

            {/* 2. Journey Telemetry Timeline */}
            <section className="bg-[#F9F9FB] border border-gray-100 rounded-[28px] p-5 sm:p-8 mb-10 shadow-sm">
                 <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_1fr] items-center gap-4 sm:gap-6 relative z-10">
                     <div className="flex flex-col min-w-0">
                         <span className="text-[12px] uppercase text-gray-500 font-bold tracking-widest mb-1.5 flex items-center gap-1.5"><MapPin size={12}/> Origin</span>
                         <h2 className="text-2xl sm:text-4xl font-black text-gray-900 tracking-tighter mb-1 break-words">{ticket.from_station}</h2>
                         <span className="text-[14px] font-semibold text-gray-600">{ticket.journey_date}</span>
                         <span className="text-[14px] font-bold text-gray-900 mt-1">{ticket.departure_time || '--:--'} HRS</span>
                     </div>
                     
                     <div className="flex flex-col items-center px-2 sm:px-4 w-full relative">
                         <div className="w-full h-[3px] bg-gray-200 rounded-full overflow-hidden absolute top-1/2 -translate-y-1/2 -z-10">
                             <motion.div 
                                initial={{ width: "0%" }}
                                animate={{ width: "100%" }}
                                transition={{ duration: 1.2, ease: "easeInOut" }}
                                className="h-full bg-[#007AFF]"
                             />
                         </div>
                         <div className="bg-white px-5 py-2 rounded-full border border-gray-200 shadow-sm flex flex-col items-center">
                              <span className="text-[11px] font-bold text-gray-500 uppercase tracking-widest">{ticket.duration || 'Scheduled'}</span>
                              <ArrowRight size={14} className="text-[#007AFF] mt-1" />
                         </div>
                     </div>

                     <div className="flex flex-col sm:text-right min-w-0">
                         <span className="text-[12px] uppercase text-gray-500 font-bold tracking-widest mb-1.5 sm:justify-end flex items-center gap-1.5"><MapPin size={12}/> Destination</span>
                         <h2 className="text-2xl sm:text-4xl font-black text-gray-900 tracking-tighter mb-1 break-words">{ticket.to_station}</h2>
                         <span className="text-[14px] font-semibold text-gray-600">{ticket.journey_date}</span>
                         <span className="text-[14px] font-bold text-gray-900 mt-1">{ticket.arrival_time || '--:--'} HRS</span>
                     </div>
                 </div>
            </section>

            {/* 3. Ticket Core Details Grid */}
            <section className="grid grid-cols-2 md:grid-cols-4 gap-6 mb-12">
                 <div className="flex flex-col gap-2">
                     <span className="text-[11px] text-gray-400 font-bold tracking-widest uppercase flex items-center gap-1.5"><Hash size={12}/> PNR Tracker</span>
                     <span className="text-[20px] font-bold text-gray-900 font-mono tracking-tight">{pnrDisplay}</span>
                 </div>
                 <div className="flex flex-col gap-2">
                     <span className="text-[11px] text-gray-400 font-bold tracking-widest uppercase flex items-center gap-1.5"><Train size={12}/> Identification</span>
                     <span className="text-[16px] font-bold text-gray-900 leading-tight truncate">{ticket.train_name} <br/><span className="text-gray-500 text-[14px]">{ticket.train_number}</span></span>
                 </div>
                 <div className="flex flex-col gap-2">
                     <span className="text-[11px] text-gray-400 font-bold tracking-widest uppercase flex items-center gap-1.5"><Focus size={12}/> Coach &amp; Berth</span>
                     <span className="text-[20px] font-extrabold text-[#007AFF] tracking-tight">{ticket.class_type || 'SL'} / {passengerList[0]?.seat_number || 'TBA'}</span>
                 </div>
                 <div className="flex flex-col gap-2">
                     <span className="text-[11px] text-gray-400 font-bold tracking-widest uppercase flex items-center gap-1.5"><Calendar size={12}/> Date Quota</span>
                     <span className="text-[16px] font-bold text-gray-900 leading-tight">{ticket.journey_date}<br/><span className="text-gray-500 text-[14px]">{ticket.quota_type || 'GENERAL'}</span></span>
                 </div>
            </section>

            <div className="w-full border-t-[2px] border-dashed border-gray-200 my-10 relative">
                <div className="absolute -left-14 -top-4 w-8 h-8 bg-[#F5F5F7] rounded-full print:hidden" />
                <div className="absolute -right-14 -top-4 w-8 h-8 bg-[#F5F5F7] rounded-full print:hidden" />
            </div>

            {/* Lower Section: Passenger Manifest & QR */}
            <section className="flex flex-col-reverse md:flex-row justify-between gap-12">
                
                <div className="flex-1">
                    <h3 className="text-[12px] uppercase text-gray-400 font-bold tracking-widest mb-6 flex items-center gap-2">
                        <Fingerprint size={16} className="text-[#007AFF]" /> Passenger Manifest ({passengerList.length})
                    </h3>
                    
                    <div className="flex flex-col gap-4 mb-8">
                       {passengerList.map((p: any, idx: number) => {
                          const pStatus = getPassengerStatusLabel(p.verification_status);
                          return (
                            <div key={p.passenger_id || idx} className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4 p-4 bg-gray-50 border border-gray-100 rounded-2xl shadow-sm hover:border-blue-100 transition-colors">
                                <div className="flex items-center gap-4">
                                    <div className="w-[52px] h-[52px] bg-white border border-gray-200 rounded-[14px] overflow-hidden shrink-0 shadow-sm relative">
                                        {p.photo_url ? (
                                            <img src={p.photo_url} alt={p.passenger_name} className="w-full h-full object-cover" />
                                        ) : (
                                            <div className="w-full h-full flex items-center justify-center bg-gray-100"><UserCheck size={20} className="text-gray-400"/></div>
                                        )}
                                    </div>
                                    <div className="flex flex-col">
                                        <span className="text-[16px] font-bold text-gray-900 tracking-tight">{p.passenger_name}</span>
                                        <span className="text-[13px] font-medium text-gray-500 flex items-center gap-2">
                                            {p.age} Yrs • {p.gender} • Seat {p.seat_number}
                                            {idx === 0 && <span className="text-[9px] bg-blue-100 text-[#007AFF] px-2 py-0.5 rounded-md font-bold uppercase">Primary</span>}
                                        </span>
                                    </div>
                                </div>
                                <span className={`text-[11px] font-bold px-2.5 py-1 rounded-lg border shrink-0 flex items-center gap-1 ${
                                    pStatus.tone === 'emerald' ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                    : pStatus.tone === 'rose' ? 'bg-rose-50 text-rose-700 border-rose-200'
                                    : pStatus.tone === 'blue' ? 'bg-blue-50 text-blue-700 border-blue-200'
                                    : 'bg-amber-50 text-amber-700 border-amber-200'
                                }`}>
                                    {pStatus.tone === 'emerald' ? <CheckCircle2 size={12}/> : pStatus.tone === 'rose' ? <XCircle size={12}/> : <Clock size={12}/>}
                                    {pStatus.label}
                                </span>
                            </div>
                          );
                       })}
                    </div>

                    {/* Pricing Structure */}
                    <div className="bg-white border border-gray-200 p-5 rounded-2xl shadow-sm">
                        <div className="flex justify-between items-center mb-2">
                           <span className="text-[13px] text-gray-500 font-semibold">Total Fare (Base + Taxes)</span>
                           <span className="text-[14px] font-bold text-gray-900 flex items-center">
                             <IndianRupee size={12} className="mr-0.5"/> {fareTotal > 0 ? fareTotal.toLocaleString() : 'N/A'}
                           </span>
                        </div>
                        <div className="flex justify-between items-center text-[11px] font-medium text-gray-400 uppercase tracking-widest border-t border-gray-100 pt-2 mt-2">
                           <span>Booking State</span>
                           <span className="text-emerald-600 flex items-center gap-1"><CheckCircle2 size={12}/> Confirmed PNR</span>
                        </div>
                    </div>
                </div>

                {/* Secure QR Signature */}
                <div className="flex flex-col items-center">
                    <h3 className="text-[12px] uppercase text-gray-400 font-bold tracking-widest mb-6 flex items-center gap-2 md:self-end">
                        <QrCode size={16} className="text-[#007AFF]" /> Edge Validation
                    </h3>
                    <div className="bg-white p-5 rounded-[24px] shadow-[0_8px_30px_rgb(0,0,0,0.06)] border border-gray-200">
                        <QRCode value={qrPayload} size={140} level="M" />
                    </div>
                    <span className="text-[10px] font-mono font-medium text-gray-400 tracking-[0.2em] mt-4 uppercase max-w-[160px] text-center">
                        SECURE PAYLOAD ID<br/>{tokenCode}
                    </span>
                </div>

            </section>

            {/* Bottom Ledger Note */}
            <footer className="mt-12 pt-6 border-t border-gray-100 flex flex-col items-center text-center">
                <p className="text-[11px] font-bold tracking-[0.1em] text-gray-400 uppercase mb-2">Biometrically Bound Transit Token</p>
                <p className="text-[10px] font-medium text-gray-400/80 max-w-sm leading-relaxed">Generated across authenticated protocols. Subject to live TTR biometric verification at boarding.</p>
            </footer>

        </div>
      </motion.main>
    </div>
  );
}
