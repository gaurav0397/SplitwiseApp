import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { GroupDashboardPage } from './pages/GroupDashboardPage';
import { HomePage } from './pages/HomePage';

export function App() {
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
