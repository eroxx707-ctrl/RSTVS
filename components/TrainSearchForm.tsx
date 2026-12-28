"use client";

import { useState } from "react";
import { Search, MapPin, Calendar, Users, Train } from "lucide-react";
import { motion } from "framer-motion";

export default function TrainSearchForm({ onSearch, onShowAll }: { onSearch: (params: any) => void; onShowAll?: () => void }) {
  const defaultDate = (() => {
    const d = new Date();
    d.setDate(d.getDate() + 1);
    return d.toISOString().slice(0, 10);
  })();
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [date, setDate] = useState(defaultDate);
  const [trainClass, setTrainClass] = useState("All Classes");
  const [quota, setQuota] = useState("GENERAL");
  const [passengers, setPassengers] = useState(1);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSearch({ from, to, date, trainClass, quota, passengers });
  };

  const commonStations = [
    "New Delhi (NDLS)",
    "Mumbai Central (BCT)",
    "Bhopal (BPL)",
    "Varanasi (BSB)",
    "Lucknow (LKO)",
    "Howrah (HWH)",
    "Saharsa (SHC)",
    "Amritsar (ASR)",
  ];

  const popularRoutes = [
    { from: "New Delhi (NDLS)", to: "Mumbai Central (BCT)", label: "NDLS → BCT" },
    { from: "New Delhi (NDLS)", to: "Bhopal (BPL)", label: "NDLS → BPL" },
    { from: "New Delhi (NDLS)", to: "Varanasi (BSB)", label: "NDLS → BSB" },
    { from: "New Delhi (NDLS)", to: "Lucknow (LKO)", label: "NDLS → LKO" },
    { from: "Mumbai Central (BCT)", to: "Howrah (HWH)", label: "BCT → HWH" },
    { from: "Saharsa (SHC)", to: "Amritsar (ASR)", label: "SHC → ASR" },
  ];

  const applyQuickRoute = (routeFrom: string, routeTo: string) => {
    setFrom(routeFrom);
    setTo(routeTo);
    setTrainClass("All Classes");
    onSearch({ from: routeFrom, to: routeTo, date, trainClass: "All Classes", quota, passengers });
  };

  return (
    <motion.div 
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className="glass-card-light p-6 md:p-10 relative overflow-hidden"
    >
      <div className="absolute top-0 left-0 w-1.5 h-full bg-blue-500 rounded-l-2xl" />
      
      <h2 className="text-xl font-bold text-gray-900 mb-8 flex items-center gap-3">
        <div className="p-2 bg-blue-50 text-blue-600 rounded-lg">
           <Train size={24} />
        </div>
        Journey Parameters
      </h2>

      <form onSubmit={handleSubmit} className="flex flex-col gap-6 relative z-10">
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="flex flex-col gap-1.5 relative">
            <label className="text-[12px] uppercase font-bold tracking-widest text-gray-400">Departure</label>
            <div className="relative group">
              <MapPin size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 group-focus-within:text-blue-500 transition-colors" />
              <input
                type="text"
                className="w-full bg-gray-50/50 border border-gray-200 rounded-xl py-3.5 pl-11 pr-4 text-gray-900 focus:outline-none focus:bg-white focus:ring-[4px] focus:ring-blue-500/10 focus:border-blue-500/50 transition-all font-semibold placeholder:text-gray-400 placeholder:font-medium shadow-sm"
                placeholder="Origin Station"
                value={from}
                onChange={e => setFrom(e.target.value)}
                list="stationsList"
                required
              />
            </div>
          </div>

          <div className="flex flex-col gap-1.5 relative">
            <label className="text-[12px] uppercase font-bold tracking-widest text-gray-400">Arrival</label>
            <div className="relative group">
              <MapPin size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 group-focus-within:text-emerald-500 transition-colors" />
              <input
                type="text"
                className="w-full bg-gray-50/50 border border-gray-200 rounded-xl py-3.5 pl-11 pr-4 text-gray-900 focus:outline-none focus:bg-white focus:ring-[4px] focus:ring-emerald-500/10 focus:border-emerald-500/50 transition-all font-semibold placeholder:text-gray-400 placeholder:font-medium shadow-sm"
                placeholder="Target Station"
                value={to}
                onChange={e => setTo(e.target.value)}
                list="stationsList"
                required
              />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-[12px] uppercase font-bold tracking-widest text-gray-400">Date of Journey</label>
            <div className="relative group">
              <Calendar size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 group-focus-within:text-blue-500 transition-colors" />
              <input
                type="date"
                className="w-full bg-gray-50/50 border border-gray-200 rounded-xl py-3.5 pl-11 pr-4 text-gray-900 focus:outline-none focus:bg-white focus:ring-[4px] focus:ring-blue-500/10 focus:border-blue-500/50 transition-all font-semibold shadow-sm"
                value={date}
                onChange={e => setDate(e.target.value)}
                required
              />
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mt-2">
          <div className="flex flex-col gap-1.5">
            <label className="text-[12px] uppercase font-bold tracking-widest text-gray-400">Service Class</label>
            <select 
              className="w-full bg-gray-50/50 border border-gray-200 rounded-xl py-3.5 px-4 text-gray-900 focus:outline-none focus:bg-white focus:ring-[4px] focus:ring-blue-500/10 focus:border-blue-500/50 transition-all font-semibold appearance-none shadow-sm"
              value={trainClass} 
              onChange={e => setTrainClass(e.target.value)}
              style={{ backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' fill='none' viewBox='0 0 24 24' stroke='%239ca3af'%3E%3Cpath stroke-linecap='round' stroke-linejoin='round' stroke-width='2' d='M19 9l-7 7-7-7'%3E%3C/path%3E%3C/svg%3E")`, backgroundPosition: 'right 1rem center', backgroundRepeat: 'no-repeat', backgroundSize: '1.2em' }}
            >
              <option value="All Classes">All Classes</option>
              <option value="1A">First AC (1A)</option>
              <option value="2A">AC 2 Tier (2A)</option>
              <option value="3A">AC 3 Tier (3A)</option>
              <option value="CC">AC Chair Car (CC)</option>
              <option value="EC">Executive Chair Car (EC)</option>
              <option value="SL">Sleeper (SL)</option>
            </select>
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-[12px] uppercase font-bold tracking-widest text-gray-400">Quota</label>
            <select 
              className="w-full bg-gray-50/50 border border-gray-200 rounded-xl py-3.5 px-4 text-gray-900 focus:outline-none focus:bg-white focus:ring-[4px] focus:ring-blue-500/10 focus:border-blue-500/50 transition-all font-semibold appearance-none shadow-sm"
              value={quota} 
              onChange={e => setQuota(e.target.value)}
              style={{ backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' fill='none' viewBox='0 0 24 24' stroke='%239ca3af'%3E%3Cpath stroke-linecap='round' stroke-linejoin='round' stroke-width='2' d='M19 9l-7 7-7-7'%3E%3C/path%3E%3C/svg%3E")`, backgroundPosition: 'right 1rem center', backgroundRepeat: 'no-repeat', backgroundSize: '1.2em' }}
            >
              <option value="GENERAL">General</option>
              <option value="TATKAL">Tatkal</option>
              <option value="PREMIUM TATKAL">Premium Tatkal</option>
            </select>
          </div>

          <div className="flex flex-col gap-1.5 relative">
            <label className="text-[12px] uppercase font-bold tracking-widest text-gray-400">Total Passengers</label>
            <div className="relative group">
              <Users size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 group-focus-within:text-blue-500 transition-colors" />
              <select 
                className="w-full bg-gray-50/50 border border-gray-200 rounded-xl py-3.5 pl-11 pr-4 text-gray-900 focus:outline-none focus:bg-white focus:ring-[4px] focus:ring-blue-500/10 focus:border-blue-500/50 transition-all font-semibold appearance-none shadow-sm"
                value={passengers} 
                onChange={e => setPassengers(parseInt(e.target.value))}
                style={{ backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' fill='none' viewBox='0 0 24 24' stroke='%239ca3af'%3E%3Cpath stroke-linecap='round' stroke-linejoin='round' stroke-width='2' d='M19 9l-7 7-7-7'%3E%3C/path%3E%3C/svg%3E")`, backgroundPosition: 'right 1rem center', backgroundRepeat: 'no-repeat', backgroundSize: '1.2em' }}
              >
                {[1, 2, 3, 4, 5, 6].map(num => (
                  <option key={num} value={num}>{num} Passenger{num > 1 ? 's' : ''}</option>
                ))}
              </select>
            </div>
          </div>
        </div>

        <div className="pt-2 flex flex-wrap items-center gap-2">
          <span className="text-[11px] uppercase font-bold tracking-widest text-gray-400 mr-1">Available Routes:</span>
          {popularRoutes.map((r) => (
            <button
              key={r.label}
              type="button"
              onClick={() => applyQuickRoute(r.from, r.to)}
              className="px-3 py-1.5 rounded-full text-xs font-semibold bg-blue-50/70 hover:bg-blue-100 text-blue-700 border border-blue-100 transition active:scale-95"
            >
              {r.label}
            </button>
          ))}
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-end gap-3">
          {onShowAll && (
            <button
              type="button"
              onClick={() => {
                setFrom("");
                setTo("");
                setTrainClass("All Classes");
                onShowAll();
              }}
              className="flex items-center gap-2 bg-white hover:bg-gray-50 text-gray-700 border border-gray-200 px-6 py-4 rounded-xl font-bold text-xs uppercase tracking-widest shadow-sm transition-all active:scale-95"
            >
              <Train size={16} />
              Show All Trains
            </button>
          )}
          <motion.button 
             whileHover={{ scale: 1.02 }}
             whileTap={{ scale: 0.98 }}
             type="submit" 
             className="flex items-center gap-2 bg-[#007AFF] hover:bg-[#0066CC] text-white px-10 py-4 rounded-xl font-bold uppercase tracking-widest shadow-[0_6px_20px_rgba(0,122,255,0.25)] transition-all"
          >
            <Search size={20} />
            Search Trains
          </motion.button>
        </div>

        <datalist id="stationsList">
          {commonStations.map(st => <option key={st} value={st} />)}
        </datalist>
      </form>
    </motion.div>
  );
}
