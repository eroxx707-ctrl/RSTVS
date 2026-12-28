"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import {
    PieChart,
    Pie,
    Cell,
    ResponsiveContainer,
    Tooltip as RechartsTooltip,
    Legend,
} from "recharts";
import {
    Ticket,
    CheckCircle,
    XCircle,
    Clock,
    Activity,
    ArrowLeft,
    Loader2,
    ShieldAlert,
    Gauge,
} from "lucide-react";
import { getVerificationStatusBadge, StatusTone } from "@/lib/verification-helpers";

interface AnalyticsStats {
    totalGenerated: number;
    verified: number;
    rejected: number;
    pending: number;
}

interface AnalyticsBreakdown {
    autoVerified: number;
    manualAccepted: number;
    manualRequired: number;
    unverifiedPending: number;
    rejected: number;
    averageConfidence: number | null;
    totalVerificationEvents: number;
}

interface BookingStats {
    totalBookings: number;
    verifiedBookings: number;
    partiallyVerifiedBookings: number;
    manualRequiredBookings: number;
    rejectedBookings: number;
    pendingBookings: number;
}

interface VerificationLog {
    id: string;
    pnr: string;
    passengerId?: string | null;
    passengerName: string;
    seatNumber?: string | null;
    status: string;
    confidenceScore?: number | null;
    decisionSource?: string;
    verifiedBy?: string;
    timestamp?: string | null;
    notes?: string;
    log: string;
}

const BADGE_CLASSES: Record<StatusTone, string> = {
    emerald: "bg-emerald-50 text-emerald-700 border border-emerald-200",
    rose: "bg-rose-50 text-rose-700 border border-rose-200",
    blue: "bg-blue-50 text-blue-700 border border-blue-200",
    amber: "bg-amber-50 text-amber-700 border border-amber-200",
};

