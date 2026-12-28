"use client";

import { useEffect, useState } from "react";
import { User, Mail, Phone, MapPin, Calendar, Clock, Edit2, Save, X, Shield, ShieldCheck, HelpCircle } from "lucide-react";
import { motion } from "framer-motion";

export default function AccountDetails() {
    const [user, setUser] = useState<any>(null);
    const [loading, setLoading] = useState(true);
    const [isEditing, setIsEditing] = useState(false);
    const [isSaving, setIsSaving] = useState(false);
    const [saveMessage, setSaveMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
    const [formData, setFormData] = useState({
        full_name: '',
        email: '',
        phone: '',
        address: ''
    });

    useEffect(() => {
        fetch("/api/auth/me")
            .then(res => res.json())
            .then(data => {
                if (!data.error) {
                    setUser(data);
                    setFormData({
                        full_name: data.full_name || '',
                        email: data.email || '',
                        phone: data.phone || '',
                        address: data.address || ''
                    });
                }
                setLoading(false);
            })
            .catch(() => setLoading(false));
    }, []);

    const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        setFormData({ ...formData, [e.target.name]: e.target.value });
    };

    const handleSave = async () => {
        setIsSaving(true);
        setSaveMessage(null);
        try {
            const res = await fetch("/api/auth/update", {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(formData)
            });
            const data = await res.json().catch(() => ({}));
            if (res.ok) {
                setUser({ ...user, ...formData });
                setIsEditing(false);
                setSaveMessage({ type: 'success', text: 'Profile updated successfully.' });
            } else {
                setSaveMessage({ type: 'error', text: data.error || 'Failed to update profile.' });
            }
        } catch {
            setSaveMessage({ type: 'error', text: 'Network error while updating profile.' });
        } finally {
            setIsSaving(false);
        }
    };

    if (loading) {
        return (
            <div className="flex flex-col items-center justify-center p-12 bg-white border border-gray-200 rounded-[32px] shadow-sm h-64 text-gray-500 font-sans mt-6">
                <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-purple-500 mb-4"></div>
                <p className="font-semibold text-[14px]">Loading Profile Data...</p>
            </div>
        );
    }

    if (!user) {
        return (
            <div className="flex flex-col items-center justify-center p-12 bg-rose-50 border border-rose-100 rounded-[32px] shadow-sm h-64 text-rose-500 font-sans mt-6">
                <Shield size={48} className="mb-4 text-rose-400" />
                <p className="font-bold text-[14px]">Authentication Failure. Access Denied.</p>
            </div>
        );
    }

    return (
        <motion.div 
            initial={{ opacity: 0, y: 15 }}
            animate={{ opacity: 1, y: 0 }}
            className="flex flex-col gap-6 mt-6 font-sans text-gray-900"
        >
            {/* Header Block */}
            <div className="glass-card-light p-8 md:p-10 relative overflow-hidden group">
                <div className="absolute top-0 left-0 w-1.5 h-full bg-purple-500 rounded-l-2xl" />

                <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-6 relative z-10">
                    <div className="flex items-center gap-6">
                        <div className="w-20 h-20 bg-purple-50 border border-purple-100 text-purple-600 flex items-center justify-center rounded-2xl shadow-sm">
                            <User size={36} />
                        </div>
                        <div>
                            <h2 className="text-2xl font-bold text-gray-900 tracking-tight capitalize mb-1">{user.username}</h2>
                            <span className="bg-purple-50 text-purple-600 border border-purple-100 px-2.5 py-1 rounded-md text-[10px] uppercase font-bold tracking-widest flex items-center gap-1.5 w-fit">
                                <ShieldCheck size={12} /> {user.role} CLEARANCE
                            </span>
                        </div>
                    </div>

                    <div className="flex flex-col items-start md:items-end gap-4 border-t border-gray-100 md:border-none pt-6 md:pt-0 w-full md:w-auto">
                        <div className="flex items-center gap-2 bg-gray-50 px-4 py-2 rounded-xl text-gray-500 border border-gray-200 text-[12px] font-medium">
                            <Calendar size={14} className="text-purple-500" />
                            Joined {new Date(user.created_at).toLocaleDateString()}
                        </div>
                        
                        {!isEditing ? (
                            <button 
                                className="flex items-center gap-2 bg-purple-50 text-purple-600 border border-purple-100 hover:bg-purple-100 hover:border-purple-200 transition-all px-6 py-2.5 rounded-xl font-bold uppercase tracking-wide text-[12px] w-full md:w-auto justify-center active:scale-95" 
                                onClick={() => setIsEditing(true)}
                            >
                                <Edit2 size={16} /> Edit Profile
                            </button>
                        ) : (
                            <div className="flex gap-3 w-full md:w-auto">
                                <button 
                                    className="flex items-center justify-center gap-2 bg-white text-gray-600 border border-gray-200 hover:bg-gray-50 transition-all px-6 py-2.5 rounded-xl font-bold uppercase tracking-wide text-[12px] flex-1 md:flex-auto active:scale-95" 
                                    onClick={() => {
                                        setIsEditing(false);
                                        setFormData({
                                            full_name: user.full_name || '',
                                            email: user.email || '',
                                            phone: user.phone || '',
                                            address: user.address || ''
                                        });
                                    }}
                                >
                                    <X size={16} /> Cancel
                                </button>
                                <button 
                                    className="flex items-center justify-center gap-2 bg-purple-600 text-white hover:bg-purple-700 transition-all px-6 py-2.5 rounded-xl font-bold uppercase tracking-wide text-[12px] shadow-[0_4px_12px_rgba(168,85,247,0.3)] flex-1 md:flex-auto active:scale-95 disabled:opacity-60" 
                                    onClick={handleSave}
                                    disabled={isSaving}
                                >
                                    <Save size={16} /> {isSaving ? 'Saving...' : 'Save'}
                                </button>
                            </div>
                        )}
                    </div>
                </div>
                {saveMessage && (
                    <div className={`mt-4 px-4 py-2.5 rounded-xl text-xs font-semibold border ${saveMessage.type === 'success' ? 'bg-emerald-50 border-emerald-200 text-emerald-700' : 'bg-rose-50 border-rose-200 text-rose-700'}`}>
                        {saveMessage.text}
                    </div>
                )}
            </div>

            {/* Config Blocks */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                
                {/* Personal Intel */}
                <div className="glass-card-light p-8 relative">
                    <h3 className="text-[14px] font-bold text-gray-900 mb-6 flex items-center gap-2 pb-4 border-b border-gray-100">
                        <User size={18} className="text-gray-400" /> Personal Details
                    </h3>
                    
                    <div className="flex flex-col gap-6">
                        <div className="flex items-center gap-4">
                            <div className="w-10 h-10 rounded-xl bg-gray-50 flex items-center justify-center shrink-0 border border-gray-100">
                                <User size={18} className="text-purple-500" />
                            </div>
                            <div className="flex flex-col flex-1">
                                <label className="text-[11px] uppercase font-bold text-gray-400 tracking-widest mb-1.5">Legal Name</label>
                                {isEditing ? 
                                    <input type="text" name="full_name" value={formData.full_name} onChange={handleChange} className="apple-input bg-white py-2 px-3 shadow-none border-gray-200" placeholder="e.g. John Doe" /> 
                                    : <p className="text-gray-900 font-semibold bg-gray-50 px-3 py-2 rounded-xl border border-gray-100 text-[14px]">{user.full_name || 'Not provided'}</p>
                                }
                            </div>
                        </div>

                        <div className="flex items-center gap-4">
                            <div className="w-10 h-10 rounded-xl bg-gray-50 flex items-center justify-center shrink-0 border border-gray-100">
                                <Mail size={18} className="text-purple-500" />
                            </div>
                            <div className="flex flex-col flex-1">
                                <label className="text-[11px] uppercase font-bold text-gray-400 tracking-widest mb-1.5">Email Address</label>
                                {isEditing ? 
                                    <input type="email" name="email" value={formData.email} onChange={handleChange} className="apple-input bg-white py-2 px-3 shadow-none border-gray-200" placeholder="john@example.com" /> 
                                    : <p className="text-gray-900 font-semibold bg-gray-50 px-3 py-2 rounded-xl border border-gray-100 text-[14px]">{user.email || 'Not provided'}</p>
                                }
                            </div>
                        </div>

                        <div className="flex items-center gap-4">
                            <div className="w-10 h-10 rounded-xl bg-gray-50 flex items-center justify-center shrink-0 border border-gray-100">
                                <Phone size={18} className="text-purple-500" />
                            </div>
                            <div className="flex flex-col flex-1">
                                <label className="text-[11px] uppercase font-bold text-gray-400 tracking-widest mb-1.5">Phone Number</label>
                                {isEditing ? 
                                    <input type="tel" name="phone" value={formData.phone} onChange={handleChange} className="apple-input bg-white py-2 px-3 shadow-none border-gray-200" placeholder="+1 234 567 890" /> 
                                    : <p className="text-gray-900 font-semibold bg-gray-50 px-3 py-2 rounded-xl border border-gray-100 text-[14px]">{user.phone || 'Not provided'}</p>
                                }
                            </div>
                        </div>
                    </div>
                </div>

                {/* Logistics */}
                <div className="glass-card-light p-8 relative">
                    <h3 className="text-[14px] font-bold text-gray-900 mb-6 flex items-center gap-2 pb-4 border-b border-gray-100">
                        <Shield size={18} className="text-gray-400" /> Residency
                    </h3>

                    <div className="flex flex-col gap-6">
                        <div className="flex items-start gap-4">
                            <div className="w-10 h-10 rounded-xl bg-gray-50 flex items-center justify-center shrink-0 border border-gray-100">
                                <MapPin size={18} className="text-purple-500" />
                            </div>
                            <div className="flex flex-col flex-1">
                                <label className="text-[11px] uppercase font-bold text-gray-400 tracking-widest mb-1.5">Primary Address</label>
                                {isEditing ? 
                                    <input type="text" name="address" value={formData.address} onChange={handleChange} className="apple-input bg-white py-2 px-3 shadow-none border-gray-200" placeholder="123 Main St, City" /> 
                                    : <p className="text-gray-900 font-semibold bg-gray-50 px-3 py-2 rounded-xl border border-gray-100 min-h-[42px] content-center leading-relaxed text-[14px]">{user.address || 'Address not listed'}</p>
                                }
                            </div>
                        </div>

                        <div className="flex items-start gap-4">
                            <div className="w-10 h-10 rounded-xl bg-gray-50 flex items-center justify-center shrink-0 border border-gray-100">
                                <HelpCircle size={18} className="text-purple-500" />
                            </div>
                            <div className="flex flex-col flex-1">
                                <label className="text-[11px] uppercase font-bold text-gray-400 tracking-widest mb-1.5">Support Status</label>
                                <p className="text-gray-600 font-medium bg-gray-50 px-3 py-2 rounded-xl border border-gray-100 text-[13px]">Standard Support Plan ACTIVE</p>
                            </div>
                        </div>
                    </div>
                </div>

            </div>
        </motion.div>
    );
}
