"use client";

import { useState, useEffect } from "react";
import TrainSearchForm from "@/components/TrainSearchForm";
import TrainList from "@/components/TrainList";
import BookingModal from "@/components/BookingModal";
import BookingHistory from "@/components/BookingHistory";
import { Ticket, Search, Download, User, ArrowLeft, Clock, ChevronRight, LayoutDashboard, History, Settings, ShieldCheck } from "lucide-react";
import AccountDetails from "@/components/AccountDetails";
import { motion, AnimatePresence } from "framer-motion";

const ACTIVE_NAV_STYLES: Record<string, string> = {
    blue: "bg-blue-50 text-blue-600 shadow-sm border border-blue-100",
    emerald: "bg-emerald-50 text-emerald-600 shadow-sm border border-emerald-100",
    purple: "bg-purple-50 text-purple-600 shadow-sm border border-purple-100",
};

export default function PassengerDashboard() {
    const [activeView, setActiveView] = useState<'dashboard' | 'book' | 'bookings' | 'account'>('dashboard');

    const [trains, setTrains] = useState<any[]>([]);
    const [hasSearched, setHasSearched] = useState(false);
    const [isSearchingTrains, setIsSearchingTrains] = useState(false);
    const [searchError, setSearchError] = useState("");
    const [selectedTrain, setSelectedTrain] = useState(null);
    const [searchParams, setSearchParams] = useState<any>(null);

    const [profile, setProfile] = useState<any>(null);
    const [bookings, setBookings] = useState<any[]>([]);

    const loadSummaryData = async () => {
        try {
            const [meRes, bookingsRes] = await Promise.all([
                fetch('/api/auth/me'),
                fetch('/api/bookings'),
            ]);
            if (meRes.ok) {
                setProfile(await meRes.json());
            }
            if (bookingsRes.ok) {
                const data = await bookingsRes.json();
                if (Array.isArray(data)) setBookings(data);
            }
        } catch { }
    };

    useEffect(() => {
        loadSummaryData();
    }, []);

    const handleSearch = async (params: any) => {
        setSearchParams(params);
        setSearchError("");
        setIsSearchingTrains(true);
        try {
            const query = new URLSearchParams({
                from: params.from || '',
                to: params.to || '',
                trainClass: params.trainClass || 'All Classes',
            });
            const res = await fetch(`/api/trains?${query.toString()}`);
            const data = await res.json();
            if (!res.ok) {
                setSearchError(data.error || "Failed to load trains.");
                setTrains([]);
            } else {
                setTrains(Array.isArray(data) ? data : []);
            }
            setHasSearched(true);
        } catch {
            setSearchError("Network error while searching trains.");
            setTrains([]);
        } finally {
            setIsSearchingTrains(false);
        }
    };

    const handleBook = (train: any) => {
        setSelectedTrain(train);
    };

    const closeBookingModal = () => {
        setSelectedTrain(null);
        loadSummaryData();
    };

    const displayName = profile?.full_name || profile?.username || "Passenger";
    const avatarInitial = displayName.charAt(0).toUpperCase();
    const verifiedBookingsCount = bookings.filter((b) => b.status === 'VERIFIED').length;

    const sidebarVariants = {
        hidden: { x: -20, opacity: 0 },
        visible: { x: 0, opacity: 1, transition: { staggerChildren: 0.1 } }
    };

    const itemVariants = {
        hidden: { x: -10, opacity: 0 },
        visible: { x: 0, opacity: 1 }
    };

    const viewVariants = {
        initial: { opacity: 0, y: 15 },
        animate: { opacity: 1, y: 0, transition: { duration: 0.4, ease: "easeOut" as const } },
        exit: { opacity: 0, scale: 0.98, transition: { duration: 0.2 } }
    };

    const renderDashboard = () => (
        <motion.div key="dashboard" variants={viewVariants} initial="initial" animate="animate" exit="exit" className="w-full max-w-5xl mx-auto space-y-10">
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-6 pb-6 border-b border-gray-200/60">
                <div>
                    <h2 className="text-3xl font-bold text-gray-900 tracking-tight leading-tight">Welcome back, {displayName}.</h2>
                    <p className="text-[13px] font-medium text-gray-500 mt-2 tracking-wide flex items-center gap-2">
                        <Clock size={16} className="text-blue-500" /> Authenticated Passenger Session
                    </p>
                </div>
                <div className="flex bg-white shadow-[0_4px_16px_rgba(0,0,0,0.03)] p-4 rounded-2xl border border-gray-100 gap-8 items-center">
                    <div className="flex flex-col items-end">
                        <span className="text-[11px] uppercase text-gray-400 font-bold tracking-widest">Total Bookings</span>
                        <span className="text-blue-600 font-bold text-xl leading-none mt-1">{String(bookings.length).padStart(2, '0')}</span>
                    </div>
                    <div className="w-px h-8 bg-gray-200" />
                    <div className="flex flex-col items-end">
                        <span className="text-[11px] uppercase text-gray-400 font-bold tracking-widest">Verified Tickets</span>
                        <span className="text-emerald-600 font-bold text-xl leading-none flex items-center gap-1.5 mt-1">
                            <ShieldCheck size={18} className="text-emerald-500"/> {String(verifiedBookingsCount).padStart(2, '0')}
                        </span>
                    </div>
                </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                <motion.div whileHover={{ y: -4, scale: 1.01 }} whileTap={{ scale: 0.99 }} className="glass-card-light cursor-pointer p-6 flex flex-col gap-4 group" onClick={() => setActiveView('book')}>
                    <div className="flex items-center justify-between">
                        <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 border border-blue-100 flex items-center justify-center transition-transform group-hover:bg-blue-600 group-hover:text-white"><Search size={24} /></div>
                        <ChevronRight size={20} className="text-gray-300 group-hover:text-blue-600 transition-colors" />
                    </div>
                    <div>
                        <h3 className="text-lg font-bold text-gray-900 mb-1">Book a Journey</h3>
                        <p className="text-[13px] text-gray-500 font-medium">Search for daily transit networks and confirm reservations.</p>
                    </div>
                </motion.div>

                <motion.div whileHover={{ y: -4, scale: 1.01 }} whileTap={{ scale: 0.99 }} className="glass-card-light cursor-pointer p-6 flex flex-col gap-4 group" onClick={() => setActiveView('bookings')}>
                    <div className="flex items-center justify-between">
                        <div className="w-12 h-12 rounded-2xl bg-emerald-50 text-emerald-600 border border-emerald-100 flex items-center justify-center transition-transform group-hover:bg-emerald-600 group-hover:text-white"><Ticket size={24} /></div>
                        <ChevronRight size={20} className="text-gray-300 group-hover:text-emerald-600 transition-colors" />
                    </div>
                    <div>
                        <h3 className="text-lg font-bold text-gray-900 mb-1">My Tickets</h3>
                        <p className="text-[13px] text-gray-500 font-medium">Access your active bookings and boarding passes.</p>
                    </div>
                </motion.div>

                <motion.div whileHover={{ y: -4, scale: 1.01 }} whileTap={{ scale: 0.99 }} className="glass-card-light cursor-pointer p-6 flex flex-col gap-4 group" onClick={() => setActiveView('bookings')}>
                    <div className="flex items-center justify-between">
                        <div className="w-12 h-12 rounded-2xl bg-amber-50 text-amber-600 border border-amber-100 flex items-center justify-center transition-transform group-hover:bg-amber-600 group-hover:text-white"><Download size={24} /></div>
                        <ChevronRight size={20} className="text-gray-300 group-hover:text-amber-600 transition-colors" />
                    </div>
                    <div>
                        <h3 className="text-lg font-bold text-gray-900 mb-1">Digital Passes &amp; QR</h3>
                        <p className="text-[13px] text-gray-500 font-medium">Open or scan digital boarding passes with QR verification.</p>
                    </div>
                </motion.div>

                <motion.div whileHover={{ y: -4, scale: 1.01 }} whileTap={{ scale: 0.99 }} className="glass-card-light cursor-pointer p-6 flex flex-col gap-4 group" onClick={() => setActiveView('account')}>
                    <div className="flex items-center justify-between">
                        <div className="w-12 h-12 rounded-2xl bg-purple-50 text-purple-600 border border-purple-100 flex items-center justify-center transition-transform group-hover:bg-purple-600 group-hover:text-white"><User size={24} /></div>
                        <ChevronRight size={20} className="text-gray-300 group-hover:text-purple-600 transition-colors" />
                    </div>
                    <div>
                        <h3 className="text-lg font-bold text-gray-900 mb-1">Account &amp; Identity</h3>
                        <p className="text-[13px] text-gray-500 font-medium">Manage your passenger profile and contact configurations.</p>
                    </div>
                </motion.div>
            </div>

            <div className="bg-gray-50 border border-gray-200 rounded-2xl p-6 flex flex-col md:flex-row gap-6 md:gap-12 justify-center items-center shadow-sm">
                <div className="flex items-center gap-3 text-gray-700 font-medium text-[13px] tracking-wide">
                    <div className="relative flex h-2 w-2">
                       <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                       <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-500"></span>
                    </div>
                    <span>System Active • Biometric Enrollment Ready</span>
                </div>
            </div>
        </motion.div>
    );

    const handleShowAllTrains = () => {
        const d = new Date();
        d.setDate(d.getDate() + 1);
        void handleSearch({
            from: '',
            to: '',
            date: d.toISOString().slice(0, 10),
            trainClass: 'All Classes',
            quota: 'GENERAL',
            passengers: 1,
        });
    };

    const renderBook = () => (
        <motion.div key="book" variants={viewVariants} initial="initial" animate="animate" exit="exit" className="w-full max-w-5xl mx-auto space-y-8">
            <header className="flex flex-col gap-2 pb-6 border-b border-gray-200">
                <button className="flex items-center gap-2 text-gray-400 hover:text-blue-600 transition-colors text-[11px] font-bold uppercase tracking-widest w-fit" onClick={() => setActiveView('dashboard')}>
                    <ArrowLeft size={14} /> Back to Dashboard
                </button>
                <h1 className="text-3xl font-bold text-gray-900 tracking-tight mt-2">Find a Train</h1>
            </header>

            <TrainSearchForm onSearch={handleSearch} onShowAll={handleShowAllTrains} />

            {isSearchingTrains && (
                <div className="text-center py-6 text-sm font-semibold text-blue-600">Searching train schedules...</div>
            )}
            {searchError && (
                <div className="bg-rose-50 border border-rose-200 text-rose-700 px-4 py-3 rounded-xl text-sm font-semibold">{searchError}</div>
            )}
            
            <AnimatePresence>
                {hasSearched && (
                    <motion.div 
                      initial={{ opacity: 0, y: 20 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, scale: 0.98 }}
                      transition={{ duration: 0.4 }}
                      className="pt-6 border-t border-gray-200"
                    >
                        <TrainList trains={trains} onBook={handleBook} params={searchParams} onShowAll={handleShowAllTrains} />
                    </motion.div>
                )}
            </AnimatePresence>
        </motion.div>
    );

    const renderBookings = () => (
        <motion.div key="bookings" variants={viewVariants} initial="initial" animate="animate" exit="exit" className="w-full max-w-5xl mx-auto space-y-8">
            <header className="flex flex-col gap-2 pb-6 border-b border-gray-200">
                <button className="flex items-center gap-2 text-gray-400 hover:text-emerald-600 transition-colors text-[11px] font-bold uppercase tracking-widest w-fit" onClick={() => setActiveView('dashboard')}>
                    <ArrowLeft size={14} /> Back to Dashboard
                </button>
                <h1 className="text-3xl font-bold text-gray-900 tracking-tight mt-2">Secure Ticketing File</h1>
            </header>
            <BookingHistory />
        </motion.div>
    );

    const renderAccount = () => (
        <motion.div key="account" variants={viewVariants} initial="initial" animate="animate" exit="exit" className="w-full max-w-5xl mx-auto space-y-8">
            <header className="flex flex-col gap-2 pb-6 border-b border-gray-200">
                <button className="flex items-center gap-2 text-gray-400 hover:text-purple-600 transition-colors text-[11px] font-bold uppercase tracking-widest w-fit" onClick={() => setActiveView('dashboard')}>
                    <ArrowLeft size={14} /> Back to Dashboard
                </button>
                <h1 className="text-3xl font-bold text-gray-900 tracking-tight mt-2">Account Configurations</h1>
            </header>
            <AccountDetails />
        </motion.div>
    );

    return (
        <div className="flex min-h-screen bg-[#F5F5F7] text-[#1d1d1f] font-sans">
            
            <motion.aside 
               variants={sidebarVariants} 
               initial="hidden" 
               animate="visible" 
               className="w-[280px] bg-white border-r border-gray-200 hidden md:flex flex-col sticky top-0 h-screen shadow-[4px_0_24px_rgba(0,0,0,0.02)]"
            >
                <motion.div variants={itemVariants} className="p-8 pb-4">
                    <div className="flex items-center gap-4">
                        <div className="w-12 h-12 bg-gradient-to-tr from-blue-100 to-blue-50 text-blue-600 rounded-full flex items-center justify-center font-bold text-xl border border-blue-200 shadow-sm">
                            {avatarInitial}
                        </div>
                        <div className="flex flex-col">
                            <span className="font-bold text-gray-900 tracking-tight truncate max-w-[160px]">{displayName}</span>
                            <span className="text-[10px] text-emerald-600 uppercase font-bold tracking-widest mt-0.5 flex items-center gap-1">
                                <ShieldCheck size={12}/> {profile?.role || "PASSENGER"}
                            </span>
                        </div>
                    </div>
                </motion.div>

                <div className="flex flex-col gap-1.5 px-4 mt-8 flex-1">
                    <motion.div variants={itemVariants} className="text-[10px] uppercase text-gray-400 font-bold tracking-widest px-4 mb-3">Navigation</motion.div>
                    
                    {[
                      { id: 'dashboard', icon: LayoutDashboard, label: 'Overview', color: 'blue' },
                      { id: 'book', icon: Search, label: 'Search Trains', color: 'blue' },
                      { id: 'bookings', icon: History, label: 'My Bookings', color: 'emerald' },
                      { id: 'account', icon: Settings, label: 'Identity Settings', color: 'purple' }
                    ].map((item) => (
                      <motion.button 
                          variants={itemVariants}
                          whileHover={{ scale: 1.02, x: 2 }}
                          whileTap={{ scale: 0.98 }}
                          key={item.id}
                          className={`flex items-center gap-4 px-4 py-3.5 rounded-2xl transition-all font-semibold text-[14px] ${
                              activeView === item.id 
                                  ? ACTIVE_NAV_STYLES[item.color]
                                  : 'text-gray-500 hover:bg-gray-50 hover:text-gray-900 border border-transparent'
                          }`} 
                          onClick={() => setActiveView(item.id as any)}
                      >
                          <item.icon size={20} /> {item.label}
                      </motion.button>
                    ))}
                </div>
            </motion.aside>

            <main className="flex-1 p-4 sm:p-6 md:p-12 min-h-screen relative overflow-x-hidden">
                {/* Mobile View Switcher */}
                <div className="grid grid-cols-4 md:hidden gap-1.5 pb-4 mb-4 border-b border-gray-200">
                    {[
                        { id: 'dashboard', label: 'Overview' },
                        { id: 'book', label: 'Search' },
                        { id: 'bookings', label: 'Bookings' },
                        { id: 'account', label: 'Profile' },
                    ].map((tab) => (
                        <button
                            key={tab.id}
                            type="button"
                            onClick={() => setActiveView(tab.id as any)}
                            className={`px-2 py-2 rounded-xl text-[11px] font-bold whitespace-nowrap text-center transition ${
                                activeView === tab.id
                                    ? 'bg-blue-600 text-white shadow-sm'
                                    : 'bg-white text-gray-600 border border-gray-200'
                            }`}
                        >
                            {tab.label}
                        </button>
                    ))}
                </div>

                <AnimatePresence mode="wait">
                    {activeView === 'dashboard' && renderDashboard()}
                    {activeView === 'book' && renderBook()}
                    {activeView === 'bookings' && renderBookings()}
                    {activeView === 'account' && renderAccount()}
                </AnimatePresence>

                <AnimatePresence>
                    {selectedTrain && (
                        <BookingModal train={selectedTrain} params={searchParams} onClose={closeBookingModal} />
                    )}
                </AnimatePresence>
            </main>
        </div>
    );
}
