/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useEffect, useState } from 'react';
import { FeedbackForm } from './components/FeedbackForm';
import { ThankYouModal } from './components/ThankYouModal';
import { AdminDashboard } from './components/AdminDashboard';

function getRouteFromLocation(): 'feedback' | 'admin' {
  if (typeof window === 'undefined') return 'feedback';
  return window.location.pathname.startsWith('/admin') ? 'admin' : 'feedback';
}

export default function App() {
  const [route, setRoute] = useState<'feedback' | 'admin'>(getRouteFromLocation);
  const [showThankYouModal, setShowThankYouModal] = useState(false);

  useEffect(() => {
    const onPopState = () => {
      setRoute(getRouteFromLocation());
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = (target: 'feedback' | 'admin') => {
    const nextPath = target === 'admin' ? '/admin' : '/';
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
    setRoute(target);
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F7F9] text-[#111827]">
      <main className="flex-1 px-4 py-5 sm:px-6 sm:py-10">
        {route === 'admin' ? (
          <AdminDashboard onNavigateHome={() => navigate('feedback')} />
        ) : (
          <FeedbackForm onSubmitted={() => setShowThankYouModal(true)} />
        )}
      </main>

      <footer className="px-4 py-6 text-center">
        <div className="mx-auto flex max-w-2xl items-center justify-center gap-4 text-xs text-slate-500">
          <span>Comentarios de HOLLOW DARKNESS</span>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={() => navigate(route === 'admin' ? 'feedback' : 'admin')}
            className="font-medium text-slate-500 underline-offset-4 transition-colors hover:text-slate-900 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1D4ED8] whitespace-nowrap shrink-0"
          >
            {route === 'admin' ? 'Formulario público' : 'Panel de administración'}
          </button>
        </div>
      </footer>

      <ThankYouModal
        open={showThankYouModal}
        onClose={() => setShowThankYouModal(false)}
      />
    </div>
  );
}
