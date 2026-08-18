import { Routes, Route } from 'react-router-dom';
import { Layout } from '@/components/Layout';
import { DashboardPage } from '@/pages/DashboardPage';
import { CreateReviewPage } from '@/pages/CreateReviewPage';
import { ReviewDetailPage } from '@/pages/ReviewDetailPage';
import { ReviewHistoryPage } from '@/pages/ReviewHistoryPage';

export function App() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/reviews/new" element={<CreateReviewPage />} />
        <Route path="/reviews/:id" element={<ReviewDetailPage />} />
        <Route path="/reviews" element={<ReviewHistoryPage />} />
      </Route>
    </Routes>
  );
}
