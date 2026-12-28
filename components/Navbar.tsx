"use client";

import { useRouter } from "next/navigation";
import { Train, LogOut, ScanFace, Activity } from "lucide-react";
import { motion } from "framer-motion";

interface NavbarProps {
  role: string;
  displayName?: string;
  userCode?: string;
}

export default function Navbar({ role, displayName, userCode }: NavbarProps) {
  const router = useRouter();

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
  };

  const identityLabel =
    displayName || (role === "PASSENGER" ? "Passenger" : "TTR Operator");
  const subLabel =
    role === "PASSENGER"
      ? userCode
        ? `ID: ${userCode.slice(-6).toUpperCase()}`
        : "Passenger Profile"
      : "TTR Operator";

  return (
    <motion.nav 
      initial={{ y: -20, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
      className="system-header-light px-6 py-4 flex justify-between items-center"
    >
      <div 
        className="flex items-center gap-3 cursor-pointer hover:opacity-70 transition-opacity" 
        onClick={() => router.push(role === 'TTR' ? '/dashboard/ttr' : '/dashboard/passenger')}
      >
        <div className="w-10 h-10 bg-gradient-to-tr from-blue-600 to-blue-400 rounded-xl flex items-center justify-center shadow-[0_4px_12px_rgba(37,99,235,0.3)]">
           <Train className="text-white" size={20} />
        </div>
        <div>
          <h1 className="text-xl font-bold text-gray-900 tracking-tight leading-none hidden sm:block">Railway Smart Ticket Validation System</h1>
          <p className="text-[10px] font-semibold text-gray-500 tracking-widest uppercase mt-1">Transit Network</p>
        </div>
      </div>
      
      <div className="flex items-center gap-3 sm:gap-6">
        {role === 'TTR' && (
          <div className="flex gap-2 sm:gap-6 border-r border-gray-200 pr-3 sm:pr-6">
            <button 
              onClick={() => router.push('/dashboard/ttr')} 
              className="flex items-center gap-1.5 sm:gap-2 text-gray-600 hover:text-blue-600 transition-colors text-[11px] sm:text-xs font-bold uppercase tracking-wider"
            >
              <ScanFace size={16} /> <span className="hidden sm:inline">Optics Node</span><span className="sm:hidden">Verify</span>
            </button>
            <button 
              onClick={() => router.push('/dashboard/ttr/analytics')} 
              className="flex items-center gap-1.5 sm:gap-2 text-gray-600 hover:text-blue-600 transition-colors text-[11px] sm:text-xs font-bold uppercase tracking-wider"
            >
              <Activity size={16} /> <span className="hidden sm:inline">Telemetry</span><span className="sm:hidden">Stats</span>
            </button>
          </div>
        )}
        
        <div className="flex items-center gap-4">
          <div className="text-right hidden sm:block leading-tight">
            <div className="text-[10px] text-gray-500 uppercase font-bold tracking-widest">{subLabel}</div>
            <div className="text-sm text-gray-900 font-semibold">{identityLabel}</div>
          </div>
          <button 
            onClick={handleLogout} 
            className="w-10 h-10 rounded-full bg-gray-100 border border-gray-200 text-gray-600 hover:bg-rose-50 hover:text-rose-600 hover:border-rose-200 transition-all flex items-center justify-center group shadow-sm active:scale-95"
            title="Sign Out"
          >
            <LogOut size={16} className="-ml-0.5 group-hover:-translate-x-0.5 transition-transform" />
          </button>
        </div>
      </div>
    </motion.nav>
  );
}