export default function TTRAnalyticsDashboard() {
    const [stats, setStats] = useState<AnalyticsStats | null>(null);
    const [breakdown, setBreakdown] = useState<AnalyticsBreakdown | null>(null);
    const [bookingStats, setBookingStats] = useState<BookingStats | null>(null);
    const [logs, setLogs] = useState<VerificationLog[]>([]);
    const [error, setError] = useState("");
    const [loading, setLoading] = useState(true);

    const fetchAnalytics = useCallback(async () => {
        try {
            const res = await fetch("/api/analytics/ttr", { cache: "no-store" });
            if (res.ok) {
                const data = await res.json();
                setStats(data.stats);
                setBreakdown(data.breakdown || null);
                setBookingStats(data.bookingStats || null);
                setLogs(Array.isArray(data.recentLogs) ? data.recentLogs : []);
                setError("");
            } else {
                const errData = await res.json().catch(() => ({}));
                setError(errData.error || "Failed to load analytics data.");
            }
        } catch {
            setError("Error connecting to server.");
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        void fetchAnalytics();
        const intervalId = setInterval(() => {
            void fetchAnalytics();
        }, 10000);
        return () => clearInterval(intervalId);
    }, [fetchAnalytics]);

    if (loading && !stats) {
        return (
            <div className="min-h-[60vh] flex flex-col items-center justify-center text-gray-500">
                <Loader2 className="animate-spin text-blue-600 mb-3" size={36} />
                <p className="text-sm font-semibold">Loading TTR Verification Telemetry...</p>
            </div>
        );
    }

    if (error && !stats) {
        return (
            <div className="max-w-xl mx-auto mt-16 bg-rose-50 border border-rose-200 rounded-2xl p-8 text-center">
                <ShieldAlert className="mx-auto text-rose-500 mb-3" size={36} />
                <h2 className="text-lg font-bold text-gray-900 mb-2">Analytics Unavailable</h2>
                <p className="text-sm text-rose-700 mb-5">{error}</p>
                <button
                    type="button"
                    onClick={() => {
                        setLoading(true);
                        void fetchAnalytics();
                    }}
                    className="apple-btn-primary text-xs px-5 py-2.5"
                >
                    Retry
                </button>
            </div>
        );
    }

    if (!stats) return null;

    const chartData = breakdown
        ? [
              { name: "Auto Verified", value: breakdown.autoVerified, color: "#10b981" },
              { name: "Manual Accepted", value: breakdown.manualAccepted, color: "#6366f1" },
              { name: "Manual Review", value: breakdown.manualRequired, color: "#3b82f6" },
              { name: "Pending", value: breakdown.unverifiedPending, color: "#f59e0b" },
              { name: "Rejected", value: breakdown.rejected, color: "#ef4444" },
          ].filter((item) => item.value > 0)
        : [
              { name: "Verified", value: stats.verified, color: "#10b981" },
              { name: "Rejected", value: stats.rejected, color: "#ef4444" },
              { name: "Pending", value: stats.pending, color: "#f59e0b" },
          ].filter((item) => item.value > 0);

    return (
        <div className="max-w-[1440px] mx-auto p-6 md:p-8 space-y-8 font-sans text-gray-900">
            <header className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 border-b border-gray-200 pb-6">
                <div>
                    <Link
                        href="/dashboard/ttr"
                        className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-gray-500 hover:text-blue-600 mb-2"
                    >
                        <ArrowLeft size={14} /> Back to Command Center
                    </Link>
                    <h1 className="text-3xl font-extrabold tracking-tight text-gray-900">
                        TTR Verification Analytics
                    </h1>
                    <p className="text-sm text-gray-500 mt-1">
                        Live MongoDB telemetry across passenger biometric checks, manual overrides, and booking statuses
                    </p>
                </div>
                <button
                    type="button"
                    onClick={() => void fetchAnalytics()}
                    className="inline-flex items-center gap-2 bg-white border border-gray-200 hover:bg-gray-50 px-4 py-2.5 rounded-xl text-xs font-bold text-gray-700 shadow-sm transition active:scale-95"
                >
                    <Activity size={16} className="text-blue-600" /> Refresh Now
                </button>
            </header>

            {error && (
                <div className="bg-rose-50 border border-rose-200 text-rose-700 px-4 py-3 rounded-xl text-xs font-semibold">
                    {error}
                </div>
            )}

            {/* Primary Passenger KPIs */}
            <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                <div className="rounded-2xl p-6 bg-gradient-to-br from-blue-600 to-blue-500 text-white shadow-md flex items-center gap-4">
                    <div className="p-3.5 rounded-full bg-white/20">
                        <Ticket size={28} />
                    </div>
                    <div>
                        <p className="text-xs font-bold uppercase tracking-wider opacity-85">Total Passengers</p>
                        <p className="text-3xl font-extrabold mt-0.5">{stats.totalGenerated}</p>
                    </div>
                </div>
                <div className="rounded-2xl p-6 bg-gradient-to-br from-emerald-600 to-emerald-500 text-white shadow-md flex items-center gap-4">
                    <div className="p-3.5 rounded-full bg-white/20">
                        <CheckCircle size={28} />
                    </div>
                    <div>
                        <p className="text-xs font-bold uppercase tracking-wider opacity-85">Verified</p>
                        <p className="text-3xl font-extrabold mt-0.5">{stats.verified}</p>
                    </div>
                </div>
                <div className="rounded-2xl p-6 bg-gradient-to-br from-rose-600 to-rose-500 text-white shadow-md flex items-center gap-4">
                    <div className="p-3.5 rounded-full bg-white/20">
                        <XCircle size={28} />
                    </div>
                    <div>
                        <p className="text-xs font-bold uppercase tracking-wider opacity-85">Rejected</p>
                        <p className="text-3xl font-extrabold mt-0.5">{stats.rejected}</p>
                    </div>
                </div>
                <div className="rounded-2xl p-6 bg-gradient-to-br from-amber-500 to-orange-500 text-white shadow-md flex items-center gap-4">
                    <div className="p-3.5 rounded-full bg-white/20">
                        <Clock size={28} />
                    </div>
                    <div>
                        <p className="text-xs font-bold uppercase tracking-wider opacity-85">Pending / Review</p>
                        <p className="text-3xl font-extrabold mt-0.5">{stats.pending}</p>
                    </div>
                </div>
            </section>

            {/* Secondary Booking & Biometric Telemetry */}
            {(bookingStats || breakdown) && (
                <section className="grid grid-cols-2 md:grid-cols-4 gap-4">
                    <div className="glass-card-light p-4">
                        <div className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
                            Total Bookings
                        </div>
                        <div className="text-2xl font-extrabold text-gray-900 mt-1">
                            {bookingStats?.totalBookings ?? 0}
                        </div>
                        <div className="text-[11px] text-gray-500 mt-1">
                            {bookingStats?.verifiedBookings ?? 0} verified •{" "}
                            {bookingStats?.partiallyVerifiedBookings ?? 0} partial
                        </div>
                    </div>
                    <div className="glass-card-light p-4">
                        <div className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
                            Auto vs Manual Approved
                        </div>
                        <div className="text-2xl font-extrabold text-emerald-600 mt-1">
                            {breakdown?.autoVerified ?? 0} / {breakdown?.manualAccepted ?? 0}
                        </div>
                        <div className="text-[11px] text-gray-500 mt-1">
                            {breakdown?.manualRequired ?? 0} awaiting manual review
                        </div>
                    </div>
                    <div className="glass-card-light p-4">
                        <div className="text-[11px] font-bold uppercase tracking-wider text-gray-400 flex items-center gap-1">
                            <Gauge size={13} /> Avg Confidence
                        </div>
                        <div className="text-2xl font-extrabold text-blue-600 mt-1">
                            {typeof breakdown?.averageConfidence === "number"
                                ? `${breakdown.averageConfidence.toFixed(1)}%`
                                : "N/A"}
                        </div>
                        <div className="text-[11px] text-gray-500 mt-1">Across scored passengers</div>
                    </div>
                    <div className="glass-card-light p-4">
                        <div className="text-[11px] font-bold uppercase tracking-wider text-gray-400">
                            Audit Log Events
                        </div>
                        <div className="text-2xl font-extrabold text-gray-900 mt-1">
                            {breakdown?.totalVerificationEvents ?? logs.length}
                        </div>
                        <div className="text-[11px] text-gray-500 mt-1">Persisted in verification_logs</div>
                    </div>
                </section>
            )}

            {/* Main Content Grid */}
            <section className="grid grid-cols-1 lg:grid-cols-[2fr_1fr] gap-6">
                <div className="glass-card-light p-6">
                    <h2 className="text-lg font-bold text-gray-900 pb-3 mb-4 border-b border-gray-100">
                        Recent Verification Activity
                    </h2>
                    {logs.length === 0 ? (
                        <p className="text-center text-sm text-gray-400 py-12 italic">
                            No verification activity logged yet.
                        </p>
                    ) : (
                        <div className="overflow-x-auto">
                            <table className="w-full text-left border-collapse">
                                <thead>
                                    <tr className="bg-gray-50 border-b border-gray-200 text-[11px] font-bold uppercase tracking-wider text-gray-500">
                                        <th className="py-3 px-4">PNR</th>
                                        <th className="py-3 px-4">Passenger</th>
                                        <th className="py-3 px-4">Status</th>
                                        <th className="py-3 px-4">Source</th>
                                        <th className="py-3 px-4">Verification Details</th>
                                        <th className="py-3 px-4">Time</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-gray-100 text-sm">
                                    {logs.map((log) => {
                                        const badge = getVerificationStatusBadge(log.status);
                                        return (
                                            <tr key={log.id} className="hover:bg-gray-50/70">
                                                <td className="py-3.5 px-4 font-mono font-bold text-gray-900">
                                                    {log.pnr}
                                                </td>
                                                <td className="py-3.5 px-4">
                                                    <div className="font-semibold text-gray-900">
                                                        {log.passengerName}
                                                    </div>
                                                    {log.seatNumber && (
                                                        <div className="text-[11px] text-gray-400">
                                                            Seat {log.seatNumber}
                                                        </div>
                                                    )}
                                                </td>
                                                <td className="py-3.5 px-4">
                                                    <span
                                                        className={`px-3 py-1 rounded-full text-xs font-bold inline-block whitespace-nowrap ${BADGE_CLASSES[badge.tone]}`}
                                                    >
                                                        {badge.label}
                                                    </span>
                                                </td>
                                                <td className="py-3.5 px-4 text-xs font-bold text-gray-600 uppercase">
                                                    {log.decisionSource || "BIOMETRIC"}
                                                </td>
                                                <td className="py-3.5 px-4 text-xs font-mono text-gray-600">
                                                    {log.log}
                                                </td>
                                                <td className="py-3.5 px-4 text-xs text-gray-500 whitespace-nowrap">
                                                    {log.timestamp
                                                        ? new Date(log.timestamp).toLocaleString()
                                                        : "N/A"}
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>
                    )}
                </div>

                <div className="glass-card-light p-6">
                    <h2 className="text-lg font-bold text-gray-900 pb-3 mb-4 border-b border-gray-100">
                        Status Distribution
                    </h2>
                    <div className="w-full h-[340px]">
                        {chartData.length > 0 ? (
                            <ResponsiveContainer width="100%" height={340} minWidth={0}>
                                <PieChart>
                                    <Pie
                                        data={chartData}
                                        cx="50%"
                                        cy="45%"
                                        innerRadius={65}
                                        outerRadius={105}
                                        paddingAngle={4}
                                        dataKey="value"
                                        isAnimationActive={false}
                                    >
                                        {chartData.map((entry, index) => (
                                            <Cell key={`cell-${index}`} fill={entry.color} />
                                        ))}
                                    </Pie>
                                    <RechartsTooltip formatter={(value: unknown) => [String(value), "Passengers"]} />
                                    <Legend verticalAlign="bottom" height={48} />
                                </PieChart>
                            </ResponsiveContainer>
                        ) : (
                            <p className="text-sm text-gray-400 italic">No passenger data available to chart</p>
                        )}
                    </div>
                </div>
            </section>
        </div>
    );
}
