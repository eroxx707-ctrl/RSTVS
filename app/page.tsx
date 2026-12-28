"use client";

import { Train, ShieldCheck, User, Shield, Info, ArrowRight } from "lucide-react";
import Link from "next/link";

export default function Home() {
  return (
    <div className="landing-wrapper" style={{ minHeight: '100vh', background: 'url("/train-bg.jpg") no-repeat center center fixed', backgroundSize: 'cover', position: 'relative', display: 'flex', flexDirection: 'column', color: 'white' }}>
      <div className="auth-overlay"></div>

      <header className="glass-effect animate-fade-in" style={{ position: 'relative', zIndex: 10, display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '1rem 5%', margin: '1.5rem 5%', borderRadius: 'var(--radius-lg)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', fontSize: '1.25rem', fontWeight: 800, fontFamily: 'Outfit, sans-serif' }}>
          <Train className="text-accent" size={28} />
          <span>IRCTC E-Portal</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '2rem' }}>
          <Link href="/about" style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', fontSize: '0.9rem', fontWeight: 600, color: 'rgba(255, 255, 255, 0.8)' }}>
            <Info size={16} /> System Info
          </Link>
          <Link href="/login" className="btn btn-accent" style={{ padding: '0.5rem 1rem', fontSize: '0.85rem' }}>Enter Portal</Link>
        </div>
      </header>

      <main className="landing-hero animate-fade-in" style={{ position: 'relative', zIndex: 10, flex: 1, display: 'flex', flexDirection: 'column', justifyContent: 'center', alignItems: 'center', color: 'white' }}>
        <div className="hero-section" style={{ maxWidth: '900px', padding: '4rem 5%', textAlign: 'center' }}>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: '0.5rem', padding: '0.5rem 1.25rem', background: 'rgba(255, 255, 255, 0.1)', border: '1px solid rgba(255, 255, 255, 0.2)', borderRadius: '100px', fontSize: '0.85rem', fontWeight: 700, color: 'var(--irctc-safety-orange)', marginBottom: '2rem' }}>
            <ShieldCheck size={16} />
            <span>Next-Generation eTicketing System</span>
          </div>
          <h1 className="hero-title" style={{ fontSize: '4rem', fontWeight: 800, fontFamily: 'Outfit, sans-serif', lineHeight: 1.1, marginBottom: '1.5rem' }}>Safe Journeys Begin with <span className="text-accent">Secure Verification</span></h1>
          <p className="hero-subtitle" style={{ fontSize: '1.25rem', color: 'rgba(255, 255, 255, 0.7)', maxWidth: '700px', margin: '0 auto 4rem', lineHeight: 1.6 }}>Experience the future of railway travel with our AI-powered biometric ticket validation system. Secure, efficient, and seamless.</p>

          <div className="hero-actions" style={{ display: 'flex', gap: '2rem', justifyContent: 'center', width: '100%' }}>
            <Link href="/login" className="glass-effect premium-card animate-slide-up" style={{ background: 'rgba(255, 255, 255, 0.05)', border: '1px solid rgba(255, 255, 255, 0.1)', padding: '2rem', borderRadius: 'var(--radius-xl)', display: 'flex', alignItems: 'center', gap: '1.5rem', textAlign: 'left', width: '350px', cursor: 'pointer', color: 'white' }}>
              <div className="bg-vibrant" style={{ width: '64px', height: '64px', borderRadius: '16px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <User size={32} />
              </div>
              <div>
                <h3 style={{ fontSize: '1.25rem', margin: 0, fontWeight: 700 }}>Passenger Portal</h3>
                <p style={{ fontSize: '0.85rem', margin: '0.25rem 0 0 0', opacity: 0.6 }}>Book tickets and manage your profile</p>
              </div>
              <ArrowRight className="text-accent" style={{ marginLeft: 'auto' }} />
            </Link>

            <Link href="/login" className="glass-effect premium-card animate-slide-up" style={{ animationDelay: '0.1s', background: 'rgba(255, 255, 255, 0.05)', border: '1px solid rgba(255, 255, 255, 0.1)', padding: '2rem', borderRadius: 'var(--radius-xl)', display: 'flex', alignItems: 'center', gap: '1.5rem', textAlign: 'left', width: '350px', cursor: 'pointer', color: 'white' }}>
              <div style={{ background: 'linear-gradient(135deg, #991b1b, #ef4444)', width: '64px', height: '64px', borderRadius: '16px', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <Shield size={32} />
              </div>
              <div>
                <h3 style={{ fontSize: '1.25rem', margin: 0, fontWeight: 700 }}>TTR Command</h3>
                <p style={{ fontSize: '0.85rem', margin: '0.25rem 0 0 0', opacity: 0.6 }}>Authorize and validate passenger identity</p>
              </div>
              <ArrowRight className="text-accent" style={{ marginLeft: 'auto' }} />
            </Link>
          </div>
        </div>

        <div className="stats-grid animate-fade-in" style={{ animationDelay: '0.2s', marginTop: '5rem', display: 'flex', gap: '1.5rem', justifyContent: 'center' }}>
          <div className="glass-effect" style={{ padding: '0.75rem 1.5rem', borderRadius: '100px', fontWeight: 700, fontSize: '0.85rem', display: 'flex', alignItems: 'center', gap: '0.75rem', color: 'rgba(255, 255, 255, 0.8)' }}>
            <ShieldCheck className="text-accent" size={18} /> Biometric AI
          </div>
          <div className="glass-effect" style={{ padding: '0.75rem 1.5rem', borderRadius: '100px', fontWeight: 700, fontSize: '0.85rem', display: 'flex', alignItems: 'center', gap: '0.75rem', color: 'rgba(255, 255, 255, 0.8)' }}>
            <ShieldCheck className="text-accent" size={18} /> Real-time Sync
          </div>
          <div className="glass-effect" style={{ padding: '0.75rem 1.5rem', borderRadius: '100px', fontWeight: 700, fontSize: '0.85rem', display: 'flex', alignItems: 'center', gap: '0.75rem', color: 'rgba(255, 255, 255, 0.8)' }}>
            <ShieldCheck className="text-accent" size={18} /> Liveness Detection
          </div>
        </div>
      </main>

      <footer className="glass-effect animate-fade-in" style={{ position: 'relative', zIndex: 10, margin: '0 5% 1.5rem', padding: '1.5rem 3rem', borderRadius: 'var(--radius-lg)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.85rem', color: 'rgba(255, 255, 255, 0.6)' }}>
        <p>&copy; 2026 Indian Railway Catering and Tourism Corporation Ltd.</p>
        <div style={{ display: 'flex', gap: '2rem' }}>
          <Link href="#" style={{ transition: 'color 0.2s' }}>Privacy Policy</Link>
          <Link href="#" style={{ transition: 'color 0.2s' }}>Terms of Service</Link>
          <Link href="#" style={{ transition: 'color 0.2s' }}>Contact Support</Link>
        </div>
      </footer>
    </div>
  );
}
