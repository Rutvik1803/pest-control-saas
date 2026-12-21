import { Route, Routes } from 'react-router'

import { AppShell } from '@/app/AppShell'
import { officeNav } from '@/app/nav'
import { LoginPage } from '@/features/auth/LoginPage'
import { Home } from '@/pages/Home'
import { Placeholder } from '@/pages/Placeholder'

// Role-based navigation and sign-in guards arrive in steps 5 and 6. For now the office layout is shown.
export default function App() {
  return (
    <Routes>
      <Route path="login" element={<LoginPage />} />
      <Route element={<AppShell items={officeNav} />}>
        <Route index element={<Home />} />
        <Route path="customers" element={<Placeholder title="Customers" step="step 9" />} />
        <Route path="jobs" element={<Placeholder title="Jobs" step="step 12" />} />
        <Route path="money" element={<Placeholder title="Money" step="step 17" />} />
        <Route path="more" element={<Placeholder title="More" step="step 20" />} />
        <Route path="*" element={<Placeholder title="Page not found" step="no step (this address does not exist)" />} />
      </Route>
    </Routes>
  )
}
