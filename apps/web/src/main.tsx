import { lazy, Suspense } from "react"
import { createRoot } from "react-dom/client"
import { BrowserRouter, Navigate, Route, Routes } from "react-router"
import { AdminCatalogPage } from "./AdminCatalogPage"
import { AdminSession } from "./AdminSession"
import { AdminLayout } from "./AdminLayout"
import { AdminOzonAnalyticsPage, OzonEconomicsPage, OzonFunnelPage } from "./AdminOzonAnalyticsPage"
import { AdminOzonCatalogPage } from "./AdminOzonCatalogPage"
import { AdminOzonReturnsPage } from "./AdminOzonReturnsPage"
import { AdminProductPage } from "./AdminProductPage"
import { AdminSiteEconomicsPage } from "./AdminSiteEconomicsPage"
import { AdminSiteFunnelPage } from "./AdminSiteFunnelPage"
import { AdminSiteOrdersPage } from "./AdminSiteOrdersPage"
import { StorefrontRouter } from "./StorefrontRouter"
import "./styles.css"

const AdminOverviewPage = lazy(() => import("./AdminOverviewPage"))

const root = document.getElementById("root")
if (!root) throw new Error("Application root is missing")

createRoot(root).render(
  <BrowserRouter>
    <Routes>
      <Route path="/admin" element={<AdminSession><AdminLayout /></AdminSession>}>
        <Route index element={<AdminCatalogPage />} />
        <Route path="site/funnel" element={<AdminSiteFunnelPage />} />
        <Route path="site/economics" element={<AdminSiteEconomicsPage />} />
        <Route path="site/orders" element={<AdminSiteOrdersPage />} />
        <Route path="overview" element={<Suspense fallback={<p role="status">Загрузка сводки…</p>}><AdminOverviewPage /></Suspense>} />
        <Route path="ozon" element={<Navigate to="/admin/ozon/funnel" replace />} />
        <Route element={<AdminOzonAnalyticsPage />}>
          <Route path="ozon/funnel" element={<OzonFunnelPage />} />
          <Route path="ozon/economics" element={<OzonEconomicsPage />} />
        </Route>
        <Route path="ozon/returns" element={<AdminOzonReturnsPage />} />
        <Route path="ozon/catalog" element={<AdminOzonCatalogPage />} />
        <Route path="products/new" element={<AdminProductPage key="create-product" />} />
        <Route path="products/edit" element={<AdminProductPage key="edit-product" />} />
      </Route>
      <Route path="*" element={<StorefrontRouter />} />
    </Routes>
  </BrowserRouter>,
)
