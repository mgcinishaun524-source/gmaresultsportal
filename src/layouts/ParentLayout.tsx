import React, { useState } from 'react';
import { Outlet, NavLink, useNavigate } from 'react-router-dom';
import { SchoolCrest } from '../components/common/SchoolCrest';
import { OfflineSyncBadge } from '../components/common/OfflineSyncBadge';
import { usePortal } from '../context/PortalContext';
import {
  LayoutDashboard,
  FileText,
  BookOpen,
  History,
  KeyRound,
  LogOut,
  Menu,
  X,
  GraduationCap,
  ChevronDown,
  ChevronUp
} from 'lucide-react';

export const ParentLayout: React.FC = () => {
  const { session, logout, showToast } = usePortal();
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [tabletNavOpen, setTabletNavOpen] = useState(false);
  const navigate = useNavigate();

  const handleLogout = () => {
    logout();
    navigate('/login');
    showToast('Signed out of Parent & Learner Portal', 'info');
  };

  const navLinks = [
    { to: '/parent', label: 'Dashboard', icon: LayoutDashboard, end: true },
    { to: '/parent/report-card', label: 'Official Report Card', icon: FileText },
    { to: '/parent/subjects', label: 'Subject Performance', icon: BookOpen },
    { to: '/parent/history', label: 'Results History', icon: History },
    { to: '/parent/change-pin', label: 'Change PIN', icon: KeyRound }
  ];

  return (
    <div className="min-h-screen bg-[#FFFFFF] flex flex-col font-sans text-[#26344A] overflow-x-hidden">
      {/* Top Bar (3-zone contract) */}
      <header className="no-print border-b border-[#E5EDF7] bg-white sticky top-0 z-40">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4 sm:gap-6">
          {/* Zone 1: Brand Wordmark */}
          <div className="flex items-center gap-2.5 sm:gap-3 shrink-0">
            <SchoolCrest size={32} variant="shield-only" />
            <div className="flex flex-col">
              <span className="font-extrabold text-[#243D70] tracking-tight leading-tight text-xs sm:text-sm uppercase">
                Growing Minds Academy
              </span>
              <span className="text-[9px] sm:text-[10px] font-semibold text-[#79B9ED] tracking-widest uppercase">
                Parent & Learner Portal
              </span>
            </div>
          </div>

          {/* Zone 2: Desktop Navigation (>= 1280px xl:) */}
          <nav className="hidden xl:flex items-center gap-6 text-xs font-semibold text-[#5B6E88]">
            {navLinks.map(link => (
              <NavLink
                key={link.to}
                to={link.to}
                end={link.end}
                className={({ isActive }) =>
                  `flex items-center gap-1.5 py-1 transition-colors whitespace-nowrap shrink-0 ${
                    isActive
                      ? 'text-[#243D70] border-b-2 border-[#243D70] font-bold'
                      : 'hover:text-[#243D70]'
                  }`
                }
              >
                <link.icon className="w-3.5 h-3.5" />
                <span>{link.label}</span>
              </NavLink>
            ))}
          </nav>

          {/* Zone 3: Tablet Collapsible Toggle & Actions */}
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {/* Tablet Navigation Toggle (768px <= width < 1280px) */}
            <button
              onClick={() => setTabletNavOpen(!tabletNavOpen)}
              className="hidden md:flex xl:hidden items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-[#243D70] bg-[#F0F6FC] hover:bg-[#E5EDF7] border border-[#E5EDF7] rounded-md transition-colors cursor-pointer min-h-[38px]"
              aria-label="Toggle Tablet Navigation Bar"
            >
              <Menu className="w-3.5 h-3.5" />
              <span>Portal Navigation</span>
              {tabletNavOpen ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>

            <OfflineSyncBadge />
            <button
              onClick={handleLogout}
              className="hidden md:flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#243D70] bg-white border border-[#E5EDF7] hover:border-[#79B9ED] rounded-md transition-colors cursor-pointer"
              title="Sign Out"
            >
              <LogOut className="w-3.5 h-3.5 text-[#5B6E88]" />
              <span>Sign Out</span>
            </button>

            {/* Mobile Drawer Trigger (< 768px) */}
            <button
              onClick={() => setMobileDrawerOpen(true)}
              className="md:hidden p-2 text-[#243D70] hover:bg-[#F0F6FC] rounded-md cursor-pointer min-h-[40px] min-w-[40px] flex items-center justify-center"
              aria-label="Open Navigation Drawer"
            >
              <Menu className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Tablet Collapsible Secondary Navigation Strip (768px <= width < 1280px) */}
        {tabletNavOpen && (
          <div className="hidden md:block xl:hidden bg-[#F9FBFE] border-t border-[#E5EDF7] px-4 sm:px-6 lg:px-8 py-3 transition-all animate-in slide-in-from-top-1">
            <div className="max-w-7xl mx-auto flex flex-wrap items-center gap-2">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#5B6E88] mr-2">
                Learner Records:
              </span>
              {navLinks.map(link => (
                <NavLink
                  key={link.to}
                  to={link.to}
                  end={link.end}
                  onClick={() => setTabletNavOpen(false)}
                  className={({ isActive }) =>
                    `flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors ${
                      isActive
                        ? 'bg-[#243D70] text-white shadow-xs'
                        : 'bg-white text-[#26344A] border border-[#E5EDF7] hover:border-[#79B9ED]'
                    }`
                  }
                >
                  <link.icon className="w-3.5 h-3.5" />
                  <span>{link.label}</span>
                </NavLink>
              ))}
            </div>
          </div>
        )}

        {/* Mobile Navigation Drawer (< 768px) */}
        {mobileDrawerOpen && (
          <div className="md:hidden fixed inset-0 z-50 flex">
            <div
              className="fixed inset-0 bg-slate-900/50 transition-opacity"
              onClick={() => setMobileDrawerOpen(false)}
            />

            <div className="relative ml-auto w-full max-w-xs bg-white h-full shadow-2xl flex flex-col z-50 p-5 space-y-4">
              <div className="flex items-center justify-between pb-3 border-b border-[#E5EDF7]">
                <div className="flex items-center gap-2">
                  <SchoolCrest size={28} variant="shield-only" />
                  <span className="font-extrabold text-[#243D70] text-xs uppercase">
                    Parent & Learner Portal
                  </span>
                </div>
                <button
                  onClick={() => setMobileDrawerOpen(false)}
                  className="p-1.5 text-[#5B6E88] hover:text-[#26344A] rounded-md cursor-pointer"
                  aria-label="Close menu"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Student info badge */}
              <div className="p-3 bg-[#F9FBFE] border border-[#E5EDF7] rounded-lg">
                <span className="font-bold text-xs text-[#243D70] block">{session?.learnerName || session?.name || 'Parent & Learner'}</span>
                {session?.studentId && (
                  <span className="text-[11px] font-mono text-[#5B6E88]">{session.studentId}</span>
                )}
              </div>

              {/* Navigation Links */}
              <nav className="flex-1 space-y-1 overflow-y-auto">
                {navLinks.map(link => (
                  <NavLink
                    key={link.to}
                    to={link.to}
                    end={link.end}
                    onClick={() => setMobileDrawerOpen(false)}
                    className={({ isActive }) =>
                      `flex items-center gap-3 px-3 py-2.5 rounded-lg text-xs font-semibold transition-colors min-h-[44px] ${
                        isActive
                          ? 'bg-[#243D70] text-white shadow-xs'
                          : 'text-[#26344A] hover:bg-[#F0F6FC]'
                      }`
                    }
                  >
                    <link.icon className="w-4 h-4 shrink-0" />
                    <span>{link.label}</span>
                  </NavLink>
                ))}
              </nav>

              <div className="pt-3 border-t border-[#E5EDF7]">
                <button
                  onClick={() => {
                    setMobileDrawerOpen(false);
                    handleLogout();
                  }}
                  className="w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold text-red-700 hover:bg-red-50 rounded-lg cursor-pointer min-h-[44px]"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Sign Out</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </header>

      {/* Main Content Area */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
        <Outlet />
      </main>

      {/* Institutional Footer */}
      <footer className="no-print border-t border-[#E5EDF7] bg-white py-6 mt-auto text-xs text-[#5B6E88]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-center sm:text-left">
          <div className="flex items-center gap-2">
            <GraduationCap className="w-4 h-4 text-[#79B9ED]" />
            <span className="font-semibold text-[#243D70]">Growing Minds Academy</span>
            <span>·</span>
            <span>Official Academic Results Portal</span>
          </div>
          <div className="text-[11px]">
            <span>Verified Institutional Academic Portal</span>
          </div>
        </div>
      </footer>
    </div>
  );
};
