import { enableNetwork } from 'firebase/firestore';
import { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { getDb, isFirebaseConfigured } from './lib/firebase';
import { GroupDashboardPage } from './pages/GroupDashboardPage';
import { HomePage } from './pages/HomePage';

export function App() {
  useEffect(() => {
    if (!isFirebaseConfigured) return;

    let resumeTimer: number | null = null;

    const scheduleNetworkResume = () => {
      if (document.visibilityState === 'hidden') return;
      if (resumeTimer !== null) {
        window.clearTimeout(resumeTimer);
      }
      resumeTimer = window.setTimeout(() => {
        resumeTimer = null;
        if (document.visibilityState === 'hidden') return;
        try {
          const db = getDb();
          void enableNetwork(db).catch(() => {
            // Ignore transient reconnect errors when device has no connectivity
          });
        } catch {
          // Ignore if Firestore is not initialized
        }
      }, 500);
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        scheduleNetworkResume();
      } else if (resumeTimer !== null) {
        window.clearTimeout(resumeTimer);
        resumeTimer = null;
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', scheduleNetworkResume);
    window.addEventListener('online', scheduleNetworkResume);

    return () => {
      if (resumeTimer !== null) {
        window.clearTimeout(resumeTimer);
      }
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', scheduleNetworkResume);
      window.removeEventListener('online', scheduleNetworkResume);
    };
  }, []);

  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/g/:groupSlug" element={<GroupDashboardPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
