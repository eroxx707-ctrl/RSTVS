"use client";

import { Clock, MapPin, Train, ShieldCheck } from "lucide-react";
import { motion } from "framer-motion";

export default function TrainList({ trains, onBook, params, onShowAll }: { trains: any[], onBook: (t: any) => void, params: any, onShowAll?: () => void }) {
  if (!trains || trains.length === 0) {
    return (
      <motion.div 
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        className="flex flex-col items-center justify-center p-12 bg-white border border-gray-200 rounded-[32px] shadow-sm mt-6 text-center"
      >
        <div className="w-20 h-20 bg-gray-50 rounded-full flex items-center justify-center mb-4">
           <Train size={36} className="text-gray-300" />
        </div>
        <h3 className="text-xl font-bold text-gray-900 mb-2">No Routes Found</h3>
        <p className="text-gray-500 font-medium text-[13px] max-w-md mb-5">
          No seeded train matched that exact station pair or class. Try one of the available route chips above or browse all trains.
        </p>
        {onShowAll && (
          <button
            type="button"
            onClick={onShowAll}
            className="inline-flex items-center gap-2 bg-[#007AFF] hover:bg-[#0066CC] text-white px-6 py-3 rounded-xl font-bold text-xs uppercase tracking-wider shadow-sm transition active:scale-95"
          >
            <Train size={16} /> View All Available Trains
          </button>
        )}
      </motion.div>
    );
  }

  const containerVariants = {
    hidden: { opacity: 0 },
    show: {
      opacity: 1,
      transition: { staggerChildren: 0.1 }
    }
  };

  const itemVariants = {
    hidden: { opacity: 0, y: 15 },
    show: { opacity: 1, y: 0, transition: { type: "spring" as const, stiffness: 300, damping: 24 } }
  };

  const getAvailableSeatsLabel = (t: any) => {
    const seatsObj: Record<string, number> = t.seats || {};
    const requestedClass = params?.trainClass;
    if (requestedClass && requestedClass !== "All Classes") {
      const count = seatsObj[requestedClass];
      return {
        label: requestedClass,
        count: typeof count === "number" ? count : 0,
      };
    }
    const entries = Object.entries(seatsObj);
    if (entries.length === 0) {
      return { label: "SL", count: 0 };
    }
    const total = entries.reduce((sum, [, val]) => sum + (typeof val === "number" ? val : 0), 0);
    return { label: "All Classes", count: total };
  };

  return (
    <motion.div variants={containerVariants} initial="hidden" animate="show" className="flex flex-col gap-6 mt-6">
      <div className="flex items-center gap-3 pb-2 border-b border-gray-200">
        <h3 className="text-[14px] font-bold text-gray-900 tracking-tight">Available Routes</h3>
        <span className="bg-gray-100 text-gray-600 border border-gray-200 text-[11px] font-bold px-2 py-0.5 rounded-full">{trains.length} Train{trains.length === 1 ? '' : 's'}</span>
      </div>
      
      <div className="flex flex-col gap-5">
        {trains.map((t) => {
          const seatInfo = getAvailableSeatsLabel(t);
          return (
            <motion.div 
              variants={itemVariants} 
              key={t.id || t.number} 
              className="bg-white border border-gray-200/80 rounded-3xl hover:border-blue-200 transition-all overflow-hidden group shadow-[0_2px_12px_rgba(0,0,0,0.03)] hover:shadow-[0_8px_24px_rgba(0,0,0,0.06)]"
            >
              
              {/* Header / Train Info */}
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center bg-gray-50/50 p-5 sm:px-8 border-b border-gray-100 gap-4">
                <div className="flex items-center gap-4">
                  <div className="w-12 h-12 bg-blue-50 text-blue-600 border border-blue-100 rounded-2xl flex items-center justify-center shrink-0 shadow-sm">
                    <Train size={24} />
                  </div>
                  <div className="flex flex-col">
                    <h4 className="text-[17px] font-bold text-gray-900 tracking-tight">{t.name}</h4>
                    <span className="text-[12px] text-gray-500 font-medium mt-0.5">Train N° {t.number}</span>
                  </div>
                </div>
                
                <div className="flex items-center gap-3 bg-white px-5 py-2.5 rounded-xl border border-gray-200 shadow-sm">
                  <span className="text-[13px] font-bold text-gray-900">{t.from}</span>
                  <span className="text-gray-300 font-mono">&rarr;</span>
                  <span className="text-[13px] font-bold text-gray-900">{t.to}</span>
                </div>
              </div>

              {/* Body / Timings & Booking */}
              <div className="p-5 sm:p-8 flex flex-col lg:flex-row justify-between items-center gap-8">
                
                <div className="flex-1 flex items-center justify-between gap-4 w-full">
                  <div className="flex items-center gap-4">
                    <Clock size={20} className="text-gray-300 hidden sm:block" />
                    <div className="flex flex-col">
                      <span className="text-[11px] uppercase font-bold text-gray-400 tracking-widest mb-1">Departure</span>
                      <strong className="text-[22px] font-bold text-gray-900 tracking-tight leading-none">{t.departure}</strong>
                    </div>
                  </div>

                  <div className="flex-1 flex flex-col items-center px-4">
                     <span className="text-[11px] font-semibold text-gray-400 mb-2">{t.duration}</span>
                     <div className="w-full h-[3px] bg-gray-100 rounded-full relative">
                        <div className="absolute top-1/2 left-0 w-2 h-2 rounded-full bg-blue-500 shadow-[0_0_0_4px_rgba(59,130,246,0.2)] -translate-y-1/2" />
                        <div className="absolute top-1/2 right-0 w-2 h-2 rounded-full bg-gray-400 -translate-y-1/2" />
                     </div>
                  </div>

                  <div className="flex items-center gap-4 text-right">
                    <div className="flex flex-col items-end">
                      <span className="text-[11px] uppercase font-bold text-gray-400 tracking-widest mb-1">Arrival</span>
                      <strong className="text-[22px] font-bold text-gray-900 tracking-tight leading-none">{t.arrival}</strong>
                    </div>
                    <MapPin size={20} className="text-gray-300 hidden sm:block" />
                  </div>
                </div>

                <div className="w-full lg:w-px lg:h-12 bg-gray-200 hidden lg:block" />

                <div className="flex flex-col sm:flex-row lg:flex-row items-center justify-between lg:justify-end gap-6 w-full lg:w-auto pt-6 lg:pt-0 border-t border-gray-100 lg:border-none">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-full bg-emerald-50 flex items-center justify-center text-emerald-500">
                       <ShieldCheck size={20} />
                    </div>
                    <div className="flex flex-col">
                      <span className="text-[11px] uppercase font-bold text-gray-400 tracking-widest">Available ({seatInfo.label})</span>
                      <strong className="text-lg font-bold text-emerald-600 leading-none mt-1">{seatInfo.count} Seats</strong>
                    </div>
                  </div>
                  <motion.button 
                    whileHover={{ scale: 1.02 }}
                    whileTap={{ scale: 0.98 }}
                    className="w-full sm:w-auto bg-[#007AFF] text-white hover:bg-[#0066CC] transition-all px-8 py-3.5 rounded-xl font-bold text-[14px] shadow-[0_4px_14px_rgba(0,122,255,0.3)] hover:shadow-[0_6px_20px_rgba(0,122,255,0.4)] whitespace-nowrap"
                    onClick={() => onBook(t)}
                  >
                    Select Seat
                  </motion.button>
                </div>

              </div>
            </motion.div>
          );
        })}
      </div>
    </motion.div>
  );
}
