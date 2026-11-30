import { Navigate, Route, Routes } from 'react-router-dom'
import { StoreProvider } from './store'
import App from './App'

/** Lazy-loaded NBA or CBB shell: the hoops store and sim engine stay out of the hub and football bundles. */
export default function NbaBoot({ cbb }: { cbb: boolean }) {
  return cbb ? (
    <Routes><Route path="/cbb/*" element={<StoreProvider key="CBB"><App /></StoreProvider>} /></Routes>
  ) : (
    <Routes>
      <Route path="/nba/*" element={<StoreProvider key="NBA"><App /></StoreProvider>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
