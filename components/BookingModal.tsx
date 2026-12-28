"use client";

import { useState, useRef, useEffect } from "react";
import { useRouter } from "next/navigation";
import { Camera, ShieldCheck, Info, X, CheckCircle2, ScanFace, RefreshCw, AlertCircle, Trash2 } from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";

export default function BookingModal({ train, params, onClose }: { train: any, params: any, onClose: () => void }) {
    const videoRef = useRef<HTMLVideoElement>(null);
    const canvasRef = useRef<HTMLCanvasElement>(null);

    const [passengers, setPassengers] = useState<any[]>([]);
    const [currentName, setCurrentName] = useState("");
    const [currentAge, setCurrentAge] = useState("");
    const [currentGender, setCurrentGender] = useState("Male");
    const [currentImage, setCurrentImage] = useState<string | null>(null);
    const [cameraError, setCameraError] = useState<string | null>(null);
    const [submitError, setSubmitError] = useState<string | null>(null);

    const [isSubmitting, setIsSubmitting] = useState(false);
    const router = useRouter();

    const maxPassengers = 6;
    const requestedClass = params?.trainClass && params.trainClass !== "All Classes"
        ? params.trainClass
        : Object.keys(train.seats || {})[0] || "SL";

    useEffect(() => {
        let stream: MediaStream | null = null;
        let isMounted = true;

        const startVideo = async () => {
            try {
                if (currentImage) return;
                stream = await navigator.mediaDevices.getUserMedia({ video: true });
                if (isMounted && videoRef.current) {
                    videoRef.current.srcObject = stream;
                    videoRef.current.play().catch(e => {
                        console.error("Play failed", e);
                        setCameraError(e.message || "Failed to play video");
                    });
                    setCameraError(null);
                } else if (stream) {
                    stream.getTracks().forEach(t => t.stop());
                }
            } catch (err: any) {
                setCameraError(err.message || String(err));
            }
        };
        startVideo();

        return () => {
            isMounted = false;
            if (stream) {
                stream.getTracks().forEach(t => {
                    t.stop();
                    stream?.removeTrack(t);
                });
            }
            if (videoRef.current) {
                videoRef.current.srcObject = null;
            }
        };
    }, [currentImage]);

    const handleClose = () => {
        if (videoRef.current && videoRef.current.srcObject) {
            const currentStream = videoRef.current.srcObject as MediaStream;
            currentStream.getTracks().forEach(t => t.stop());
            videoRef.current.srcObject = null;
        }
        onClose();
    };

    const capturePhoto = () => {
        if (videoRef.current && canvasRef.current) {
            const context = canvasRef.current.getContext("2d");
            if (context) {
                canvasRef.current.width = videoRef.current.videoWidth || 640;
                canvasRef.current.height = videoRef.current.videoHeight || 480;
                context.drawImage(videoRef.current, 0, 0, canvasRef.current.width, canvasRef.current.height);

                const imgData = canvasRef.current.toDataURL("image/jpeg", 0.8);
                setCurrentImage(imgData);
                setSubmitError(null);

                const stream = videoRef.current.srcObject as MediaStream;
                if (stream) stream.getTracks().forEach(t => t.stop());
            }
        }
    };

    const validateCurrentPassenger = (): string | null => {
        if (!currentName.trim()) return "Passenger full name is required.";
        const ageVal = parseInt(currentAge, 10);
        if (!currentAge || Number.isNaN(ageVal) || ageVal < 1 || ageVal > 120) {
            return "Please enter a valid passenger age (1-120).";
        }
        if (!currentImage) return "Please capture a live passenger photo.";
        return null;
    };

    const addPassenger = () => {
        const validationError = validateCurrentPassenger();
        if (validationError) {
            setSubmitError(validationError);
            return;
        }
        if (passengers.length >= maxPassengers) {
            setSubmitError(`Maximum ${maxPassengers} passengers allowed per booking.`);
            return;
        }
        setSubmitError(null);
        setPassengers([...passengers, {
            passengerName: currentName.trim(),
            age: parseInt(currentAge, 10),
            gender: currentGender,
            imageData: currentImage
        }]);

        setCurrentName("");
        setCurrentAge("");
        setCurrentGender("Male");
        setCurrentImage(null);
    };

    const removePassenger = (indexToRemove: number) => {
        setPassengers(passengers.filter((_, idx) => idx !== indexToRemove));
    };

    const submitBooking = async (e: React.FormEvent) => {
        e.preventDefault();
        setSubmitError(null);

        const finalPassengers = [...passengers];
        if (currentName.trim() || currentImage || currentAge) {
            const validationError = validateCurrentPassenger();
            if (validationError) {
                setSubmitError(validationError);
                return;
            }
            finalPassengers.push({
                passengerName: currentName.trim(),
                age: parseInt(currentAge, 10),
                gender: currentGender,
                imageData: currentImage
            });
        }

        if (finalPassengers.length === 0) {
            setSubmitError("Add at least one passenger with a captured photo.");
            return;
        }
        if (finalPassengers.length > maxPassengers) {
            setSubmitError(`Maximum ${maxPassengers} passengers allowed per booking.`);
            return;
        }

        setIsSubmitting(true);

        const payload = {
            trainName: train.name,
            trainNumber: train.number,
            fromStation: train.fromCode || params?.from || train.from,
            toStation: train.toCode || params?.to || train.to,
            date: params?.date || new Date().toISOString().split("T")[0],
            trainClass: requestedClass,
            quota: params?.quota || "GENERAL",
            departure: train.departure,
            arrival: train.arrival,
            duration: train.duration,
            passengers: finalPassengers
        };

        try {
            const res = await fetch("/api/bookings/create", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(payload)
            });

            const data = await res.json();
            if (res.ok) {
                router.push(`/ticket/${data.pnr}`);
            } else {
                setSubmitError(data.error || "Booking failed. Please verify your details and photo.");
            }
        } catch {
            setSubmitError("Network error while creating booking. Please try again.");
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <AnimatePresence>
            <motion.div 
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="fixed inset-0 z-[100] flex items-center justify-center bg-gray-900/50 backdrop-blur-md p-4 font-sans"
            >
                <motion.div 
                    initial={{ opacity: 0, scale: 0.95, y: 20 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.95, y: 20 }}
                    transition={{ type: "spring", stiffness: 300, damping: 25 }}
                    className="w-full max-w-[850px] max-h-[calc(100vh-2rem)] bg-white border border-gray-100 rounded-[32px] shadow-[0_24px_50px_rgba(0,0,0,0.12)] relative overflow-y-auto"
                >
                    
                    <button 
                      className="absolute top-6 right-6 text-gray-400 hover:text-gray-600 transition-colors p-2 bg-gray-50 rounded-full hover:bg-gray-100 active:scale-95" 
                      onClick={handleClose}
                    >
                      <X size={20} />
                    </button>

                    <div className="p-8 md:p-10">
                        <h2 className="text-2xl font-bold text-gray-900 tracking-tight flex items-center gap-3 mb-6">
                            <div className="p-2 bg-blue-50 text-blue-600 rounded-lg">
                               <ScanFace size={24} />
                            </div>
                            Biometric Seat Verification
                        </h2>

                        {/* Summary Strip */}
                        <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-6 bg-gray-50/80 border border-gray-200 rounded-2xl p-6 mb-8">
                            <div>
                                <div className="flex items-center gap-2 mb-2">
                                    <span className="bg-emerald-50 text-emerald-600 border border-emerald-100 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-widest flex items-center gap-1">
                                        <CheckCircle2 size={12} /> Route Selected
                                    </span>
                                </div>
                                <h3 className="text-xl font-bold text-gray-900 tracking-tight">
                                    {train.name} <span className="text-gray-400 font-medium text-sm ml-2">N° {train.number}</span>
                                </h3>
                                <p className="text-xs font-medium text-gray-500 mt-1">{train.from} &rarr; {train.to}</p>
                            </div>
                            <div className="flex gap-4 text-[11px] font-bold tracking-widest uppercase text-gray-400">
                                <div className="flex flex-col gap-1 items-end"><span className="text-gray-400">Date</span><span className="text-gray-900">{params?.date}</span></div>
                                <div className="w-px bg-gray-200" />
                                <div className="flex flex-col gap-1 items-end"><span className="text-gray-400">Class</span><span className="text-gray-900">{requestedClass}</span></div>
                                <div className="w-px bg-gray-200" />
                                <div className="flex flex-col gap-1 items-end"><span className="text-gray-400">Quota</span><span className="text-gray-900">{params?.quota || "GENERAL"}</span></div>
                            </div>
                        </div>

                        {submitError && (
                            <div className="mb-6 flex items-center gap-2 p-4 bg-rose-50 border border-rose-200 rounded-2xl text-rose-700 text-[13px] font-semibold">
                                <AlertCircle size={18} className="shrink-0" />
                                <span>{submitError}</span>
                            </div>
                        )}

                        {/* Active Passengers Vault */}
                        {passengers.length > 0 && (
                            <div className="mb-8">
                                <h4 className="text-[11px] font-bold uppercase tracking-widest text-emerald-600 flex items-center gap-2 mb-4">
                                    <ShieldCheck size={16} /> Enrolled Passengers: {passengers.length}
                                </h4>
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    {passengers.map((p, i) => (
                                        <motion.div 
                                            initial={{ opacity: 0, scale: 0.95 }}
                                            animate={{ opacity: 1, scale: 1 }}
                                            key={i} 
                                            className="flex items-center justify-between bg-white border border-gray-200 rounded-2xl p-4 shadow-sm"
                                        >
                                            <div className="flex items-center gap-4">
                                                <div className="w-12 h-12 rounded-2xl border border-gray-200 overflow-hidden shrink-0">
                                                    <img src={p.imageData} alt="scan" className="w-full h-full object-cover" />
                                                </div>
                                                <div className="flex flex-col">
                                                    <span className="text-gray-900 font-bold tracking-tight">{p.passengerName}</span>
                                                    <span className="text-[11px] font-medium text-gray-500">{p.age} Yrs • {p.gender}</span>
                                                </div>
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => removePassenger(i)}
                                                className="w-8 h-8 rounded-full bg-gray-50 hover:bg-rose-50 flex items-center justify-center text-gray-400 hover:text-rose-500 transition-colors"
                                                title="Remove passenger"
                                            >
                                                <Trash2 size={15} />
                                            </button>
                                        </motion.div>
                                    ))}
                                </div>
                            </div>
                        )}

                        {/* New Passenger Form */}
                        <div className="bg-white border border-gray-200 shadow-[0_4px_24px_rgba(0,0,0,0.02)] rounded-[24px] p-6 md:p-8 relative">
                            <h3 className="text-[13px] font-bold text-gray-900 mb-6 flex items-center gap-2 border-b border-gray-100 pb-4">
                                Add Passenger {passengers.length + 1}
                            </h3>

                            <div className="grid grid-cols-1 md:grid-cols-3 gap-5 mb-8">
                                <div className="flex flex-col gap-1.5">
                                    <label className="text-[11px] uppercase font-bold tracking-widest text-gray-400">Full Name</label>
                                    <input
                                        type="text"
                                        className="w-full bg-gray-50/50 border border-gray-200 rounded-xl py-3 px-4 text-gray-900 focus:outline-none focus:bg-white focus:ring-[4px] focus:ring-blue-500/10 focus:border-blue-500/50 transition-all font-semibold placeholder:text-gray-400 shadow-sm"
                                        value={currentName}
                                        onChange={e => setCurrentName(e.target.value)}
                                        placeholder="Legal Name"
                                    />
                                </div>
                                <div className="flex flex-col gap-1.5">
                                    <label className="text-[11px] uppercase font-bold tracking-widest text-gray-400">Age</label>
                                    <input
                                        type="number"
                                        className="w-full bg-gray-50/50 border border-gray-200 rounded-xl py-3 px-4 text-gray-900 focus:outline-none focus:bg-white focus:ring-[4px] focus:ring-blue-500/10 focus:border-blue-500/50 transition-all font-semibold placeholder:text-gray-400 shadow-sm"
                                        value={currentAge}
                                        onChange={e => setCurrentAge(e.target.value)}
                                        placeholder="e.g. 28"
                                        min="1"
                                        max="120"
                                    />
                                </div>
                                <div className="flex flex-col gap-1.5">
                                    <label className="text-[11px] uppercase font-bold tracking-widest text-gray-400">Gender</label>
                                    <select
                                        className="w-full bg-gray-50/50 border border-gray-200 rounded-xl py-3 px-4 text-gray-900 focus:outline-none focus:bg-white focus:ring-[4px] focus:ring-blue-500/10 focus:border-blue-500/50 transition-all font-semibold appearance-none shadow-sm"
                                        value={currentGender}
                                        onChange={e => setCurrentGender(e.target.value)}
                                        style={{ backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' fill='none' viewBox='0 0 24 24' stroke='%239ca3af'%3E%3Cpath stroke-linecap='round' stroke-linejoin='round' stroke-width='2' d='M19 9l-7 7-7-7'%3E%3C/path%3E%3C/svg%3E")`, backgroundPosition: 'right 1rem center', backgroundRepeat: 'no-repeat', backgroundSize: '1.2em' }}
                                    >
                                        <option>Male</option>
                                        <option>Female</option>
                                        <option>Other</option>
                                    </select>
                                </div>
                            </div>

                            {/* Optical Input */}
                            <div className="bg-gray-50/80 rounded-[20px] p-6 border border-gray-200">
                                <div className="flex items-center gap-2 text-[12px] font-semibold text-gray-500 mb-6">
                                    <Info size={16} className="text-blue-500" /> A live front-facing photo is required for facial recognition enrollment.
                                </div>

                                {cameraError && (
                                    <div className="bg-rose-50 border border-rose-100 text-rose-600 text-[13px] font-semibold p-4 rounded-xl mb-6 flex items-center gap-2">
                                        <X size={16} /> Error accessing camera: {cameraError}
                                    </div>
                                )}

                                <div className="flex flex-col items-center">
                                    {!currentImage ? (
                                        <div className="relative group w-full max-w-sm aspect-[4/3] rounded-2xl overflow-hidden border border-gray-300 bg-gray-100 shadow-inner">
                                            <video ref={videoRef} autoPlay playsInline muted className="w-full h-full object-cover"></video>
                                        </div>
                                    ) : (
                                        <div className="relative w-full max-w-sm aspect-[4/3] rounded-2xl overflow-hidden border-2 border-emerald-400 bg-gray-100 shadow-md">
                                            <img src={currentImage} alt="Captured" className="w-full h-full object-cover" />
                                            <div className="absolute top-4 right-4 bg-emerald-500 text-white px-2.5 py-1.5 rounded-lg text-[10px] font-bold uppercase tracking-widest flex items-center gap-1 shadow-md">
                                                <ShieldCheck size={14}/> Captured
                                            </div>
                                        </div>
                                    )}

                                    <div className="mt-6">
                                        {!currentImage ? (
                                            <button type="button" className="bg-white text-gray-900 border border-gray-200 hover:border-gray-300 hover:bg-gray-50 transition-all px-6 py-2.5 rounded-xl font-bold text-[13px] flex items-center gap-2 shadow-sm active:scale-95" onClick={capturePhoto}>
                                                <Camera size={18} className="text-gray-500" /> Capture Photo
                                            </button>
                                        ) : (
                                            <button type="button" className="bg-white text-gray-900 border border-gray-200 hover:border-gray-300 hover:bg-gray-50 transition-all px-6 py-2.5 rounded-xl font-bold text-[13px] flex items-center gap-2 shadow-sm active:scale-95" onClick={() => setCurrentImage(null)}>
                                                <RefreshCw size={18} className="text-gray-500" /> Retake Photo
                                            </button>
                                        )}
                                    </div>
                                    <canvas ref={canvasRef} style={{ display: "none" }}></canvas>
                                </div>
                            </div>

                            {/* Control Deck */}
                            <div className="flex flex-col sm:flex-row gap-4 mt-8 pt-8 border-t border-gray-100">
                                <button
                                    type="button"
                                    className={`flex-1 flex justify-center items-center py-3.5 rounded-xl font-bold text-[14px] transition-all border ${(!currentImage || !currentName.trim() || !currentAge || passengers.length >= maxPassengers) ? 'bg-gray-50 text-gray-400 border-transparent cursor-not-allowed' : 'bg-white text-gray-900 border-gray-300 hover:bg-gray-50 shadow-sm active:scale-95'}`}
                                    onClick={addPassenger}
                                    disabled={!currentImage || !currentName.trim() || !currentAge || passengers.length >= maxPassengers}
                                >
                                    Add Another Passenger
                                </button>
                                <button
                                    type="button"
                                    className={`flex-[2] flex justify-center items-center py-3.5 rounded-xl font-bold text-[14px] transition-all shadow-sm ${((passengers.length === 0 && !currentImage) || isSubmitting) ? 'bg-[#007AFF]/50 text-white/70 border border-transparent cursor-not-allowed' : 'bg-[#007AFF] text-white hover:bg-[#0066CC] shadow-[0_4px_14px_rgba(0,122,255,0.3)] hover:shadow-[0_6px_20px_rgba(0,122,255,0.4)] active:scale-95'}`}
                                    onClick={submitBooking}
                                    disabled={(passengers.length === 0 && !currentImage) || isSubmitting}
                                >
                                    {isSubmitting ? (
                                        <><RefreshCw className="animate-spin mr-2" size={18} /> Generating Biometric Ticket...</>
                                    ) : (
                                        <>Confirm Booking &amp; Generate PNR</>
                                    )}
                                </button>
                            </div>

                        </div>
                    </div>
                </motion.div>
            </motion.div>
        </AnimatePresence>
    );
}
