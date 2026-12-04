import { enableNetwork } from 'firebase/firestore';
import { useEffect } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { getDb, isFirebaseConfigured } from './lib/firebase';
import { GroupDashboardPage } from './pages/GroupDashboardPage';
import { HomePage } from './pages/HomePage';

export function App() {
  useEffect(() => {
    if (!isFirebaseConfigured) return;

    const resumeNetwork = () => {
      if (document.visibilityState === 'hidden') return;
      try {
        const db = getDb();
        void enableNetwork(db).catch(() => {
          // Ignore transient reconnect errors when device has no connectivity
        });
      } catch {
        // Ignore if Firestore is not initialized
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        resumeNetwork();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('focus', resumeNetwork);
    window.addEventListener('online', resumeNetwork);

    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('focus', resumeNetwork);
      window.removeEventListener('online', resumeNetwork);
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
