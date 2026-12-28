"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { User, Lock, ArrowRight, Loader2, AlertCircle, Train } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";

export default function LoginPage() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState("PASSENGER");
  const [error, setError] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const router = useRouter();

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setIsLoading(true);

    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password, role }),
      });

      const data = await res.json();
      if (res.ok) {
        if (data.role === "TTR") router.push("/dashboard/ttr");
        else router.push("/dashboard/passenger");
      } else {
        setError(data.error || "Authentication failed. Unauthorized Identity.");
      }
    } catch (err) {
      setError("Network Error. Please try again later.");
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="relative min-h-screen flex items-center justify-center p-6 bg-[#F5F5F7] text-[#1d1d1f] overflow-hidden font-sans">
      
      {/* Soft Apple-style Hero Blurs */}
      <div className="absolute inset-0 pointer-events-none">
        <motion.div 
            initial={{ opacity: 0, scale: 0.8 }}
            animate={{ opacity: 0.6, scale: 1 }}
            transition={{ duration: 2, ease: "easeOut" }}
            className="absolute top-0 right-0 w-[600px] h-[600px] bg-blue-100 blur-[120px] rounded-full translate-x-1/3 -translate-y-1/3"
        />
        <motion.div 
            initial={{ opacity: 0, scale: 0.8 }}
            animate={{ opacity: 0.4, scale: 1 }}
            transition={{ duration: 2.5, ease: "easeOut", delay: 0.2 }}
            className="absolute bottom-0 left-0 w-[500px] h-[500px] bg-purple-100 blur-[100px] rounded-full -translate-x-1/3 translate-y-1/3"
        />
      </div>

      <motion.div 
        initial={{ opacity: 0, y: 30, scale: 0.95 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
        className="relative z-10 w-full max-w-[420px] bg-white/70 backdrop-blur-2xl border border-white rounded-[32px] shadow-[0_20px_40px_rgba(0,0,0,0.06)] p-10"
      >
        <div className="text-center mb-10">
          <motion.div 
             initial={{ scale: 0 }}
             animate={{ scale: 1 }}
             transition={{ type: "spring", stiffness: 200, damping: 15, delay: 0.2 }}
             className="mx-auto w-16 h-16 bg-gradient-to-tr from-blue-600 to-blue-400 rounded-2xl flex items-center justify-center mb-6 shadow-[0_8px_20px_rgba(37,99,235,0.25)]"
          >
            <Train className="text-white" size={32} />
          </motion.div>
          <h1 className="text-3xl font-extrabold tracking-tight text-gray-900 leading-tight">Railway Smart Ticket Validation System</h1>
          <p className="text-[13px] font-medium text-gray-500 mt-2 tracking-wide">Enter your credentials to access the system.</p>
        </div>

        <AnimatePresence>
            {error && (
            <motion.div 
                initial={{ opacity: 0, height: 0, marginBottom: 0 }}
                animate={{ opacity: 1, height: "auto", marginBottom: 24 }}
                exit={{ opacity: 0, height: 0, marginBottom: 0 }}
                className="flex items-center justify-center gap-2 p-3 bg-rose-50 border border-rose-100 rounded-xl text-rose-600 text-[13px] font-medium text-center overflow-hidden"
            >
                <AlertCircle size={16} className="shrink-0" />
                {error}
            </motion.div>
            )}
        </AnimatePresence>

        <form onSubmit={handleLogin} className="space-y-5">
          <div className="space-y-1.5">
            <label className="text-[12px] font-semibold text-gray-500 ml-1">Username</label>
            <div className="relative group">
              <User className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 group-focus-within:text-blue-500 transition-colors" size={18} />
              <input
                type="text"
                className="w-full pl-11 pr-4 py-3.5 bg-gray-50/50 border border-gray-200 rounded-2xl focus:bg-white focus:border-blue-500/50 focus:ring-[4px] focus:ring-blue-500/10 outline-none transition-all placeholder:text-gray-400 font-medium text-[15px] shadow-sm"
                placeholder="Agent Designation"
                value={username}
                onChange={e => setUsername(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-[12px] font-semibold text-gray-500 ml-1">Password</label>
            <div className="relative group">
              <Lock className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 group-focus-within:text-blue-500 transition-colors" size={18} />
              <input
                type="password"
                className="w-full pl-11 pr-4 py-3.5 bg-gray-50/50 border border-gray-200 rounded-2xl focus:bg-white focus:border-blue-500/50 focus:ring-[4px] focus:ring-blue-500/10 outline-none transition-all placeholder:text-gray-400 font-medium text-[15px] shadow-sm"
                placeholder="••••••••"
                value={password}
                onChange={e => setPassword(e.target.value)}
                required
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-[12px] font-semibold text-gray-500 ml-1">Role Configuration</label>
            <select
              className="w-full px-4 py-3.5 bg-gray-50/50 border border-gray-200 rounded-2xl text-gray-900 font-medium appearance-none focus:bg-white focus:border-blue-500/50 focus:ring-[4px] focus:ring-blue-500/10 outline-none transition-all shadow-sm"
              value={role}
              onChange={e => setRole(e.target.value)}
              style={{ backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' fill='none' viewBox='0 0 24 24' stroke='%239ca3af'%3E%3Cpath stroke-linecap='round' stroke-linejoin='round' stroke-width='2' d='M19 9l-7 7-7-7'%3E%3C/path%3E%3C/svg%3E")`, backgroundPosition: 'right 1.2rem center', backgroundRepeat: 'no-repeat', backgroundSize: '1.2em' }}
            >
              <option value="PASSENGER">Civilian / Passenger</option>
              <option value="TTR">Terminal Examiner (TTR)</option>
            </select>
          </div>

          <motion.button
            whileHover={{ scale: 1.01 }}
            whileTap={{ scale: 0.98 }}
            type="submit"
            className="relative w-full flex justify-center items-center py-4 px-4 border border-transparent text-[15px] font-semibold rounded-2xl text-white bg-[#007AFF] hover:bg-[#0066CC] focus:outline-none focus:ring-[4px] focus:ring-blue-500/30 transition-all shadow-[0_8px_16px_rgba(0,122,255,0.25)] mt-8"
            disabled={isLoading}
          >
            {isLoading ? (
              <Loader2 className="animate-spin" size={20} />
            ) : (
              <span className="flex items-center">
                Authenticate <ArrowRight className="ml-2" size={18} />
              </span>
            )}
          </motion.button>
        </form>

        <div className="mt-8 text-center text-[13px] font-medium text-gray-500">
          <span>Unregistered Access? </span>
          <a href="/register" className="text-[#007AFF] hover:underline transition-all">Create Account</a>
        </div>
      </motion.div>
    </div>
  );
}
