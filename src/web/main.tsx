import "@fontsource-variable/saira/wdth.css";
import "@fontsource-variable/hanken-grotesk";
import "./styles.css";
import { MotionConfig } from "motion/react";
import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Link, MemoryRouter, Navigate, Route, Routes } from "react-router";
import { SessionProvider } from "./session.tsx";
import { Home } from "./shop/Home.tsx";
import { ShopLayout } from "./shop/Layout.tsx";
import { Boundary } from "./ui/Boundary.tsx";
import { Empty, ToastHost } from "./ui/kit.tsx";
import { Loader } from "./ui/Mark.tsx";

const Catalogue = lazy(() => import("./shop/Catalogue.tsx"));
const Product = lazy(() => import("./shop/Product.tsx"));
const Checkout = lazy(() => import("./shop/Checkout.tsx"));
const Contact = lazy(() => import("./shop/Contact.tsx"));
const About = lazy(() => import("./shop/About.tsx"));
const Support = lazy(() => import("./shop/Support.tsx"));
const Policies = lazy(() => import("./shop/Policies.tsx"));
const Account = lazy(() => import("./shop/Account.tsx"));
const Order = lazy(() => import("./shop/Order.tsx"));
const Tickets = lazy(() => import("./shop/Tickets.tsx"));
const Saved = lazy(() => import("./shop/Saved.tsx"));
const Tech = lazy(() => import("./tech/Tech.tsx"));
const Sign = lazy(() => import("./shop/Sign.tsx"));
const Admin = lazy(() => import("./admin/Admin.tsx"));

const Router = import.meta.env.VITE_PREVIEW ? MemoryRouter : BrowserRouter;

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <MotionConfig reducedMotion="user">
      <Router>
        <SessionProvider>
          <ToastHost>
            <Boundary><Suspense fallback={<Loader full />}>
              <Routes>
                <Route path="/admin/*" element={<Admin />} />
                <Route path="/tech/*" element={<Tech />} />
                <Route path="/technician" element={<Sign key="technician" mode="technician" />} />
                <Route path="/staff" element={<Sign key="staff" mode="staff" />} />
                <Route path="/login" element={<Sign key="login" mode="login" />} />
                <Route path="/signup" element={<Sign key="signup" mode="signup" />} />
                <Route path="/forgot" element={<Sign key="forgot" mode="forgot" />} />
                <Route path="/reset" element={<Sign key="reset" mode="reset" />} />
                <Route path="/password" element={<Sign key="change" mode="change" />} />
                <Route element={<ShopLayout />}>
                  <Route index element={<Home />} />
                  <Route path="/shop" element={<Catalogue />} />
                  <Route path="/shop/:slug" element={<Product />} />
                  <Route path="/checkout" element={<Checkout />} />
                  <Route path="/contact" element={<Contact />} />
                  <Route path="/about" element={<About />} />
                  <Route path="/support" element={<Support />} />
                  <Route path="/policies" element={<Navigate to="/policies/delivery" replace />} />
                  <Route path="/policies/:topic" element={<Policies />} />
                  <Route path="/account" element={<Account />} />
                  <Route path="/account/tickets" element={<Tickets />} />
                  <Route path="/account/tickets/:id" element={<Tickets />} />
                  <Route path="/saved" element={<Saved />} />
                  <Route path="/account/orders/:id" element={<Order />} />
                  <Route path="*" element={<Empty action={<div className="actions"><Link className="btn btn-main" to="/shop">Browse parts</Link><Link className="btn" to="/support">Get support</Link></div>}>There's no page at this address.</Empty>} />
                </Route>
              </Routes>
            </Suspense></Boundary>
          </ToastHost>
        </SessionProvider>
      </Router>
    </MotionConfig>
  </StrictMode>,
);
