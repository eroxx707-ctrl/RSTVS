"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import Link from "next/link";
import BarcodeScannerComponent from "react-qr-barcode-scanner";
import {
    CheckCircle,
    Activity,
    Loader2,
    ShieldCheck,
    Search,
    QrCode,
    ArrowLeft,
    RefreshCw,
    Camera,
    Scan,
    Train,
    X,
    Video,
    Shield,
    CheckCircle2,
    ScanFace,
    AlertCircle,
    BarChart3,
    Users,
    Clock,
    XCircle,
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import { parseTicketQrPayload } from "@/lib/qr";
import {
    getBookingStatusBadge,
    getVerificationStatusBadge,
    StatusTone,
} from "@/lib/verification-helpers";

interface AnalyticsStats {
    totalGenerated: number;
    verified: number;
    rejected: number;
    pending: number;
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

interface ActiveBookingSummary {
    booking_id: string;
    pnr_number: string;
    train_name: string;
    train_number: string;
    from_station: string;
    to_station: string;
    journey_date: string;
    departure_time?: string;
    arrival_time?: string;
    class_type?: string;
    quota_type?: string;
    passenger_count?: number;
    status: string;
}

interface CoachPassengerSummary {
    passenger_id: string;
    passenger_name: string;
    age: number;
    gender: string;
    seat_number: string;
    verification_status: string;
    verification_confidence?: number | null;
    pnr_number: string;
    train_name: string;
    train_number: string;
    class_type: string;
    from_station: string;
    to_station: string;
    journey_date: string;
}

interface PassengerRecord {
    passenger_id: string;
    booking_id?: string;
    passenger_name: string;
    age: number;
    gender?: string;
    seat_number: string;
    photo_url?: string;
    verification_status?: string;
    verification_confidence?: number | null;
}

interface BookingManifest {
    booking_id: string;
    pnr_number: string;
    pnr?: string;
    train_name?: string;
    train_number?: string;
    trainName?: string;
    trainNumber?: string;
    from_station?: string;
    to_station?: string;
    journey_date?: string;
    departure_time?: string;
    arrival_time?: string;
    class_type?: string;
    quota_type?: string;
    status?: string;
    passengers: PassengerRecord[];
}

const BADGE_CLASSES: Record<StatusTone, string> = {
    emerald: "bg-emerald-50 text-emerald-700 border border-emerald-200",
    rose: "bg-rose-50 text-rose-700 border border-rose-200",
    blue: "bg-blue-50 text-blue-700 border border-blue-200",
    amber: "bg-amber-50 text-amber-700 border border-amber-200",
};

const BANNER_CLASSES: Record<StatusTone, string> = {
    emerald: "bg-emerald-500 text-white",
    rose: "bg-rose-500 text-white",
    blue: "bg-amber-500 text-white",
    amber: "bg-amber-500 text-white",
};

const SEAT_CARD_CLASSES: Record<StatusTone, string> = {
    emerald: "bg-emerald-50 border-emerald-200 text-emerald-800",
    rose: "bg-rose-50 border-rose-200 text-rose-800",
    blue: "bg-blue-50 border-blue-200 text-blue-800",
    amber: "bg-amber-50 border-amber-200 text-amber-800",
};

const SEAT_DOT_CLASSES: Record<StatusTone, string> = {
    emerald: "bg-emerald-500",
    rose: "bg-rose-500",
    blue: "bg-blue-500",
    amber: "bg-amber-500",
};

export default function TTRDashboard() {
    const [pnr, setPnr] = useState("");
    const [ticket, setTicket] = useState<BookingManifest | null>(null);
    const [error, setError] = useState("");
    const [isSearching, setIsSearching] = useState(false);
    const [selectedPassenger, setSelectedPassenger] = useState<PassengerRecord | null>(null);

    const [modelsLoaded, setModelsLoaded] = useState(false);
    const [modelsError, setModelsError] = useState("");
    const [isVerifying, setIsVerifying] = useState(false);
    const [verificationStep, setVerificationStep] = useState<"IDLE" | "LIVENESS" | "CAPTURING" | "ANALYZING" | "DONE">("IDLE");
    const [verifyError, setVerifyError] = useState("");

    const [isScanningQR, setIsScanningQR] = useState(false);
    const [qrInput, setQrInput] = useState("");
    const [qrError, setQrError] = useState("");
    const qrHandledRef = useRef(false);

    const [livenessStatus, setLivenessStatus] = useState({ blink: false, headMove: false });
    const [faceDetected, setFaceDetected] = useState(false);
    const livenessRef = useRef({ blink: false, headMove: false });
    const baselineEarRef = useRef<number | null>(null);
    const [capturedFrames, setCapturedFrames] = useState<string[]>([]);

    const hardwareWaitTimestampRef = useRef<number | null>(null);
    const hardwarePrevUptimeRef = useRef<number | null>(null);
    const hardwareFailureCountRef = useRef<number>(0);
    const pollingIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
    const [esp32Ip, setEsp32Ip] = useState<string>("");
    const esp32IpRef = useRef<string>("");
    const [hardwareSource, setHardwareSource] = useState<"DIRECT_IP" | "BACKEND_UPLINK">("DIRECT_IP");
    const hardwareSourceRef = useRef<"DIRECT_IP" | "BACKEND_UPLINK">("DIRECT_IP");
    const [hardwareStreamKey, setHardwareStreamKey] = useState<number>(0);
    const [hardwareStatus, setHardwareStatus] = useState<"CONNECTING" | "CONNECTED" | "DISCONNECTED">("CONNECTING");
    const [hardwareStreamError, setHardwareStreamError] = useState(false);
    const [hardwareSensorError, setHardwareSensorError] = useState(false);

    useEffect(() => {
        esp32IpRef.current = esp32Ip;
    }, [esp32Ip]);

    useEffect(() => {
        hardwareSourceRef.current = hardwareSource;
    }, [hardwareSource]);

    const [matchResult, setMatchResult] = useState<{
        score: number;
        status: string;
        thresholds?: { autoVerify: number; manualReview: number };
        framesAnalyzed?: number;
    } | null>(null);
    const [verificationStatus, setVerificationStatus] = useState<string | null>(null);
    const [decisionMode, setDecisionMode] = useState<"AUTO" | "MANUAL" | null>(null);
    const [isFinalApproved, setIsFinalApproved] = useState(false);
    const [manualNotes, setManualNotes] = useState("");
    const [isSubmittingManual, setIsSubmittingManual] = useState(false);
    const [analysisStep, setAnalysisStep] = useState(0);

    const [cameraMode, setCameraMode] = useState<"WEBCAM" | "HARDWARE">("WEBCAM");
    const [stats, setStats] = useState<AnalyticsStats | null>(null);
    const [logs, setLogs] = useState<VerificationLog[]>([]);
    const [activeBookings, setActiveBookings] = useState<ActiveBookingSummary[]>([]);
    const [coachPassengers, setCoachPassengers] = useState<CoachPassengerSummary[]>([]);
    const [selectedClassFilter, setSelectedClassFilter] = useState<string>("ALL");

    const videoRef = useRef<HTMLVideoElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const faceapiRef = useRef<any>(null);
    const streamRef = useRef<MediaStream | null>(null);
    const trackingLoopRef = useRef<number | null>(null);
    const analysisTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);
    const verificationRunIdRef = useRef(0);

    const fetchAnalytics = useCallback(async () => {
        try {
            const res = await fetch("/api/analytics/ttr", { cache: "no-store" });
            if (res.ok) {
                const data = await res.json();
                setStats(data.stats || null);
                setLogs(Array.isArray(data.recentLogs) ? data.recentLogs : []);
                setActiveBookings(Array.isArray(data.activeBookings) ? data.activeBookings : []);
                setCoachPassengers(Array.isArray(data.coachPassengers) ? data.coachPassengers : []);
            }
        } catch {
            // Keep prior analytics snapshot on transient polling error
        }
    }, []);

    const clearAnalysisTimers = () => {
        analysisTimersRef.current.forEach((t) => clearTimeout(t));
        analysisTimersRef.current = [];
    };

    const stopVideo = useCallback(() => {
        if (trackingLoopRef.current !== null) {
            cancelAnimationFrame(trackingLoopRef.current);
            trackingLoopRef.current = null;
        }
        if (streamRef.current) {
            streamRef.current.getTracks().forEach((t) => t.stop());
            streamRef.current = null;
        }
        if (videoRef.current) {
            videoRef.current.srcObject = null;
        }
        setFaceDetected(false);
    }, []);

    const stopHardwarePolling = useCallback(() => {
        if (pollingIntervalRef.current) {
            clearInterval(pollingIntervalRef.current);
            pollingIntervalRef.current = null;
        }
    }, []);

    useEffect(() => {
        fetchAnalytics();
        const intervalId = setInterval(fetchAnalytics, 8000);

        // Pre-fill default ESP32-CAM IP if configured in server environment
        fetch("/api/camera/latest", { cache: "no-store" })
            .then((r) => r.json())
            .then((d) => {
                if (typeof d?.defaultCameraIp === "string" && d.defaultCameraIp.trim()) {
                    setEsp32Ip((prev) => prev || d.defaultCameraIp.trim());
                }
            })
            .catch(() => {});

        const loadModels = async () => {
            try {
                const fa = await import("face-api.js");
                faceapiRef.current = fa;
                await Promise.all([
                    fa.nets.tinyFaceDetector.loadFromUri("/models"),
                    fa.nets.faceLandmark68Net.loadFromUri("/models"),
                ]);
                setModelsLoaded(true);
                setModelsError("");
            } catch (err) {
                console.error("Failed to load face-api models", err);
                setModelsError("Failed to load browser liveness models.");
            }
        };
        loadModels();

        return () => {
            verificationRunIdRef.current += 1;
            clearAnalysisTimers();
            stopVideo();
            stopHardwarePolling();
            clearInterval(intervalId);
        };
    }, [fetchAnalytics, stopHardwarePolling, stopVideo]);

    const resetVerificationState = useCallback(() => {
        verificationRunIdRef.current += 1;
        clearAnalysisTimers();
        setVerifyError("");
        stopVideo();
        stopHardwarePolling();
        setIsVerifying(false);
        setVerificationStep("IDLE");
        setLivenessStatus({ blink: false, headMove: false });
        livenessRef.current = { blink: false, headMove: false };
        baselineEarRef.current = null;
        setFaceDetected(false);
        setCapturedFrames([]);
        setMatchResult(null);
        setVerificationStatus(null);
        setDecisionMode(null);
        setIsFinalApproved(false);
        setManualNotes("");
        setIsSubmittingManual(false);
        setAnalysisStep(0);
        hardwareWaitTimestampRef.current = null;
        hardwarePrevUptimeRef.current = null;
        hardwareFailureCountRef.current = 0;
        setHardwareStatus("CONNECTING");
        setHardwareStreamError(false);
        setHardwareSensorError(false);
    }, [stopHardwarePolling, stopVideo]);

    const fetchBookingByPnr = useCallback(
        async (targetPnr: string) => {
            const cleanPnr = targetPnr.trim();
            if (!cleanPnr) {
                setError("Please enter a valid PNR number.");
                return;
            }
            resetVerificationState();
            setError("");
            setTicket(null);
            setSelectedPassenger(null);
            setIsSearching(true);
            setPnr(cleanPnr);

            try {
                const res = await fetch(`/api/bookings/${encodeURIComponent(cleanPnr)}`, {
                    cache: "no-store",
                });
                const data = await res.json();
                if (res.ok) {
                    setTicket(data);
                } else {
                    setError(data.error || "Manifest not found for PNR.");
                }
            } catch {
                setError("Unable to reach booking registry.");
            } finally {
                setIsSearching(false);
            }
        },
        [resetVerificationState]
    );

    const handleSearch = async (e: React.FormEvent) => {
        e.preventDefault();
        await fetchBookingByPnr(pnr);
    };

    const handleQrScanPayload = (rawValue: string) => {
        const extractedPnr = parseTicketQrPayload(rawValue);
        if (!extractedPnr) {
            setQrError("Could not extract a valid PNR from QR payload.");
            return;
        }
        if (qrHandledRef.current) return;
        qrHandledRef.current = true;
        setQrError("");
        setIsScanningQR(false);
        setQrInput("");
        void fetchBookingByPnr(extractedPnr);
    };

    const selectPassenger = (p: PassengerRecord, openManualReview = false) => {
        resetVerificationState();
        setSelectedPassenger(p);
        setIsVerifying(true);
        if (openManualReview && p.verification_status === "MANUAL_REQUIRED") {
            setMatchResult({
                score: typeof p.verification_confidence === "number" ? p.verification_confidence : 0,
                status: "MANUAL_REQUIRED",
            });
            setDecisionMode("MANUAL");
            setVerificationStatus("Operator Review Required");
            setIsFinalApproved(false);
            setVerificationStep("DONE");
        }
    };

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const getEAR = (eye: any[]) => {
        if (!eye || eye.length < 6) return 0.3;
        const dist = (p1: { x: number; y: number }, p2: { x: number; y: number }) =>
            Math.hypot(p1.x - p2.x, p1.y - p2.y);
        const v1 = dist(eye[1], eye[5]);
        const v2 = dist(eye[2], eye[4]);
        const h = dist(eye[0], eye[3]);
        if (h === 0) return 0.3;
        return (v1 + v2) / (2.0 * h);
    };

    const updateTicketLocalState = useCallback(
        (passengerId: string, status: string, confidence?: number, bookingStatus?: string | null) => {
            setSelectedPassenger((prev) =>
                prev
                    ? {
                          ...prev,
                          verification_status: status,
                          ...(typeof confidence === "number" ? { verification_confidence: confidence } : {}),
                      }
                    : null
            );
            setTicket((prev) => {
                if (!prev) return prev;
                const ups = prev.passengers.map((p) =>
                    p.passenger_id === passengerId
                        ? {
                              ...p,
                              verification_status: status,
                              ...(typeof confidence === "number" ? { verification_confidence: confidence } : {}),
                          }
                        : p
                );
                return {
                    ...prev,
                    passengers: ups,
                    ...(bookingStatus ? { status: bookingStatus } : {}),
                };
            });
        },
        []
    );

    const analyzeFrames = useCallback(
        async (frames: string[], runId: number) => {
            if (!selectedPassenger) return;
            clearAnalysisTimers();
            setAnalysisStep(0);
            analysisTimersRef.current = [
                setTimeout(() => setAnalysisStep(1), 350),
                setTimeout(() => setAnalysisStep(2), 700),
                setTimeout(() => setAnalysisStep(3), 1050),
            ];

            const activePnr = ticket?.pnr_number || ticket?.pnr || pnr.trim();

            try {
                const passengerId = selectedPassenger.passenger_id;
                const response = await fetch("/api/verification/verify", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ passengerId, pnrNumber: activePnr, liveFrames: frames }),
                });

                if (verificationRunIdRef.current !== runId) return;
                clearAnalysisTimers();

                const data = await response.json();
                if (!response.ok) {
                    setVerifyError(data.error || "Biometric verification failed.");
                    setVerificationStep("DONE");
                    return;
                }

                setAnalysisStep(4);
                setMatchResult({
                    score: data.confidenceScore,
                    status: data.status,
                    thresholds: data.thresholds,
                    framesAnalyzed: data.framesAnalyzed,
                });

                if (data.status === "AUTO_VERIFIED") {
                    setDecisionMode("AUTO");
                    setVerificationStatus("Identity Confirmed");
                    setIsFinalApproved(true);
                } else if (data.status === "MANUAL_REQUIRED") {
                    setDecisionMode("MANUAL");
                    setVerificationStatus("Operator Review Required");
                    setIsFinalApproved(false);
                } else {
                    setDecisionMode("AUTO");
                    setVerificationStatus("Identity Rejected");
                    setIsFinalApproved(true);
                }

                updateTicketLocalState(passengerId, data.status, data.confidenceScore, data.bookingStatus);
                void fetchAnalytics();
            } catch {
                if (verificationRunIdRef.current !== runId) return;
                clearAnalysisTimers();
                setVerifyError("Optical Gateway communication failed.");
            }
            setVerificationStep("DONE");
        },
        [fetchAnalytics, pnr, selectedPassenger, ticket, updateTicketLocalState]
    );

    const captureMultipleFrames = useCallback(
        async (runId: number) => {
            if (!videoRef.current || !canvasRef.current || !selectedPassenger) return;
            const frames: string[] = [];
            const context = canvasRef.current.getContext("2d");
            if (!context) {
                setVerifyError("Unable to initialize capture canvas.");
                setVerificationStep("DONE");
                return;
            }

            const width = videoRef.current.videoWidth || 640;
            const height = videoRef.current.videoHeight || 480;
            canvasRef.current.width = width;
            canvasRef.current.height = height;

            for (let i = 0; i < 5; i++) {
                if (verificationRunIdRef.current !== runId || !videoRef.current) return;
                context.drawImage(videoRef.current, 0, 0, width, height);
                frames.push(canvasRef.current.toDataURL("image/jpeg", 0.75));
                setCapturedFrames([...frames]);
                await new Promise((r) => setTimeout(r, 200));
            }

            if (verificationRunIdRef.current !== runId) return;
            stopVideo();
            setVerificationStep("ANALYZING");
            void analyzeFrames(frames, runId);
        },
        [analyzeFrames, selectedPassenger, stopVideo]
    );

    const trackLiveness = useCallback(
        async (runId: number) => {
            if (verificationRunIdRef.current !== runId) return;
            const video = videoRef.current;
            const fa = faceapiRef.current;
            if (!video || !fa || !streamRef.current) return;

            if (video.readyState >= 2 && video.videoWidth > 0) {
                try {
                    const detectorOptions = new fa.TinyFaceDetectorOptions({ inputSize: 224, scoreThreshold: 0.45 });
                    const detection = await fa.detectSingleFace(video, detectorOptions).withFaceLandmarks();
                    if (verificationRunIdRef.current !== runId) return;

                    if (detection) {
                        setFaceDetected(true);
                        const landmarks = detection.landmarks;
                        const leftEye = landmarks.getLeftEye();
                        const rightEye = landmarks.getRightEye();

                        const avgEAR = (getEAR(leftEye) + getEAR(rightEye)) / 2;
                        if (baselineEarRef.current === null || avgEAR > baselineEarRef.current) {
                            baselineEarRef.current = avgEAR;
                        }
                        const blinkThreshold = Math.max(0.28, (baselineEarRef.current ?? 0.33) * 0.85);
                        if (avgEAR < blinkThreshold && !livenessRef.current.blink) {
                            livenessRef.current.blink = true;
                            setLivenessStatus((prev) => ({ ...prev, blink: true }));
                        }

                        // Use nose tip (index 3) which moves horizontally far more than bridge (index 0)
                        const nose = landmarks.getNose()[3] || landmarks.getNose()[0];
                        const leftX = (leftEye[0].x + leftEye[3].x) / 2;
                        const rightX = (rightEye[0].x + rightEye[3].x) / 2;
                        const denom = rightX - nose.x;
                        if (Math.abs(denom) > 1) {
                            const ratio = (nose.x - leftX) / denom;
                            if ((ratio < 0.78 || ratio > 1.28) && !livenessRef.current.headMove) {
                                livenessRef.current.headMove = true;
                                setLivenessStatus((prev) => ({ ...prev, headMove: true }));
                            }
                        }

                        if (livenessRef.current.blink && livenessRef.current.headMove) {
                            setVerificationStep("CAPTURING");
                            void captureMultipleFrames(runId);
                            return;
                        }
                    } else {
                        setFaceDetected(false);
                    }
                } catch {
                    // Continue polling on transient detection error
                }
            }

            if (
                verificationRunIdRef.current === runId &&
                streamRef.current &&
                !(livenessRef.current.blink && livenessRef.current.headMove)
            ) {
                trackingLoopRef.current = requestAnimationFrame(() => {
                    void trackLiveness(runId);
                });
            }
        },
        [captureMultipleFrames]
    );

    // Attach webcam stream once the <video> element is mounted in LIVENESS step
    useEffect(() => {
        if (!isVerifying || cameraMode !== "WEBCAM" || verificationStep !== "LIVENESS") {
            return;
        }
        if (!modelsLoaded) {
            setVerifyError(modelsError || "Biometric liveness models are still loading. Please wait a moment.");
            setVerificationStep("DONE");
            return;
        }
        if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
            setVerifyError("Webcam API is unavailable in this browser context (requires HTTPS or localhost).");
            setVerificationStep("DONE");
            return;
        }

        const runId = verificationRunIdRef.current;
        let cancelled = false;

        const startWebcam = async () => {
            try {
                const stream = await navigator.mediaDevices.getUserMedia({
                    video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
                });
                if (cancelled || verificationRunIdRef.current !== runId) {
                    stream.getTracks().forEach((t) => t.stop());
                    return;
                }
                streamRef.current = stream;
                const video = videoRef.current;
                if (!video) return;
                video.srcObject = stream;
                await video.play().catch(() => {});
                if (!cancelled && verificationRunIdRef.current === runId) {
                    trackingLoopRef.current = requestAnimationFrame(() => {
                        void trackLiveness(runId);
                    });
                }
            } catch {
                if (!cancelled && verificationRunIdRef.current === runId) {
                    setVerifyError("Cannot access local webcam. Check camera permissions or availability.");
                    setVerificationStep("DONE");
                }
            }
        };

        void startWebcam();

        return () => {
            cancelled = true;
        };
    }, [cameraMode, isVerifying, modelsError, modelsLoaded, trackLiveness, verificationStep]);

    const pollHardwareCapture = useCallback(
        async (runId: number) => {
            try {
                if (hardwareSourceRef.current === "BACKEND_UPLINK") {
                    const res = await fetch(`/api/camera/latest?_t=${Date.now()}`, { cache: "no-store" });
                    if (res.status === 404) {
                        hardwareFailureCountRef.current = 0;
                        setHardwareStatus("CONNECTED");
                        return;
                    }
                    if (!res.ok) {
                        throw new Error(`HTTP ${res.status}`);
                    }
                    hardwareFailureCountRef.current = 0;
                    setHardwareStatus("CONNECTED");

                    const data = await res.json();
                    const latestTimestamp = typeof data.timestamp === "number" ? data.timestamp : 0;
                    const currentWaitStamp = hardwareWaitTimestampRef.current;

                    if (
                        latestTimestamp &&
                        currentWaitStamp !== null &&
                        latestTimestamp > currentWaitStamp &&
                        !data.stale &&
                        data.imageUrl
                    ) {
                        stopHardwarePolling();
                        const imgRes = await fetch(data.imageUrl, { cache: "no-store" });
                        if (!imgRes.ok) {
                            throw new Error(`Image fetch HTTP ${imgRes.status}`);
                        }
                        const blob = await imgRes.blob();
                        const reader = new FileReader();
                        reader.onloadend = () => {
                            if (verificationRunIdRef.current !== runId) return;
                            const frameData = reader.result as string;
                            setCapturedFrames([frameData]);
                            setVerificationStep("ANALYZING");
                            void analyzeFrames([frameData], runId);
                        };
                        reader.readAsDataURL(blob);
                    }
                    return;
                }

                const ip = esp32IpRef.current.trim();
                if (!ip) return;
                const controller = new AbortController();
                const timer = setTimeout(() => controller.abort(), 3000);
                const res = await fetch(`http://${ip}:80/status?_t=${Date.now()}`, {
                    cache: "no-store",
                    signal: controller.signal,
                });
                clearTimeout(timer);

                if (!res.ok) {
                    throw new Error(`HTTP ${res.status}`);
                }

                const wasDisconnected = hardwareFailureCountRef.current >= 2;
                hardwareFailureCountRef.current = 0;
                setHardwareStatus("CONNECTED");
                if (wasDisconnected) {
                    setHardwareStreamError(false);
                    setHardwareStreamKey(Date.now());
                }

                const data = await res.json();
                setHardwareSensorError(data.camera_ready === false);

                const latestTimestamp = typeof data.last_capture === "number" ? data.last_capture : 0;
                const currentWaitStamp = hardwareWaitTimestampRef.current;
                const currentUptime = typeof data.uptime_ms === "number" ? data.uptime_ms : null;
                const deviceRebooted =
                    currentUptime !== null &&
                    hardwarePrevUptimeRef.current !== null &&
                    currentUptime < hardwarePrevUptimeRef.current;
                if (currentUptime !== null) {
                    hardwarePrevUptimeRef.current = currentUptime;
                }

                const hasFreshCapture =
                    latestTimestamp > 0 &&
                    currentWaitStamp !== null &&
                    (latestTimestamp > currentWaitStamp || deviceRebooted);

                if (hasFreshCapture) {
                    stopHardwarePolling();
                    const imgRes = await fetch(`http://${ip}:80/latest?_t=${Date.now()}`, { cache: "no-store" });
                    if (!imgRes.ok) {
                        throw new Error(`Latest image HTTP ${imgRes.status}`);
                    }
                    const blob = await imgRes.blob();
                    const reader = new FileReader();
                    reader.onloadend = () => {
                        if (verificationRunIdRef.current !== runId) return;
                        const frameData = reader.result as string;
                        setCapturedFrames([frameData]);
                        setVerificationStep("ANALYZING");
                        void analyzeFrames([frameData], runId);
                    };
                    reader.readAsDataURL(blob);
                }
            } catch {
                hardwareFailureCountRef.current += 1;
                if (hardwareFailureCountRef.current >= 2) {
                    setHardwareStatus("DISCONNECTED");
                }
            }
        },
        [analyzeFrames, stopHardwarePolling]
    );

    const startVerificationProcess = async () => {
        verificationRunIdRef.current += 1;
        const runId = verificationRunIdRef.current;
        setVerifyError("");
        setMatchResult(null);
        setLivenessStatus({ blink: false, headMove: false });
        livenessRef.current = { blink: false, headMove: false };
        baselineEarRef.current = null;
        setCapturedFrames([]);
        hardwareFailureCountRef.current = 0;
        hardwarePrevUptimeRef.current = null;
        setHardwareStreamError(false);
        setHardwareSensorError(false);

        if (cameraMode === "HARDWARE") {
            if (hardwareSourceRef.current === "BACKEND_UPLINK") {
                setHardwareStatus("CONNECTING");
                setVerificationStep("CAPTURING");
                let initialStamp = 0;
                try {
                    const res = await fetch(`/api/camera/latest?_t=${Date.now()}`, { cache: "no-store" });
                    if (res.ok) {
                        const data = await res.json();
                        initialStamp = typeof data.timestamp === "number" ? data.timestamp : 0;
                        setHardwareStatus("CONNECTED");
                    } else if (res.status === 404) {
                        setHardwareStatus("CONNECTED");
                    }
                } catch {
                    setHardwareStatus("DISCONNECTED");
                }

                hardwareWaitTimestampRef.current = initialStamp;
                pollingIntervalRef.current = setInterval(() => {
                    void pollHardwareCapture(runId);
                }, 1500);
                return;
            }

            const ip = (esp32IpRef.current || esp32Ip).trim();
            if (!ip) {
                setVerifyError("Please enter the ESP32-CAM IPv4 address or switch to Backend Uplink mode.");
                setVerificationStep("DONE");
                return;
            }
            setHardwareStreamKey(Date.now());
            setHardwareStatus("CONNECTING");
            setVerificationStep("CAPTURING");
            let initialStamp = 0;
            try {
                const controller = new AbortController();
                const timer = setTimeout(() => controller.abort(), 3000);
                const res = await fetch(`http://${ip}:80/status?_t=${Date.now()}`, {
                    cache: "no-store",
                    signal: controller.signal,
                });
                clearTimeout(timer);
                if (res.ok) {
                    const data = await res.json();
                    initialStamp = typeof data.last_capture === "number" ? data.last_capture : 0;
                    if (typeof data.uptime_ms === "number") {
                        hardwarePrevUptimeRef.current = data.uptime_ms;
                    }
                    setHardwareSensorError(data.camera_ready === false);
                    setHardwareStatus("CONNECTED");
                }
            } catch {
                setHardwareStatus("DISCONNECTED");
            }

            hardwareWaitTimestampRef.current = initialStamp;
            pollingIntervalRef.current = setInterval(() => {
                void pollHardwareCapture(runId);
            }, 1500);
            return;
        }

        setVerificationStep("LIVENESS");
    };

    const handleManualDecision = async (decision: "ACCEPT" | "REJECT") => {
        if (!selectedPassenger) return;
        const activePnr = ticket?.pnr_number || ticket?.pnr || pnr.trim();
        setIsSubmittingManual(true);
        setVerifyError("");

        try {
            const response = await fetch("/api/verification/manual", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    passengerId: selectedPassenger.passenger_id,
                    pnrNumber: activePnr,
                    action: decision,
                    notes: manualNotes.trim() || undefined,
                }),
            });
            const data = await response.json();
            if (response.ok) {
                setIsFinalApproved(true);
                setMatchResult((prev) =>
                    prev
                        ? { ...prev, status: data.status }
                        : {
                              score:
                                  typeof selectedPassenger.verification_confidence === "number"
                                      ? selectedPassenger.verification_confidence
                                      : 0,
                              status: data.status,
                          }
                );
                setVerificationStatus(
                    decision === "ACCEPT" ? "Identity Authorized by Operator" : "Identity Denied by Operator"
                );
                updateTicketLocalState(
                    selectedPassenger.passenger_id,
                    data.status,
                    undefined,
                    data.bookingStatus
                );
                void fetchAnalytics();
            } else {
                setVerifyError(data.error || "Manual override failed.");
            }
        } catch {
            setVerifyError("Communication failure during manual override.");
        } finally {
            setIsSubmittingManual(false);
        }
    };

    const retryVerification = () => {
        clearAnalysisTimers();
        stopVideo();
        stopHardwarePolling();
        setVerifyError("");
        setMatchResult(null);
        setVerificationStatus(null);
        setDecisionMode(null);
        setIsFinalApproved(false);
        setLivenessStatus({ blink: false, headMove: false });
        livenessRef.current = { blink: false, headMove: false };
        baselineEarRef.current = null;
        setCapturedFrames([]);
        setVerificationStep("IDLE");
    };

    const classOptions = Array.from(new Set(coachPassengers.map((p) => p.class_type || "SL")));
    const filteredCoachPassengers =
        selectedClassFilter === "ALL"
            ? coachPassengers
            : coachPassengers.filter((p) => (p.class_type || "SL") === selectedClassFilter);

    const resolvedTrainName = ticket?.train_name || ticket?.trainName || "Scheduled Train";
    const resolvedTrainNumber = ticket?.train_number || ticket?.trainNumber || "N/A";
    const resolvedPnr = ticket?.pnr_number || ticket?.pnr || pnr;
    const bookingBadge = ticket ? getBookingStatusBadge(ticket.status) : null;
    const resultBadge = matchResult ? getVerificationStatusBadge(matchResult.status) : null;

    return (
        <div className="flex flex-col min-h-screen bg-[#F5F5F7] font-sans text-gray-900">
            {/* Command Center Sub-Header (non-sticky so it never overlaps global Navbar) */}
            <header className="bg-white/80 backdrop-blur-md border-b border-gray-200/70 px-6 py-4 flex flex-wrap justify-between items-center gap-4 shadow-sm">
                <div className="flex items-center gap-3">
                    <div className="bg-gradient-to-tr from-blue-600 to-blue-400 p-2 rounded-xl shadow-[0_4px_12px_rgba(37,99,235,0.3)]">
                        <Shield className="text-white" size={24} />
                    </div>
                    <div>
                        <h1 className="text-xl font-bold tracking-tight leading-none">TTR Command Center</h1>
                        <p className="text-[10px] font-semibold text-gray-500 uppercase tracking-widest mt-1">
                            Ticket Examiner Verification &amp; Liveness Node
                        </p>
                    </div>
                </div>
                <div className="flex items-center gap-3">
                    <Link
                        href="/dashboard/ttr/analytics"
                        className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-gray-100 hover:bg-gray-200 text-gray-700 text-[11px] font-bold uppercase tracking-wider transition"
                    >
                        <BarChart3 size={14} /> Analytics
                    </Link>
                    {!modelsLoaded ? (
                        <div className="bg-blue-50 text-blue-600 border border-blue-100 flex items-center gap-2 px-3 py-1.5 rounded-full text-[11px] font-bold uppercase tracking-widest">
                            <Loader2 size={14} className="animate-spin" /> {modelsError ? "Models Error" : "Models Booting..."}
                        </div>
                    ) : (
                        <div className="bg-emerald-50 text-emerald-600 border border-emerald-100 flex items-center gap-2 px-3 py-1.5 rounded-full text-[11px] font-bold uppercase tracking-widest">
                            <CheckCircle size={14} /> Liveness Ready
                        </div>
                    )}
                </div>
            </header>

            <main className="flex-1 max-w-[1600px] w-full mx-auto p-6 md:p-8 grid grid-cols-1 lg:grid-cols-[1fr_360px] gap-8">
                <div className="flex flex-col gap-8">
                    {/* Visible Error Banner */}
                    <AnimatePresence>
                        {error && (
                            <motion.div
                                initial={{ opacity: 0, y: -8 }}
                                animate={{ opacity: 1, y: 0 }}
                                exit={{ opacity: 0, y: -8 }}
                                className="flex items-center justify-between gap-3 bg-rose-50 border border-rose-200 text-rose-700 px-5 py-3.5 rounded-2xl text-sm font-semibold shadow-sm"
                            >
                                <div className="flex items-center gap-2.5">
                                    <AlertCircle size={18} className="shrink-0" />
                                    <span>{error}</span>
                                </div>
                                <button
                                    type="button"
                                    onClick={() => setError("")}
                                    className="p-1 rounded-lg hover:bg-rose-100 transition"
                                    aria-label="Dismiss error"
                                >
                                    <X size={16} />
                                </button>
                            </motion.div>
                        )}
                    </AnimatePresence>

                    {/* Stats HUD */}
                    {stats && (
                        <motion.div
                            initial={{ opacity: 0, y: 10 }}
                            animate={{ opacity: 1, y: 0 }}
                            className="grid grid-cols-2 lg:grid-cols-4 gap-4"
                        >
                            <div className="glass-card-light p-5 flex flex-col justify-center items-center">
                                <span className="text-[11px] uppercase font-bold text-gray-400 tracking-widest mb-1">
                                    Total Passengers
                                </span>
                                <span className="text-3xl font-extrabold text-blue-600 tracking-tight leading-none">
                                    {stats.totalGenerated}
                                </span>
                            </div>
                            <div className="glass-card-light p-5 flex flex-col justify-center items-center border-[1.5px] border-emerald-100/50">
                                <span className="text-[11px] uppercase font-bold text-emerald-500 tracking-widest mb-1">
                                    Verified
                                </span>
                                <span className="text-3xl font-extrabold text-emerald-600 tracking-tight leading-none">
                                    {stats.verified}
                                </span>
                            </div>
                            <div className="glass-card-light p-5 flex flex-col justify-center items-center border-[1.5px] border-rose-100/50">
                                <span className="text-[11px] uppercase font-bold text-rose-500 tracking-widest mb-1">
                                    Rejected
                                </span>
                                <span className="text-3xl font-extrabold text-rose-600 tracking-tight leading-none">
                                    {stats.rejected}
                                </span>
                            </div>
                            <div className="glass-card-light p-5 flex flex-col justify-center items-center border-[1.5px] border-amber-100/50">
                                <span className="text-[11px] uppercase font-bold text-amber-500 tracking-widest mb-1">
                                    Pending / Review
                                </span>
                                <span className="text-3xl font-extrabold text-amber-600 tracking-tight leading-none">
                                    {stats.pending}
                                </span>
                            </div>
                        </motion.div>
                    )}

                    {/* PNR Search + QR Scanner Bar */}
                    <motion.div
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        transition={{ delay: 0.05 }}
                        className="glass-card-light p-2 pl-4 flex flex-col sm:flex-row items-stretch sm:items-center gap-2 shadow-sm"
                    >
                        <form onSubmit={handleSearch} className="flex-1 flex items-center gap-2">
                            <Search className="text-gray-400 shrink-0" size={20} />
                            <input
                                type="text"
                                className="w-full bg-transparent border-none focus:ring-0 focus:outline-none text-gray-900 font-medium placeholder:text-gray-400 py-2"
                                placeholder="Enter 10-digit PNR..."
                                value={pnr}
                                onChange={(e) => setPnr(e.target.value)}
                            />
                            <button
                                type="submit"
                                disabled={isSearching}
                                className="apple-btn-secondary py-2 px-5 rounded-xl text-[13px] bg-gray-100 inline-flex items-center gap-2 whitespace-nowrap disabled:opacity-60"
                            >
                                {isSearching ? <Loader2 size={14} className="animate-spin" /> : null}
                                Search Manifest
                            </button>
                        </form>
                        <button
                            type="button"
                            onClick={() => {
                                qrHandledRef.current = false;
                                setQrError("");
                                setQrInput("");
                                setIsScanningQR(true);
                            }}
                            className="inline-flex items-center justify-center gap-2 bg-gray-900 hover:bg-gray-800 text-white py-2.5 px-5 rounded-xl text-[13px] font-semibold transition active:scale-95 whitespace-nowrap"
                        >
                            <QrCode size={16} /> Scan QR
                        </button>
                    </motion.div>

                    {!ticket ? (
                        <div className="flex flex-col gap-6">
                            {/* Real Coach & Passenger Roster from MongoDB */}
                            <motion.div
                                initial={{ opacity: 0, scale: 0.99 }}
                                animate={{ opacity: 1, scale: 1 }}
                                className="glass-card-light p-6 md:p-8"
                            >
                                <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center mb-6 border-b border-gray-100 pb-5 gap-4">
                                    <div>
                                        <h2 className="text-xl font-bold text-gray-900 flex items-center gap-2">
                                            <Train size={22} className="text-blue-500" /> Live Coach &amp; Passenger Roster
                                        </h2>
                                        <p className="text-[13px] font-medium text-gray-500 mt-1">
                                            Booked seats from MongoDB ({filteredCoachPassengers.length} passenger
                                            {filteredCoachPassengers.length === 1 ? "" : "s"}). Click any passenger to open their PNR manifest.
                                        </p>
                                    </div>
                                    <div className="flex flex-wrap items-center gap-3">
                                        {classOptions.length > 0 && (
                                            <select
                                                value={selectedClassFilter}
                                                onChange={(e) => setSelectedClassFilter(e.target.value)}
                                                aria-label="Filter by coach class"
                                                className="bg-gray-50 border border-gray-200 rounded-xl px-3 py-1.5 text-xs font-bold text-gray-700 focus:outline-none focus:border-blue-500"
                                            >
                                                <option value="ALL">All Classes</option>
                                                {classOptions.map((cls) => (
                                                    <option key={cls} value={cls}>
                                                        Class {cls}
                                                    </option>
                                                ))}
                                            </select>
                                        )}
                                        <div className="flex gap-3 text-[11px] font-bold uppercase tracking-wider">
                                            <span className="flex items-center gap-1 text-gray-500">
                                                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500"></span> Verified
                                            </span>
                                            <span className="flex items-center gap-1 text-gray-500">
                                                <span className="w-2.5 h-2.5 rounded-full bg-blue-500"></span> Review
                                            </span>
                                            <span className="flex items-center gap-1 text-gray-500">
                                                <span className="w-2.5 h-2.5 rounded-full bg-amber-500"></span> Pending
                                            </span>
                                            <span className="flex items-center gap-1 text-gray-500">
                                                <span className="w-2.5 h-2.5 rounded-full bg-rose-500"></span> Rejected
                                            </span>
                                        </div>
                                    </div>
                                </div>

                                {filteredCoachPassengers.length === 0 ? (
                                    <div className="text-center py-10 bg-gray-50/70 rounded-2xl border border-dashed border-gray-200">
                                        <Users size={32} className="mx-auto text-gray-300 mb-3" />
                                        <p className="text-sm font-bold text-gray-700">No booked passengers found</p>
                                        <p className="text-xs text-gray-500 mt-1">
                                            Booked seats and live verification states will appear here once passengers create bookings.
                                        </p>
                                    </div>
                                ) : (
                                    <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-3">
                                        {filteredCoachPassengers.map((cp) => {
                                            const badge = getVerificationStatusBadge(cp.verification_status);
                                            return (
                                                <button
                                                    key={cp.passenger_id}
                                                    type="button"
                                                    onClick={() => void fetchBookingByPnr(cp.pnr_number)}
                                                    className={`relative text-left p-3.5 rounded-2xl border ${SEAT_CARD_CLASSES[badge.tone]} shadow-sm hover:shadow-md hover:scale-[1.02] transition-all`}
                                                >
                                                    <span
                                                        className={`absolute top-2.5 right-2.5 w-2.5 h-2.5 rounded-full ${SEAT_DOT_CLASSES[badge.tone]} border border-white`}
                                                    />
                                                    <div className="text-xs font-extrabold uppercase tracking-wider">
                                                        {cp.class_type} • {cp.seat_number}
                                                    </div>
                                                    <div className="text-sm font-bold truncate mt-1">{cp.passenger_name}</div>
                                                    <div className="text-[11px] font-mono opacity-80 mt-0.5 truncate">
                                                        PNR {cp.pnr_number}
                                                    </div>
                                                    <div className="text-[10px] font-bold uppercase tracking-wider mt-1.5 opacity-90">
                                                        {badge.label}
                                                    </div>
                                                </button>
                                            );
                                        })}
                                    </div>
                                )}
                            </motion.div>

                            {/* Active Bookings Queue from MongoDB */}
                            <motion.div
                                initial={{ opacity: 0, y: 8 }}
                                animate={{ opacity: 1, y: 0 }}
                                className="glass-card-light p-6 md:p-8"
                            >
                                <div className="flex items-center justify-between mb-5 border-b border-gray-100 pb-4">
                                    <div>
                                        <h3 className="text-lg font-bold text-gray-900">Active Bookings Queue</h3>
                                        <p className="text-xs text-gray-500 mt-0.5">
                                            Recent bookings ready for TTR manifest inspection
                                        </p>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => void fetchAnalytics()}
                                        className="text-xs font-bold text-blue-600 hover:underline inline-flex items-center gap-1"
                                    >
                                        <RefreshCw size={13} /> Refresh
                                    </button>
                                </div>

                                {activeBookings.length === 0 ? (
                                    <p className="text-xs text-gray-500 text-center py-6">
                                        No bookings recorded yet. Search a PNR or create a passenger booking first.
                                    </p>
                                ) : (
                                    <div className="divide-y divide-gray-100">
                                        {activeBookings.map((b) => {
                                            const bBadge = getBookingStatusBadge(b.status);
                                            return (
                                                <div
                                                    key={b.booking_id}
                                                    className="py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                                                >
                                                    <div>
                                                        <div className="flex items-center gap-2.5 flex-wrap">
                                                            <span className="font-mono font-bold text-sm text-gray-900">
                                                                {b.pnr_number}
                                                            </span>
                                                            <span
                                                                className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full ${BADGE_CLASSES[bBadge.tone]}`}
                                                            >
                                                                {bBadge.label}
                                                            </span>
                                                        </div>
                                                        <p className="text-xs text-gray-500 font-medium mt-1">
                                                            {b.train_name} ({b.train_number}) • {b.from_station} &rarr;{" "}
                                                            {b.to_station} • {b.journey_date} • {b.class_type || "SL"} (
                                                            {b.passenger_count ?? 1} pax)
                                                        </p>
                                                    </div>
                                                    <button
                                                        type="button"
                                                        onClick={() => void fetchBookingByPnr(b.pnr_number)}
                                                        className="apple-btn-secondary py-2 px-4 text-xs whitespace-nowrap"
                                                    >
                                                        Inspect Manifest
                                                    </button>
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                            </motion.div>
                        </div>
                    ) : (
                        /* Passenger Manifest View */
                        <motion.div
                            initial={{ opacity: 0, x: 20 }}
                            animate={{ opacity: 1, x: 0 }}
                            className="glass-card-light p-6 md:p-8"
                        >
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-6 pb-6 border-b border-gray-100">
                                <div className="flex items-center gap-4">
                                    <button
                                        type="button"
                                        className="p-2 bg-gray-100 text-gray-500 rounded-full hover:bg-gray-200 transition active:scale-95"
                                        onClick={() => {
                                            setTicket(null);
                                            setPnr("");
                                            setError("");
                                        }}
                                        aria-label="Back to overview"
                                    >
                                        <ArrowLeft size={16} />
                                    </button>
                                    <div>
                                        <h2 className="text-xl font-bold text-gray-900 tracking-tight">
                                            PNR {resolvedPnr}
                                        </h2>
                                        <p className="text-[12px] font-bold text-gray-500 uppercase tracking-wider mt-0.5">
                                            {resolvedTrainName} / Train N° {resolvedTrainNumber}
                                        </p>
                                        <p className="text-xs text-gray-500 mt-1">
                                            {ticket.from_station} &rarr; {ticket.to_station} • {ticket.journey_date} •{" "}
                                            Class {ticket.class_type || "SL"} ({ticket.quota_type || "GENERAL"})
                                        </p>
                                    </div>
                                </div>
                                {bookingBadge && (
                                    <div
                                        className={`text-xs font-bold px-3.5 py-1.5 rounded-full self-start sm:self-center ${BADGE_CLASSES[bookingBadge.tone]}`}
                                    >
                                        Booking: {bookingBadge.label}
                                    </div>
                                )}
                            </div>

                            <div className="flex flex-col gap-4">
                                {ticket.passengers.map((p, i) => {
                                    const pBadge = getVerificationStatusBadge(p.verification_status);
                                    const isManualRequired = p.verification_status === "MANUAL_REQUIRED";
                                    return (
                                        <div
                                            key={p.passenger_id || i}
                                            className="flex flex-col sm:flex-row items-start sm:items-center justify-between bg-white p-5 rounded-2xl border border-gray-200 shadow-sm hover:shadow-md transition gap-4"
                                        >
                                            <div className="flex items-center gap-4">
                                                <div className="w-12 h-12 bg-blue-50 rounded-full overflow-hidden flex items-center justify-center font-bold text-[18px] text-blue-600 border border-blue-100 shrink-0">
                                                    {p.photo_url ? (
                                                        <img
                                                            src={p.photo_url}
                                                            alt={p.passenger_name}
                                                            className="w-full h-full object-cover"
                                                        />
                                                    ) : (
                                                        p.passenger_name.charAt(0)
                                                    )}
                                                </div>
                                                <div>
                                                    <h4 className="font-bold text-gray-900 text-[16px] leading-tight">
                                                        {p.passenger_name}
                                                    </h4>
                                                    <p className="text-[11px] font-bold text-gray-400 uppercase tracking-widest mt-1">
                                                        Age: {p.age} • {p.gender || "N/A"} • Seat:{" "}
                                                        {ticket.class_type || "SL"}/{p.seat_number}
                                                    </p>
                                                </div>
                                            </div>
                                            <div className="flex flex-wrap items-center gap-4 w-full sm:w-auto mt-2 sm:mt-0 justify-between sm:justify-end">
                                                <div className="text-left sm:text-right">
                                                    <div className="text-[10px] text-gray-400 font-bold uppercase tracking-widest mb-1">
                                                        Verification Status
                                                    </div>
                                                    <div
                                                        className={`text-[12px] font-bold px-3 py-1 rounded-full inline-flex items-center gap-1.5 ${BADGE_CLASSES[pBadge.tone]}`}
                                                    >
                                                        {pBadge.label}
                                                        {typeof p.verification_confidence === "number" && (
                                                            <span className="opacity-80">
                                                                ({p.verification_confidence.toFixed(1)}%)
                                                            </span>
                                                        )}
                                                    </div>
                                                </div>
                                                <div className="flex items-center gap-2">
                                                    {isManualRequired && (
                                                        <button
                                                            type="button"
                                                            className="px-4 py-2.5 rounded-xl text-[12px] font-bold bg-blue-50 text-blue-700 border border-blue-200 hover:bg-blue-100 transition"
                                                            onClick={() => selectPassenger(p, true)}
                                                        >
                                                            Review
                                                        </button>
                                                    )}
                                                    <button
                                                        type="button"
                                                        className="apple-btn-primary px-6 py-2.5 text-[12px]"
                                                        onClick={() => selectPassenger(p, false)}
                                                    >
                                                        {p.verification_status && p.verification_status !== "Pending"
                                                            ? "Re-Verify"
                                                            : "Verify"}
                                                    </button>
                                                </div>
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        </motion.div>
                    )}
                </div>

                {/* Right Side Monitoring Feed */}
                <motion.aside
                    initial={{ opacity: 0, x: 20 }}
                    animate={{ opacity: 1, x: 0 }}
                    className="glass-card-light h-fit overflow-hidden"
                >
                    <div className="bg-gray-50 flex items-center justify-between p-5 border-b border-gray-100">
                        <span className="flex items-center gap-2 text-[13px] font-bold uppercase tracking-widest text-gray-600">
                            <span className="w-2 h-2 rounded-full bg-blue-500"></span> Monitoring
                        </span>
                        <button
                            type="button"
                            className="p-1.5 bg-white border border-gray-200 rounded-lg shadow-sm hover:bg-gray-50 active:scale-95 transition"
                            onClick={() => void fetchAnalytics()}
                            aria-label="Refresh monitoring logs"
                        >
                            <RefreshCw size={14} className="text-gray-500" />
                        </button>
                    </div>
                    <div className="p-5 flex flex-col gap-3 max-h-[700px] overflow-y-auto">
                        {logs.length === 0 ? (
                            <p className="text-xs text-gray-400 text-center py-8 italic">
                                No verification events recorded yet.
                            </p>
                        ) : (
                            logs.map((log) => {
                                const badge = getVerificationStatusBadge(log.status);
                                const borderStyle =
                                    badge.tone === "emerald"
                                        ? "border-emerald-100"
                                        : badge.tone === "rose"
                                          ? "border-rose-200 border-l-4 border-l-rose-500"
                                          : badge.tone === "blue"
                                            ? "border-blue-200 border-l-4 border-l-blue-500"
                                            : "border-amber-100";
                                return (
                                    <div key={log.id} className={`bg-white p-4 rounded-xl border shadow-sm ${borderStyle}`}>
                                        <div className="flex justify-between items-center gap-2 mb-1">
                                            <span className="font-bold text-[14px] text-gray-900 truncate">
                                                {log.passengerName}
                                            </span>
                                            <span className="text-[10px] font-mono font-bold text-gray-400 shrink-0">
                                                {log.pnr}
                                            </span>
                                        </div>
                                        <div className="flex items-center justify-between gap-2 mb-1.5">
                                            <span
                                                className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${BADGE_CLASSES[badge.tone]}`}
                                            >
                                                {badge.label}
                                            </span>
                                            {log.timestamp && (
                                                <span className="text-[10px] text-gray-400">
                                                    {new Date(log.timestamp).toLocaleTimeString()}
                                                </span>
                                            )}
                                        </div>
                                        <div className="text-[12px] font-medium text-gray-500 leading-relaxed">
                                            {log.log}
                                        </div>
                                    </div>
                                );
                            })
                        )}
                    </div>
                </motion.aside>
            </main>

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
                                aria-label="Close QR scanner"
                            >
                                <X size={18} />
                            </button>

                            <h4 className="text-lg font-bold text-gray-900 mb-1 flex items-center gap-2">
                                <QrCode size={20} className="text-blue-600" /> Scan Passenger Ticket QR
                            </h4>
                            <p className="text-xs text-gray-500 mb-4">
                                Point your camera at the e-ticket QR code or paste a QR JSON payload / PNR below.
                            </p>

                            <div className="rounded-2xl overflow-hidden border border-gray-200 bg-black aspect-square mb-4">
                                <BarcodeScannerComponent
                                    width="100%"
                                    height="100%"
                                    onUpdate={(_err, result) => {
                                        if (result) {
                                            handleQrScanPayload(result.getText());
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
                                    handleQrScanPayload(qrInput);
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
                                    Resolve
                                </button>
                            </form>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>

            {/* Biometric Verification Modal */}
            <AnimatePresence>
                {isVerifying && selectedPassenger && (
                    <motion.div
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        exit={{ opacity: 0 }}
                        className="fixed inset-0 z-[100] flex items-center justify-center bg-gray-900/40 backdrop-blur-md p-4 font-sans"
                    >
                        <motion.div
                            initial={{ opacity: 0, scale: 0.95, y: 20 }}
                            animate={{ opacity: 1, scale: 1, y: 0 }}
                            exit={{ opacity: 0, scale: 0.95, y: 20 }}
                            className="w-full max-w-[850px] max-h-[calc(100vh-2rem)] bg-white rounded-[32px] border border-gray-100 shadow-[0_24px_50px_rgba(0,0,0,0.1)] relative overflow-y-auto"
                        >
                            <div className="bg-gray-50 border-b border-gray-200 p-6 flex justify-between items-center">
                                <div>
                                    <h3 className="font-bold text-[18px] text-gray-900 flex items-center gap-2">
                                        <ScanFace className="text-blue-500" /> Verification Protocol
                                    </h3>
                                    <p className="text-[11px] font-bold text-gray-400 uppercase tracking-widest mt-1">
                                        Evaluating authorization for {selectedPassenger.passenger_name} (Seat{" "}
                                        {selectedPassenger.seat_number})
                                    </p>
                                </div>
                                <button
                                    type="button"
                                    className="p-2 bg-white border border-gray-200 rounded-full hover:bg-gray-100 shadow-sm transition active:scale-95"
                                    onClick={resetVerificationState}
                                    aria-label="Close verification modal"
                                >
                                    <X size={18} className="text-gray-600" />
                                </button>
                            </div>

                            <div className="p-8">
                                {verificationStep === "IDLE" && (
                                    <div className="flex flex-col items-center justify-center py-8">
                                        <div className="w-20 h-20 bg-blue-50 rounded-full border border-blue-100 text-blue-500 flex items-center justify-center mb-6 shadow-inner">
                                            <Video size={36} />
                                        </div>
                                        <h3 className="text-2xl font-bold mb-2 text-gray-900">Start Biometric Scan</h3>
                                        <p className="text-gray-500 text-center font-medium mb-8 max-w-md text-[14px]">
                                            Select your optical capture source. Browser webcam mode runs live blink and
                                            head-movement liveness checks before InsightFace embedding verification.
                                        </p>

                                        <div className="flex flex-col items-center gap-5 w-full">
                                            <div className="flex gap-4">
                                                <button
                                                    type="button"
                                                    className={`apple-btn-secondary bg-gray-50 flex items-center gap-2 ${
                                                        cameraMode === "WEBCAM"
                                                            ? "border border-blue-500 bg-blue-50 text-blue-600"
                                                            : ""
                                                    }`}
                                                    onClick={() => setCameraMode("WEBCAM")}
                                                >
                                                    <Scan size={18} /> Internal Camera
                                                </button>
                                                <button
                                                    type="button"
                                                    className={`apple-btn-secondary bg-gray-50 flex items-center gap-2 ${
                                                        cameraMode === "HARDWARE"
                                                            ? "border border-emerald-500 bg-emerald-50 text-emerald-600"
                                                            : ""
                                                    }`}
                                                    onClick={() => setCameraMode("HARDWARE")}
                                                >
                                                    <Activity size={18} /> Edge Hardware IP
                                                </button>
                                            </div>

                                            {cameraMode === "HARDWARE" && (
                                                <div className="w-full max-w-md flex flex-col gap-3">
                                                    <div className="flex gap-2 justify-center">
                                                        <button
                                                            type="button"
                                                            onClick={() => setHardwareSource("DIRECT_IP")}
                                                            className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition ${
                                                                hardwareSource === "DIRECT_IP"
                                                                    ? "bg-emerald-50 border-emerald-400 text-emerald-700"
                                                                    : "bg-white border-gray-200 text-gray-500"
                                                            }`}
                                                        >
                                                            Direct ESP32-CAM IP
                                                        </button>
                                                        <button
                                                            type="button"
                                                            onClick={() => setHardwareSource("BACKEND_UPLINK")}
                                                            className={`px-3 py-1.5 rounded-lg text-xs font-bold border transition ${
                                                                hardwareSource === "BACKEND_UPLINK"
                                                                    ? "bg-emerald-50 border-emerald-400 text-emerald-700"
                                                                    : "bg-white border-gray-200 text-gray-500"
                                                            }`}
                                                        >
                                                            Backend Uplink (/api/camera/latest)
                                                        </button>
                                                    </div>
                                                    {hardwareSource === "DIRECT_IP" ? (
                                                        <input
                                                            type="text"
                                                            placeholder="Enter ESP32-CAM IPv4 Address (e.g. 192.168.1.10)"
                                                            className="w-full px-4 py-3 border border-emerald-200 rounded-xl text-center text-sm font-bold tracking-widest text-emerald-700 bg-emerald-50 focus:ring-2 focus:ring-emerald-500 outline-none shadow-sm transition-all placeholder:text-emerald-400"
                                                            value={esp32Ip}
                                                            onChange={(e) => setEsp32Ip(e.target.value)}
                                                        />
                                                    ) : (
                                                        <p className="text-xs text-center text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-2.5 font-medium">
                                                            Press the physical button on the ESP32-CAM to push a frame to{" "}
                                                            <code className="font-mono font-bold">/api/camera/upload</code>.
                                                        </p>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                        <button
                                            type="button"
                                            className="apple-btn-primary mt-10 px-12 py-3.5 disabled:opacity-60"
                                            disabled={cameraMode === "WEBCAM" && !modelsLoaded}
                                            onClick={() => void startVerificationProcess()}
                                        >
                                            {cameraMode === "WEBCAM" && !modelsLoaded
                                                ? "Waiting for Liveness Models..."
                                                : "Initialize Protocol"}
                                        </button>
                                    </div>
                                )}

                                {(verificationStep === "LIVENESS" || verificationStep === "CAPTURING") && (
                                    <div className="flex flex-col md:flex-row gap-8 py-4 px-2">
                                        <div className="relative w-full md:w-2/3 aspect-[4/3] rounded-[24px] overflow-hidden bg-gray-100 border-2 border-dashed border-gray-300 shadow-inner">
                                            {cameraMode === "WEBCAM" ? (
                                                <video
                                                    ref={videoRef}
                                                    autoPlay
                                                    playsInline
                                                    muted
                                                    className="w-full h-full object-cover"
                                                />
                                            ) : hardwareSource === "DIRECT_IP" && esp32Ip && !hardwareStreamError ? (
                                                <img
                                                    src={`http://${esp32Ip}:81/stream?t=${hardwareStreamKey}`}
                                                    className="w-full h-full object-cover"
                                                    alt="Live Hardware Stream"
                                                    onLoad={() => setHardwareStreamError(false)}
                                                    onError={() => setHardwareStreamError(true)}
                                                />
                                            ) : (
                                                <div className="w-full h-full flex flex-col justify-center items-center font-mono px-4 text-center gap-3">
                                                    <Loader2
                                                        className={`animate-spin ${
                                                            hardwareStatus === "DISCONNECTED"
                                                                ? "text-rose-500"
                                                                : "text-emerald-500"
                                                        }`}
                                                        size={32}
                                                    />
                                                    <span className="text-[12px] font-bold text-gray-700 bg-white px-4 py-2 rounded-lg border border-gray-200">
                                                        {hardwareSource === "BACKEND_UPLINK"
                                                            ? hardwareStatus === "DISCONNECTED"
                                                                ? "BACKEND CONNECTION LOST — RETRYING..."
                                                                : "LISTENING FOR ESP32-CAM UPLINK..."
                                                            : hardwareStatus === "DISCONNECTED" || hardwareStreamError
                                                              ? "CAMERA STREAM DISCONNECTED — RECONNECTING..."
                                                              : "WAITING FOR HARDWARE FEED..."}
                                                    </span>
                                                    {hardwareSource === "DIRECT_IP" && esp32Ip && (
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                setHardwareStreamError(false);
                                                                setHardwareStreamKey(Date.now());
                                                            }}
                                                            className="px-3 py-1.5 rounded-lg bg-white border border-gray-300 text-[11px] font-bold text-gray-700 hover:bg-gray-50"
                                                        >
                                                            Reconnect Stream
                                                        </button>
                                                    )}
                                                </div>
                                            )}
                                            <div className="absolute top-3 left-3 px-3 py-1 rounded-full bg-white/90 text-[11px] font-bold text-gray-700 shadow-sm">
                                                {cameraMode === "WEBCAM"
                                                    ? faceDetected
                                                        ? "Face Tracked"
                                                        : "Position Face in Frame"
                                                    : hardwareStatus === "CONNECTED"
                                                      ? "Hardware Connected"
                                                      : hardwareStatus === "DISCONNECTED"
                                                        ? "Hardware Disconnected"
                                                        : "Connecting Hardware..."}
                                            </div>
                                            <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-48 h-48 border border-blue-400 border-x-transparent rounded-full animate-[spin_4s_linear_infinite]" />
                                            <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-32 h-32 border border-blue-500/20 border-y-transparent rounded-full animate-[spin_3s_linear_infinite_reverse]" />
                                        </div>

                                        <div className="flex-1 flex flex-col justify-center bg-gray-50 rounded-[20px] p-6 border border-gray-100 shadow-sm">
                                            <h4 className="text-[11px] font-bold uppercase tracking-widest text-gray-400 mb-6 border-b border-gray-200 pb-3">
                                                {cameraMode === "WEBCAM" ? "Liveness Checks" : "Hardware Capture"}
                                            </h4>

                                            {cameraMode === "WEBCAM" ? (
                                                <div className="flex flex-col gap-5">
                                                    <div className="flex items-center gap-4">
                                                        <div
                                                            className={`w-8 h-8 rounded-full flex items-center justify-center transition-all ${
                                                                livenessStatus.blink
                                                                    ? "bg-emerald-100 text-emerald-600 border border-emerald-200"
                                                                    : "bg-white text-gray-300 border border-gray-200"
                                                            }`}
                                                        >
                                                            <CheckCircle2 size={16} />
                                                        </div>
                                                        <div>
                                                            <span
                                                                className={`text-[14px] font-bold block ${
                                                                    livenessStatus.blink ? "text-gray-900" : "text-gray-500"
                                                                }`}
                                                            >
                                                                Eye Blink
                                                            </span>
                                                            <span className="text-[11px] text-gray-400">
                                                                Blink naturally once
                                                            </span>
                                                        </div>
                                                    </div>
                                                    <div className="flex items-center gap-4">
                                                        <div
                                                            className={`w-8 h-8 rounded-full flex items-center justify-center transition-all ${
                                                                livenessStatus.headMove
                                                                    ? "bg-emerald-100 text-emerald-600 border border-emerald-200"
                                                                    : "bg-white text-gray-300 border border-gray-200"
                                                            }`}
                                                        >
                                                            <CheckCircle2 size={16} />
                                                        </div>
                                                        <div>
                                                            <span
                                                                className={`text-[14px] font-bold block ${
                                                                    livenessStatus.headMove
                                                                        ? "text-gray-900"
                                                                        : "text-gray-500"
                                                                }`}
                                                            >
                                                                Head Movement
                                                            </span>
                                                            <span className="text-[11px] text-gray-400">
                                                                Turn head slightly left/right
                                                            </span>
                                                        </div>
                                                    </div>
                                                </div>
                                            ) : (
                                                <div className="space-y-3">
                                                    <div
                                                        className={`px-3 py-2 rounded-xl border text-xs font-bold ${
                                                            hardwareStatus === "CONNECTED"
                                                                ? "bg-emerald-50 border-emerald-200 text-emerald-700"
                                                                : hardwareStatus === "DISCONNECTED"
                                                                  ? "bg-rose-50 border-rose-200 text-rose-700"
                                                                  : "bg-amber-50 border-amber-200 text-amber-700"
                                                        }`}
                                                    >
                                                        {hardwareStatus === "CONNECTED"
                                                            ? "Node Status: Connected"
                                                            : hardwareStatus === "DISCONNECTED"
                                                              ? "Node Status: Disconnected (retrying...)"
                                                              : "Node Status: Connecting..."}
                                                    </div>
                                                    {hardwareSensorError && (
                                                        <div className="px-3 py-2 rounded-xl border bg-rose-50 border-rose-200 text-rose-700 text-xs font-semibold">
                                                            Camera sensor reported an error on ESP32-CAM.
                                                        </div>
                                                    )}
                                                    <p className="text-xs text-gray-600 font-medium leading-relaxed">
                                                        {hardwareSource === "DIRECT_IP"
                                                            ? "Press the physical button on the ESP32-CAM or click Trigger Hardware Capture below."
                                                            : "Press the physical push-button on the ESP32-CAM to capture and upload a JPEG to the RSTVS backend."}
                                                    </p>
                                                </div>
                                            )}

                                            {cameraMode === "WEBCAM" && verificationStep === "LIVENESS" && (
                                                <div className="mt-6 pt-5 border-t border-gray-200 flex flex-col gap-2">
                                                    <button
                                                        type="button"
                                                        onClick={() => {
                                                            const activeRunId = verificationRunIdRef.current;
                                                            if (trackingLoopRef.current !== null) {
                                                                cancelAnimationFrame(trackingLoopRef.current);
                                                                trackingLoopRef.current = null;
                                                            }
                                                            setVerificationStep("CAPTURING");
                                                            void captureMultipleFrames(activeRunId);
                                                        }}
                                                        className="w-full py-3 bg-[#007AFF] hover:bg-[#0066CC] text-white font-bold rounded-xl text-[12px] uppercase tracking-wider shadow-sm active:scale-95 transition-all flex justify-center items-center gap-2"
                                                    >
                                                        <Camera size={16} /> Capture &amp; Verify Now
                                                    </button>
                                                    <p className="text-[11px] text-center text-gray-400">
                                                        Auto-captures after blink + head turn, or click above to capture immediately.
                                                    </p>
                                                </div>
                                            )}

                                            {verificationStep === "CAPTURING" && (
                                                <div className="mt-8 flex flex-col gap-3 justify-center">
                                                    {cameraMode === "HARDWARE" && hardwareSource === "DIRECT_IP" && esp32Ip && (
                                                        <button
                                                            type="button"
                                                            onClick={async () => {
                                                                try {
                                                                    await fetch(
                                                                        `http://${esp32Ip}:80/capture?_t=${Date.now()}`,
                                                                        { mode: "no-cors", cache: "no-store" }
                                                                    );
                                                                } catch {
                                                                    // Hardware polling continues
                                                                }
                                                            }}
                                                            className="w-full py-3 bg-emerald-500 hover:bg-emerald-600 text-white font-bold rounded-xl text-[12px] uppercase tracking-widest shadow-sm active:scale-95 transition-all flex justify-center items-center gap-2"
                                                        >
                                                            <Camera size={16} /> Trigger Hardware Capture
                                                        </button>
                                                    )}
                                                    <div className="flex justify-center">
                                                        <span className="bg-blue-50 text-blue-600 border border-blue-100 px-4 py-2 rounded-lg text-[11px] font-bold uppercase tracking-widest animate-pulse flex items-center gap-2">
                                                            <Loader2 className="animate-spin" size={14} /> Capturing
                                                            Frames ({capturedFrames.length}/5)
                                                        </span>
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                )}

                                {verificationStep === "ANALYZING" && (
                                    <div className="flex flex-col items-center justify-center py-16">
                                        <div className="relative w-32 h-32 flex items-center justify-center mb-8">
                                            <div
                                                className="absolute inset-0 border-4 border-t-blue-500 border-r-transparent border-b-blue-100 border-l-transparent rounded-full animate-spin"
                                                style={{ animationDuration: "3s" }}
                                            />
                                            <div
                                                className="absolute inset-3 border-4 border-r-emerald-400 border-l-transparent border-t-emerald-50 border-b-transparent rounded-full animate-spin"
                                                style={{ animationDuration: "2s", animationDirection: "reverse" }}
                                            />
                                            <ShieldCheck size={40} className="text-blue-500" />
                                        </div>
                                        <h3 className="text-2xl font-bold text-gray-900 mb-6">
                                            Matching InsightFace Embeddings
                                        </h3>
                                        <div className="w-full max-w-sm space-y-3 font-semibold text-gray-400 text-[13px] bg-gray-50 border border-gray-100 rounded-xl p-5 shadow-inner">
                                            <div className={`flex justify-between ${analysisStep > 0 ? "text-blue-600" : ""}`}>
                                                <span>Face Alignment:</span>{" "}
                                                <span className="font-bold">
                                                    {analysisStep > 0 ? "Complete" : "Pending"}
                                                </span>
                                            </div>
                                            <div className={`flex justify-between ${analysisStep > 1 ? "text-blue-600" : ""}`}>
                                                <span>512-D Vectorization:</span>{" "}
                                                <span className="font-bold">
                                                    {analysisStep > 1 ? "Complete" : "Pending"}
                                                </span>
                                            </div>
                                            <div className={`flex justify-between ${analysisStep > 2 ? "text-blue-600" : ""}`}>
                                                <span>Booking Embedding Lookup:</span>{" "}
                                                <span className="font-bold">
                                                    {analysisStep > 2 ? "Complete" : "Pending"}
                                                </span>
                                            </div>
                                            <div className={`flex justify-between ${analysisStep > 3 ? "text-blue-600" : ""}`}>
                                                <span>Cosine Similarity:</span>{" "}
                                                <span className="font-bold">
                                                    {analysisStep > 3 ? "Evaluating" : "Pending"}
                                                </span>
                                            </div>
                                        </div>
                                    </div>
                                )}

                                {verificationStep === "DONE" && verifyError && !matchResult && (
                                    <div className="flex flex-col items-center justify-center py-10 text-center">
                                        <div className="w-16 h-16 rounded-full bg-rose-50 border border-rose-200 text-rose-600 flex items-center justify-center mb-4">
                                            <XCircle size={32} />
                                        </div>
                                        <h4 className="text-lg font-bold text-gray-900 mb-2">Verification Halted</h4>
                                        <p className="text-sm text-rose-600 font-medium max-w-md mb-6">{verifyError}</p>
                                        <div className="flex gap-3">
                                            <button
                                                type="button"
                                                onClick={retryVerification}
                                                className="apple-btn-primary px-6 py-2.5 text-sm"
                                            >
                                                Retry Scan
                                            </button>
                                            <button
                                                type="button"
                                                onClick={resetVerificationState}
                                                className="apple-btn-secondary px-6 py-2.5 text-sm"
                                            >
                                                Close
                                            </button>
                                        </div>
                                    </div>
                                )}

                                {verificationStep === "DONE" && matchResult && resultBadge && (
                                    <motion.div
                                        initial={{ opacity: 0, scale: 0.95 }}
                                        animate={{ opacity: 1, scale: 1 }}
                                        className="flex flex-col gap-6 py-4"
                                    >
                                        {verifyError && (
                                            <div className="flex items-center gap-2 p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs font-semibold">
                                                <AlertCircle size={15} /> {verifyError}
                                            </div>
                                        )}

                                        <div className="flex flex-col items-center justify-center bg-gray-50 rounded-2xl border border-gray-200 p-6 md:p-8 shadow-sm">
                                            <div
                                                className={`px-4 py-2 rounded-xl font-bold uppercase tracking-widest text-[11px] mb-6 shadow-sm ${BANNER_CLASSES[resultBadge.tone]}`}
                                            >
                                                {verificationStatus || resultBadge.label}
                                            </div>

                                            <div className="flex gap-4 md:gap-12 items-center w-full justify-center flex-wrap">
                                                <div className="text-center">
                                                    <div className="w-24 h-24 md:w-32 md:h-32 rounded-2xl border border-gray-300 shadow-md overflow-hidden bg-white mb-3 flex items-center justify-center">
                                                        {selectedPassenger.photo_url ? (
                                                            <img
                                                                src={selectedPassenger.photo_url}
                                                                alt={selectedPassenger.passenger_name}
                                                                className="w-full h-full object-cover"
                                                            />
                                                        ) : (
                                                            <span className="text-2xl font-bold text-gray-400">
                                                                {selectedPassenger.passenger_name.charAt(0)}
                                                            </span>
                                                        )}
                                                    </div>
                                                    <div className="text-[11px] font-bold uppercase text-gray-400 tracking-widest">
                                                        Stored Photo
                                                    </div>
                                                </div>

                                                <div className="flex flex-col items-center justify-center px-6 border-x border-gray-200 bg-white py-5 rounded-2xl shadow-sm">
                                                    <div className="text-3xl md:text-5xl font-extrabold text-gray-900 tracking-tighter mb-1">
                                                        {matchResult.score.toFixed(1)}%
                                                    </div>
                                                    <div className="text-[10px] uppercase font-bold tracking-widest text-blue-500">
                                                        Confidence Match
                                                    </div>
                                                    {matchResult.thresholds && (
                                                        <div className="text-[10px] text-gray-400 mt-1.5">
                                                            Auto &ge; {matchResult.thresholds.autoVerify}% • Review &ge;{" "}
                                                            {matchResult.thresholds.manualReview}%
                                                        </div>
                                                    )}
                                                </div>

                                                <div className="text-center">
                                                    <div className="w-24 h-24 md:w-32 md:h-32 rounded-2xl border border-blue-300 shadow-md overflow-hidden bg-white mb-3 flex items-center justify-center">
                                                        {capturedFrames.length > 0 ? (
                                                            <img
                                                                src={capturedFrames[capturedFrames.length - 1]}
                                                                alt="Live Capture"
                                                                className="w-full h-full object-cover"
                                                            />
                                                        ) : (
                                                            <Clock size={28} className="text-gray-300" />
                                                        )}
                                                    </div>
                                                    <div className="text-[11px] font-bold uppercase text-blue-500 tracking-widest">
                                                        Live Capture
                                                    </div>
                                                </div>
                                            </div>

                                            {decisionMode === "MANUAL" && !isFinalApproved && (
                                                <div className="mt-8 w-full max-w-md mx-auto flex flex-col gap-3">
                                                    <input
                                                        type="text"
                                                        value={manualNotes}
                                                        onChange={(e) => setManualNotes(e.target.value)}
                                                        placeholder="Optional TTR audit note (e.g. checked physical ID)..."
                                                        maxLength={300}
                                                        className="w-full bg-white border border-gray-200 rounded-xl px-4 py-2.5 text-xs font-medium text-gray-700 focus:outline-none focus:border-blue-500"
                                                    />
                                                    <div className="flex gap-4">
                                                        <button
                                                            type="button"
                                                            disabled={isSubmittingManual}
                                                            className="flex-1 py-3.5 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-xl text-emerald-700 font-bold active:scale-95 transition-all text-[14px] disabled:opacity-60"
                                                            onClick={() => void handleManualDecision("ACCEPT")}
                                                        >
                                                            Approve Override
                                                        </button>
                                                        <button
                                                            type="button"
                                                            disabled={isSubmittingManual}
                                                            className="flex-1 py-3.5 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-xl text-rose-700 font-bold active:scale-95 transition-all text-[14px] disabled:opacity-60"
                                                            onClick={() => void handleManualDecision("REJECT")}
                                                        >
                                                            Deny Access
                                                        </button>
                                                    </div>
                                                </div>
                                            )}

                                            {isFinalApproved && (
                                                <div className="mt-6 bg-white border border-gray-200 px-4 py-2 rounded-lg text-[12px] text-gray-600 font-medium flex items-center gap-2 shadow-sm">
                                                    <CheckCircle size={16} className="text-emerald-500" /> Verification
                                                    state synchronized with passenger and booking records.
                                                </div>
                                            )}

                                            <div className="mt-6 flex gap-3">
                                                <button
                                                    type="button"
                                                    onClick={retryVerification}
                                                    className="apple-btn-secondary py-2 px-5 text-xs"
                                                >
                                                    Run Another Scan
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={resetVerificationState}
                                                    className="apple-btn-primary py-2 px-5 text-xs"
                                                >
                                                    Done
                                                </button>
                                            </div>
                                        </div>
                                    </motion.div>
                                )}
                            </div>
                        </motion.div>
                    </motion.div>
                )}
            </AnimatePresence>
            <canvas ref={canvasRef} style={{ display: "none" }}></canvas>
        </div>
    );
}
